import { asc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import { migrate } from "drizzle-orm/mysql2/migrator";
import { createConnection } from "mysql2/promise";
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
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { randomUUID } from "node:crypto";
const provider = vi.hoisted(() => ({ requestOpenAiStructuredText: vi.fn() }));
vi.mock("./openaiProvider", () => provider);

import * as schema from "../drizzle/schema";
import {
  businessProfiles,
  businessWorkspaceProfiles,
  contentActivityEvents,
  contentItems,
  creatorCalendarIdeas,
  creatorAudienceSignals,
  creatorIdeaBank,
  creatorPlanWeeks,
  creatorProfiles,
  creatorKits,
  creatorKitVersions,
  creatorKitSlides,
  productMedia,
  products,
  socialAccounts,
  socialPublishAttempts,
  users,
  visualDeliverables,
  visualSlides,
  workspaces,
  type User,
} from "../drizzle/schema";
import { getDb } from "./db";
import type { TrpcContext } from "./_core/context";
import { appRouter } from "./routers";
import {
  CREATOR_CAROUSEL_SAFE_AREA,
  renderCreatorCarouselSlide,
} from "../shared/creatorCarousel";

const explicitlyOptedIn = process.env.VIRASQUARE_TEST_CREATORS === "1";

function validateIsolatedOptIn() {
  if (!explicitlyOptedIn) return;
  if (process.env.MANUS_WEBDEV_TEST_ACTIVE !== "1") {
    throw new Error(
      "Creator integration tests require MANUS_WEBDEV_TEST_ACTIVE=1."
    );
  }
  const dsn = process.env.DATABASE_URL;
  if (!dsn)
    throw new Error(
      "Creator integration tests require an injected local DATABASE_URL."
    );
  let hostname: string;
  try {
    hostname = new URL(dsn).hostname;
  } catch {
    throw new Error("Creator integration tests require a valid DATABASE_URL.");
  }
  if (hostname !== "127.0.0.1" && hostname !== "localhost") {
    throw new Error(
      `Refusing Creator integration tests against non-local MySQL host: ${hostname}`
    );
  }
}

validateIsolatedOptIn();
const describeIfOptedIn = explicitlyOptedIn ? describe : describe.skip;
const sourceRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  ".."
);
const fixedTime = new Date("2025-04-12T10:20:30.000Z");
const legacyOpenIds = ["creator-legacy-owner", "creator-legacy-admin"];
const creatorOnlyOpenIds = [
  "creator-resume-owner",
  "creator-failure-owner",
  "creator-concurrency-owner",
  "creator-lease-owner",
];
const allOpenIds = [...legacyOpenIds, ...creatorOnlyOpenIds];

type LegacySnapshot = {
  profiles: unknown[];
  content: unknown[];
  products: unknown[];
  productMedia: unknown[];
  visuals: unknown[];
  slides: unknown[];
  activity: unknown[];
  accounts: unknown[];
  attempts: unknown[];
};

type MigrationEntry = { idx: number; tag: string; [key: string]: unknown };

const completeDraft = {
  niche: "handmade ceramics",
  intendedAudience: "people who want to care for everyday handmade mugs",
  creatorGoal: "share useful, approachable ceramics knowledge",
  showUpModes: ["hands_on", "voiceover_faceless"] as const,
  preferredFormats: ["short_video_kit", "carousel_kit"] as const,
  creationDays: [2, 4] as const,
  weeklyContentGoal: 2,
  weeklyPublishingGoal: 0,
};

function generatedIdeas(count: number) {
  return JSON.stringify({
    ideas: Array.from({ length: count }, (_, index) => ({
      title: `Ceramics idea ${index + 1}`,
      objective: "Share a practical care habit",
      format: index % 2 === 0 ? "short_video_kit" : "carousel_kit",
      brief: "Offer a concise planning angle for a future content kit.",
    })),
  });
}

