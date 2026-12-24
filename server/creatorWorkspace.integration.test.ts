import { asc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import { migrate } from "drizzle-orm/mysql2/migrator";
import { createConnection } from "mysql2/promise";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const provider = vi.hoisted(() => ({ requestOpenAiStructuredText: vi.fn() }));
vi.mock("./openaiProvider", () => provider);

import * as schema from "../drizzle/schema";
import {
  businessProfiles,
  businessWorkspaceProfiles,
  contentActivityEvents,
  contentItems,
  creatorCalendarIdeas,
  creatorPlanWeeks,
  creatorProfiles,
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

const explicitlyOptedIn = process.env.VIRASQUARE_TEST_CREATORS === "1";

function validateIsolatedOptIn() {
  if (!explicitlyOptedIn) return;
  if (process.env.MANUS_WEBDEV_TEST_ACTIVE !== "1") {
    throw new Error("Creator integration tests require MANUS_WEBDEV_TEST_ACTIVE=1.");
  }
  const dsn = process.env.DATABASE_URL;
  if (!dsn) throw new Error("Creator integration tests require an injected local DATABASE_URL.");
  let hostname: string;
  try {
    hostname = new URL(dsn).hostname;
  } catch {
    throw new Error("Creator integration tests require a valid DATABASE_URL.");
  }
  if (hostname !== "127.0.0.1" && hostname !== "localhost") {
    throw new Error(`Refusing Creator integration tests against non-local MySQL host: ${hostname}`);
  }
}

validateIsolatedOptIn();
const describeIfOptedIn = explicitlyOptedIn ? describe : describe.skip;
const sourceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const fixedTime = new Date("2025-04-12T10:20:30.000Z");
const legacyOpenIds = ["creator-legacy-owner", "creator-legacy-admin"];
const creatorOnlyOpenIds = ["creator-resume-owner", "creator-failure-owner", "creator-concurrency-owner", "creator-lease-owner"];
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
  return JSON.stringify({ ideas: Array.from({ length: count }, (_, index) => ({
    title: `Ceramics idea ${index + 1}`,
    objective: "Share a practical care habit",
    format: index % 2 === 0 ? "short_video_kit" : "carousel_kit",
    brief: "Offer a concise planning angle for a future content kit.",
  })) });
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

  const caller = (account: User | null) => appRouter.createCaller({
    user: account,
    req: { protocol: "http", headers: {} } as TrpcContext["req"],
    res: {} as TrpcContext["res"],
  });

  async function snapshotLegacyRows(): Promise<LegacySnapshot> {
    if (!database) throw new Error("Creator migration database is not initialized.");
    const [profiles, content, productRows, mediaRows, visuals, slides, activity, accounts, attempts] = await Promise.all([
      database.select().from(businessProfiles).orderBy(asc(businessProfiles.id)),
      database.select().from(contentItems).orderBy(asc(contentItems.id)),
      database.select().from(products).orderBy(asc(products.id)),
      database.select().from(productMedia).orderBy(asc(productMedia.id)),
      database.select().from(visualDeliverables).orderBy(asc(visualDeliverables.id)),
      database.select().from(visualSlides).orderBy(asc(visualSlides.id)),
      database.select().from(contentActivityEvents).orderBy(asc(contentActivityEvents.id)),
      database.select().from(socialAccounts).orderBy(asc(socialAccounts.id)),
      database.select().from(socialPublishAttempts).orderBy(asc(socialPublishAttempts.id)),
    ]);
    return { profiles, content, products: productRows, productMedia: mediaRows, visuals, slides, activity, accounts, attempts };
  }

  async function writeMigrationJournal(entries: MigrationEntry[]) {
    if (!tempMigrationDir) throw new Error("Creator migration directory is not initialized.");
    await mkdir(path.join(tempMigrationDir, "meta"), { recursive: true });
    await writeFile(path.join(tempMigrationDir, "meta", "_journal.json"), JSON.stringify({
      version: "7",
      dialect: "mysql",
      entries,
    }, null, 2));
  }

  async function useMigrations(entries: MigrationEntry[]) {
    if (!database || !tempMigrationDir) throw new Error("Creator migration setup is not initialized.");
    const sourceMigrations = path.join(sourceRoot, "drizzle");
    for (const entry of entries) {
      await copyFile(path.join(sourceMigrations, `${entry.tag}.sql`), path.join(tempMigrationDir, `${entry.tag}.sql`));
    }
    await writeMigrationJournal(entries);
    await migrate(database, { migrationsFolder: tempMigrationDir });
  }

  async function seedLegacyRows() {
    if (!database) throw new Error("Creator migration database is not initialized.");
    await database.insert(users).values(allOpenIds.map((openId, index) => ({
      openId,
      name: `Creator migration owner ${index + 1}`,
      email: `${openId}@example.test`,
      role: openId === legacyOpenIds[1] ? "admin" as const : "user" as const,
      createdAt: fixedTime,
      updatedAt: fixedTime,
      lastSignedIn: fixedTime,
    })));
    const seededUsers = await database.select().from(users);
    userByOpenId = new Map(seededUsers.map(row => [row.openId, row]));

    const owners = legacyOpenIds.map(openId => user(openId));
    await database.insert(businessProfiles).values(owners.map((owner, index) => ({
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
      businessContext: JSON.stringify({ legacyFact: `do-not-overwrite-${index + 1}` }),
      businessContextStatus: "completed" as const,
      productInviteStatus: "dismissed" as const,
      isOnboarded: true,
      createdAt: fixedTime,
      updatedAt: fixedTime,
    })));
    const profiles = await database.select().from(businessProfiles).orderBy(asc(businessProfiles.id));
    const firstProfile = profiles.find(row => row.userId === owners[0]!.id)!;

    const productResult = await database.insert(products).values({
      userId: owners[0]!.id,
      name: "Legacy clay mug",
      price: "25.00",
      currency: "NGN",
      details: "A saved Business product record that Creator setup must not alter.",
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
      brief: "A saved Business calendar item with its legacy profile reference.",
      caption: "Preserved caption.",
      hashtags: JSON.stringify(["#legacy"]),
      carouselSlides: JSON.stringify([{ heading: "Saved", body: "Historical Business copy." }]),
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
    if (!dsn) throw new Error("DATABASE_URL disappeared after Creator opt-in validation.");
    connection = await createConnection(dsn);
    database = drizzle(connection, { schema, mode: "default" });

    const sourceMigrations = path.join(sourceRoot, "drizzle");
    const journal = JSON.parse(await readFile(path.join(sourceMigrations, "meta", "_journal.json"), "utf8")) as {
      version: string;
      dialect: string;
      entries: MigrationEntry[];
    };
    const throughLegacySchema = journal.entries.filter(entry => entry.idx < 18);
    const fullChain = journal.entries.filter(entry => entry.idx <= 19);
    if (throughLegacySchema.length !== 18 || fullChain.length !== 20 || fullChain.at(-1)?.tag !== "0019_creator_onboarding_plans") {
      throw new Error("Expected the complete migration chain from 0000 through 0019.");
    }

    tempMigrationDir = await mkdtemp(path.join(tmpdir(), "virasquare-creators-migrations-"));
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

    await useMigrations(fullChain);
    expect(await snapshotLegacyRows()).toEqual(legacySnapshot);
    const businessWorkspaces = await database.select().from(workspaces).where(eq(workspaces.kind, "business"));
    const links = await database.select().from(businessWorkspaceProfiles).orderBy(asc(businessWorkspaceProfiles.workspaceId));
    expect(businessWorkspaces).toHaveLength(2);
    expect(links).toHaveLength(2);
    servicePool = (await getDb())?.$client as unknown as { promise: () => { end: () => Promise<void> } } | undefined;
  }, 120_000);

  afterAll(async () => {
    try {
      if (servicePool) await servicePool.promise().end();
    } finally {
      try {
        if (connection) await connection.end();
      } finally {
        if (tempMigrationDir) await rm(tempMigrationDir, { recursive: true, force: true });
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
    expect(first.find(row => row.kind === "business")).toMatchObject({ setupStatus: "completed", label: "Legacy creator test studio 1" });
    expect(first.find(row => row.kind === "creator")).toMatchObject({ setupStatus: "in_progress", label: "Creator" });
    expect(await database!.select().from(workspaces).where(eq(workspaces.userId, account.id))).toHaveLength(2);
    expect(await database!.select().from(creatorProfiles).where(eq(creatorProfiles.workspaceId, first.find(row => row.kind === "creator")!.id))).toHaveLength(1);
  });

  it("authenticates Creator callers, rejects forged owners and foreign/wrong-kind workspace IDs", async () => {
    const owner = user(legacyOpenIds[0]!);
    const foreignAdmin = user(legacyOpenIds[1]!);
    await ensureCreatorWorkspace(owner);
    await ensureCreatorWorkspace(foreignAdmin);
    const ownerCreator = (await caller(owner).workspaces.list()).find(row => row.kind === "creator")!;
    const adminCreator = (await caller(foreignAdmin).workspaces.list()).find(row => row.kind === "creator")!;

    await expect(caller(null).creator.profile()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(caller(null).creator.saveDraft({ draft: { niche: "forged" }, step: 1, expectedRevision: 0 })).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(caller(foreignAdmin).creator.profile()).resolves.toMatchObject({ niche: null, revision: 0 });
    await expect(caller(foreignAdmin).creator.profile()).resolves.not.toEqual(await caller(owner).creator.profile());
    await expect(caller(owner).creator.saveDraft({ draft: { niche: "forged" }, step: 1, expectedRevision: 0, userId: foreignAdmin.id } as never))
      .rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(caller(foreignAdmin).workspaces.context({ workspaceId: ownerCreator.id, expectedKind: "creator" }))
      .rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(caller(owner).workspaces.context({ workspaceId: ownerCreator.id, expectedKind: "business" }))
      .rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(caller(owner).workspaces.context({ workspaceId: adminCreator.id, expectedKind: "creator" }))
      .rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(caller(owner).workspaces.chooseSetup({ choice: "creator", userId: foreignAdmin.id } as never))
      .rejects.toMatchObject({ code: "BAD_REQUEST" });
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
      await expect(caller(account).creator.saveDraft({ draft, step: 0, expectedRevision: 0 } as never))
        .rejects.toMatchObject({ code: "BAD_REQUEST" });
    }
    await expect(caller(account).creator.complete({ draft: {}, expectedRevision: 0, weekStart: "2026-12-21" }))
      .rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    await expect(caller(account).creator.complete({ draft: completeDraft, expectedRevision: 0, weekStart: "2026-12-22" }))
      .rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(caller(account).creator.planWeek({ weekStart: "2026-12-21" }))
      .rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    expect(await caller(account).creator.profile()).toMatchObject({ onboardingStatus: "in_progress", revision: 0 });
    expect(provider.requestOpenAiStructuredText).not.toHaveBeenCalled();
  });

  it("persists resumable draft revisions, rejects stale writes, and allows skipped optional fields and publishing goal zero", async () => {
    provider.requestOpenAiStructuredText.mockReset().mockResolvedValueOnce(generatedIdeas(2));
    const account = user(creatorOnlyOpenIds[0]!);
    await ensureCreatorWorkspace(account);

    const first = await caller(account).creator.saveDraft({ draft: { niche: "handmade ceramics" }, step: 1, expectedRevision: 0 });
    expect(first).toMatchObject({ niche: "handmade ceramics", onboardingStep: 1, revision: 1 });
    await expect(caller(account).creator.saveDraft({ draft: { niche: "stale replacement" }, step: 2, expectedRevision: 0 }))
      .rejects.toMatchObject({ code: "CONFLICT" });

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
    expect(second).toMatchObject({ onboardingStep: 3, revision: 2, weeklyPublishingGoal: 0 });
    expect(second.platformPreferences).toEqual([]);
    expect(second.languagePreference).toBeNull();
    expect(second.styleNotes).toBeNull();

    const completed = await caller(account).creator.complete({ draft: {}, expectedRevision: second.revision, weekStart: "2026-12-21" });
    expect(completed.profile).toMatchObject({ onboardingStatus: "completed", revision: 3, onboardingStep: 4, weeklyPublishingGoal: 0 });
    expect(completed.profile).toMatchObject({ platformPreferences: [], languagePreference: null, styleNotes: null });
    expect(completed.week).toMatchObject({ plan: { status: "ready", weekStart: "2026-12-21", expectedItemCount: 2 } });
    expect(completed.week!.ideas).toHaveLength(2);
    expect(completed.week!.ideas.every(idea => ["2026-12-22", "2026-12-24"].includes(idea.creationDate))).toBe(true);
    expect(completed.week!.ideas.every(idea => !("publishDate" in idea) && !("publishTime" in idea))).toBe(true);
    expect(provider.requestOpenAiStructuredText).toHaveBeenCalledTimes(1);
  });

  it("saves optional completion fields, completes before AI failure, retries only on request, and never replaces a ready plan", async () => {
    const account = user(creatorOnlyOpenIds[1]!);
    await ensureCreatorWorkspace(account);
    const initial = await caller(account).creator.profile();
    provider.requestOpenAiStructuredText.mockReset().mockRejectedValueOnce(new Error("simulated provider outage"));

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
    expect(failed.week).toMatchObject({ plan: { status: "retry_needed", errorCode: "generation_unavailable" }, ideas: [] });
    expect(failed.week!.plan).not.toHaveProperty("generationToken");
    expect(failed.week!.plan.leaseExpiresAt).toBeNull();
    const providerCallsAfterFailure = provider.requestOpenAiStructuredText.mock.calls.length;

    const noImplicitRetry = await caller(account).creator.planWeek({ weekStart: "2026-12-21" });
    expect(noImplicitRetry).toEqual(failed.week);
    expect(provider.requestOpenAiStructuredText).toHaveBeenCalledTimes(providerCallsAfterFailure);

    provider.requestOpenAiStructuredText.mockResolvedValueOnce(generatedIdeas(2));
    const retried = await caller(account).creator.planWeek({ weekStart: "2026-12-21", retry: true });
    expect(retried).toMatchObject({ plan: { status: "ready", expectedItemCount: 2, errorCode: null }, ideas: expect.any(Array) });
    expect(retried!.ideas).toHaveLength(2);
    expect(retried!.plan).not.toHaveProperty("generationToken");
    expect(retried!.plan.leaseExpiresAt).toBeNull();
    const originalIdeas = retried!.ideas;
    const subsequentRead = await caller(account).creator.week({ weekStart: "2026-12-21" });
    expect(subsequentRead).toEqual(retried);

    provider.requestOpenAiStructuredText.mockReset();
    const readyRevisit = await caller(account).creator.planWeek({ weekStart: "2026-12-21", retry: true });
    expect(readyRevisit).toEqual(retried);
    const duplicateComplete = await caller(account).creator.complete({
      draft: { ...completeDraft, niche: "a changed profile must not replace the saved version" },
      expectedRevision: 0,
      weekStart: "2026-12-28",
    });
    expect(duplicateComplete.profile).toEqual(failed.profile);
    expect(duplicateComplete.week).toEqual(retried);
    expect(duplicateComplete.week!.ideas).toEqual(originalIdeas);
    expect(await caller(account).creator.week({ weekStart: "2026-12-28" })).toBeNull();
    expect(provider.requestOpenAiStructuredText).not.toHaveBeenCalled();
    expect(await snapshotLegacyRows()).toEqual(legacySnapshot);
  });

  it("serializes concurrent plan calls and returns an active lease without exposing its token", async () => {
    const account = user(creatorOnlyOpenIds[2]!);
    await ensureCreatorWorkspace(account);
    provider.requestOpenAiStructuredText.mockReset().mockResolvedValueOnce(generatedIdeas(2));
    await caller(account).creator.complete({ draft: completeDraft, expectedRevision: 0, weekStart: "2026-12-21" });

    let releaseProvider!: (value: string) => void;
    const waitingResponse = new Promise<string>(resolve => { releaseProvider = resolve; });
    provider.requestOpenAiStructuredText.mockReset().mockImplementationOnce(() => waitingResponse);
    const firstGeneration = caller(account).creator.planWeek({ weekStart: "2026-12-28" });
    await vi.waitFor(() => expect(provider.requestOpenAiStructuredText).toHaveBeenCalledTimes(1));

    const concurrentCall = await caller(account).creator.planWeek({ weekStart: "2026-12-28", retry: true });
    expect(concurrentCall).toMatchObject({ plan: { status: "generating", weekStart: "2026-12-28" }, ideas: [] });
    expect(concurrentCall!.plan.leaseExpiresAt).toBeInstanceOf(Date);
    expect(concurrentCall!.plan).not.toHaveProperty("generationToken");
    expect(provider.requestOpenAiStructuredText).toHaveBeenCalledTimes(1);

    releaseProvider(generatedIdeas(2));
    const finished = await firstGeneration;
    expect(finished).toMatchObject({ plan: { status: "ready", expectedItemCount: 2 }, ideas: expect.any(Array) });
    expect(finished!.ideas).toHaveLength(2);
  });

  it("requires explicit retry for expired leases and fences an expired worker token", async () => {
    const account = user(creatorOnlyOpenIds[3]!);
    await ensureCreatorWorkspace(account);
    provider.requestOpenAiStructuredText.mockReset().mockResolvedValueOnce(generatedIdeas(2));
    await caller(account).creator.complete({ draft: completeDraft, expectedRevision: 0, weekStart: "2026-12-21" });

    const workspace = (await caller(account).workspaces.list()).find(row => row.kind === "creator")!;
    await database!.insert(creatorPlanWeeks).values({
      workspaceId: workspace.id,
      weekStart: "2027-01-04",
      status: "generating",
      expectedItemCount: 2,
      generationToken: "expired-lease-token",
      leaseExpiresAt: new Date(Date.now() - 60_000),
    });
    provider.requestOpenAiStructuredText.mockReset();

    const notRetried = await caller(account).creator.planWeek({ weekStart: "2027-01-04" });
    expect(notRetried).toMatchObject({ plan: { status: "generating", weekStart: "2027-01-04" }, ideas: [] });
    expect(notRetried!.plan).not.toHaveProperty("generationToken");
    expect(provider.requestOpenAiStructuredText).not.toHaveBeenCalled();

    let releaseProvider!: (value: string) => void;
    const waitingResponse = new Promise<string>(resolve => { releaseProvider = resolve; });
    provider.requestOpenAiStructuredText.mockImplementationOnce(() => waitingResponse);
    const explicitRetry = caller(account).creator.planWeek({ weekStart: "2027-01-04", retry: true });
    await vi.waitFor(() => expect(provider.requestOpenAiStructuredText).toHaveBeenCalledTimes(1));

    const [reserved] = await database!.select().from(creatorPlanWeeks).where(eq(creatorPlanWeeks.weekStart, "2027-01-04"));
    expect(reserved!.generationToken).toBeTruthy();
    expect(reserved!.generationToken).not.toBe("expired-lease-token");
    expect(reserved!.leaseExpiresAt!.getTime()).toBeGreaterThan(Date.now());
    await database!.update(creatorPlanWeeks).set({ generationToken: "newer-fencing-token" }).where(eq(creatorPlanWeeks.id, reserved!.id));

    releaseProvider(generatedIdeas(2));
    const oldWorkerResult = await explicitRetry;
    expect(oldWorkerResult).toMatchObject({ plan: { status: "generating", weekStart: "2027-01-04" }, ideas: [] });
    expect(oldWorkerResult!.plan).not.toHaveProperty("generationToken");
    const [fenced] = await database!.select().from(creatorPlanWeeks).where(eq(creatorPlanWeeks.id, reserved!.id));
    expect(fenced!.generationToken).toBe("newer-fencing-token");
    expect(await database!.select().from(creatorCalendarIdeas).where(eq(creatorCalendarIdeas.planWeekId, reserved!.id))).toHaveLength(0);
  });

  it("preserves every seeded Business row through Creator setup, failed generation, and retry", async () => {
    const account = user(legacyOpenIds[0]!);
    const before = await snapshotLegacyRows();
    expect(before).toEqual(legacySnapshot);
    const businessContext = await caller(account).workspaces.context({
      workspaceId: (await caller(account).workspaces.list()).find(row => row.kind === "business")!.id,
      expectedKind: "business",
    });
    expect(businessContext.profile.businessName).toBe("Legacy creator test studio 1");
    expect(await snapshotLegacyRows()).toEqual(legacySnapshot);
  });
});
