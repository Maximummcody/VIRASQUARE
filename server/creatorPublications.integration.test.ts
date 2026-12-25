import { randomUUID } from "node:crypto";
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/mysql2";
import { migrate } from "drizzle-orm/mysql2/migrator";
import { createConnection } from "mysql2/promise";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import * as schema from "../drizzle/schema";
import {
  businessProfiles,
  contentItems,
  creatorAudienceSignals,
  creatorCalendarIdeas,
  creatorKitVersions,
  creatorKits,
  creatorPlanWeeks,
  creatorProfiles,
  creatorPublications,
  users,
  workspaces,
  type User,
} from "../drizzle/schema";
import type { TrpcContext } from "./_core/context";
import { appRouter } from "./routers";
import { getDb } from "./db";

const explicitlyOptedIn =
  process.env.VIRASQUARE_TEST_CREATOR_PUBLICATIONS === "1";
if (explicitlyOptedIn) {
  if (process.env.MANUS_WEBDEV_TEST_ACTIVE !== "1")
    throw new Error(
      "Creator publication integration tests require MANUS_WEBDEV_TEST_ACTIVE=1."
    );
  const dsn = process.env.DATABASE_URL;
  if (!dsn || !["127.0.0.1", "localhost"].includes(new URL(dsn).hostname))
    throw new Error(
      "Creator publication integration tests require an injected local MySQL URL."
    );
}
const describeIfOptedIn = explicitlyOptedIn ? describe : describe.skip;
const sourceRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  ".."
);

type MigrationEntry = { idx: number; tag: string; [key: string]: unknown };
const accountIds = [
  "publication-owner",
  "publication-foreign",
  "publication-admin",
  "publication-no-creator",
];

const logInput = (overrides: Record<string, unknown> = {}) => ({
  kitId: 1,
  versionId: 1,
  platform: "instagram" as const,
  publicationDate: "2026-11-20",
  postUrl: "https://example.test/posts/1",
  accountLabel: "Creator channel",
  confirm: true as const,
  requestKey: randomUUID(),
  ...overrides,
});