describeIfOptedIn("Creator integration (isolated empty MySQL)", () => {
  let connection: Awaited<ReturnType<typeof createConnection>> | undefined;
  let database: ReturnType<typeof drizzle<typeof schema>> | undefined;
  let servicePool: { promise: () => { end: () => Promise<void> } } | undefined;
  let tempMigrationDir: string | undefined;
  let userByOpenId = new Map<string, User>();
  let legacySnapshot: LegacySnapshot;

  const user = (openId: string) => {
    const row = userByOpenId.get(openId);
    if (!row) throw new Error(`Missing seeded user: ${openId}`);
    return row;
  };

  const caller = (account: User | null) =>
    appRouter.createCaller({
      user: account,
      req: { protocol: "http", headers: {} } as TrpcContext["req"],
      res: {} as TrpcContext["res"],
    });

  async function snapshotLegacyRows(): Promise<LegacySnapshot> {
    if (!database)
      throw new Error("Creator migration database is not initialized.");
    const [
      profiles,
      content,
      productRows,
      mediaRows,
      visuals,
      slides,
      activity,
      accounts,
      attempts,
    ] = await Promise.all([
      database
        .select()
        .from(businessProfiles)
        .orderBy(asc(businessProfiles.id)),
      database.select().from(contentItems).orderBy(asc(contentItems.id)),
      database.select().from(products).orderBy(asc(products.id)),
      database.select().from(productMedia).orderBy(asc(productMedia.id)),
      database
        .select()
        .from(visualDeliverables)
        .orderBy(asc(visualDeliverables.id)),
      database.select().from(visualSlides).orderBy(asc(visualSlides.id)),
      database
        .select()
        .from(contentActivityEvents)
        .orderBy(asc(contentActivityEvents.id)),
      database.select().from(socialAccounts).orderBy(asc(socialAccounts.id)),
      database
        .select()
        .from(socialPublishAttempts)
        .orderBy(asc(socialPublishAttempts.id)),
    ]);
    return {
      profiles,
      content,
      products: productRows,
      productMedia: mediaRows,
      visuals,
      slides,
      activity,
      accounts,
      attempts,
    };
  }

  async function writeMigrationJournal(entries: MigrationEntry[]) {
    if (!tempMigrationDir)
      throw new Error("Creator migration directory is not initialized.");
    await mkdir(path.join(tempMigrationDir, "meta"), { recursive: true });
    await writeFile(
      path.join(tempMigrationDir, "meta", "_journal.json"),
      JSON.stringify(
        {
          version: "7",
          dialect: "mysql",
          entries,
        },
        null,
        2
      )
    );
  }

  async function useMigrations(entries: MigrationEntry[]) {
    if (!database || !tempMigrationDir)
      throw new Error("Creator migration setup is not initialized.");
    const sourceMigrations = path.join(sourceRoot, "drizzle");
    for (const entry of entries) {
      await copyFile(
        path.join(sourceMigrations, `${entry.tag}.sql`),
        path.join(tempMigrationDir, `${entry.tag}.sql`)
      );
    }
    await writeMigrationJournal(entries);
    await migrate(database, { migrationsFolder: tempMigrationDir });
  }

  async function seedLegacyRows() {
    if (!database)
      throw new Error("Creator migration database is not initialized.");
    await database.insert(users).values(
      allOpenIds.map((openId, index) => ({
        openId,
        name: `Creator migration owner ${index + 1}`,
        email: `${openId}@example.test`,
        role:
          openId === legacyOpenIds[1] ? ("admin" as const) : ("user" as const),
        createdAt: fixedTime,
        updatedAt: fixedTime,
        lastSignedIn: fixedTime,
      }))
    );
    const seededUsers = await database.select().from(users);
    userByOpenId = new Map(seededUsers.map(row => [row.openId, row]));

    const owners = legacyOpenIds.map(openId => user(openId));
    await database.insert(businessProfiles).values(
      owners.map((owner, index) => ({
        userId: owner.id,
        businessName: `Legacy creator test studio ${index + 1}`,
        businessType: "Handmade ceramics studio",
        businessCategory: "other" as const,
        targetAudience: `Customers of legacy owner ${index + 1}`,
        customerMarket: "Nigeria",
        contentPillars: JSON.stringify(["Education", "Care"]),
        postingGoal: "Share practical ideas with customers",
        weeklyPostGoal: 3,
        brandVoice: "Warm and direct",
        brandLogoKey: `creator-test/${index + 1}/logo.png`,
        brandLogoUrl: `https://example.test/creator-test/${index + 1}/logo.png`,
        defaultCta: "Ask us for more details.",
        businessContext: JSON.stringify({
          legacyFact: `do-not-overwrite-${index + 1}`,
        }),
        businessContextStatus: "completed" as const,
        productInviteStatus: "dismissed" as const,
        isOnboarded: true,
        createdAt: fixedTime,
        updatedAt: fixedTime,
      }))
    );
    const profiles = await database
      .select()
      .from(businessProfiles)
      .orderBy(asc(businessProfiles.id));
    const firstProfile = profiles.find(row => row.userId === owners[0]!.id)!;

    const productResult = await database.insert(products).values({
      userId: owners[0]!.id,
      name: "Legacy clay mug",
      price: "25.00",
      currency: "NGN",
      details:
        "A saved Business product record that Creator setup must not alter.",
      productCategory: "ceramics",
      bestFor: "Everyday tea",
      choiceReasons: "Handmade and durable",
      buyerNote: "Contact us for care guidance.",
      categoryDetails: "Wheel-thrown stoneware",
      imageKey: "creator-test/legacy/mug.jpg",
      imageUrl: "https://example.test/creator-test/legacy/mug.jpg",
      archiveStatus: "active",
      createdAt: fixedTime,
      updatedAt: fixedTime,
    });
    const productId = Number(productResult[0].insertId);
    const contentResult = await database.insert(contentItems).values({
      userId: owners[0]!.id,
      profileId: firstProfile.id,
      productId,
      entryType: "calendar",
      plannedFor: "2025-04-14",
      title: "Legacy Business post",
      objective: "Build trust",
      format: "carousel",
      brief:
        "A saved Business calendar item with its legacy profile reference.",
      caption: "Preserved caption.",
      hashtags: JSON.stringify(["#legacy"]),
      carouselSlides: JSON.stringify([
        { heading: "Saved", body: "Historical Business copy." },
      ]),
      requiresProduct: true,
      preparationNote: "Use the legacy saved product image.",
      status: "completed",
      lifecycleStatus: "posted",
      postedAt: fixedTime,
      feedbackOutcome: "orders",
      feedbackNote: "Historical Business result.",
      generationSource: "starter",
      completedAt: fixedTime,
      createdAt: fixedTime,
      updatedAt: fixedTime,
    });
    const contentId = Number(contentResult[0].insertId);

    await database.insert(productMedia).values({
      productId,
      role: "primary",
      sortOrder: 0,
      storageKey: "creator-test/legacy/mug.jpg",
      url: "https://example.test/creator-test/legacy/mug.jpg",
      mimeType: "image/jpeg",
      createdAt: fixedTime,
      updatedAt: fixedTime,
    });
    const visualResult = await database.insert(visualDeliverables).values({
      userId: owners[0]!.id,
      contentItemId: contentId,
      productId,
      type: "carousel",
      title: "Legacy saved carousel",
      aspectRatio: "4:5",
      generationMode: "standard",
      status: "ready",
      createdAt: fixedTime,
      updatedAt: fixedTime,
    });
    const visualId = Number(visualResult[0].insertId);
    const slideResult = await database.insert(visualSlides).values({
      deliverableId: visualId,
      slideNumber: 1,
      heading: "Saved legacy slide",
      body: "Historical visual content.",
      eyebrow: "Business archive",
      footer: "No change expected",
      cardType: "guide",
      sourceMode: "template",
      assetKey: "creator-test/legacy/slide.png",
      assetUrl: "https://example.test/creator-test/legacy/slide.png",
      createdAt: fixedTime,
      updatedAt: fixedTime,
    });
    const slideId = Number(slideResult[0].insertId);
    await database.insert(contentActivityEvents).values({
      userId: owners[0]!.id,
      contentItemId: contentId,
      deliverableId: visualId,
      eventType: "generated",
      metadata: JSON.stringify({ source: "creator-integration-legacy" }),
      createdAt: fixedTime,
    });
    const accountResult = await database.insert(socialAccounts).values({
      userId: owners[0]!.id,
      platform: "instagram",
      externalAccountId: "creator-test-legacy-instagram",
      accountName: "Legacy Business Instagram",
      username: "legacy_creator_test",
      encryptedAccessToken: "isolated-test-token",
      connectionStatus: "connected",
      connectedAt: fixedTime,
      createdAt: fixedTime,
      updatedAt: fixedTime,
    });
    await database.insert(socialPublishAttempts).values({
      userId: owners[0]!.id,
      socialAccountId: Number(accountResult[0].insertId),
      contentItemId: contentId,
      deliverableId: visualId,
      visualSlideId: slideId,
      platform: "instagram",
      status: "published",
      captionSnapshot: "Preserved legacy caption snapshot.",
      assetKey: "creator-test/legacy/posted.png",
      assetUrl: "https://example.test/creator-test/legacy/posted.png",
      isAiGenerated: false,
      idempotencyKey: "creator-test-legacy-publish-attempt",
      providerPostId: "legacy-provider-post-id",
      providerPermalink: "https://example.test/legacy-post",
      requestedAt: fixedTime,
      publishedAt: fixedTime,
      createdAt: fixedTime,
      updatedAt: fixedTime,
    });
  }

  async function ensureCreatorWorkspace(account: User) {
    return caller(account).workspaces.chooseSetup({ choice: "creator" });
  }

  beforeAll(async () => {
    const dsn = process.env.DATABASE_URL;
    if (!dsn)
      throw new Error(
        "DATABASE_URL disappeared after Creator opt-in validation."
      );
    connection = await createConnection(dsn);
    database = drizzle(connection, { schema, mode: "default" });

    const sourceMigrations = path.join(sourceRoot, "drizzle");
    const journal = JSON.parse(
      await readFile(
        path.join(sourceMigrations, "meta", "_journal.json"),
        "utf8"
      )
    ) as {
      version: string;
      dialect: string;
      entries: MigrationEntry[];
    };
    const throughLegacySchema = journal.entries.filter(entry => entry.idx < 18);
    const throughIdeaBank = journal.entries.filter(entry => entry.idx <= 22);
    const fullChain = journal.entries.filter(entry => entry.idx <= 24);
    if (
      throughLegacySchema.length !== 18 ||
      throughIdeaBank.length !== 23 ||
      throughIdeaBank.at(-1)?.tag !== "0022_creator_idea_bank" ||
      fullChain.length !== 25 ||
      fullChain.at(-1)?.tag !== "0024_creator_audience_signals"
    ) {
      throw new Error(
        "Expected the complete migration chain from 0000 through 0024."
      );
    }

    tempMigrationDir = await mkdtemp(
      path.join(tmpdir(), "virasquare-creators-migrations-")
    );
    await useMigrations(throughLegacySchema);
    await seedLegacyRows();
    legacySnapshot = await snapshotLegacyRows();
    expect(legacySnapshot.profiles).toHaveLength(2);
    expect(legacySnapshot.content).toHaveLength(1);
    expect(legacySnapshot.products).toHaveLength(1);
    expect(legacySnapshot.productMedia).toHaveLength(1);
    expect(legacySnapshot.visuals).toHaveLength(1);
    expect(legacySnapshot.slides).toHaveLength(1);
    expect(legacySnapshot.activity).toHaveLength(1);
    expect(legacySnapshot.accounts).toHaveLength(1);
    expect(legacySnapshot.attempts).toHaveLength(1);

    await useMigrations(throughIdeaBank);
    expect(await snapshotLegacyRows()).toEqual(legacySnapshot);
    await useMigrations(fullChain);
    expect(await snapshotLegacyRows()).toEqual(legacySnapshot);
    const businessWorkspaces = await database
      .select()
      .from(workspaces)
      .where(eq(workspaces.kind, "business"));
    const links = await database
      .select()
      .from(businessWorkspaceProfiles)
      .orderBy(asc(businessWorkspaceProfiles.workspaceId));
    expect(businessWorkspaces).toHaveLength(2);
    expect(links).toHaveLength(2);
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

  it("creates Both identities idempotently under concurrent and repeated setup calls", async () => {
    const account = user(legacyOpenIds[0]!);
    const [first, second, third] = await Promise.all([
      caller(account).workspaces.chooseSetup({ choice: "both" }),
      caller(account).workspaces.chooseSetup({ choice: "both" }),
      caller(account).workspaces.chooseSetup({ choice: "both" }),
    ]);
    expect(first).toEqual(second);
    expect(second).toEqual(third);
    expect(first.map(row => row.kind).sort()).toEqual(["business", "creator"]);
    expect(first.find(row => row.kind === "business")).toMatchObject({
      setupStatus: "completed",
      label: "Legacy creator test studio 1",
    });
    expect(first.find(row => row.kind === "creator")).toMatchObject({
      setupStatus: "in_progress",
      label: "Creator",
    });
    expect(
      await database!
        .select()
        .from(workspaces)
        .where(eq(workspaces.userId, account.id))
    ).toHaveLength(2);
    expect(
      await database!
        .select()
        .from(creatorProfiles)
        .where(
          eq(
            creatorProfiles.workspaceId,
            first.find(row => row.kind === "creator")!.id
          )
        )
    ).toHaveLength(1);
  });

  it("authenticates Creator callers, rejects forged owners and foreign/wrong-kind workspace IDs", async () => {
    const owner = user(legacyOpenIds[0]!);
    const foreignAdmin = user(legacyOpenIds[1]!);
    await ensureCreatorWorkspace(owner);
    await ensureCreatorWorkspace(foreignAdmin);
    const ownerCreator = (await caller(owner).workspaces.list()).find(
      row => row.kind === "creator"
    )!;
    const adminCreator = (await caller(foreignAdmin).workspaces.list()).find(
      row => row.kind === "creator"
    )!;

    await expect(caller(null).creator.profile()).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
    await expect(
      caller(null).creator.saveDraft({
        draft: { niche: "forged" },
        step: 1,
        expectedRevision: 0,
      })
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(caller(foreignAdmin).creator.profile()).resolves.toMatchObject(
      { niche: null, revision: 0 }
    );
    await expect(caller(foreignAdmin).creator.profile()).resolves.not.toEqual(
      await caller(owner).creator.profile()
    );
    await expect(
      caller(owner).creator.saveDraft({
        draft: { niche: "forged" },
        step: 1,
        expectedRevision: 0,
        userId: foreignAdmin.id,
      } as never)
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      caller(foreignAdmin).workspaces.context({
        workspaceId: ownerCreator.id,
        expectedKind: "creator",
      })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      caller(owner).workspaces.context({
        workspaceId: ownerCreator.id,
        expectedKind: "business",
      })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      caller(owner).workspaces.context({
        workspaceId: adminCreator.id,
        expectedKind: "creator",
      })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      caller(owner).workspaces.chooseSetup({
        choice: "creator",
        userId: foreignAdmin.id,
      } as never)
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("rejects invalid preferences and incomplete onboarding without calling the plan provider", async () => {
    const account = user(creatorOnlyOpenIds[0]!);
    await ensureCreatorWorkspace(account);
    provider.requestOpenAiStructuredText.mockReset();
    const invalidDrafts = [
      { creationDays: [0] },
      { creationDays: [2, 2] },
      { preferredFormats: ["short_video_kit", "short_video_kit"] },
      { showUpModes: ["unsupported_mode"] },
      { weeklyContentGoal: 8 },
      { weeklyPublishingGoal: -1 },
      { userId: account.id },
    ];
    for (const draft of invalidDrafts) {
      await expect(
        caller(account).creator.saveDraft({
          draft,
          step: 0,
          expectedRevision: 0,
        } as never)
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    }
    await expect(
      caller(account).creator.complete({
        draft: {},
        expectedRevision: 0,
        weekStart: "2026-12-21",
      })
    ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    await expect(
      caller(account).creator.complete({
        draft: completeDraft,
        expectedRevision: 0,
        weekStart: "2026-12-22",
      })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      caller(account).creator.planWeek({ weekStart: "2026-12-21" })
    ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    expect(await caller(account).creator.profile()).toMatchObject({
      onboardingStatus: "in_progress",
      revision: 0,
    });
    expect(provider.requestOpenAiStructuredText).not.toHaveBeenCalled();
  });

  it("persists resumable draft revisions, rejects stale writes, and allows skipped optional fields and publishing goal zero", async () => {
    provider.requestOpenAiStructuredText
      .mockReset()
      .mockResolvedValueOnce(generatedIdeas(2));
    const account = user(creatorOnlyOpenIds[0]!);
    await ensureCreatorWorkspace(account);

    const first = await caller(account).creator.saveDraft({
      draft: { niche: "handmade ceramics" },
      step: 1,
      expectedRevision: 0,
    });
    expect(first).toMatchObject({
      niche: "handmade ceramics",
      onboardingStep: 1,
      revision: 1,
    });
    await expect(
      caller(account).creator.saveDraft({
        draft: { niche: "stale replacement" },
        step: 2,
        expectedRevision: 0,
      })
    ).rejects.toMatchObject({ code: "CONFLICT" });

    const resumed = await caller(account).creator.profile();
    expect(resumed).toMatchObject({ niche: "handmade ceramics", revision: 1 });
    const second = await caller(account).creator.saveDraft({
      draft: {
        intendedAudience: "people who want to care for handmade mugs",
        creatorGoal: "share practical ceramics knowledge",
        showUpModes: ["hands_on", "voiceover_faceless"],
        preferredFormats: ["short_video_kit", "carousel_kit"],
        creationDays: [2, 4],
        weeklyContentGoal: 2,
        weeklyPublishingGoal: 0,
      },
      step: 3,
      expectedRevision: first.revision,
    });
    expect(second).toMatchObject({
      onboardingStep: 3,
      revision: 2,
      weeklyPublishingGoal: 0,
    });
    expect(second.platformPreferences).toEqual([]);
    expect(second.languagePreference).toBeNull();
    expect(second.styleNotes).toBeNull();

    const completed = await caller(account).creator.complete({
      draft: {},
      expectedRevision: second.revision,
      weekStart: "2026-12-21",
    });
    expect(completed.profile).toMatchObject({
      onboardingStatus: "completed",
      revision: 3,
      onboardingStep: 4,
      weeklyPublishingGoal: 0,
    });
    expect(completed.profile).toMatchObject({
      platformPreferences: [],
      languagePreference: null,
      styleNotes: null,
    });
    expect(completed.week).toMatchObject({
      plan: { status: "ready", weekStart: "2026-12-21", expectedItemCount: 2 },
    });
    expect(completed.week!.ideas).toHaveLength(2);
    expect(
      completed.week!.ideas.every(idea =>
        ["2026-12-22", "2026-12-24"].includes(idea.creationDate)
      )
    ).toBe(true);
    expect(
      completed.week!.ideas.every(
        idea => !("publishDate" in idea) && !("publishTime" in idea)
      )
    ).toBe(true);
    expect(provider.requestOpenAiStructuredText).toHaveBeenCalledTimes(1);
  });

  it("saves optional completion fields, completes before AI failure, retries only on request, and never replaces a ready plan", async () => {
    const account = user(creatorOnlyOpenIds[1]!);
    await ensureCreatorWorkspace(account);
    const initial = await caller(account).creator.profile();
    provider.requestOpenAiStructuredText
      .mockReset()
      .mockRejectedValueOnce(new Error("simulated provider outage"));

    const failed = await caller(account).creator.complete({
      draft: {
        ...completeDraft,
        platformPreferences: ["YouTube", "Instagram"],
        languagePreference: "English",
        styleNotes: "Patient and practical",
      },
      expectedRevision: initial!.revision,
      weekStart: "2026-12-21",
    });
    expect(failed.profile).toMatchObject({
      onboardingStatus: "completed",
      revision: 1,
      platformPreferences: ["YouTube", "Instagram"],
      languagePreference: "English",
      styleNotes: "Patient and practical",
      weeklyPublishingGoal: 0,
      initialWeekStart: "2026-12-21",
    });
    expect(failed.week).toMatchObject({
      plan: { status: "retry_needed", errorCode: "generation_unavailable" },
      ideas: [],
    });
    expect(failed.week!.plan).not.toHaveProperty("generationToken");
    expect(failed.week!.plan.leaseExpiresAt).toBeNull();
    const providerCallsAfterFailure =
      provider.requestOpenAiStructuredText.mock.calls.length;

    const noImplicitRetry = await caller(account).creator.planWeek({
      weekStart: "2026-12-21",
    });
    expect(noImplicitRetry).toEqual(failed.week);
    expect(provider.requestOpenAiStructuredText).toHaveBeenCalledTimes(
      providerCallsAfterFailure
    );

    provider.requestOpenAiStructuredText.mockResolvedValueOnce(
      generatedIdeas(2)
    );
    const retried = await caller(account).creator.planWeek({
      weekStart: "2026-12-21",
      retry: true,
    });
    expect(retried).toMatchObject({
      plan: { status: "ready", expectedItemCount: 2, errorCode: null },
      ideas: expect.any(Array),
    });
    expect(retried!.ideas).toHaveLength(2);
    expect(retried!.plan).not.toHaveProperty("generationToken");
    expect(retried!.plan.leaseExpiresAt).toBeNull();
    const originalIdeas = retried!.ideas;
    const subsequentRead = await caller(account).creator.week({
      weekStart: "2026-12-21",
    });
    expect(subsequentRead).toEqual(retried);

    provider.requestOpenAiStructuredText.mockReset();
    const readyRevisit = await caller(account).creator.planWeek({
      weekStart: "2026-12-21",
      retry: true,
    });
    expect(readyRevisit).toEqual(retried);
    const duplicateComplete = await caller(account).creator.complete({
      draft: {
        ...completeDraft,
        niche: "a changed profile must not replace the saved version",
      },
      expectedRevision: 0,
      weekStart: "2026-12-28",
    });
    expect(duplicateComplete.profile).toEqual(failed.profile);
    expect(duplicateComplete.week).toEqual(retried);
    expect(duplicateComplete.week!.ideas).toEqual(originalIdeas);
    expect(
      await caller(account).creator.week({ weekStart: "2026-12-28" })
    ).toBeNull();
    expect(provider.requestOpenAiStructuredText).not.toHaveBeenCalled();
    expect(await snapshotLegacyRows()).toEqual(legacySnapshot);
  });

  it("serializes concurrent plan calls and returns an active lease without exposing its token", async () => {
    const account = user(creatorOnlyOpenIds[2]!);
    await ensureCreatorWorkspace(account);
    provider.requestOpenAiStructuredText
      .mockReset()
      .mockResolvedValueOnce(generatedIdeas(2));
    await caller(account).creator.complete({
      draft: completeDraft,
      expectedRevision: 0,
      weekStart: "2026-12-21",
    });

    let releaseProvider!: (value: string) => void;
    const waitingResponse = new Promise<string>(resolve => {
      releaseProvider = resolve;
    });
    provider.requestOpenAiStructuredText
      .mockReset()
      .mockImplementationOnce(() => waitingResponse);
    const firstGeneration = caller(account).creator.planWeek({
      weekStart: "2026-12-28",
    });
    await vi.waitFor(() =>
      expect(provider.requestOpenAiStructuredText).toHaveBeenCalledTimes(1)
    );

    const concurrentCall = await caller(account).creator.planWeek({
      weekStart: "2026-12-28",
      retry: true,
    });
    expect(concurrentCall).toMatchObject({
      plan: { status: "generating", weekStart: "2026-12-28" },
      ideas: [],
    });
    expect(concurrentCall!.plan.leaseExpiresAt).toBeInstanceOf(Date);
    expect(concurrentCall!.plan).not.toHaveProperty("generationToken");
    expect(provider.requestOpenAiStructuredText).toHaveBeenCalledTimes(1);

    releaseProvider(generatedIdeas(2));
    const finished = await firstGeneration;
    expect(finished).toMatchObject({
      plan: { status: "ready", expectedItemCount: 2 },
      ideas: expect.any(Array),
    });
    expect(finished!.ideas).toHaveLength(2);
  });

  it("requires explicit retry for expired leases and fences an expired worker token", async () => {
    const account = user(creatorOnlyOpenIds[3]!);
    await ensureCreatorWorkspace(account);
    provider.requestOpenAiStructuredText
      .mockReset()
      .mockResolvedValueOnce(generatedIdeas(2));
    await caller(account).creator.complete({
      draft: completeDraft,
      expectedRevision: 0,
      weekStart: "2026-12-21",
    });

    const workspace = (await caller(account).workspaces.list()).find(
      row => row.kind === "creator"
    )!;
    await database!.insert(creatorPlanWeeks).values({
      workspaceId: workspace.id,
      weekStart: "2027-01-04",
      status: "generating",
      expectedItemCount: 2,
      generationToken: "expired-lease-token",
      leaseExpiresAt: new Date(Date.now() - 60_000),
    });
    provider.requestOpenAiStructuredText.mockReset();

    const notRetried = await caller(account).creator.planWeek({
      weekStart: "2027-01-04",
    });
    expect(notRetried).toMatchObject({
      plan: { status: "generating", weekStart: "2027-01-04" },
      ideas: [],
    });
    expect(notRetried!.plan).not.toHaveProperty("generationToken");
    expect(provider.requestOpenAiStructuredText).not.toHaveBeenCalled();

    let releaseProvider!: (value: string) => void;
    const waitingResponse = new Promise<string>(resolve => {
      releaseProvider = resolve;
    });
    provider.requestOpenAiStructuredText.mockImplementationOnce(
      () => waitingResponse
    );
    const explicitRetry = caller(account).creator.planWeek({
      weekStart: "2027-01-04",
      retry: true,
    });
    await vi.waitFor(() =>
      expect(provider.requestOpenAiStructuredText).toHaveBeenCalledTimes(1)
    );

    const [reserved] = await database!
      .select()
      .from(creatorPlanWeeks)
      .where(eq(creatorPlanWeeks.weekStart, "2027-01-04"));
    expect(reserved!.generationToken).toBeTruthy();
    expect(reserved!.generationToken).not.toBe("expired-lease-token");
    expect(reserved!.leaseExpiresAt!.getTime()).toBeGreaterThan(Date.now());
    await database!
      .update(creatorPlanWeeks)
      .set({ generationToken: "newer-fencing-token" })
      .where(eq(creatorPlanWeeks.id, reserved!.id));

    releaseProvider(generatedIdeas(2));
    const oldWorkerResult = await explicitRetry;
    expect(oldWorkerResult).toMatchObject({
      plan: { status: "generating", weekStart: "2027-01-04" },
      ideas: [],
    });
    expect(oldWorkerResult!.plan).not.toHaveProperty("generationToken");
    const [fenced] = await database!
      .select()
      .from(creatorPlanWeeks)
      .where(eq(creatorPlanWeeks.id, reserved!.id));
    expect(fenced!.generationToken).toBe("newer-fencing-token");
    expect(
      await database!
        .select()
        .from(creatorCalendarIdeas)
        .where(eq(creatorCalendarIdeas.planWeekId, reserved!.id))
    ).toHaveLength(0);
  });

  const kitOutput = (label = "original") =>
    JSON.stringify({
      hook: `A useful mug-care habit: ${label}.`,
      script: `Start with a clean mug. Show the drying step carefully, explain why it matters, and close by inviting viewers to try this practical habit. ${label}.`,
      filmingGuidance:
        "Film your hands demonstrating the habit; add a calm voiceover. Keep your face off camera and use natural light.",
      caption: `One small habit for your everyday mug. ${label}.`,
    });
  const alternative = (title: string) => ({
    title,
    objective: "Teach a care habit",
    format: "short_video_kit" as const,
    brief: "Demonstrate a practical mug-care routine without being on camera.",
  });

  it("authenticates every kit endpoint and rejects malformed, foreign, unsupported formats and forged-owner requests before provider spend", async () => {
    const owner = user(creatorOnlyOpenIds[0]!);
    const admin = user(legacyOpenIds[1]!);
    provider.requestOpenAiStructuredText.mockReset();
    const requests = [
      () => caller(null).creator.library({}),
      () => caller(null).creator.kit({ kitId: 1 }),
      () => caller(null).creator.alternatives({}),
      () => caller(null).creator.createKit({ source: "calendar", ideaId: 1 }),
      () =>
        caller(null).creator.newKitVersion({
          kitId: 1,
          requestKey: randomUUID(),
        }),
      () => caller(null).creator.retryKitVersion({ kitId: 1, versionId: 1 }),
    ];
    for (const request of requests)
      await expect(request()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    const foreignPlan = await caller(user(creatorOnlyOpenIds[2]!)).creator.week(
      { weekStart: "2026-12-21" }
    );
    await expect(
      caller(owner).creator.createKit({
        source: "calendar",
        ideaId: foreignPlan!.ideas[0]!.id,
      })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(caller(admin).creator.alternatives({})).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
    });
    for (const payload of [
      {
        source: "alternative",
        idea: { ...alternative("Bad"), format: "flyer" },
      },
      { source: "alternative", idea: { ...alternative("Bad"), title: " " } },
      { source: "alternative", idea: alternative("Bad"), userId: admin.id },
    ])
      await expect(
        caller(owner).creator.createKit(payload as never)
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      caller(owner).creator.library({ limit: 51 })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      caller(owner).creator.alternatives({ direction: "x".repeat(1001) })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(provider.requestOpenAiStructuredText).not.toHaveBeenCalled();
  });

  it("creates one source-linked complete kit, retains the Calendar, and exposes only safe Creator Library/version projections", async () => {
    const owner = user(creatorOnlyOpenIds[0]!);
    const beforePlan = await caller(owner).creator.week({
      weekStart: "2026-12-21",
    });
    const idea = beforePlan!.ideas.find(
      item => item.format === "short_video_kit"
    )!;
    provider.requestOpenAiStructuredText
      .mockReset()
      .mockResolvedValueOnce(kitOutput());
    const first = await caller(owner).creator.createKit({
      source: "calendar",
      ideaId: idea.id,
    });
    expect(first).toMatchObject({
      userId: owner.id,
      calendarIdeaId: idea.id,
      title: idea.title,
      brief: idea.brief,
      source: "calendar",
      latestVersion: { status: "ready", versionNumber: 1 },
      latestReadyVersion: { versionNumber: 1 },
    });
    expect(first.versions).toHaveLength(1);
    expect(first.versions[0]).toMatchObject(JSON.parse(kitOutput()));
    const repeat = await caller(owner).creator.createKit({
      source: "calendar",
      ideaId: idea.id,
    });
    expect(repeat).toEqual(first);
    expect(provider.requestOpenAiStructuredText).toHaveBeenCalledTimes(1);
    expect(
      await caller(owner).creator.week({ weekStart: "2026-12-21" })
    ).toEqual(beforePlan);
    const library = await caller(owner).creator.library({});
    expect(library.items).toHaveLength(1);
    expect(library.items[0]!.id).toBe(first.id);
    expect(JSON.stringify(first)).not.toMatch(
      /generationToken|profileSnapshot|requestKey|encryptedAccessToken/
    );
    expect(JSON.stringify(library)).not.toMatch(
      /generationToken|profileSnapshot|requestKey|filmingGuidance/
    );
    await expect(
      caller(user(creatorOnlyOpenIds[2]!)).creator.kit({ kitId: first.id })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      caller(user(creatorOnlyOpenIds[2]!)).creator.newKitVersion({
        kitId: first.id,
        requestKey: randomUUID(),
      })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      caller(user(creatorOnlyOpenIds[2]!)).creator.retryKitVersion({
        kitId: first.id,
        versionId: first.versions[0]!.id,
      })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(
      (await caller(user(creatorOnlyOpenIds[2]!)).creator.library({})).items
    ).toEqual([]);
    // Admin privilege is not permission to read another Creator's kits.
    provider.requestOpenAiStructuredText.mockResolvedValueOnce(
      generatedIdeas(2)
    );
    await caller(user(legacyOpenIds[1]!)).creator.complete({
      draft: completeDraft,
      expectedRevision: 0,
      weekStart: "2026-12-21",
    });
    await expect(
      caller(user(legacyOpenIds[1]!)).creator.kit({ kitId: first.id })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    const foreignWorkspace = (
      await caller(user(creatorOnlyOpenIds[2]!)).workspaces.list()
    ).find(row => row.kind === "creator")!;
    await expect(
      database!.insert(creatorKitVersions).values({
        kitId: first.id,
        workspaceId: foreignWorkspace.id,
        versionNumber: 999,
        requestKey: randomUUID(),
        profileSnapshot: "{}",
        status: "retry_needed",
      })
    ).rejects.toThrow();
    expect(
      await database!
        .select()
        .from(creatorKitVersions)
        .where(eq(creatorKitVersions.kitId, first.id))
    ).toHaveLength(1);
    expect(await snapshotLegacyRows()).toEqual(legacySnapshot);
  });

  it("keeps alternatives transient until chosen, creates only the selected kit, and paginates the separate Creator Library", async () => {
    const owner = user(creatorOnlyOpenIds[0]!);
    const beforeIdeas = await database!.select().from(creatorCalendarIdeas);
    const beforeKits = await database!.select().from(creatorKits);
    const choices = [
      {
        ...alternative("A different drying routine"),
        brief: "Demonstrate a gentle drying routine with a clean towel.",
      },
      {
        ...alternative("How I store mugs"),
        brief:
          "Show a stable shelf arrangement to keep everyday mugs accessible.",
      },
      {
        ...alternative("A care mistake to avoid"),
        brief: "Explain how to avoid rushing when handling your handmade mug.",
      },
    ];
    provider.requestOpenAiStructuredText
      .mockReset()
      .mockResolvedValueOnce(JSON.stringify({ ideas: choices }));
    const returned = await caller(owner).creator.alternatives({
      direction: "Something practical",
    });
    expect(returned).toEqual(choices);
    expect(await database!.select().from(creatorCalendarIdeas)).toEqual(
      beforeIdeas
    );
    expect(await database!.select().from(creatorKits)).toEqual(beforeKits);
    provider.requestOpenAiStructuredText.mockResolvedValueOnce(
      kitOutput("different")
    );
    const chosen = await caller(owner).creator.createKit({
      source: "alternative",
      idea: returned[1]!,
    });
    expect(chosen).toMatchObject({
      source: "alternative",
      calendarIdeaId: null,
      title: choices[1]!.title,
      latestVersion: { status: "ready" },
    });
    expect(
      await caller(owner).creator.createKit({
        source: "alternative",
        idea: returned[1]!,
      })
    ).toEqual(chosen);
    const page = await caller(owner).creator.library({ limit: 1 });
    expect(page.items[0]!.id).toBe(chosen.id);
    expect(page.nextCursor).toBe(chosen.id);
    const next = await caller(owner).creator.library({
      limit: 1,
      cursor: page.nextCursor!,
    });
    expect(next.items).toHaveLength(1);
    expect(next.items[0]!.id).not.toBe(chosen.id);
    expect(next.nextCursor).toBeNull();
    expect(await database!.select().from(creatorCalendarIdeas)).toEqual(
      beforeIdeas
    );
  });

  it("retains exact earlier versions on new version failure, retries explicitly, and deduplicates new-version request keys", async () => {
    const owner = user(creatorOnlyOpenIds[0]!);
    const library = await caller(owner).creator.library({});
    const kitId = library.items.find(kit => kit.source === "calendar")!.id;
    const original = (
      await database!
        .select()
        .from(creatorKitVersions)
        .where(eq(creatorKitVersions.kitId, kitId))
    )[0]!;
    const key = randomUUID();
    provider.requestOpenAiStructuredText
      .mockReset()
      .mockResolvedValueOnce(kitOutput("second"));
    const second = await caller(owner).creator.newKitVersion({
      kitId,
      requestKey: key,
    });
    expect(second.versions.map(version => version.versionNumber)).toEqual([
      2, 1,
    ]);
    expect(
      await caller(owner).creator.newKitVersion({ kitId, requestKey: key })
    ).toEqual(second);
    expect(provider.requestOpenAiStructuredText).toHaveBeenCalledTimes(1);
    expect(
      (
        await database!
          .select()
          .from(creatorKitVersions)
          .where(eq(creatorKitVersions.id, original.id))
      )[0]
    ).toEqual(original);
    provider.requestOpenAiStructuredText.mockRejectedValueOnce(
      new Error("private provider failure")
    );
    const failedKey = randomUUID();
    const failed = await caller(owner).creator.newKitVersion({
      kitId,
      requestKey: failedKey,
    });
    expect(failed.latestVersion).toMatchObject({
      versionNumber: 3,
      status: "retry_needed",
      errorCode: "generation_unavailable",
    });
    expect(failed.latestReadyVersion).toMatchObject({ versionNumber: 2 });
    expect(failed.versions.slice(1)).toEqual(second.versions);
    const calls = provider.requestOpenAiStructuredText.mock.calls.length;
    expect(
      await caller(owner).creator.newKitVersion({
        kitId,
        requestKey: failedKey,
      })
    ).toEqual(failed);
    await expect(
      caller(owner).creator.newKitVersion({ kitId, requestKey: randomUUID() })
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(provider.requestOpenAiStructuredText).toHaveBeenCalledTimes(calls);
    const readyRowBeforeRetry = (
      await database!
        .select()
        .from(creatorKitVersions)
        .where(eq(creatorKitVersions.id, second.versions[0]!.id))
    )[0];
    provider.requestOpenAiStructuredText.mockResolvedValueOnce(
      kitOutput("third retried")
    );
    const retried = await caller(owner).creator.retryKitVersion({
      kitId,
      versionId: failed.latestVersion!.id,
    });
    expect(retried.latestReadyVersion).toMatchObject({ versionNumber: 3 });
    expect(retried.versions).toHaveLength(3);
    expect(
      (
        await database!
          .select()
          .from(creatorKitVersions)
          .where(eq(creatorKitVersions.id, second.versions[0]!.id))
      )[0]
    ).toEqual(readyRowBeforeRetry);
    expect(
      (
        await database!
          .select()
          .from(creatorKitVersions)
          .where(eq(creatorKitVersions.id, original.id))
      )[0]
    ).toEqual(original);
    const otherKitId = library.items.find(kit => kit.id !== kitId)!.id;
    await expect(
      caller(owner).creator.newKitVersion({
        kitId: otherKitId,
        requestKey: key,
      })
    ).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(
      caller(owner).creator.retryKitVersion({
        kitId: otherKitId,
        versionId: original.id,
      })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(await snapshotLegacyRows()).toEqual(legacySnapshot);
  });

  it("serializes concurrent initial kit and new-version calls without duplicate rows or extra provider calls", async () => {
    const owner = user(creatorOnlyOpenIds[0]!);
    let release!: (value: string) => void;
    provider.requestOpenAiStructuredText.mockReset().mockImplementationOnce(
      () =>
        new Promise<string>(resolve => {
          release = resolve;
        })
    );
    const source = {
      source: "alternative" as const,
      idea: alternative("Concurrent kit"),
    };
    const first = caller(owner).creator.createKit(source);
    await vi.waitFor(() =>
      expect(provider.requestOpenAiStructuredText).toHaveBeenCalledTimes(1)
    );
    const pending = await caller(owner).creator.createKit(source);
    expect(pending.latestVersion).toMatchObject({
      status: "generating",
      versionNumber: 1,
    });
    expect(pending.versions).toHaveLength(1);
    expect(provider.requestOpenAiStructuredText).toHaveBeenCalledTimes(1);
    release(kitOutput("concurrent"));
    expect((await first).latestVersion!.status).toBe("ready");
    provider.requestOpenAiStructuredText.mockReset().mockImplementationOnce(
      () =>
        new Promise<string>(resolve => {
          release = resolve;
        })
    );
    const key = randomUUID();
    const versionRequest = caller(owner).creator.newKitVersion({
      kitId: pending.id,
      requestKey: key,
    });
    await vi.waitFor(() =>
      expect(provider.requestOpenAiStructuredText).toHaveBeenCalledTimes(1)
    );
    const duplicate = await caller(owner).creator.newKitVersion({
      kitId: pending.id,
      requestKey: key,
    });
    expect(duplicate.latestVersion).toMatchObject({
      status: "generating",
      versionNumber: 2,
    });
    expect(duplicate.latestReadyVersion!.versionNumber).toBe(1);
    await expect(
      caller(owner).creator.newKitVersion({
        kitId: pending.id,
        requestKey: randomUUID(),
      })
    ).rejects.toMatchObject({ code: "CONFLICT" });
    release(kitOutput("next concurrent"));
    expect((await versionRequest).versions).toHaveLength(2);
    expect(provider.requestOpenAiStructuredText).toHaveBeenCalledTimes(1);
  });

  it("requires explicit retry after expiry and fences late old workers from overwriting a newer ready version", async () => {
    const owner = user(creatorOnlyOpenIds[0]!);
    let releaseOld!: (value: string) => void;
    provider.requestOpenAiStructuredText.mockReset().mockImplementationOnce(
      () =>
        new Promise<string>(resolve => {
          releaseOld = resolve;
        })
    );
    const source = {
      source: "alternative" as const,
      idea: alternative("Expired kit generation"),
    };
    const oldRequest = caller(owner).creator.createKit(source);
    await vi.waitFor(() =>
      expect(provider.requestOpenAiStructuredText).toHaveBeenCalledTimes(1)
    );
    const pending = await caller(owner).creator.createKit(source);
    await database!
      .update(creatorKitVersions)
      .set({ leaseExpiresAt: new Date(Date.now() - 60_000) })
      .where(eq(creatorKitVersions.id, pending.latestVersion!.id));
    await caller(owner).creator.createKit(source);
    expect(provider.requestOpenAiStructuredText).toHaveBeenCalledTimes(1);
    provider.requestOpenAiStructuredText.mockResolvedValueOnce(
      kitOutput("new worker")
    );
    const retry = await caller(owner).creator.retryKitVersion({
      kitId: pending.id,
      versionId: pending.latestVersion!.id,
    });
    expect(retry.latestVersion!.status).toBe("ready");
    const stored = (
      await database!
        .select()
        .from(creatorKitVersions)
        .where(eq(creatorKitVersions.id, pending.latestVersion!.id))
    )[0];
    releaseOld(kitOutput("obsolete worker"));
    expect(await oldRequest).toEqual(retry);
    expect(
      (
        await database!
          .select()
          .from(creatorKitVersions)
          .where(eq(creatorKitVersions.id, pending.latestVersion!.id))
      )[0]
    ).toEqual(stored);
    expect(
      await caller(owner).creator.retryKitVersion({
        kitId: pending.id,
        versionId: pending.latestVersion!.id,
      })
    ).toEqual(retry);
    expect(provider.requestOpenAiStructuredText).toHaveBeenCalledTimes(2);
  });

  it("keeps an initial failed kit in Library and does not automatically retry provider or alternative failures", async () => {
    const owner = user(creatorOnlyOpenIds[0]!);
    const source = {
      source: "alternative" as const,
      idea: alternative("Initial failure"),
    };
    provider.requestOpenAiStructuredText
      .mockReset()
      .mockRejectedValueOnce(new Error("private credentials error"));
    const failed = await caller(owner).creator.createKit(source);
    expect(failed.latestReadyVersion).toBeNull();
    expect(failed.latestVersion!.status).toBe("retry_needed");
    expect(await caller(owner).creator.createKit(source)).toEqual(failed);
    expect(
      (await caller(owner).creator.library({})).items.find(
        item => item.id === failed.id
      )!.latestVersion!.status
    ).toBe("retry_needed");
    expect(provider.requestOpenAiStructuredText).toHaveBeenCalledTimes(1);
    const before = await database!.select().from(creatorKits);
    provider.requestOpenAiStructuredText.mockRejectedValueOnce(
      new Error("private provider error")
    );
    await expect(caller(owner).creator.alternatives({})).rejects.toThrow(
      "Your Calendar has not changed"
    );
    expect(await database!.select().from(creatorKits)).toEqual(before);
    provider.requestOpenAiStructuredText.mockResolvedValueOnce(
      kitOutput("initial retry")
    );
    expect(
      (
        await caller(owner).creator.retryKitVersion({
          kitId: failed.id,
          versionId: failed.latestVersion!.id,
        })
      ).latestReadyVersion!.versionNumber
    ).toBe(1);
    expect(await snapshotLegacyRows()).toEqual(legacySnapshot);
  });

  const carouselOutput = (label = "original") =>
    JSON.stringify({
      designSystem: "editorial_explainer",
      caption: `A calm, practical mug-care routine. ${label}.`,
      slides: [
        {
          role: "cover",
          layout: "cover",
          eyebrow: "MUG CARE",
          headline: `A gentler routine for handmade mugs ${label}`,
          body: "Small habits can make everyday care feel easy.",
          items: [],
        },
        {
          role: "teach",
          layout: "statement",
          eyebrow: "DRYING",
          headline: `A little air helps a mug dry ${label}`,
          body: "Let the mug dry fully before putting it away.",
          items: [],
        },
        {
          role: "practice",
          layout: "checklist",
          eyebrow: "TRY THIS",
          headline: `Use this quick drying checklist ${label}`,
          body: "A simple pause can help keep the routine tidy.",
          items: ["Set it on a clean towel.", "Give it room to air-dry."],
        },
        {
          role: "teach",
          layout: "split",
          eyebrow: "STORAGE",
          headline: `Give every mug a steady shelf ${label}`,
          body: "Choose a stable place where the handle is easy to reach.",
          items: ["Leave a little space.", "Keep the shelf easy to reach."],
        },
        {
          role: "close",
          layout: "close",
          eyebrow: "ONE SMALL HABIT",
          headline: `Keep your favorite mug ready ${label}`,
          body: "Try one gentle step the next time you wash a mug.",
          items: [],
        },
      ],
    });

  const carouselAlternative = (title: string, brief: string) => ({
    title,
    objective: "Teach a practical mug-care habit",
    format: "carousel_kit" as const,
    brief,
  });

  it("creates a planned carousel with ordered saved slides and enforces owner-scoped kit access", async () => {
    const owner = user(creatorOnlyOpenIds[0]!);
    const foreign = user(creatorOnlyOpenIds[2]!);
    const admin = user(legacyOpenIds[1]!);
    const beforePlan = await caller(owner).creator.week({
      weekStart: "2026-12-21",
    });
    const idea = beforePlan!.ideas.find(
      item => item.format === "carousel_kit"
    )!;
    const calendarBefore = await database!.select().from(creatorCalendarIdeas);
    provider.requestOpenAiStructuredText
      .mockReset()
      .mockResolvedValueOnce(carouselOutput("planned"));

    const created = await caller(owner).creator.createKit({
      source: "calendar",
      ideaId: idea.id,
    });
    expect(created).toMatchObject({
      userId: owner.id,
      workspaceId: expect.any(Number),
      calendarIdeaId: idea.id,
      source: "calendar",
      format: "carousel_kit",
      title: idea.title,
      latestVersion: { status: "ready", versionNumber: 1, errorCode: null },
      latestReadyVersion: { versionNumber: 1 },
    });
    expect(created.versions).toHaveLength(1);
    const version = created.versions[0]!;
    expect(version).toMatchObject({
      versionNumber: 1,
      status: "ready",
      hook: null,
      script: null,
      filmingGuidance: null,
      designSystem: "editorial_explainer",
      rendererVersion: "v1",
      caption: "A calm, practical mug-care routine. planned.",
    });
    expect(version.slides.map(slide => slide.slideNumber)).toEqual([
      1, 2, 3, 4, 5,
    ]);
    expect(version.slides.map(slide => [slide.role, slide.layout])).toEqual([
      ["cover", "cover"],
      ["teach", "statement"],
      ["practice", "checklist"],
      ["teach", "split"],
      ["close", "close"],
    ]);
    expect(version.slides.map(slide => slide.headline)).toEqual([
      "A gentler routine for handmade mugs planned",
      "A little air helps a mug dry planned",
      "Use this quick drying checklist planned",
      "Give every mug a steady shelf planned",
      "Keep your favorite mug ready planned",
    ]);
    expect(version.slides.every(slide => slide.versionId === version.id)).toBe(
      true
    );
    expect(version.slides.every(slide => slide.kitId === created.id)).toBe(
      true
    );
    expect(
      version.slides.every(slide => slide.workspaceId === created.workspaceId)
    ).toBe(true);
    expect(provider.requestOpenAiStructuredText).toHaveBeenCalledTimes(1);
    const generationRequest = provider.requestOpenAiStructuredText.mock
      .calls[0]![0] as {
      schemaName: string;
      schema: { properties: Record<string, { enum?: string[] }> };
    };
    expect(generationRequest.schemaName).toBe("creator_carousel_kit");
    expect(generationRequest.schema.properties.designSystem.enum).toEqual([
      "editorial_explainer",
      "action_path",
      "checklist",
      "comparison",
      "myth_fact",
      "story_arc",
    ]);

    for (const [index, slide] of version.slides.entries()) {
      const rendered = renderCreatorCarouselSlide(
        {
          role: slide.role,
          layout: slide.layout,
          eyebrow: slide.eyebrow,
          headline: slide.headline,
          body: slide.body,
          items: slide.items,
        },
        version.designSystem!,
        index,
        version.slides.length,
        version.rendererVersion ?? "v1"
      );
      expect(rendered.svg).toContain('viewBox="0 0 1080 1350"');
      for (const box of rendered.bounds) {
        expect(box.x).toBeGreaterThanOrEqual(
          CREATOR_CAROUSEL_SAFE_AREA.x - 0.01
        );
        expect(box.y).toBeGreaterThanOrEqual(
          CREATOR_CAROUSEL_SAFE_AREA.y - 0.01
        );
        expect(box.x + box.width).toBeLessThanOrEqual(
          CREATOR_CAROUSEL_SAFE_AREA.x + CREATOR_CAROUSEL_SAFE_AREA.width + 0.01
        );
        expect(box.y + box.height).toBeLessThanOrEqual(
          CREATOR_CAROUSEL_SAFE_AREA.y +
            CREATOR_CAROUSEL_SAFE_AREA.height +
            0.01
        );
      }
    }

    const kitRowsAfterCreate = await database!
      .select()
      .from(creatorKits)
      .where(eq(creatorKits.workspaceId, created.workspaceId));
    const versionRowsAfterCreate = await database!
      .select()
      .from(creatorKitVersions)
      .where(eq(creatorKitVersions.kitId, created.id));
    const slideRowsAfterCreate = await database!
      .select()
      .from(creatorKitSlides)
      .where(eq(creatorKitSlides.versionId, version.id));
    const repeat = await caller(owner).creator.createKit({
      source: "calendar",
      ideaId: idea.id,
    });
    expect(repeat).toEqual(created);
    expect(provider.requestOpenAiStructuredText).toHaveBeenCalledTimes(1);
    expect(
      await database!
        .select()
        .from(creatorKits)
        .where(eq(creatorKits.workspaceId, created.workspaceId))
    ).toEqual(kitRowsAfterCreate);
    expect(
      await database!
        .select()
        .from(creatorKitVersions)
        .where(eq(creatorKitVersions.kitId, created.id))
    ).toEqual(versionRowsAfterCreate);
    expect(
      await database!
        .select()
        .from(creatorKitSlides)
        .where(eq(creatorKitSlides.versionId, version.id))
    ).toEqual(slideRowsAfterCreate);
    expect(
      await caller(owner).creator.week({ weekStart: "2026-12-21" })
    ).toEqual(beforePlan);
    expect(await database!.select().from(creatorCalendarIdeas)).toEqual(
      calendarBefore
    );
    expect(
      (await caller(owner).creator.library({})).items.some(
        kit => kit.id === created.id && kit.format === "carousel_kit"
      )
    ).toBe(true);

    for (const account of [foreign, admin]) {
      await expect(
        caller(account).creator.kit({ kitId: created.id })
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(
        caller(account).creator.newKitVersion({
          kitId: created.id,
          requestKey: randomUUID(),
        })
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(
        caller(account).creator.retryKitVersion({
          kitId: created.id,
          versionId: version.id,
        })
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      expect(
        (await caller(account).creator.library({})).items.some(
          kit => kit.id === created.id
        )
      ).toBe(false);
    }
  });

  it("keeps carousel alternatives transient, requests carousel-only alternatives, and persists only the chosen idea", async () => {
    const owner = user(creatorOnlyOpenIds[0]!);
    const beforeIdeas = await database!.select().from(creatorCalendarIdeas);
    const beforeKits = await database!.select().from(creatorKits);
    const choices = [
      carouselAlternative(
        "Dry a mug without rushing",
        "Show a calm sequence for drying a handmade mug after washing."
      ),
      carouselAlternative(
        "Make a shelf easier to use",
        "Explain a simple way to leave room for mugs on a stable shelf."
      ),
      carouselAlternative(
        "Keep a daily mug-care rhythm",
        "Share a small repeatable habit for keeping an everyday mug ready."
      ),
    ];
    provider.requestOpenAiStructuredText
      .mockReset()
      .mockResolvedValueOnce(JSON.stringify({ ideas: choices }));
    const returned = await caller(owner).creator.alternatives({
      direction: "Practical care tips",
      format: "carousel_kit",
    });
    expect(returned).toEqual(choices);
    expect(provider.requestOpenAiStructuredText).toHaveBeenCalledTimes(1);
    const alternativesRequest = provider.requestOpenAiStructuredText.mock
      .calls[0]![0] as {
      schema: {
        properties: {
          ideas: { items: { properties: { format: { enum: string[] } } } };
        };
      };
    };
    expect(
      alternativesRequest.schema.properties.ideas.items.properties.format.enum
    ).toEqual(["carousel_kit"]);
    expect(await database!.select().from(creatorCalendarIdeas)).toEqual(
      beforeIdeas
    );
    expect(await database!.select().from(creatorKits)).toEqual(beforeKits);

    provider.requestOpenAiStructuredText.mockResolvedValueOnce(
      carouselOutput("chosen")
    );
    const chosen = await caller(owner).creator.createKit({
      source: "alternative",
      idea: returned[1]!,
    });
    expect(chosen).toMatchObject({
      source: "alternative",
      calendarIdeaId: null,
      format: "carousel_kit",
      title: choices[1]!.title,
      latestVersion: { status: "ready", versionNumber: 1 },
    });
    expect(await database!.select().from(creatorKits)).toHaveLength(
      beforeKits.length + 1
    );
    expect(
      (
        await database!
          .select()
          .from(creatorKits)
          .where(eq(creatorKits.workspaceId, chosen.workspaceId))
      )
        .filter(
          kit => kit.source === "alternative" && kit.format === "carousel_kit"
        )
        .map(kit => kit.title)
    ).toEqual([choices[1]!.title]);
    expect(await database!.select().from(creatorCalendarIdeas)).toEqual(
      beforeIdeas
    );
    expect(
      (await caller(owner).creator.library({})).items.filter(
        kit => kit.id === chosen.id
      )
    ).toHaveLength(1);
    expect(provider.requestOpenAiStructuredText).toHaveBeenCalledTimes(2);
  });

  it("preserves carousel slide history through failed versions, retries the saved snapshot, rejects invalid bounds, and enforces slide tuple keys", async () => {
    const owner = user(creatorOnlyOpenIds[0]!);
    const foreign = user(creatorOnlyOpenIds[2]!);
    const calendarCarousel = (
      await database!
        .select()
        .from(creatorKits)
        .where(eq(creatorKits.format, "carousel_kit"))
    ).find(kit => kit.userId === owner.id && kit.source === "calendar")!;
    const initialVersion = (
      await database!
        .select()
        .from(creatorKitVersions)
        .where(eq(creatorKitVersions.kitId, calendarCarousel.id))
    )[0]!;
    const originalSlideRows = await database!
      .select()
      .from(creatorKitSlides)
      .where(eq(creatorKitSlides.versionId, initialVersion.id))
      .orderBy(asc(creatorKitSlides.slideNumber));
    expect(originalSlideRows).toHaveLength(5);

    const failedKey = randomUUID();
    provider.requestOpenAiStructuredText
      .mockReset()
      .mockRejectedValueOnce(new Error("private carousel provider error"));
    const failed = await caller(owner).creator.newKitVersion({
      kitId: calendarCarousel.id,
      requestKey: failedKey,
    });
    expect(failed.latestVersion).toMatchObject({
      versionNumber: 2,
      status: "retry_needed",
      errorCode: "generation_unavailable",
    });
    expect(failed.latestReadyVersion).toMatchObject({ versionNumber: 1 });
    expect(failed.versions[0]!.slides).toEqual([]);
    expect(failed.versions[1]!.slides).toEqual(originalSlideRows);
    expect(
      await database!
        .select()
        .from(creatorKitSlides)
        .where(eq(creatorKitSlides.versionId, failed.latestVersion!.id))
    ).toEqual([]);
    expect(
      (
        await database!
          .select()
          .from(creatorKitVersions)
          .where(eq(creatorKitVersions.id, initialVersion.id))
      )[0]
    ).toEqual(initialVersion);
    const providerCallsAfterFailure =
      provider.requestOpenAiStructuredText.mock.calls.length;
    expect(
      await caller(owner).creator.newKitVersion({
        kitId: calendarCarousel.id,
        requestKey: failedKey,
      })
    ).toEqual(failed);
    await expect(
      caller(owner).creator.newKitVersion({
        kitId: calendarCarousel.id,
        requestKey: randomUUID(),
      })
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(provider.requestOpenAiStructuredText).toHaveBeenCalledTimes(
      providerCallsAfterFailure
    );

    const ownerWorkspace = (await caller(owner).workspaces.list()).find(
      row => row.kind === "creator"
    )!;
    const [savedProfile] = await database!
      .select()
      .from(creatorProfiles)
      .where(eq(creatorProfiles.workspaceId, ownerWorkspace.id));
    await database!
      .update(creatorProfiles)
      .set({ niche: "a temporary changed niche" })
      .where(eq(creatorProfiles.workspaceId, ownerWorkspace.id));
    let retried!: Awaited<
      ReturnType<ReturnType<typeof caller>["creator"]["retryKitVersion"]>
    >;
    try {
      provider.requestOpenAiStructuredText
        .mockReset()
        .mockResolvedValueOnce(carouselOutput("retried"));
      retried = await caller(owner).creator.retryKitVersion({
        kitId: calendarCarousel.id,
        versionId: failed.latestVersion!.id,
      });
      expect(provider.requestOpenAiStructuredText).toHaveBeenCalledTimes(1);
      const retryRequest = provider.requestOpenAiStructuredText.mock
        .calls[0]![0] as {
        messages: Array<{ content: string }>;
      };
      expect(retryRequest.messages[1]!.content).toContain(
        '"niche":"handmade ceramics"'
      );
    } finally {
      await database!
        .update(creatorProfiles)
        .set({ niche: savedProfile!.niche })
        .where(eq(creatorProfiles.workspaceId, ownerWorkspace.id));
    }
    expect(retried!.latestVersion).toMatchObject({
      versionNumber: 2,
      status: "ready",
    });
    expect(retried!.latestReadyVersion).toMatchObject({ versionNumber: 2 });
    expect(retried!.versions[0]!.slides).toHaveLength(5);
    expect(retried!.versions[1]!.slides).toEqual(originalSlideRows);
    expect(retried!.versions[0]!.slides[0]!.headline).toContain("retried");
    expect(
      await database!
        .select()
        .from(creatorKitSlides)
        .where(eq(creatorKitSlides.versionId, initialVersion.id))
        .orderBy(asc(creatorKitSlides.slideNumber))
    ).toEqual(originalSlideRows);

    const foreignWorkspace = (await caller(foreign).workspaces.list()).find(
      row => row.kind === "creator"
    )!;
    const otherKit = (
      await database!
        .select()
        .from(creatorKits)
        .where(eq(creatorKits.workspaceId, ownerWorkspace.id))
    ).find(kit => kit.id !== calendarCarousel.id)!;
    const readySlides = retried!.versions[0]!.slides;
    const slideToClone = readySlides[0]!;
    const invalidSlide = {
      versionId: retried!.versions[0]!.id,
      kitId: calendarCarousel.id,
      workspaceId: foreignWorkspace.id,
      slideNumber: 20,
      role: slideToClone.role,
      layout: slideToClone.layout,
      eyebrow: slideToClone.eyebrow,
      headline: slideToClone.headline,
      body: slideToClone.body,
      items: slideToClone.items,
    };
    await expect(
      database!.insert(creatorKitSlides).values(invalidSlide)
    ).rejects.toThrow();
    await expect(
      database!.insert(creatorKitSlides).values({
        ...invalidSlide,
        workspaceId: ownerWorkspace.id,
        kitId: otherKit.id,
      })
    ).rejects.toThrow();
    await expect(
      database!.insert(creatorKitSlides).values({
        ...invalidSlide,
        workspaceId: ownerWorkspace.id,
        slideNumber: slideToClone.slideNumber,
      })
    ).rejects.toThrow();

    const overflow = JSON.parse(carouselOutput("overflow")) as {
      slides: Array<{ body: string }>;
    };
    overflow.slides[3]!.body = "x\n".repeat(120);
    provider.requestOpenAiStructuredText
      .mockReset()
      .mockResolvedValueOnce(JSON.stringify(overflow));
    const overflowVersion = await caller(owner).creator.newKitVersion({
      kitId: calendarCarousel.id,
      requestKey: randomUUID(),
    });
    expect(overflowVersion.latestVersion).toMatchObject({
      versionNumber: 3,
      status: "retry_needed",
      errorCode: "generation_unavailable",
    });
    expect(overflowVersion.latestReadyVersion).toMatchObject({
      versionNumber: 2,
    });
    expect(overflowVersion.versions[0]!.slides).toEqual([]);
    expect(overflowVersion.versions[1]!.slides).toEqual(
      retried!.versions[0]!.slides
    );
    expect(
      await database!
        .select()
        .from(creatorKitSlides)
        .where(
          eq(creatorKitSlides.versionId, overflowVersion.latestVersion!.id)
        )
    ).toEqual([]);
    expect(provider.requestOpenAiStructuredText).toHaveBeenCalledTimes(1);
    expect(await snapshotLegacyRows()).toEqual(legacySnapshot);
  });

  it("checks saved carousel preferences before provider spend and restores the owner's original preference", async () => {
    const owner = user(creatorOnlyOpenIds[0]!);
    const ownerWorkspace = (await caller(owner).workspaces.list()).find(
      row => row.kind === "creator"
    )!;
    const calendarCarousel = (
      await database!
        .select()
        .from(creatorKits)
        .where(eq(creatorKits.format, "carousel_kit"))
    ).find(kit => kit.userId === owner.id && kit.source === "calendar")!;
    const [profile] = await database!
      .select()
      .from(creatorProfiles)
      .where(eq(creatorProfiles.workspaceId, ownerWorkspace.id));
    const beforeKits = await database!
      .select()
      .from(creatorKits)
      .where(eq(creatorKits.workspaceId, ownerWorkspace.id));
    const beforeVersions = await database!
      .select()
      .from(creatorKitVersions)
      .where(eq(creatorKitVersions.workspaceId, ownerWorkspace.id));
    const beforeSlides = await database!
      .select()
      .from(creatorKitSlides)
      .where(eq(creatorKitSlides.workspaceId, ownerWorkspace.id));
    await database!
      .update(creatorProfiles)
      .set({ preferredFormats: JSON.stringify(["short_video_kit"]) })
      .where(eq(creatorProfiles.workspaceId, ownerWorkspace.id));
    try {
      provider.requestOpenAiStructuredText.mockReset();
      await expect(
        caller(owner).creator.alternatives({ format: "carousel_kit" })
      ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
      await expect(
        caller(owner).creator.createKit({
          source: "calendar",
          ideaId: calendarCarousel.calendarIdeaId!,
        })
      ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
      await expect(
        caller(owner).creator.newKitVersion({
          kitId: calendarCarousel.id,
          requestKey: randomUUID(),
        })
      ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
      expect(provider.requestOpenAiStructuredText).not.toHaveBeenCalled();
      expect(
        await database!
          .select()
          .from(creatorKits)
          .where(eq(creatorKits.workspaceId, ownerWorkspace.id))
      ).toEqual(beforeKits);
      expect(
        await database!
          .select()
          .from(creatorKitVersions)
          .where(eq(creatorKitVersions.workspaceId, ownerWorkspace.id))
      ).toEqual(beforeVersions);
      expect(
        await database!
          .select()
          .from(creatorKitSlides)
          .where(eq(creatorKitSlides.workspaceId, ownerWorkspace.id))
      ).toEqual(beforeSlides);
    } finally {
      await database!
        .update(creatorProfiles)
        .set({ preferredFormats: profile!.preferredFormats })
        .where(eq(creatorProfiles.workspaceId, ownerWorkspace.id));
    }
  });

  it("fences late carousel workers after explicit retry without overwriting or duplicating saved slides", async () => {
    const owner = user(creatorOnlyOpenIds[0]!);
    const source = {
      source: "alternative" as const,
      idea: carouselAlternative(
        "A calm mug drying routine",
        "Show how to let a handmade mug dry in a calm, repeatable sequence."
      ),
    };
    let releaseOld!: (value: string) => void;
    provider.requestOpenAiStructuredText.mockReset().mockImplementationOnce(
      () =>
        new Promise<string>(resolve => {
          releaseOld = resolve;
        })
    );
    const oldRequest = caller(owner).creator.createKit(source);
    await vi.waitFor(() =>
      expect(provider.requestOpenAiStructuredText).toHaveBeenCalledTimes(1)
    );
    const pending = await caller(owner).creator.createKit(source);
    expect(pending.latestVersion).toMatchObject({
      status: "generating",
      versionNumber: 1,
    });
    await database!
      .update(creatorKitVersions)
      .set({ leaseExpiresAt: new Date(Date.now() - 60_000) })
      .where(eq(creatorKitVersions.id, pending.latestVersion!.id));
    expect(await caller(owner).creator.createKit(source)).toMatchObject({
      id: pending.id,
      latestVersion: { status: "generating", versionNumber: 1 },
    });
    expect(provider.requestOpenAiStructuredText).toHaveBeenCalledTimes(1);

    provider.requestOpenAiStructuredText
      .mockReset()
      .mockResolvedValueOnce(carouselOutput("new fenced worker"));
    const retry = await caller(owner).creator.retryKitVersion({
      kitId: pending.id,
      versionId: pending.latestVersion!.id,
    });
    expect(retry.latestVersion).toMatchObject({
      status: "ready",
      versionNumber: 1,
    });
    expect(retry.versions[0]!.slides).toHaveLength(5);
    expect(retry.versions[0]!.slides[0]!.headline).toContain(
      "new fenced worker"
    );
    const savedVersion = (
      await database!
        .select()
        .from(creatorKitVersions)
        .where(eq(creatorKitVersions.id, pending.latestVersion!.id))
    )[0]!;
    const savedSlides = await database!
      .select()
      .from(creatorKitSlides)
      .where(eq(creatorKitSlides.versionId, pending.latestVersion!.id))
      .orderBy(asc(creatorKitSlides.slideNumber));
    expect(savedSlides).toHaveLength(5);

    releaseOld(carouselOutput("obsolete worker"));
    expect(await oldRequest).toEqual(retry);
    expect(
      (
        await database!
          .select()
          .from(creatorKitVersions)
          .where(eq(creatorKitVersions.id, pending.latestVersion!.id))
      )[0]
    ).toEqual(savedVersion);
    expect(
      await database!
        .select()
        .from(creatorKitSlides)
        .where(eq(creatorKitSlides.versionId, pending.latestVersion!.id))
        .orderBy(asc(creatorKitSlides.slideNumber))
    ).toEqual(savedSlides);
    expect(
      await caller(owner).creator.retryKitVersion({
        kitId: pending.id,
        versionId: pending.latestVersion!.id,
      })
    ).toEqual(retry);
    expect(provider.requestOpenAiStructuredText).toHaveBeenCalledTimes(1);
  });

  it("preserves every seeded Business row through Creator setup, kit generation, version failures, and retry", async () => {
    const account = user(legacyOpenIds[0]!);
    const before = await snapshotLegacyRows();
    expect(before).toEqual(legacySnapshot);
    const businessContext = await caller(account).workspaces.context({
      workspaceId: (await caller(account).workspaces.list()).find(
        row => row.kind === "business"
      )!.id,
      expectedKind: "business",
    });
    expect(businessContext.profile.businessName).toBe(
      "Legacy creator test studio 1"
    );
    expect(await snapshotLegacyRows()).toEqual(legacySnapshot);
  });

  it("saves only an explicitly submitted manual idea and leaves AI, Calendar, kits, and Library untouched", async () => {
    const owner = user(creatorOnlyOpenIds[0]!);
    const beforeCalendar = await database!.select().from(creatorCalendarIdeas);
    const beforeKits = await database!.select().from(creatorKits);
    const beforeVersions = await database!.select().from(creatorKitVersions);
    provider.requestOpenAiStructuredText.mockReset();

    const saved = await caller(owner).creator.ideaBank.save({
      source: "manual",
      requestKey: randomUUID(),
      idea: {
        title: "A careful everyday mug routine",
        objective: "Teach a useful care habit",
        format: "short_video_kit",
        brief:
          "Show one calm step that makes a handmade mug easier to care for.",
      },
    });

    expect(saved).toMatchObject({
      source: "manual",
      sourceKey: expect.stringMatching(/^manual:/),
      title: "A careful everyday mug routine",
      objective: "Teach a useful care habit",
      format: "short_video_kit",
      status: "active",
      revision: 0,
      contentRevision: 0,
    });
    expect(
      await database!
        .select()
        .from(creatorIdeaBank)
        .where(eq(creatorIdeaBank.id, saved.id))
    ).toHaveLength(1);
    expect(
      await caller(owner).creator.ideaBank.list({ status: "active" })
    ).toMatchObject({
      items: [expect.objectContaining({ id: saved.id, kitId: null })],
      nextCursor: null,
    });
    expect(await database!.select().from(creatorCalendarIdeas)).toEqual(
      beforeCalendar
    );
    expect(await database!.select().from(creatorKits)).toEqual(beforeKits);
    expect(await database!.select().from(creatorKitVersions)).toEqual(
      beforeVersions
    );
    expect(provider.requestOpenAiStructuredText).not.toHaveBeenCalled();
    expect(await snapshotLegacyRows()).toEqual(legacySnapshot);
  });

  it("replays manual request keys, deduplicates concurrent alternatives, and never restores an archived duplicate", async () => {
    const owner = user(creatorOnlyOpenIds[0]!);
    const requestKey = randomUUID();
    const manualIdea = {
      title: "Manual idempotency check",
      objective: "Share a practical habit",
      format: "short_video_kit" as const,
      brief: "A repeatable mug-care tip for busy mornings.",
    };
    provider.requestOpenAiStructuredText.mockReset();

    const manual = await caller(owner).creator.ideaBank.save({
      source: "manual",
      requestKey,
      idea: manualIdea,
    });
    expect(
      await caller(owner).creator.ideaBank.save({
        source: "manual",
        requestKey,
        idea: manualIdea,
      })
    ).toMatchObject({ ...manual, alreadySaved: true });
    await expect(
      caller(owner).creator.ideaBank.save({
        source: "manual",
        requestKey,
        idea: { ...manualIdea, title: "Changed payload under old key" },
      })
    ).rejects.toMatchObject({ code: "CONFLICT" });

    const alternativeIdea = {
      title: "Alternative duplicate check",
      objective: "Explain a useful habit",
      format: "short_video_kit" as const,
      brief: "Demonstrate one easy way to dry a handmade mug.",
    };
    const saveAlternative = () =>
      caller(owner).creator.ideaBank.save({
        source: "alternative",
        requestKey: randomUUID(),
        idea: alternativeIdea,
      });
    const [alternativeA, alternativeB] = await Promise.all([
      saveAlternative(),
      saveAlternative(),
    ]);
    expect(alternativeA.id).toBe(alternativeB.id);
    expect(
      [alternativeA.alreadySaved, alternativeB.alreadySaved].sort()
    ).toEqual([false, true]);
    expect(alternativeA.source).toBe("alternative");
    const archived = await caller(owner).creator.ideaBank.setStatus({
      ideaId: alternativeA.id,
      expectedRevision: alternativeA.revision,
      status: "archived",
    });
    expect(archived.status).toBe("archived");
    expect(
      await caller(owner).creator.ideaBank.save({
        source: "alternative",
        requestKey: randomUUID(),
        idea: alternativeIdea,
      })
    ).toMatchObject({ ...archived, alreadySaved: true });
    expect(provider.requestOpenAiStructuredText).not.toHaveBeenCalled();
  });

  it("composes owner, status, format, literal Unicode search, and cursor pagination filters", async () => {
    const owner = user(creatorOnlyOpenIds[0]!);
    const otherOwner = user(creatorOnlyOpenIds[2]!);
    const token = `g5-${randomUUID().slice(0, 8)}`;
    const ideas = [
      {
        title: `${token}% café`,
        objective: "Find the underscore _ literally",
        format: "short_video_kit" as const,
        brief: `A path with backslash \\ and ${token}.`,
      },
      {
        title: `${token} second idea`,
        objective: "A carousel objective",
        format: "carousel_kit" as const,
        brief: "An ordered visual explanation.",
      },
      {
        title: `${token} third idea`,
        objective: "Keep this one active",
        format: "short_video_kit" as const,
        brief: "A distinct short-video angle.",
      },
    ];
    const saved = await Promise.all(
      ideas.map(idea =>
        caller(owner).creator.ideaBank.save({
          source: "manual",
          requestKey: randomUUID(),
          idea,
        })
      )
    );
    await caller(otherOwner).creator.ideaBank.save({
      source: "manual",
      requestKey: randomUUID(),
      idea: { ...ideas[0]!, title: `${token}% foreign owner` },
    });

    for (const [query, expectedId] of [
      [`${token}%`, saved[0]!.id],
      [`${token}% café`, saved[0]!.id],
      ["underscore _ literally", saved[0]!.id],
      [`backslash \\ and ${token}`, saved[0]!.id],
    ] as const) {
      const result = await caller(owner).creator.ideaBank.list({
        status: "active",
        search: query,
      });
      expect(result.items.map(item => item.id)).toContain(expectedId);
      expect(result.items.some(item => item.id === saved[1]!.id)).toBe(false);
      expect(
        result.items.some(item => item.title.includes("foreign owner"))
      ).toBe(false);
    }
    expect(
      (
        await caller(owner).creator.ideaBank.list({
          status: "active",
          search: token,
          format: "carousel_kit",
        })
      ).items.map(item => item.id)
    ).toEqual([saved[1]!.id]);

    const page = await caller(owner).creator.ideaBank.list({
      status: "active",
      search: token,
      limit: 2,
    });
    expect(page.items.map(item => item.id)).toEqual(
      saved
        .map(item => item.id)
        .sort((a, b) => b - a)
        .slice(0, 2)
    );
    expect(page.items.every(item => item.kitId === null)).toBe(true);
    expect(page.nextCursor).toBe(page.items[1]!.id);
    const nextPage = await caller(owner).creator.ideaBank.list({
      status: "active",
      search: token,
      limit: 2,
      cursor: page.nextCursor!,
    });
    expect(nextPage.items.map(item => item.id)).toEqual(
      saved
        .map(item => item.id)
        .sort((a, b) => b - a)
        .slice(2)
    );
    expect(nextPage.nextCursor).toBeNull();

    const archived = await caller(owner).creator.ideaBank.setStatus({
      ideaId: saved[2]!.id,
      expectedRevision: saved[2]!.revision,
      status: "archived",
    });
    expect(
      (
        await caller(owner).creator.ideaBank.list({
          status: "archived",
          search: token,
        })
      ).items.map(item => item.id)
    ).toEqual([archived.id]);
    expect(
      (
        await caller(owner).creator.ideaBank.list({
          status: "active",
          search: token,
        })
      ).items.some(item => item.id === archived.id)
    ).toBe(false);
  });

  it("authenticates Bank procedures, rejects forged owners, and preserves old ideas when preferences change", async () => {
    const owner = user(creatorOnlyOpenIds[0]!);
    const admin = user(legacyOpenIds[1]!);
    await ensureCreatorWorkspace(admin);
    const workspace = (await caller(owner).workspaces.list()).find(
      row => row.kind === "creator"
    )!;
    const [profile] = await database!
      .select()
      .from(creatorProfiles)
      .where(eq(creatorProfiles.workspaceId, workspace.id));
    const carousel = await caller(owner).creator.ideaBank.save({
      source: "manual",
      requestKey: randomUUID(),
      idea: {
        title: "Previously supported carousel",
        objective: "Teach through a sequence",
        format: "carousel_kit",
        brief: "Keep this saved idea readable after preferences change.",
      },
    });
    const beforeCalendar = await database!.select().from(creatorCalendarIdeas);
    const beforeKits = await database!.select().from(creatorKits);
    const beforeVersions = await database!.select().from(creatorKitVersions);
    provider.requestOpenAiStructuredText.mockReset();

    await expect(
      caller(null).creator.ideaBank.list({ status: "active" })
    ).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
    await expect(
      caller(owner).creator.ideaBank.save({
        source: "manual",
        requestKey: randomUUID(),
        idea: { ...alternative("Forged owner"), format: "flyer" },
      } as never)
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      caller(owner).creator.ideaBank.save({
        source: "manual",
        requestKey: randomUUID(),
        idea: alternative("Unsupported new format"),
        userId: admin.id,
      } as never)
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      caller(admin).creator.ideaBank.setStatus({
        ideaId: carousel.id,
        expectedRevision: carousel.revision,
        status: "archived",
      })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    await database!
      .update(creatorProfiles)
      .set({ preferredFormats: JSON.stringify(["short_video_kit"]) })
      .where(eq(creatorProfiles.workspaceId, workspace.id));
    try {
      expect(
        (await caller(owner).creator.ideaBank.list({ status: "active" })).items
      ).toContainEqual(expect.objectContaining({ id: carousel.id }));
      await expect(
        caller(owner).creator.ideaBank.save({
          source: "manual",
          requestKey: randomUUID(),
          idea: {
            title: "New unsupported carousel",
            objective: "Teach visually",
            format: "carousel_kit",
            brief: "Must not be added after preferences change.",
          },
        })
      ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
      await expect(
        caller(owner).creator.ideaBank.update({
          ideaId: carousel.id,
          expectedRevision: carousel.revision,
          idea: {
            title: carousel.title,
            objective: carousel.objective,
            format: carousel.format,
            brief: carousel.brief,
          },
        })
      ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
      const archived = await caller(owner).creator.ideaBank.setStatus({
        ideaId: carousel.id,
        expectedRevision: carousel.revision,
        status: "archived",
      });
      expect(archived.status).toBe("archived");
      expect(provider.requestOpenAiStructuredText).not.toHaveBeenCalled();
      expect(await database!.select().from(creatorCalendarIdeas)).toEqual(
        beforeCalendar
      );
      expect(await database!.select().from(creatorKits)).toEqual(beforeKits);
      expect(await database!.select().from(creatorKitVersions)).toEqual(
        beforeVersions
      );
      expect(await snapshotLegacyRows()).toEqual(legacySnapshot);
    } finally {
      await database!
        .update(creatorProfiles)
        .set({ preferredFormats: profile!.preferredFormats })
        .where(eq(creatorProfiles.workspaceId, workspace.id));
    }
  });

  it("revision-fences edits and status changes while contentRevision changes only with saved content", async () => {
    const owner = user(creatorOnlyOpenIds[0]!);
    const beforeCalendar = await database!.select().from(creatorCalendarIdeas);
    const beforeKits = await database!.select().from(creatorKits);
    const beforeVersions = await database!.select().from(creatorKitVersions);
    const saved = await caller(owner).creator.ideaBank.save({
      source: "manual",
      requestKey: randomUUID(),
      idea: {
        title: "Versioned saved idea",
        objective: "Teach a clear step",
        format: "short_video_kit",
        brief: "Show a concise action that fits a normal routine.",
      },
    });
    const updated = await caller(owner).creator.ideaBank.update({
      ideaId: saved.id,
      expectedRevision: saved.revision,
      idea: {
        title: "Versioned saved idea, improved",
        objective: saved.objective,
        format: saved.format,
        brief: saved.brief,
      },
    });
    expect(updated).toMatchObject({
      id: saved.id,
      revision: saved.revision + 1,
      contentRevision: saved.contentRevision + 1,
    });
    await expect(
      caller(owner).creator.ideaBank.update({
        ideaId: saved.id,
        expectedRevision: saved.revision,
        idea: {
          title: saved.title,
          objective: saved.objective,
          format: saved.format,
          brief: saved.brief,
        },
      })
    ).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(
      caller(owner).creator.ideaBank.setStatus({
        ideaId: saved.id,
        expectedRevision: saved.revision,
        status: "archived",
      })
    ).rejects.toMatchObject({ code: "CONFLICT" });

    const archived = await caller(owner).creator.ideaBank.setStatus({
      ideaId: updated.id,
      expectedRevision: updated.revision,
      status: "archived",
    });
    expect(archived.contentRevision).toBe(updated.contentRevision);
    const restored = await caller(owner).creator.ideaBank.setStatus({
      ideaId: archived.id,
      expectedRevision: archived.revision,
      status: "active",
    });
    expect(restored.contentRevision).toBe(updated.contentRevision);
    expect(restored.revision).toBe(archived.revision + 1);
    expect(await database!.select().from(creatorCalendarIdeas)).toEqual(
      beforeCalendar
    );
    expect(await database!.select().from(creatorKits)).toEqual(beforeKits);
    expect(await database!.select().from(creatorKitVersions)).toEqual(
      beforeVersions
    );
    expect(provider.requestOpenAiStructuredText).not.toHaveBeenCalled();
  });

  it("blocks stale, archived, foreign, and unauthenticated Bank kit requests before provider spend", async () => {
    const owner = user(creatorOnlyOpenIds[0]!);
    const foreign = user(creatorOnlyOpenIds[2]!);
    const saved = await caller(owner).creator.ideaBank.save({
      source: "manual",
      requestKey: randomUUID(),
      idea: {
        title: "Guarded generation source",
        objective: "Explain a care habit",
        format: "short_video_kit",
        brief: "A short saved source that must be checked before generation.",
      },
    });
    const foreignRow = await caller(foreign).creator.ideaBank.save({
      source: "manual",
      requestKey: randomUUID(),
      idea: { ...alternative("Foreign saved source") },
    });
    provider.requestOpenAiStructuredText.mockReset();

    await expect(
      caller(null).creator.createKit({
        source: "idea_bank",
        ideaId: saved.id,
        expectedRevision: saved.revision,
      })
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(
      caller(owner).creator.createKit({
        source: "idea_bank",
        ideaId: foreignRow.id,
        expectedRevision: foreignRow.revision,
      })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      caller(owner).creator.createKit({
        source: "idea_bank",
        ideaId: saved.id,
        expectedRevision: saved.revision + 1,
      })
    ).rejects.toMatchObject({ code: "CONFLICT" });
    const archived = await caller(owner).creator.ideaBank.setStatus({
      ideaId: saved.id,
      expectedRevision: saved.revision,
      status: "archived",
    });
    await expect(
      caller(owner).creator.createKit({
        source: "idea_bank",
        ideaId: archived.id,
        expectedRevision: archived.revision,
      })
    ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    await expect(
      caller(owner).creator.createKit({
        source: "idea_bank",
        ideaId: saved.id,
        expectedRevision: archived.revision,
        userId: foreign.id,
      } as never)
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(provider.requestOpenAiStructuredText).not.toHaveBeenCalled();
  });

  it("creates exact immutable kits per content revision and reuses them after archive/restore", async () => {
    const owner = user(creatorOnlyOpenIds[0]!);
    const saved = await caller(owner).creator.ideaBank.save({
      source: "manual",
      requestKey: randomUUID(),
      idea: {
        title: "Original saved snapshot",
        objective: "Teach the first habit",
        format: "short_video_kit",
        brief: "Use the exact original brief for this requested kit.",
      },
    });
    provider.requestOpenAiStructuredText
      .mockReset()
      .mockResolvedValueOnce(kitOutput("bank original"))
      .mockResolvedValueOnce(kitOutput("bank revised"));
    const originalKit = await caller(owner).creator.createKit({
      source: "idea_bank",
      ideaId: saved.id,
      expectedRevision: saved.revision,
    });
    expect(originalKit).toMatchObject({
      source: "idea_bank",
      ideaBankId: saved.id,
      ideaBankRevision: saved.contentRevision,
      title: saved.title,
      objective: saved.objective,
      format: saved.format,
      brief: saved.brief,
      latestVersion: { status: "ready", versionNumber: 1 },
    });
    const originalKitRow = (
      await database!
        .select()
        .from(creatorKits)
        .where(eq(creatorKits.id, originalKit.id))
    )[0]!;
    const originalVersions = await database!
      .select()
      .from(creatorKitVersions)
      .where(eq(creatorKitVersions.kitId, originalKit.id));
    const originalSlides = await database!
      .select()
      .from(creatorKitSlides)
      .where(eq(creatorKitSlides.workspaceId, originalKit.workspaceId))
      .orderBy(asc(creatorKitSlides.id));
    const originalProviderRequest = provider.requestOpenAiStructuredText.mock
      .calls[0]![0] as { messages: Array<{ content: string }> };
    const promptPayload = originalProviderRequest.messages[1]!.content;
    const payloadStart = promptPayload.indexOf("\n") + 1;
    const payloadEnd = promptPayload.indexOf("\n\nPrepare");
    const parsedPayload = JSON.parse(
      promptPayload.slice(payloadStart, payloadEnd)
    ) as { selectedIdea: unknown };
    expect(parsedPayload.selectedIdea).toEqual({
      title: saved.title,
      objective: saved.objective,
      format: saved.format,
      brief: saved.brief,
    });

    const archived = await caller(owner).creator.ideaBank.setStatus({
      ideaId: saved.id,
      expectedRevision: saved.revision,
      status: "archived",
    });
    await expect(
      caller(owner).creator.createKit({
        source: "idea_bank",
        ideaId: saved.id,
        expectedRevision: archived.revision,
      })
    ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    const restored = await caller(owner).creator.ideaBank.setStatus({
      ideaId: saved.id,
      expectedRevision: archived.revision,
      status: "active",
    });
    expect(
      await caller(owner).creator.createKit({
        source: "idea_bank",
        ideaId: saved.id,
        expectedRevision: restored.revision,
      })
    ).toEqual(originalKit);
    expect(provider.requestOpenAiStructuredText).toHaveBeenCalledTimes(1);

    const revised = await caller(owner).creator.ideaBank.update({
      ideaId: saved.id,
      expectedRevision: restored.revision,
      idea: {
        title: "Revised saved snapshot",
        objective: "Teach a better habit",
        format: saved.format,
        brief: "The revised saved idea now has a different exact snapshot.",
      },
    });
    const secondKit = await caller(owner).creator.createKit({
      source: "idea_bank",
      ideaId: saved.id,
      expectedRevision: revised.revision,
    });
    expect(secondKit.id).not.toBe(originalKit.id);
    expect(secondKit).toMatchObject({
      source: "idea_bank",
      ideaBankId: saved.id,
      ideaBankRevision: saved.contentRevision + 1,
      title: revised.title,
      objective: revised.objective,
      brief: revised.brief,
    });
    expect(
      (
        await caller(owner).creator.ideaBank.list({
          status: "active",
          search: "Revised saved snapshot",
        })
      ).items[0]
    ).toMatchObject({ id: saved.id, kitId: secondKit.id });

    const archivedAgain = await caller(owner).creator.ideaBank.setStatus({
      ideaId: saved.id,
      expectedRevision: revised.revision,
      status: "archived",
    });
    const restoredAgain = await caller(owner).creator.ideaBank.setStatus({
      ideaId: saved.id,
      expectedRevision: archivedAgain.revision,
      status: "active",
    });
    expect(
      await caller(owner).creator.createKit({
        source: "idea_bank",
        ideaId: saved.id,
        expectedRevision: restoredAgain.revision,
      })
    ).toEqual(secondKit);
    expect(provider.requestOpenAiStructuredText).toHaveBeenCalledTimes(2);
    expect(
      (
        await database!
          .select()
          .from(creatorKits)
          .where(eq(creatorKits.id, originalKit.id))
      )[0]
    ).toEqual(originalKitRow);
    expect(
      await database!
        .select()
        .from(creatorKitVersions)
        .where(eq(creatorKitVersions.kitId, originalKit.id))
    ).toEqual(originalVersions);
    expect(
      await database!
        .select()
        .from(creatorKitSlides)
        .where(eq(creatorKitSlides.workspaceId, originalKit.workspaceId))
        .orderBy(asc(creatorKitSlides.id))
    ).toEqual(originalSlides);
    expect(
      (await caller(owner).creator.kit({ kitId: originalKit.id })).title
    ).toBe(saved.title);
  });

  it("serializes concurrent saved-idea kit creation to one kit and one provider call", async () => {
    const owner = user(creatorOnlyOpenIds[0]!);
    const saved = await caller(owner).creator.ideaBank.save({
      source: "alternative",
      requestKey: randomUUID(),
      idea: alternative("Concurrent saved kit"),
    });
    let release!: (value: string) => void;
    provider.requestOpenAiStructuredText.mockReset().mockImplementationOnce(
      () =>
        new Promise<string>(resolve => {
          release = resolve;
        })
    );
    const input = {
      source: "idea_bank" as const,
      ideaId: saved.id,
      expectedRevision: saved.revision,
    };
    const first = caller(owner).creator.createKit(input);
    await vi.waitFor(() =>
      expect(provider.requestOpenAiStructuredText).toHaveBeenCalledTimes(1)
    );
    const concurrent = await caller(owner).creator.createKit(input);
    expect(concurrent).toMatchObject({
      id: expect.any(Number),
      source: "idea_bank",
      latestVersion: { status: "generating", versionNumber: 1 },
    });
    expect(provider.requestOpenAiStructuredText).toHaveBeenCalledTimes(1);
    release(kitOutput("concurrent saved"));
    const finished = await first;
    expect(finished.id).toBe(concurrent.id);
    expect(finished.latestVersion).toMatchObject({ status: "ready" });
    expect(
      await database!
        .select()
        .from(creatorKits)
        .where(eq(creatorKits.ideaBankId, saved.id))
    ).toHaveLength(1);
    expect(
      await database!
        .select()
        .from(creatorKitVersions)
        .where(eq(creatorKitVersions.kitId, finished.id))
    ).toHaveLength(1);
    expect(provider.requestOpenAiStructuredText).toHaveBeenCalledTimes(1);
  });

  it("generates saved carousel kits and rejects a kit/bank composite workspace mismatch in MySQL", async () => {
    const owner = user(creatorOnlyOpenIds[0]!);
    const foreign = user(creatorOnlyOpenIds[2]!);
    const saved = await caller(owner).creator.ideaBank.save({
      source: "manual",
      requestKey: randomUUID(),
      idea: {
        title: "Saved carousel source",
        objective: "Teach a visual sequence",
        format: "carousel_kit",
        brief: "Use a short ordered set of steps for this saved idea.",
      },
    });
    provider.requestOpenAiStructuredText
      .mockReset()
      .mockResolvedValueOnce(carouselOutput("saved bank"));
    const kit = await caller(owner).creator.createKit({
      source: "idea_bank",
      ideaId: saved.id,
      expectedRevision: saved.revision,
    });
    expect(kit).toMatchObject({
      source: "idea_bank",
      ideaBankId: saved.id,
      format: "carousel_kit",
      title: saved.title,
      latestVersion: { status: "ready", versionNumber: 1 },
    });
    expect(kit.versions[0]!.slides).toHaveLength(5);
    expect(provider.requestOpenAiStructuredText).toHaveBeenCalledTimes(1);

    const foreignIdea = await caller(foreign).creator.ideaBank.save({
      source: "manual",
      requestKey: randomUUID(),
      idea: {
        title: "Foreign composite reference",
        objective: "Keep the row in its workspace",
        format: "short_video_kit",
        brief: "This Bank row must not be paired with another workspace.",
      },
    });
    const ownerWorkspace = (await caller(owner).workspaces.list()).find(
      row => row.kind === "creator"
    )!;
    await expect(
      database!.insert(creatorKits).values({
        workspaceId: ownerWorkspace.id,
        userId: owner.id,
        source: "idea_bank",
        sourceKey: `idea_bank:${foreignIdea.id}:${foreignIdea.contentRevision}`,
        calendarIdeaId: null,
        ideaBankId: foreignIdea.id,
        ideaBankRevision: foreignIdea.contentRevision,
        title: foreignIdea.title,
        objective: foreignIdea.objective,
        format: foreignIdea.format,
        brief: foreignIdea.brief,
      })
    ).rejects.toThrow();
    expect(await snapshotLegacyRows()).toEqual(legacySnapshot);
  });

  type DevelopedIdea = {
    title: string;
    objective: string;
    format: "short_video_kit" | "carousel_kit";
    brief: string;
  };
  type ThoughtEntry = {
    id: number;
    workspaceId: number;
    sourceKey: string;
    alreadySaved?: boolean;
    entryType: "structured" | "raw_thought" | "developed";
    rawThought: string | null;
    revision: number;
    sourceIdeaId: number | null;
    sourceIdeaRevision: number | null;
    sourceThoughtSnapshot: string | null;
    title?: string;
    objective?: string;
    format?: "short_video_kit" | "carousel_kit";
    brief?: string;
  };
  type IdeaDevelopmentProcedures = {
    saveThought(input: {
      thought: string;
      requestKey: string;
    }): Promise<ThoughtEntry>;
    updateThought(input: {
      ideaId: number;
      expectedRevision: number;
      thought: string;
    }): Promise<ThoughtEntry>;
    develop(input: {
      ideaId: number;
      expectedRevision: number;
      format: "short_video_kit" | "carousel_kit";
      signalIds?: number[];
    }): Promise<{
      fit: "ready" | "needs_clarification" | "not_suitable";
      explanation: string;
      clarificationQuestion?: string;
      ideas: DevelopedIdea[];
      selectionProofs: string[];
    }>;
    selectDeveloped(input: {
      thoughtId: number;
      expectedRevision: number;
      idea: DevelopedIdea;
      requestKey: string;
      selectionProof: string;
    }): Promise<ThoughtEntry>;
    refineDeveloped(input: {
      ideaId: number;
      expectedRevision: number;
      idea: DevelopedIdea;
    }): Promise<DevelopedIdea>;
  };
  const developmentFor = (account: User | null) =>
    (
      caller(account).creator as unknown as {
        ideaBank: IdeaDevelopmentProcedures;
      }
    ).ideaBank;
  const suggestedIdea: DevelopedIdea = {
    title: "Dry a handmade mug without rushing",
    objective: "Teach a useful everyday care habit",
    format: "short_video_kit",
    brief: "Show a calm, repeatable way to dry a handmade mug.",
  };
  const unselectedSuggestion: DevelopedIdea = {
    title: "Make room for a mug to dry",
    objective: "Suggest a simple storage habit",
    format: "short_video_kit",
    brief:
      "Show how a clear, stable space can make drying a handmade mug easier.",
  };
  const developmentResponse = () =>
    JSON.stringify({
      fit: "ready",
      explanation: "This thought can become a focused practical demonstration.",
      clarificationQuestion: "",
      ideas: [suggestedIdea, unselectedSuggestion],
    });

  it("saves and explicitly edits raw thoughts, revision-fences writes, and never creates a kit from a raw thought", async () => {
    const owner = user(creatorOnlyOpenIds[0]!);
    const procedures = developmentFor(owner);
    const thought = "I keep forgetting to let a handmade mug dry fully.";
    const requestKey = randomUUID();
    provider.requestOpenAiStructuredText.mockReset();
    const saved = await procedures.saveThought({
      thought,
      requestKey,
    });
    expect(saved).toMatchObject({
      entryType: "raw_thought",
      rawThought: thought,
      revision: 0,
      sourceIdeaId: null,
      sourceIdeaRevision: null,
      sourceThoughtSnapshot: null,
    });
    expect(await procedures.saveThought({ thought, requestKey })).toMatchObject(
      { ...saved, alreadySaved: true }
    );
    await expect(
      procedures.saveThought({
        thought: "A different thought under the same request key.",
        requestKey,
      })
    ).rejects.toMatchObject({ code: "CONFLICT" });

    const revisedThought = `${thought} A quick routine might help.`;
    const revised = await procedures.updateThought({
      ideaId: saved.id,
      expectedRevision: saved.revision,
      thought: revisedThought,
    });
    expect(revised).toMatchObject({
      id: saved.id,
      entryType: "raw_thought",
      rawThought: revisedThought,
      revision: saved.revision + 1,
    });
    await expect(
      procedures.updateThought({
        ideaId: saved.id,
        expectedRevision: saved.revision,
        thought: "A stale thought must not replace the saved one.",
      })
    ).rejects.toMatchObject({ code: "CONFLICT" });

    await expect(
      caller(owner).creator.createKit({
        source: "idea_bank",
        ideaId: revised.id,
        expectedRevision: revised.revision,
      })
    ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    expect(provider.requestOpenAiStructuredText).not.toHaveBeenCalled();

    for (const invalidThought of [" ", "x".repeat(4001)]) {
      await expect(
        procedures.saveThought({
          thought: invalidThought,
          requestKey: randomUUID(),
        })
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    }
  });

  it("develops a raw thought on request without saving unselected suggestions", async () => {
    const owner = user(creatorOnlyOpenIds[0]!);
    const procedures = developmentFor(owner);
    const thought = `development-${randomUUID()}: buyers often set mugs down while still warm.`;
    const saved = await procedures.saveThought({
      thought,
      requestKey: randomUUID(),
    });
    const [beforeRows] = await Promise.all([
      database!
        .select()
        .from(creatorIdeaBank)
        .where(eq(creatorIdeaBank.workspaceId, saved.workspaceId)),
    ]);
    provider.requestOpenAiStructuredText
      .mockReset()
      .mockResolvedValueOnce(developmentResponse());

    const developed = await procedures.develop({
      ideaId: saved.id,
      expectedRevision: saved.revision,
      format: "short_video_kit",
    });
    expect(developed).toMatchObject({
      fit: "ready",
      explanation: expect.any(String),
      ideas: [suggestedIdea, unselectedSuggestion],
    });
    expect(developed).not.toHaveProperty("clarificationQuestion");
    expect(provider.requestOpenAiStructuredText).toHaveBeenCalledTimes(1);
    const [afterRows] = await Promise.all([
      database!
        .select()
        .from(creatorIdeaBank)
        .where(eq(creatorIdeaBank.workspaceId, saved.workspaceId)),
    ]);
    expect(afterRows).toEqual(beforeRows);
    expect(
      await caller(owner).creator.ideaBank.list({ status: "active" })
    ).toMatchObject({
      items: expect.arrayContaining([
        expect.objectContaining({
          id: saved.id,
          entryType: "raw_thought",
          rawThought: thought,
        }),
      ]),
    });
  });

  it("selects only an explicitly chosen suggestion, pins the exact source revision/snapshot, and refines only on explicit request", async () => {
    const owner = user(creatorOnlyOpenIds[0]!);
    const otherOwner = user(creatorOnlyOpenIds[2]!);
    await ensureCreatorWorkspace(otherOwner);
    const procedures = developmentFor(owner);
    const originalThought = `snapshot-${randomUUID()}: a quiet drying space helps.`;
    const source = await procedures.saveThought({
      thought: originalThought,
      requestKey: randomUUID(),
    });
    provider.requestOpenAiStructuredText
      .mockReset()
      .mockResolvedValueOnce(developmentResponse());
    const generated = await procedures.develop({
      ideaId: source.id,
      expectedRevision: source.revision,
      format: "short_video_kit",
    });
    const rowsBeforeSelection = await database!
      .select()
      .from(creatorIdeaBank)
      .where(eq(creatorIdeaBank.workspaceId, source.workspaceId));
    const sourceBeforeSelection = rowsBeforeSelection.find(
      row => row.id === source.id
    )!;
    const rowCountBeforeSelection = rowsBeforeSelection.length;
    expect(generated.ideas).toEqual([suggestedIdea, unselectedSuggestion]);
    for (const [idea, selectionProof] of [
      [
        { ...suggestedIdea, title: "Forged direction" },
        generated.selectionProofs[0]!,
      ],
      [suggestedIdea, "invalid-proof"],
    ] as const) {
      await expect(
        procedures.selectDeveloped({
          thoughtId: source.id,
          expectedRevision: source.revision,
          idea,
          selectionProof,
          requestKey: randomUUID(),
        })
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    }
    const selected = await procedures.selectDeveloped({
      thoughtId: source.id,
      expectedRevision: source.revision,
      idea: generated.ideas[0]!,
      requestKey: randomUUID(),
      selectionProof: generated.selectionProofs[0]!,
    });
    expect(selected).toMatchObject({
      entryType: "developed",
      sourceIdeaId: source.id,
      sourceIdeaRevision: source.revision,
      sourceThoughtSnapshot: originalThought,
      title: suggestedIdea.title,
      objective: suggestedIdea.objective,
      format: suggestedIdea.format,
      brief: suggestedIdea.brief,
    });
    const rowsAfterSelection = await database!
      .select()
      .from(creatorIdeaBank)
      .where(eq(creatorIdeaBank.workspaceId, source.workspaceId));
    expect(rowsAfterSelection).toHaveLength(rowCountBeforeSelection + 1);
    expect(rowsAfterSelection).not.toContainEqual(
      expect.objectContaining({ title: unselectedSuggestion.title })
    );
    expect(rowsAfterSelection.find(row => row.id === source.id)).toEqual(
      sourceBeforeSelection
    );
    expect(selected).toMatchObject({
      title: suggestedIdea.title,
      objective: suggestedIdea.objective,
      format: suggestedIdea.format,
      brief: suggestedIdea.brief,
    });
    await expect(
      procedures.selectDeveloped({
        thoughtId: source.id,
        expectedRevision: source.revision + 1,
        idea: suggestedIdea,
        requestKey: randomUUID(),
        selectionProof: generated.selectionProofs[0]!,
      })
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(
      await procedures.selectDeveloped({
        thoughtId: source.id,
        expectedRevision: source.revision,
        idea: suggestedIdea,
        requestKey: (selected.sourceKey as string).split(":").at(-1)!,
        selectionProof: generated.selectionProofs[0]!,
      })
    ).toMatchObject({
      id: selected.id,
      entryType: "developed",
      alreadySaved: true,
    });
    await expect(
      developmentFor(otherOwner).selectDeveloped({
        thoughtId: source.id,
        expectedRevision: source.revision,
        idea: suggestedIdea,
        requestKey: randomUUID(),
        selectionProof: generated.selectionProofs[0]!,
      })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    const refinedIdea: DevelopedIdea = {
      ...suggestedIdea,
      title: "A short routine for drying a handmade mug",
      brief: "Demonstrate one unhurried step, then suggest trying it at home.",
    };
    provider.requestOpenAiStructuredText.mockResolvedValueOnce(
      JSON.stringify(refinedIdea)
    );
    const refined = await procedures.refineDeveloped({
      ideaId: selected.id,
      expectedRevision: selected.revision,
      idea: refinedIdea,
    });
    expect(refined).toEqual(refinedIdea);
    expect(provider.requestOpenAiStructuredText).toHaveBeenCalledTimes(2);
    const afterRefinement = (
      await database!
        .select()
        .from(creatorIdeaBank)
        .where(eq(creatorIdeaBank.id, selected.id))
    )[0]!;
    expect(afterRefinement).toMatchObject({
      entryType: "developed",
      revision: selected.revision,
      sourceIdeaId: source.id,
      sourceIdeaRevision: source.revision,
      sourceThoughtSnapshot: originalThought,
      title: selected.title,
      brief: selected.brief,
    });
    expect(
      (
        await database!
          .select()
          .from(creatorIdeaBank)
          .where(eq(creatorIdeaBank.id, source.id))
      )[0]
    ).toEqual(sourceBeforeSelection);
    await expect(
      procedures.refineDeveloped({
        ideaId: selected.id,
        expectedRevision: selected.revision + 1,
        idea: refinedIdea,
      })
    ).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(
      developmentFor(otherOwner).refineDeveloped({
        ideaId: selected.id,
        expectedRevision: selected.revision,
        idea: refinedIdea,
      })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      procedures.refineDeveloped({
        ideaId: source.id,
        expectedRevision: source.revision,
        idea: suggestedIdea,
      })
    ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    expect(provider.requestOpenAiStructuredText).toHaveBeenCalledTimes(2);
    provider.requestOpenAiStructuredText.mockResolvedValueOnce(
      kitOutput("developed")
    );
    const kit = await caller(owner).creator.createKit({
      source: "idea_bank",
      ideaId: selected.id,
      expectedRevision: selected.revision,
    });
    expect(kit).toMatchObject({
      source: "idea_bank",
      title: selected.title,
      brief: selected.brief,
      latestVersion: { status: "ready" },
    });
    const kitRows = await database!
      .select()
      .from(creatorKits)
      .where(eq(creatorKits.id, kit.id));
    const versions = await database!
      .select()
      .from(creatorKitVersions)
      .where(eq(creatorKitVersions.kitId, kit.id));
    await procedures.updateThought({
      ideaId: source.id,
      expectedRevision: source.revision,
      thought: "A later thought must not replace the selected source snapshot.",
    });
    const edited = await caller(owner).creator.ideaBank.update({
      ideaId: selected.id,
      expectedRevision: selected.revision,
      idea: refinedIdea,
    });
    await caller(owner).creator.ideaBank.setStatus({
      ideaId: edited.id,
      expectedRevision: edited.revision,
      status: "archived",
    });
    expect(
      await database!
        .select()
        .from(creatorKits)
        .where(eq(creatorKits.id, kit.id))
    ).toEqual(kitRows);
    expect(
      await database!
        .select()
        .from(creatorKitVersions)
        .where(eq(creatorKitVersions.kitId, kit.id))
    ).toEqual(versions);
    expect(
      (
        await database!
          .select()
          .from(creatorIdeaBank)
          .where(eq(creatorIdeaBank.id, selected.id))
      )[0]!.sourceThoughtSnapshot
    ).toBe(originalThought);
    expect(await snapshotLegacyRows()).toEqual(legacySnapshot);
  });

  it("enforces owner, revision, and supported-format checks before development provider calls", async () => {
    const owner = user(creatorOnlyOpenIds[0]!);
    const foreign = user(creatorOnlyOpenIds[2]!);
    await ensureCreatorWorkspace(foreign);
    const ownerApi = developmentFor(owner);
    const foreignApi = developmentFor(foreign);
    const source = await ownerApi.saveThought({
      thought: `guard-${randomUUID()}: a handle feels warm after use.`,
      requestKey: randomUUID(),
    });
    provider.requestOpenAiStructuredText.mockReset();

    await expect(
      developmentFor(null).saveThought({
        thought: "Unauthenticated thought.",
        requestKey: randomUUID(),
      })
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(
      foreignApi.updateThought({
        ideaId: source.id,
        expectedRevision: source.revision,
        thought: "A foreign owner must not edit this.",
      })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      foreignApi.develop({
        ideaId: source.id,
        expectedRevision: source.revision,
        format: "short_video_kit",
      })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      ownerApi.develop({
        ideaId: source.id,
        expectedRevision: source.revision + 1,
        format: "short_video_kit",
      })
    ).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(
      ownerApi.develop({
        ideaId: source.id,
        expectedRevision: source.revision,
        format: "unsupported" as never,
      })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    const workspace = (await caller(owner).workspaces.list()).find(
      row => row.kind === "creator"
    )!;
    const [profile] = await database!
      .select()
      .from(creatorProfiles)
      .where(eq(creatorProfiles.workspaceId, workspace.id));
    await database!
      .update(creatorProfiles)
      .set({ preferredFormats: JSON.stringify(["short_video_kit"]) })
      .where(eq(creatorProfiles.workspaceId, workspace.id));
    try {
      await expect(
        ownerApi.develop({
          ideaId: source.id,
          expectedRevision: source.revision,
          format: "carousel_kit",
        })
      ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    } finally {
      await database!
        .update(creatorProfiles)
        .set({ preferredFormats: profile!.preferredFormats })
        .where(eq(creatorProfiles.workspaceId, workspace.id));
    }
    await expect(
      ownerApi.saveThought({
        thought: "Unexpected fields are not part of the save contract.",
        requestKey: randomUUID(),
        format: "short_video_kit",
      } as never)
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(provider.requestOpenAiStructuredText).not.toHaveBeenCalled();
  });

  type AudienceSignal = {
    id: number;
    workspaceId: number;
    summary: string;
    category: "question" | "comment" | "poll" | "conversation" | "other";
    observationDate: string | null;
    status: "active" | "archived";
    revision: number;
    createdAt: Date;
    updatedAt: Date;
    alreadySaved?: boolean;
  };
  type AudienceSignalApi = {
    list(input?: {
      status?: "active" | "archived";
      search?: string;
      category?: AudienceSignal["category"];
      limit?: number;
      cursor?: number;
    }): Promise<{ items: AudienceSignal[]; nextCursor: number | null }>;
    save(input: {
      summary: string;
      category: AudienceSignal["category"];
      observationDate?: string | null;
      requestKey: string;
    }): Promise<AudienceSignal>;
    update(input: {
      signalId: number;
      expectedRevision: number;
      summary: string;
      category: AudienceSignal["category"];
      observationDate?: string | null;
    }): Promise<AudienceSignal>;
    setStatus(input: {
      signalId: number;
      expectedRevision: number;
      status: AudienceSignal["status"];
    }): Promise<AudienceSignal>;
    delete(input: {
      signalId: number;
      expectedRevision: number;
      confirm: true;
    }): Promise<unknown>;
  };
  const signalsFor = (account: User | null) =>
    (
      caller(account).creator as unknown as {
        audienceSignals: AudienceSignalApi;
      }
    ).audienceSignals;

  it("saves, retries, edits, archives, restores, and confirms physical deletion without AI or unrelated Creator/Business writes", async () => {
    const owner = user(creatorOnlyOpenIds[0]!);
    const api = signalsFor(owner);
    const beforeCalendar = await database!.select().from(creatorCalendarIdeas);
    const beforeBank = await database!.select().from(creatorIdeaBank);
    const beforeKits = await database!.select().from(creatorKits);
    const beforeVersions = await database!.select().from(creatorKitVersions);
    provider.requestOpenAiStructuredText.mockReset();

    const requestKey = randomUUID();
    const input = {
      summary: "Several people asked how to dry a handmade mug fully.",
      category: "question" as const,
      observationDate: "2024-02-29",
      requestKey,
    };
    const saved = await api.save(input);
    expect(saved).toMatchObject({
      summary: input.summary,
      category: input.category,
      observationDate: input.observationDate,
      status: "active",
      revision: 0,
      alreadySaved: false,
    });
    expect(saved).not.toHaveProperty("requestKey");
    expect(saved).not.toHaveProperty("creationHash");
    expect(
      await api.list({
        search: "Several people asked how to dry a handmade mug fully.",
      })
    ).toMatchObject({
      items: [expect.objectContaining({ id: saved.id, status: "active" })],
      nextCursor: null,
    });
    expect(await api.save(input)).toMatchObject({
      ...saved,
      alreadySaved: true,
    });
    await expect(
      api.save({
        ...input,
        summary: "A different summary under the same UUID.",
      })
    ).rejects.toMatchObject({ code: "CONFLICT" });
    const [privateRow] = await database!
      .select()
      .from(creatorAudienceSignals)
      .where(eq(creatorAudienceSignals.id, saved.id));
    expect(privateRow).toMatchObject({
      requestKey,
      creationHash: expect.any(String),
    });

    const edited = await api.update({
      signalId: saved.id,
      expectedRevision: saved.revision,
      summary: "Several people also asked about a gentle drying routine.",
      category: "conversation",
      observationDate: null,
    });
    expect(edited).toMatchObject({
      id: saved.id,
      revision: saved.revision + 1,
      category: "conversation",
      observationDate: null,
      status: "active",
    });
    await expect(
      api.update({
        signalId: saved.id,
        expectedRevision: saved.revision,
        summary: input.summary,
        category: input.category,
      })
    ).rejects.toMatchObject({ code: "CONFLICT" });
    const archived = await api.setStatus({
      signalId: edited.id,
      expectedRevision: edited.revision,
      status: "archived",
    });
    expect(archived).toMatchObject({
      status: "archived",
      revision: edited.revision + 1,
    });
    await expect(
      api.update({
        signalId: archived.id,
        expectedRevision: archived.revision,
        summary: "Archived signals are not editable.",
        category: "other",
      })
    ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    const restored = await api.setStatus({
      signalId: archived.id,
      expectedRevision: archived.revision,
      status: "active",
    });
    expect(restored).toMatchObject({
      status: "active",
      revision: archived.revision + 1,
    });

    await expect(
      api.delete({
        signalId: restored.id,
        expectedRevision: restored.revision,
        confirm: false,
      } as never)
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      api.delete({
        signalId: restored.id,
        expectedRevision: archived.revision,
        confirm: true,
      })
    ).rejects.toMatchObject({ code: "CONFLICT" });
    await api.delete({
      signalId: restored.id,
      expectedRevision: restored.revision,
      confirm: true,
    });
    expect(
      await database!
        .select()
        .from(creatorAudienceSignals)
        .where(eq(creatorAudienceSignals.id, restored.id))
    ).toEqual([]);
    expect(await database!.select().from(creatorCalendarIdeas)).toEqual(
      beforeCalendar
    );
    expect(await database!.select().from(creatorIdeaBank)).toEqual(beforeBank);
    expect(await database!.select().from(creatorKits)).toEqual(beforeKits);
    expect(await database!.select().from(creatorKitVersions)).toEqual(
      beforeVersions
    );
    expect(await snapshotLegacyRows()).toEqual(legacySnapshot);
    expect(provider.requestOpenAiStructuredText).not.toHaveBeenCalled();
  });

  it("deduplicates concurrent signal saves and composes literal Unicode search, category/status filters, and descending cursor pages", async () => {
    const owner = user(creatorOnlyOpenIds[0]!);
    const foreign = user(creatorOnlyOpenIds[2]!);
    const token = `g7-${randomUUID().slice(0, 8)}`;
    const api = signalsFor(owner);
    const entries = [
      {
        summary: `${token}% café`,
        category: "question" as const,
        observationDate: "2025-01-02",
      },
      {
        summary: `${token}_ second note`,
        category: "poll" as const,
        observationDate: null,
      },
      {
        summary: `${token} third note`,
        category: "question" as const,
        observationDate: null,
      },
    ];
    provider.requestOpenAiStructuredText.mockReset();
    const concurrentKey = randomUUID();
    const saveFirst = () =>
      api.save({ ...entries[0]!, requestKey: concurrentKey });
    const [duplicateA, duplicateB] = await Promise.all([
      saveFirst(),
      saveFirst(),
    ]);
    expect(duplicateA.id).toBe(duplicateB.id);
    expect([duplicateA.alreadySaved, duplicateB.alreadySaved].sort()).toEqual([
      false,
      true,
    ]);
    const saved = [duplicateA];
    for (const entry of entries.slice(1))
      saved.push(await api.save({ ...entry, requestKey: randomUUID() }));
    await signalsFor(foreign).save({
      summary: `${token}% foreign owner`,
      category: "question",
      requestKey: randomUUID(),
    });

    expect(
      (await api.list({ status: "active", search: `${token}%` })).items.map(
        item => item.id
      )
    ).toEqual([saved[0]!.id]);
    expect(
      (await api.list({ status: "active", search: `${token}_` })).items.map(
        item => item.id
      )
    ).toEqual([saved[1]!.id]);
    expect(
      (await api.list({ status: "active", search: "café" })).items.map(
        item => item.id
      )
    ).toEqual([saved[0]!.id]);
    expect(
      (
        await api.list({
          status: "active",
          search: `${token}%`,
          category: "question",
        })
      ).items.map(item => item.id)
    ).toContain(saved[0]!.id);
    const page = await api.list({ status: "active", search: token, limit: 2 });
    expect(page.items.map(item => item.id)).toEqual(
      saved
        .map(item => item.id)
        .sort((a, b) => b - a)
        .slice(0, 2)
    );
    expect(page.nextCursor).toBe(page.items[1]!.id);
    const next = await api.list({
      status: "active",
      search: token,
      limit: 2,
      cursor: page.nextCursor!,
    });
    expect(next.items.map(item => item.id)).toEqual([saved[0]!.id]);
    expect(next.nextCursor).toBeNull();
    const archived = await api.setStatus({
      signalId: saved[2]!.id,
      expectedRevision: saved[2]!.revision,
      status: "archived",
    });
    expect(
      (
        await api.list({
          status: "archived",
          search: token,
          category: "question",
        })
      ).items.map(item => item.id)
    ).toEqual([archived.id]);
    expect(provider.requestOpenAiStructuredText).not.toHaveBeenCalled();
  });

  it("validates privacy-sensitive summaries, real dates, strict fields, and ownership for ordinary users and admins", async () => {
    const owner = user(creatorOnlyOpenIds[0]!);
    const foreign = user(creatorOnlyOpenIds[2]!);
    const adminCandidate = user(creatorOnlyOpenIds[2]!);
    const api = signalsFor(owner);
    provider.requestOpenAiStructuredText.mockReset();

    const invalidSummaries = [
      " ",
      "x".repeat(601),
      "See https://example.test/note for details",
      "Follow @ceramicsclub for more",
      "Email alex@example.test with questions",
      "Call +1 555 123 4567 for details",
      "TRANSCRIPT: I asked about the mug",
      "First paragraph\nSecond paragraph",
    ];
    for (const summary of invalidSummaries)
      await expect(
        api.save({ summary, category: "question", requestKey: randomUUID() })
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      api.save({
        summary: "Invalid source category.",
        category: "unknown",
        requestKey: randomUUID(),
      } as never)
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      api.save({
        summary: "Invalid retry key.",
        category: "question",
        requestKey: "not-a-uuid",
      })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    for (const observationDate of [
      "2025-02-29",
      "2024-2-09",
      "2024-02-30",
      "not-a-date",
    ])
      await expect(
        api.save({
          summary: "People asked about mug care.",
          category: "question",
          observationDate,
          requestKey: randomUUID(),
        })
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    const validLong = await api.save({
      summary: "a".repeat(600),
      category: "other",
      observationDate: "2024-02-29",
      requestKey: randomUUID(),
    });
    expect(validLong.summary).toHaveLength(600);
    const foreignRow = await signalsFor(foreign).save({
      summary: "A private foreign note about drying mugs.",
      category: "comment",
      requestKey: randomUUID(),
    });
    await expect(
      signalsFor(null).list({ status: "active" })
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(
      signalsFor(null).save({
        summary: "Unauthenticated note",
        category: "other",
        requestKey: randomUUID(),
      })
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(
      api.update({
        signalId: foreignRow.id,
        expectedRevision: foreignRow.revision,
        summary: "A foreign row cannot be changed.",
        category: "other",
      })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      api.delete({
        signalId: foreignRow.id,
        expectedRevision: foreignRow.revision,
        confirm: true,
      })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await database!
      .update(users)
      .set({ role: "admin" })
      .where(eq(users.id, adminCandidate.id));
    const [adminAccount] = await database!
      .select()
      .from(users)
      .where(eq(users.id, adminCandidate.id));
    await expect(
      signalsFor(adminAccount!).setStatus({
        signalId: validLong.id,
        expectedRevision: validLong.revision,
        status: "archived",
      })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await database!
      .update(users)
      .set({ role: "user" })
      .where(eq(users.id, adminCandidate.id));
    await expect(
      api.save({
        summary: "Strict extra field",
        category: "other",
        requestKey: randomUUID(),
        userId: adminCandidate.id,
      } as never)
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      api.list({ status: "active", search: "x".repeat(201) })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      api.list({ status: "active", limit: 51 })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      api.list({
        status: "active",
        workspaceId: validLong.workspaceId,
      } as never)
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    const businessOnlyOpenId = `creator-g7-business-only-${randomUUID()}`;
    await database!.insert(users).values({
      openId: businessOnlyOpenId,
      name: "G7 Business-only test account",
      email: `${businessOnlyOpenId}@example.test`,
      role: "user",
      createdAt: fixedTime,
      updatedAt: fixedTime,
      lastSignedIn: fixedTime,
    });
    const [businessOnly] = await database!
      .select()
      .from(users)
      .where(eq(users.openId, businessOnlyOpenId));
    await caller(businessOnly!).workspaces.chooseSetup({ choice: "business" });
    await expect(
      signalsFor(businessOnly!).list({ status: "active" })
    ).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    expect(provider.requestOpenAiStructuredText).not.toHaveBeenCalled();
  });

  it("validates selected active signal IDs before provider spend and keeps signal data out of saved ideas, kits, and immutable versions", async () => {
    const owner = user(creatorOnlyOpenIds[0]!);
    const foreign = user(creatorOnlyOpenIds[2]!);
    const procedures = developmentFor(owner);
    const api = signalsFor(owner);
    const thought = await procedures.saveThought({
      thought: `signal-development-${randomUUID()}: people ask about letting a handmade mug dry.`,
      requestKey: randomUUID(),
    });
    const chosen = await api.save({
      summary: "Several people asked for a simple, gentle drying routine.",
      category: "question",
      observationDate: "2025-06-01",
      requestKey: randomUUID(),
    });
    const extra = await api.save({
      summary: "A poll response mentioned limited shelf space.",
      category: "poll",
      requestKey: randomUUID(),
    });
    const third = await api.save({
      summary: "A conversation included interest in careful handling.",
      category: "conversation",
      requestKey: randomUUID(),
    });
    const foreignSignal = await signalsFor(foreign).save({
      summary: "Foreign user's private note.",
      category: "comment",
      requestKey: randomUUID(),
    });
    const archived = await api.setStatus({
      signalId: third.id,
      expectedRevision: third.revision,
      status: "archived",
    });
    const deleted = await api.save({
      summary: "A note removed before development.",
      category: "other",
      requestKey: randomUUID(),
    });
    await api.delete({
      signalId: deleted.id,
      expectedRevision: deleted.revision,
      confirm: true,
    });

    provider.requestOpenAiStructuredText.mockReset();
    for (const [signalIds, code] of [
      [[chosen.id, extra.id, third.id, foreignSignal.id], "BAD_REQUEST"],
      [[chosen.id, chosen.id], "BAD_REQUEST"],
      [[foreignSignal.id], "NOT_FOUND"],
      [[archived.id], "PRECONDITION_FAILED"],
      [[deleted.id], "NOT_FOUND"],
    ]) {
      await expect(
        procedures.develop({
          ideaId: thought.id,
          expectedRevision: thought.revision,
          format: "short_video_kit",
          signalIds: signalIds as number[],
        })
      ).rejects.toMatchObject({ code });
      expect(provider.requestOpenAiStructuredText).not.toHaveBeenCalled();
    }
    await expect(
      procedures.develop({
        ideaId: thought.id,
        expectedRevision: thought.revision,
        format: "short_video_kit",
        signalIds: [chosen.id],
        userId: owner.id,
      } as never)
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(provider.requestOpenAiStructuredText).not.toHaveBeenCalled();

    provider.requestOpenAiStructuredText.mockResolvedValueOnce(
      developmentResponse()
    );
    const selected = await procedures.develop({
      ideaId: thought.id,
      expectedRevision: thought.revision,
      format: "short_video_kit",
      signalIds: [extra.id, chosen.id],
    });
    expect(provider.requestOpenAiStructuredText).toHaveBeenCalledTimes(1);
    const request = provider.requestOpenAiStructuredText.mock.calls[0]![0] as {
      messages: Array<{ content: string }>;
    };
    const userPrompt = request.messages[1]!.content;
    const payloadStart = userPrompt.indexOf("\n") + 1;
    const payloadEnd = userPrompt.indexOf("\n\nEvaluate");
    const payload = JSON.parse(userPrompt.slice(payloadStart, payloadEnd)) as {
      audienceSignals: Array<Record<string, unknown>>;
    };
    expect(payload.audienceSignals).toEqual([
      {
        summary: chosen.summary,
        category: chosen.category,
        observationDate: chosen.observationDate,
      },
      {
        summary: extra.summary,
        category: extra.category,
        observationDate: extra.observationDate,
      },
    ]);
    expect(
      payload.audienceSignals.map(signal => Object.keys(signal).sort())
    ).toEqual([
      ["category", "observationDate", "summary"],
      ["category", "observationDate", "summary"],
    ]);

    const noSignalThought = await procedures.saveThought({
      thought: "A no-signal development request uses the G6 path.",
      requestKey: randomUUID(),
    });
    provider.requestOpenAiStructuredText.mockResolvedValueOnce(
      developmentResponse()
    );
    await procedures.develop({
      ideaId: noSignalThought.id,
      expectedRevision: noSignalThought.revision,
      format: "short_video_kit",
    });
    const noSignalRequest = provider.requestOpenAiStructuredText.mock
      .calls[1]![0] as { messages: Array<{ content: string }> };
    const noSignalPrompt = noSignalRequest.messages[1]!.content;
    const noSignalStart = noSignalPrompt.indexOf("\n") + 1;
    const noSignalEnd = noSignalPrompt.indexOf("\n\nEvaluate");
    const noSignalPayload = JSON.parse(
      noSignalPrompt.slice(noSignalStart, noSignalEnd)
    ) as Record<string, unknown>;
    expect(noSignalPayload).not.toHaveProperty("audienceSignals");
    expect(Object.keys(noSignalPayload).sort()).toEqual([
      "profile",
      "requestedFormat",
      "thought",
    ]);

    const selectedIdea = await procedures.selectDeveloped({
      thoughtId: thought.id,
      expectedRevision: thought.revision,
      idea: selected.ideas[0]!,
      requestKey: randomUUID(),
      selectionProof: selected.selectionProofs[0]!,
    });
    expect(selectedIdea).not.toHaveProperty("signalIds");
    expect(selectedIdea).not.toHaveProperty("audienceSignals");
    provider.requestOpenAiStructuredText.mockResolvedValueOnce(
      kitOutput("signal selected")
    );
    const kit = await caller(owner).creator.createKit({
      source: "idea_bank",
      ideaId: selectedIdea.id,
      expectedRevision: selectedIdea.revision,
    });
    const kitRows = await database!
      .select()
      .from(creatorKits)
      .where(eq(creatorKits.id, kit.id));
    const versionRows = await database!
      .select()
      .from(creatorKitVersions)
      .where(eq(creatorKitVersions.kitId, kit.id));
    for (const row of [selectedIdea, ...kitRows, ...versionRows]) {
      expect(Object.keys(row).some(key => /signal/i.test(key))).toBe(false);
    }
    const ideaBeforeDelete = await database!
      .select()
      .from(creatorIdeaBank)
      .where(eq(creatorIdeaBank.id, selectedIdea.id));
    const kitBeforeDelete = await database!
      .select()
      .from(creatorKits)
      .where(eq(creatorKits.id, kit.id));
    const versionsBeforeDelete = await database!
      .select()
      .from(creatorKitVersions)
      .where(eq(creatorKitVersions.kitId, kit.id));
    await api.delete({
      signalId: chosen.id,
      expectedRevision: chosen.revision,
      confirm: true,
    });
    expect(
      await database!
        .select()
        .from(creatorIdeaBank)
        .where(eq(creatorIdeaBank.id, selectedIdea.id))
    ).toEqual(ideaBeforeDelete);
    expect(
      await database!
        .select()
        .from(creatorKits)
        .where(eq(creatorKits.id, kit.id))
    ).toEqual(kitBeforeDelete);
    expect(
      await database!
        .select()
        .from(creatorKitVersions)
        .where(eq(creatorKitVersions.kitId, kit.id))
    ).toEqual(versionsBeforeDelete);
    expect(await snapshotLegacyRows()).toEqual(legacySnapshot);
  });
});