describeIfOptedIn("Creator publications (isolated empty MySQL)", () => {
  let connection: Awaited<ReturnType<typeof createConnection>> | undefined;
  let database: ReturnType<typeof drizzle<typeof schema>> | undefined;
  let servicePool: { promise: () => { end: () => Promise<void> } } | undefined;
  let tempMigrationDir: string | undefined;
  let userByOpenId = new Map<string, User>();
  let ownerWorkspaceId = 0;
  let foreignKitId = 0;
  let ownerKitIds: number[] = [];
  let ownerVersionIds: number[] = [];

  const account = (openId: string) => {
    const row = userByOpenId.get(openId);
    if (!row) throw new Error(`Missing test account: ${openId}`);
    return row;
  };
  const caller = (current: User | null) =>
    appRouter.createCaller({
      user: current,
      req: { protocol: "http", headers: {} } as TrpcContext["req"],
      res: {} as TrpcContext["res"],
    });

  async function migrateAll() {
    if (!database || !tempMigrationDir)
      throw new Error("Publication migration test is not initialized.");
    const sourceMigrations = path.join(sourceRoot, "drizzle");
    const journal = JSON.parse(
      await readFile(
        path.join(sourceMigrations, "meta", "_journal.json"),
        "utf8"
      )
    ) as { entries: MigrationEntry[] };
    if (
      journal.entries.length !== 26 ||
      journal.entries.at(-1)?.idx !== 25 ||
      journal.entries.at(-1)?.tag !== "0025_creator_publications"
    )
      throw new Error(
        "Expected the complete migration chain through G8 migration 0025."
      );
    await mkdir(path.join(tempMigrationDir, "meta"), { recursive: true });
    for (const entry of journal.entries)
      await copyFile(
        path.join(sourceMigrations, `${entry.tag}.sql`),
        path.join(tempMigrationDir, `${entry.tag}.sql`)
      );
    await writeFile(
      path.join(tempMigrationDir, "meta", "_journal.json"),
      JSON.stringify(
        { version: "7", dialect: "mysql", entries: journal.entries },
        null,
        2
      )
    );
    await migrate(database, { migrationsFolder: tempMigrationDir });
  }

  async function addOwnedKit(
    current: User,
    workspaceId: number,
    title: string,
    versionNumber = 1,
    status: "ready" | "retry_needed" = "ready"
  ) {
    const [kitInsert] = await database!.insert(creatorKits).values({
      workspaceId,
      userId: current.id,
      source: "alternative",
      sourceKey: `publication-test:${randomUUID()}`,
      title,
      objective: "Share a practical idea",
      format: "short_video_kit",
      brief:
        "A test kit used only for the isolated publication integration test.",
    });
    const kitId = Number(kitInsert.insertId);
    const [versionInsert] = await database!.insert(creatorKitVersions).values({
      kitId,
      workspaceId,
      versionNumber,
      requestKey: randomUUID(),
      status,
      profileSnapshot: "{}",
      hook: "A safe sample hook.",
      script: "A safe sample script.",
      filmingGuidance: "A safe sample instruction.",
      caption: "A safe sample caption.",
    });
    return { kitId, versionId: Number(versionInsert.insertId) };
  }

  beforeAll(async () => {
    if (!process.env.DATABASE_URL)
      throw new Error("The isolated test must inject DATABASE_URL.");
    connection = await createConnection(process.env.DATABASE_URL);
    database = drizzle(connection, { schema, mode: "default" });
    tempMigrationDir = await mkdtemp(
      path.join(tmpdir(), "virasquare-publications-migrations-")
    );
    await migrateAll();

    await database.insert(users).values(
      accountIds.map(openId => ({
        openId,
        role:
          openId === "publication-admin"
            ? ("admin" as const)
            : ("user" as const),
      }))
    );
    userByOpenId = new Map(
      (await database.select().from(users)).map(row => [row.openId, row])
    );
    const owners = [
      account(accountIds[0]!),
      account(accountIds[1]!),
      account(accountIds[2]!),
    ];
    const [ownerWorkspace] = await database.insert(workspaces).values({
      userId: owners[0]!.id,
      kind: "creator",
    });
    ownerWorkspaceId = Number(ownerWorkspace.insertId);
    const [foreignWorkspace] = await database.insert(workspaces).values({
      userId: owners[1]!.id,
      kind: "creator",
    });
    const foreignWorkspaceId = Number(foreignWorkspace.insertId);
    const [adminWorkspace] = await database.insert(workspaces).values({
      userId: owners[2]!.id,
      kind: "creator",
    });
    const adminWorkspaceId = Number(adminWorkspace.insertId);

    await database.insert(creatorProfiles).values(
      [ownerWorkspaceId, foreignWorkspaceId, adminWorkspaceId].map(
        workspaceId => ({
          workspaceId,
          onboardingStatus: "completed" as const,
          niche: "ceramics",
          intendedAudience: "people who enjoy handmade mugs",
          creatorGoal: "share practical ideas",
          showUpModes: JSON.stringify(["hands_on"]),
          preferredFormats: JSON.stringify(["short_video_kit"]),
          completedAt: new Date("2026-01-01T00:00:00.000Z"),
        })
      )
    );

    const primary = account(accountIds[0]!);
    const first = await addOwnedKit(
      primary,
      ownerWorkspaceId,
      "Mug care routine"
    );
    const second = await addOwnedKit(primary, ownerWorkspaceId, "Glaze basics");
    const pending = await addOwnedKit(
      primary,
      ownerWorkspaceId,
      "Work in progress",
      1,
      "retry_needed"
    );
    const secondVersion = await database.insert(creatorKitVersions).values({
      kitId: first.kitId,
      workspaceId: ownerWorkspaceId,
      versionNumber: 2,
      requestKey: randomUUID(),
      status: "ready",
      profileSnapshot: "{}",
      hook: "A later version hook.",
      script: "A later version script.",
      filmingGuidance: "A later version guide.",
      caption: "A later version caption.",
    });
    ownerKitIds = [first.kitId, second.kitId, pending.kitId];
    ownerVersionIds = [
      first.versionId,
      Number(secondVersion[0].insertId),
      second.versionId,
      pending.versionId,
    ];
    const foreignKit = await addOwnedKit(
      account(accountIds[1]!),
      foreignWorkspaceId,
      "Foreign owner's kit"
    );
    foreignKitId = foreignKit.kitId;
    servicePool = (await getDb())?.$client as unknown as
      | { promise: () => { end: () => Promise<void> } }
      | undefined;
  }, 120_000);

  afterAll(async () => {
    try {
      if (servicePool) await servicePool.promise().end();
    } finally {
      try {
        if (connection) await connection.end();
      } finally {
        if (tempMigrationDir)
          await rm(tempMigrationDir, { recursive: true, force: true });
      }
    }
  });

  it("requires authentication and Creator ownership; admins cannot bypass foreign-owner checks", async () => {
    await expect(
      caller(null).creator.publications.list({})
    ).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
    await expect(
      caller(null).creator.publications.log(logInput())
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(
      caller(account(accountIds[1]!)).creator.publications.log(
        logInput({ kitId: ownerKitIds[0], versionId: ownerVersionIds[0] })
      )
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      caller(account(accountIds[2]!)).creator.publications.log(
        logInput({ kitId: ownerKitIds[0], versionId: ownerVersionIds[0] })
      )
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      caller(account(accountIds[3]!)).creator.publications.list({})
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      caller(account(accountIds[0]!)).creator.publications.list({
        kitId: foreignKitId,
      })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      caller(account(accountIds[0]!)).creator.publications.list({
        versionId: ownerVersionIds.at(-1)!,
      })
    ).resolves.toMatchObject({ items: [], nextCursor: null });
  });

  it("rejects non-ready versions, mismatched tuples, forged fields, and strict schema errors", async () => {
    const owner = account(accountIds[0]!);
    await expect(
      caller(owner).creator.publications.log(
        logInput({ kitId: ownerKitIds[2], versionId: ownerVersionIds.at(-1) })
      )
    ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    await expect(
      caller(owner).creator.publications.log(
        logInput({ kitId: ownerKitIds[0], versionId: ownerVersionIds[2] })
      )
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      caller(owner).creator.publications.log({
        ...logInput(),
        ownerId: owner.id,
      } as never)
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      caller(owner).creator.publications.log({
        ...logInput(),
        confirm: false,
      } as never)
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("saves once, returns the public manual projection on retry, and conflicts on key reuse with different payload", async () => {
    const owner = account(accountIds[0]!);
    const before = await database!
      .select()
      .from(creatorPublications)
      .where(eq(creatorPublications.workspaceId, ownerWorkspaceId));
    const payload = logInput({
      kitId: ownerKitIds[0],
      versionId: ownerVersionIds[0],
    });
    const first = await caller(owner).creator.publications.log(payload);
    const retried = await caller(owner).creator.publications.log(payload);
    expect(first).toMatchObject({
      alreadySaved: false,
      platform: "instagram",
      confirmationMethod: "manual",
      publicationDate: "2026-11-20",
      postUrl: "https://example.test/posts/1",
      accountLabel: "Creator channel",
    });
    expect(retried).toMatchObject({ id: first.id, alreadySaved: true });
    expect(first).not.toHaveProperty("requestKey");
    expect(first).not.toHaveProperty("creationHash");
    expect(first).not.toHaveProperty("userId");
    expect(first).not.toHaveProperty("workspaceId");
    await expect(
      caller(owner).creator.publications.log({ ...payload, platform: "tiktok" })
    ).rejects.toMatchObject({ code: "CONFLICT" });
    for (const changedTuple of [
      { kitId: ownerKitIds[1]!, versionId: ownerVersionIds[2]! },
      { kitId: ownerKitIds[2]!, versionId: ownerVersionIds.at(-1)! },
      { kitId: foreignKitId, versionId: ownerVersionIds[0]! },
      { kitId: 999999, versionId: 999999 },
    ]) {
      await expect(
        caller(owner).creator.publications.log({ ...payload, ...changedTuple })
      ).rejects.toMatchObject({ code: "CONFLICT" });
    }
    expect(
      await database!
        .select()
        .from(creatorPublications)
        .where(eq(creatorPublications.workspaceId, ownerWorkspaceId))
    ).toHaveLength(before.length + 1);
  });

  it("returns one record for simultaneous identical retries", async () => {
    const owner = account(accountIds[0]!);
    const payload = logInput({
      kitId: ownerKitIds[0],
      versionId: ownerVersionIds[0],
    });
    const results = await Promise.all(
      Array.from({ length: 3 }, () =>
        caller(owner).creator.publications.log(payload)
      )
    );
    expect(new Set(results.map(row => row.id)).size).toBe(1);
    expect(results.filter(row => !row.alreadySaved)).toHaveLength(1);
    expect(results.filter(row => row.alreadySaved)).toHaveLength(2);
    expect(
      await database!
        .select()
        .from(creatorPublications)
        .where(
          and(
            eq(creatorPublications.workspaceId, ownerWorkspaceId),
            eq(creatorPublications.requestKey, payload.requestKey)
          )
        )
    ).toHaveLength(1);
  });

  it("rejects a mismatched kit/version tuple at the database boundary", async () => {
    const key = randomUUID();
    await expect(
      database!.insert(creatorPublications).values({
        workspaceId: ownerWorkspaceId,
        userId: account(accountIds[0]!).id,
        kitId: ownerKitIds[0]!,
        versionId: ownerVersionIds[2]!,
        platform: "instagram",
        publicationDate: "2026-11-20",
        requestKey: key,
        creationHash: "b".repeat(64),
      })
    ).rejects.toThrow();
    expect(
      await database!
        .select()
        .from(creatorPublications)
        .where(eq(creatorPublications.requestKey, key))
    ).toHaveLength(0);
  });

  it("serializes the same owner request key across different kits and retains distinct post instances", async () => {
    const owner = account(accountIds[0]!);
    const before = await database!
      .select()
      .from(creatorPublications)
      .where(
        and(
          eq(creatorPublications.workspaceId, ownerWorkspaceId),
          eq(creatorPublications.kitId, ownerKitIds[0]),
          eq(creatorPublications.versionId, ownerVersionIds[0])
        )
      );
    const key = randomUUID();
    const sameKey = [
      logInput({
        kitId: ownerKitIds[0],
        versionId: ownerVersionIds[0],
        requestKey: key,
      }),
      logInput({
        kitId: ownerKitIds[1],
        versionId: ownerVersionIds[2],
        requestKey: key,
        platform: "youtube",
      }),
    ];
    const results = await Promise.allSettled(
      sameKey.map(input => caller(owner).creator.publications.log(input))
    );
    expect(
      results.filter(result => result.status === "fulfilled")
    ).toHaveLength(1);
    expect(results.filter(result => result.status === "rejected")).toHaveLength(
      1
    );
    const rejected = results.find(result => result.status === "rejected");
    expect(rejected).toMatchObject({
      status: "rejected",
      reason: { code: "CONFLICT" },
    });

    const repeats = await Promise.all(
      ["instagram", "tiktok", "linkedin", "x", "other"].map(platform =>
        caller(owner).creator.publications.log(
          logInput({
            kitId: ownerKitIds[0],
            versionId: ownerVersionIds[0],
            platform,
            requestKey: randomUUID(),
          })
        )
      )
    );
    expect(new Set(repeats.map(row => row.id)).size).toBe(5);
    expect(
      await database!
        .select()
        .from(creatorPublications)
        .where(
          and(
            eq(creatorPublications.workspaceId, ownerWorkspaceId),
            eq(creatorPublications.kitId, ownerKitIds[0]),
            eq(creatorPublications.versionId, ownerVersionIds[0])
          )
        )
    ).toHaveLength(
      before.length +
        5 +
        Number(
          results.some(
            result =>
              result.status === "fulfilled" &&
              result.value.kitId === ownerKitIds[0] &&
              result.value.versionId === ownerVersionIds[0]
          )
        )
    );
  });

  it("filters literal titles/platforms, validates explicit owners, and paginates descending by ID", async () => {
    const owner = account(accountIds[0]!);
    const before = await caller(owner).creator.publications.list({ limit: 2 });
    expect(before.items).toHaveLength(2);
    expect(before.nextCursor).not.toBeNull();
    const next = await caller(owner).creator.publications.list({
      limit: 2,
      cursor: before.nextCursor!,
    });
    expect(next.items.every(row => row.id < before.items.at(-1)!.id)).toBe(
      true
    );

    const literal = await caller(owner).creator.publications.list({
      search: "%_",
    });
    expect(literal.items).toEqual([]);
    const instagram = await caller(owner).creator.publications.list({
      kitId: ownerKitIds[0],
      versionId: ownerVersionIds[0],
      platform: "instagram",
      search: "MUG CARE",
      limit: 50,
    });
    expect(instagram.items.length).toBeGreaterThan(0);
    expect(
      instagram.items.every(row => row.kitTitle === "Mug care routine")
    ).toBe(true);
    expect(instagram.items.every(row => row.versionNumber === 1)).toBe(true);
    expect(instagram.items.every(row => row.platform === "instagram")).toBe(
      true
    );
    for (const row of instagram.items) {
      expect(row.confirmationMethod).toBe("manual");
      expect(row).not.toHaveProperty("requestKey");
      expect(row).not.toHaveProperty("creationHash");
    }
    for (const foreignAccount of [
      account(accountIds[1]!),
      account(accountIds[2]!),
    ]) {
      expect(
        await caller(foreignAccount).creator.publications.list({})
      ).toEqual({ items: [], nextCursor: null });
    }
    await expect(
      caller(owner).creator.publications.list({
        kitId: foreignKitId,
        versionId: ownerVersionIds[0],
      })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      caller(owner).creator.publications.list({
        kitId: ownerKitIds[0],
        versionId: ownerVersionIds[2],
      })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("does not mutate versions, plans, signals, or Business profile/content tables", async () => {
    const owner = account(accountIds[0]!);
    await database!.insert(businessProfiles).values({
      userId: owner.id,
      businessName: "Publication regression business",
      businessType: "Craft studio",
      businessCategory: "other",
      targetAudience: "Existing customers",
      customerMarket: "Nigeria",
      contentPillars: "Education",
      postingGoal: "Share helpful posts",
      weeklyPostGoal: 2,
      brandVoice: "Warm",
      defaultCta: "Ask us",
      isOnboarded: true,
    });
    const [profile] = await database!
      .select()
      .from(businessProfiles)
      .where(eq(businessProfiles.userId, owner.id));
    await database!.insert(contentItems).values({
      userId: owner.id,
      profileId: profile!.id,
      entryType: "calendar",
      plannedFor: "2026-11-20",
      title: "Preserved Business item",
      objective: "Preserve existing rows",
      format: "tip",
      brief: "Business content must remain unchanged.",
    });
    await database!.insert(creatorPlanWeeks).values({
      workspaceId: ownerWorkspaceId,
      weekStart: "2026-11-16",
      status: "ready",
      expectedItemCount: 0,
    });
    await database!.insert(creatorAudienceSignals).values({
      workspaceId: ownerWorkspaceId,
      summary: "A sample audience question for preservation test.",
      category: "question",
      requestKey: randomUUID(),
      creationHash: "a".repeat(64),
    });
    const versionsBefore = await database!
      .select()
      .from(creatorKitVersions)
      .orderBy(creatorKitVersions.id);
    const weeksBefore = await database!
      .select()
      .from(creatorPlanWeeks)
      .orderBy(creatorPlanWeeks.id);
    const ideasBefore = await database!
      .select()
      .from(creatorCalendarIdeas)
      .orderBy(creatorCalendarIdeas.id);
    const signalsBefore = await database!
      .select()
      .from(creatorAudienceSignals)
      .orderBy(creatorAudienceSignals.id);
    const businessesBefore = await database!
      .select()
      .from(businessProfiles)
      .orderBy(businessProfiles.id);
    const contentBefore = await database!
      .select()
      .from(contentItems)
      .orderBy(contentItems.id);

    await caller(owner).creator.publications.log(
      logInput({
        kitId: ownerKitIds[0],
        versionId: ownerVersionIds[0],
      })
    );
    expect(
      await database!
        .select()
        .from(creatorKitVersions)
        .orderBy(creatorKitVersions.id)
    ).toEqual(versionsBefore);
    expect(
      await database!
        .select()
        .from(creatorPlanWeeks)
        .orderBy(creatorPlanWeeks.id)
    ).toEqual(weeksBefore);
    expect(
      await database!
        .select()
        .from(creatorCalendarIdeas)
        .orderBy(creatorCalendarIdeas.id)
    ).toEqual(ideasBefore);
    expect(
      await database!
        .select()
        .from(creatorAudienceSignals)
        .orderBy(creatorAudienceSignals.id)
    ).toEqual(signalsBefore);
    expect(
      await database!
        .select()
        .from(businessProfiles)
        .orderBy(businessProfiles.id)
    ).toEqual(businessesBefore);
    expect(
      await database!.select().from(contentItems).orderBy(contentItems.id)
    ).toEqual(contentBefore);
  });
});
