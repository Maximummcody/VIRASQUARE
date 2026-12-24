import { asc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import { migrate } from "drizzle-orm/mysql2/migrator";
import { createConnection } from "mysql2/promise";
import { mkdtemp, mkdir, readFile, writeFile, copyFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as schema from "../drizzle/schema";
import {
  businessProfiles,
  businessWorkspaceProfiles,
  contentActivityEvents,
  contentItems,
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
import { getBusinessProfileByUserId, getDb, upsertBusinessProfile } from "./db";
import type { TrpcContext } from "./_core/context";
import { appRouter } from "./routers";
import {
  linkExistingBusinessWorkspace,
  listWorkspaces,
  provisionWorkspaceIdentity,
  resolveWorkspaceContext,
} from "./workspaces";

const explicitlyOptedIn = process.env.VIRASQUARE_TEST_WORKSPACES === "1";

function validateIsolatedOptIn() {
  if (!explicitlyOptedIn) return;
  if (process.env.MANUS_WEBDEV_TEST_ACTIVE !== "1") {
    throw new Error("Workspace integration tests require MANUS_WEBDEV_TEST_ACTIVE=1.");
  }
  const dsn = process.env.DATABASE_URL;
  if (!dsn) throw new Error("Workspace integration tests require an injected local DATABASE_URL.");
  let hostname: string;
  try {
    hostname = new URL(dsn).hostname;
  } catch {
    throw new Error("Workspace integration tests require a valid DATABASE_URL.");
  }
  if (hostname !== "127.0.0.1" && hostname !== "localhost") {
    throw new Error(`Refusing workspace integration tests against non-local MySQL host: ${hostname}`);
  }
}

validateIsolatedOptIn();
const describeIfOptedIn = explicitlyOptedIn ? describe : describe.skip;
const fixedTime = new Date("2025-04-12T10:20:30.000Z");
const migrationLimit = 18;
const sourceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const seededOpenIds = [
  "workspace-legacy-one",
  "workspace-legacy-admin",
  "workspace-legacy-three",
  "workspace-link-owner",
  "workspace-no-profile",
  "workspace-corrupt-profile-owner",
];

type LegacyRows = {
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

describeIfOptedIn("workspaces integration (isolated MySQL)", () => {
  let connection: Awaited<ReturnType<typeof createConnection>> | undefined;
  let database: ReturnType<typeof drizzle<typeof schema>> | undefined;
  let servicePool: { promise: () => { end: () => Promise<void> } } | undefined;
  let tempMigrationDir: string | undefined;
  let userByOpenId = new Map<string, User>();
  let profileByUserId = new Map<number, typeof schema.businessProfiles.$inferSelect>();
  let legacyRowsBeforeMigration: LegacyRows;
  let businessApiBeforeMigration: { profile: unknown; library: unknown[] };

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

  async function snapshotLegacyRows(): Promise<LegacyRows> {
    if (!database) throw new Error("Migration database is not initialized.");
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

  async function seedLegacyRows() {
    if (!database) throw new Error("Migration database is not initialized.");
    await database.insert(users).values(seededOpenIds.map((openId, index) => ({
      openId,
      name: `Workspace Test ${index + 1}`,
      email: `${openId}@example.test`,
      role: index === 1 ? "admin" as const : "user" as const,
      createdAt: fixedTime,
      updatedAt: fixedTime,
      lastSignedIn: fixedTime,
    })));

    const allUsers = await database.select().from(users);
    userByOpenId = new Map(allUsers.map(row => [row.openId, row]));
    const legacyOwners = seededOpenIds.slice(0, 3).map(id => user(id));

    await database.insert(businessProfiles).values(legacyOwners.map((owner, index) => ({
      userId: owner.id,
      businessName: `Legacy Studio ${index + 1}`,
      businessType: "Handmade accessories",
      businessCategory: "accessories" as const,
      targetAudience: `Customers of legacy owner ${index + 1}`,
      customerMarket: "Nigeria",
      contentPillars: JSON.stringify(["Education", "Trust"]),
      postingGoal: "Help customers choose confidently",
      weeklyPostGoal: 3,
      brandVoice: "Warm and direct",
      brandLogoKey: `legacy/${index + 1}/logo.png`,
      brandLogoUrl: `https://example.test/legacy/${index + 1}/logo.png`,
      brandPrimaryColor: "#123456",
      brandAccentColor: "#abcdef",
      defaultCta: "Send a message to order.",
      instagramHandle: `legacy_${index + 1}`,
      closingSignature: "Made with care",
      businessContext: JSON.stringify({ differentiator: `legacy-${index + 1}` }),
      businessContextStatus: "completed" as const,
      productInviteStatus: "dismissed" as const,
      isOnboarded: true,
      createdAt: fixedTime,
      updatedAt: fixedTime,
    })));

    const profiles = await database.select().from(businessProfiles).orderBy(asc(businessProfiles.id));
    profileByUserId = new Map(profiles.map(profile => [profile.userId, profile]));
    await database.insert(products).values(legacyOwners.map((owner, index) => ({
      userId: owner.id,
      name: `Legacy product ${index + 1}`,
      price: `${(index + 1) * 10}`,
      currency: "NGN",
      details: "A saved legacy product record.",
      productCategory: "accessories",
      bestFor: "Everyday use",
      choiceReasons: "Durable and carefully made",
      buyerNote: "Ask us for sizing.",
      categoryDetails: "Hand-finished",
      imageKey: `legacy/${index + 1}/product.jpg`,
      imageUrl: `https://example.test/legacy/${index + 1}/product.jpg`,
      archiveStatus: "active" as const,
      createdAt: fixedTime,
      updatedAt: fixedTime,
    })));

    const productRows = await database.select().from(products).orderBy(asc(products.id));
    const contents = legacyOwners.map((owner, index) => {
      const profile = profileByUserId.get(owner.id)!;
      const product = productRows.find(row => row.userId === owner.id)!;
      return {
        userId: owner.id,
        profileId: profile.id,
        productId: product.id,
        entryType: "calendar" as const,
        plannedFor: `2025-04-${String(12 + index).padStart(2, "0")}`,
        title: `Unchanged legacy content ${index + 1}`,
        objective: "Build trust",
        format: "carousel" as const,
        brief: "Preserve this existing post and its legacy profile reference.",
        caption: `Legacy caption ${index + 1}`,
        hashtags: JSON.stringify([`#legacy${index + 1}`]),
        carouselSlides: JSON.stringify([{ heading: "A saved slide", body: "Legacy copy." }]),
        requiresProduct: true,
        preparationNote: "Keep the saved product details.",
        status: "completed" as const,
        lifecycleStatus: "posted" as const,
        postedAt: fixedTime,
        feedbackOutcome: "orders" as const,
        feedbackNote: "A preserved legacy result.",
        generationSource: "starter" as const,
        completedAt: fixedTime,
        createdAt: fixedTime,
        updatedAt: fixedTime,
      };
    });
    await database.insert(contentItems).values(contents);

    await database.insert(productMedia).values(productRows.map((product, index) => ({
      productId: product.id,
      role: "primary" as const,
      sortOrder: 0,
      storageKey: `legacy/${index + 1}/product.jpg`,
      url: `https://example.test/legacy/${index + 1}/product.jpg`,
      mimeType: "image/jpeg",
      createdAt: fixedTime,
      updatedAt: fixedTime,
    })));

    const contentRows = await database.select().from(contentItems).orderBy(asc(contentItems.id));
    await database.insert(visualDeliverables).values(legacyOwners.map((owner, index) => ({
      userId: owner.id,
      contentItemId: contentRows.find(row => row.userId === owner.id)!.id,
      productId: productRows.find(row => row.userId === owner.id)!.id,
      type: "carousel" as const,
      title: `Legacy visual ${index + 1}`,
      aspectRatio: "4:5",
      generationMode: "standard" as const,
      status: "ready" as const,
      createdAt: fixedTime,
      updatedAt: fixedTime,
    })));

    const visualRows = await database.select().from(visualDeliverables).orderBy(asc(visualDeliverables.id));
    await database.insert(visualSlides).values(visualRows.map((visual, index) => ({
      deliverableId: visual.id,
      slideNumber: 1,
      heading: `Legacy slide ${index + 1}`,
      body: "This slide is historical data.",
      eyebrow: "Saved before workspaces",
      footer: "No changes expected",
      cardType: "guide" as const,
      sourceMode: "template" as const,
      assetKey: `legacy/${index + 1}/visual.png`,
      assetUrl: `https://example.test/legacy/${index + 1}/visual.png`,
      createdAt: fixedTime,
      updatedAt: fixedTime,
    })));
    const slideRows = await database.select().from(visualSlides).orderBy(asc(visualSlides.id));

    await database.insert(contentActivityEvents).values(contentRows.map((content, index) => ({
      userId: content.userId,
      contentItemId: content.id,
      deliverableId: visualRows.find(row => row.userId === content.userId)!.id,
      eventType: "generated" as const,
      metadata: JSON.stringify({ source: `legacy-${index + 1}` }),
      createdAt: fixedTime,
    })));

    await database.insert(socialAccounts).values(legacyOwners.map((owner, index) => ({
      userId: owner.id,
      platform: "instagram" as const,
      externalAccountId: `legacy-instagram-${index + 1}`,
      accountName: `Legacy Instagram ${index + 1}`,
      username: `legacy_${index + 1}`,
      encryptedAccessToken: `test-token-${index + 1}`,
      connectionStatus: "connected" as const,
      connectedAt: fixedTime,
      createdAt: fixedTime,
      updatedAt: fixedTime,
    })));

    const accountRows = await database.select().from(socialAccounts).orderBy(asc(socialAccounts.id));
    await database.insert(socialPublishAttempts).values(legacyOwners.map((owner, index) => ({
      userId: owner.id,
      socialAccountId: accountRows.find(row => row.userId === owner.id)!.id,
      contentItemId: contentRows.find(row => row.userId === owner.id)!.id,
      deliverableId: visualRows.find(row => row.userId === owner.id)!.id,
      visualSlideId: slideRows.find(row => row.deliverableId === visualRows.find(visual => visual.userId === owner.id)!.id)!.id,
      platform: "instagram" as const,
      status: "published" as const,
      captionSnapshot: `Preserved published caption ${index + 1}`,
      assetKey: `legacy/${index + 1}/posted.jpg`,
      assetUrl: `https://example.test/legacy/${index + 1}/posted.jpg`,
      isAiGenerated: false,
      idempotencyKey: `legacy-attempt-${index + 1}`,
      providerPostId: `legacy-post-${index + 1}`,
      providerPermalink: `https://example.test/posts/${index + 1}`,
      requestedAt: fixedTime,
      publishedAt: fixedTime,
      createdAt: fixedTime,
      updatedAt: fixedTime,
    })));
  }

  async function writeMigrationJournal(entries: Array<Record<string, unknown>>) {
    if (!tempMigrationDir) throw new Error("Temporary migration directory is not initialized.");
    await mkdir(path.join(tempMigrationDir, "meta"), { recursive: true });
    await writeFile(path.join(tempMigrationDir, "meta", "_journal.json"), JSON.stringify({
      version: "7",
      dialect: "mysql",
      entries,
    }, null, 2));
  }

  beforeAll(async () => {
    const dsn = process.env.DATABASE_URL;
    if (!dsn) throw new Error("DATABASE_URL disappeared after opt-in validation.");
    connection = await createConnection(dsn);
    database = drizzle(connection, { schema, mode: "default" });

    const sourceMigrations = path.join(sourceRoot, "drizzle");
    const journal = JSON.parse(await readFile(path.join(sourceMigrations, "meta", "_journal.json"), "utf8")) as {
      version: string;
      dialect: string;
      entries: Array<{ idx: number; tag: string; [key: string]: unknown }>;
    };
    const existingEntries = journal.entries.filter(entry => entry.idx < migrationLimit);
    const workspaceEntry = journal.entries.find(entry => entry.idx === migrationLimit);
    if (!existingEntries.some(entry => entry.idx === 17) || !workspaceEntry) {
      throw new Error("Expected migration history through 0017 and the 0018 workspace migration.");
    }

    tempMigrationDir = await mkdtemp(path.join(tmpdir(), "virasquare-workspaces-migrations-"));
    for (const entry of existingEntries) {
      await copyFile(path.join(sourceMigrations, `${entry.tag}.sql`), path.join(tempMigrationDir, `${entry.tag}.sql`));
    }
    await writeMigrationJournal(existingEntries);
    await migrate(database, { migrationsFolder: tempMigrationDir });

    await seedLegacyRows();
    expect(profileByUserId.size).toBe(3);
    legacyRowsBeforeMigration = await snapshotLegacyRows();

    const firstOwner = user(seededOpenIds[0]!);
    const firstCaller = caller(firstOwner);
    servicePool = (await getDb())?.$client as unknown as { promise: () => { end: () => Promise<void> } } | undefined;
    const directProfile = await getBusinessProfileByUserId(firstOwner.id);
    expect(directProfile?.id).toBe(profileByUserId.get(firstOwner.id)?.id);
    businessApiBeforeMigration = {
      profile: await firstCaller.virasquare.profile(),
      library: await firstCaller.virasquare.library(),
    };
    expect(businessApiBeforeMigration.library).toHaveLength(1);

    await copyFile(
      path.join(sourceMigrations, `${workspaceEntry.tag}.sql`),
      path.join(tempMigrationDir, `${workspaceEntry.tag}.sql`),
    );
    await writeMigrationJournal([...existingEntries, workspaceEntry]);
    await migrate(database, { migrationsFolder: tempMigrationDir });

    const legacyRowsAfterMigration = await snapshotLegacyRows();
    expect(legacyRowsAfterMigration).toEqual(legacyRowsBeforeMigration);

    const workspaceRows = await database.select().from(workspaces).orderBy(asc(workspaces.id));
    const profileLinks = await database.select().from(businessWorkspaceProfiles).orderBy(asc(businessWorkspaceProfiles.workspaceId));
    expect(workspaceRows).toHaveLength(3);
    expect(profileLinks).toHaveLength(3);
    for (const profile of legacyRowsBeforeMigration.profiles as Array<typeof schema.businessProfiles.$inferSelect>) {
      const owner = userByOpenId.get(seededOpenIds.find(id => userByOpenId.get(id)?.id === profile.userId)!);
      expect(owner).toBeDefined();
      const [workspace] = workspaceRows.filter(row => row.userId === profile.userId && row.kind === "business");
      expect(workspace).toBeDefined();
      expect(profileLinks).toContainEqual({ workspaceId: workspace!.id, businessProfileId: profile.id });
    }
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

  it("keeps existing Business profile and Library APIs independent of workspace tables", async () => {
    const account = user(seededOpenIds[0]!);
    const after = caller(account);
    expect(await getBusinessProfileByUserId(account.id)).toEqual(profileByUserId.get(account.id));
    await expect(after.virasquare.profile()).resolves.toEqual(businessApiBeforeMigration.profile);
    await expect(after.virasquare.library()).resolves.toEqual(businessApiBeforeMigration.library);
    await expect(after.virasquare.products()).resolves.toHaveLength(1);
  });

  it("serves authenticated workspace reads and rejects unauthenticated or owner-overridden calls", async () => {
    const account = user(seededOpenIds[0]!);
    const business = (await listWorkspaces(account.id)).find(row => row.kind === "business");
    expect(business).toBeDefined();
    await expect(caller(null).workspaces.list()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(caller(null).workspaces.context({ workspaceId: business!.id, expectedKind: "business" }))
      .rejects.toMatchObject({ code: "UNAUTHORIZED" });
    const forged = { workspaceId: business!.id, expectedKind: "business" as const, userId: user(seededOpenIds[1]!).id };
    await expect(caller(account).workspaces.context(forged as never)).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("denies foreign workspace IDs even for an admin and enforces the expected workspace kind", async () => {
    const owner = user(seededOpenIds[0]!);
    const admin = user(seededOpenIds[1]!);
    const ownerBusiness = (await listWorkspaces(owner.id)).find(row => row.kind === "business")!;
    const adminBusiness = (await listWorkspaces(admin.id)).find(row => row.kind === "business")!;
    await expect(caller(admin).workspaces.context({ workspaceId: ownerBusiness.id, expectedKind: "business" }))
      .rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(resolveWorkspaceContext(admin.id, ownerBusiness.id, "business"))
      .rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(caller(owner).workspaces.context({ workspaceId: ownerBusiness.id, expectedKind: "creator" }))
      .rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(caller(owner).workspaces.context({ workspaceId: adminBusiness.id, expectedKind: "business" }))
      .rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("allows same-owner Business and Creator identities without Creator resolving a Business profile", async () => {
    const account = user(seededOpenIds[0]!);
    const legacyProfile = profileByUserId.get(account.id)!;
    const creator = await provisionWorkspaceIdentity(account.id, "creator");
    const businessContext = await resolveWorkspaceContext(account.id, (await listWorkspaces(account.id)).find(row => row.kind === "business")!.id, "business");
    const creatorContext = await resolveWorkspaceContext(account.id, creator.id, "creator");
    expect(businessContext.profile.id).toBe(legacyProfile.id);
    expect(creatorContext).toMatchObject({ workspace: { id: creator.id, kind: "creator" }, profile: null });
    await expect(resolveWorkspaceContext(account.id, creator.id, "business")).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("makes repeated and concurrent provisioning idempotent without changing Business profile data", async () => {
    const account = user(seededOpenIds[2]!);
    const originalProfile = profileByUserId.get(account.id)!;
    const [businessA, businessB, ...creators] = await Promise.all([
      provisionWorkspaceIdentity(account.id, "business"),
      provisionWorkspaceIdentity(account.id, "business"),
      provisionWorkspaceIdentity(account.id, "creator"),
      provisionWorkspaceIdentity(account.id, "creator"),
      provisionWorkspaceIdentity(account.id, "creator"),
      provisionWorkspaceIdentity(account.id, "creator"),
    ]);
    expect(businessA!.id).toBe(businessB!.id);
    expect(new Set(creators.map(workspace => workspace.id)).size).toBe(1);
    expect(await listWorkspaces(account.id)).toHaveLength(2);
    expect(await getBusinessProfileByUserId(account.id)).toEqual(originalProfile);
    expect((await resolveWorkspaceContext(account.id, businessA!.id, "business")).profile).toEqual(originalProfile);
  });

  it("links only existing profiles and rejects a corrupt foreign-profile link", async () => {
    const linkOwner = user(seededOpenIds[3]!);
    const missingOwner = user(seededOpenIds[4]!);
    const foreignProfileOwner = user(seededOpenIds[5]!);

    await expect(linkExistingBusinessWorkspace(missingOwner.id)).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });

    const newProfile = await upsertBusinessProfile({
      userId: linkOwner.id,
      businessName: "New legacy Business profile",
      businessType: "Independent studio",
      businessCategory: "other",
      targetAudience: "Small businesses seeking practical content help",
      customerMarket: "Nigeria",
      contentPillars: JSON.stringify(["Useful advice", "Trust"]),
      postingGoal: "Build a useful content habit",
      weeklyPostGoal: 2,
      brandVoice: "Clear and helpful",
      isOnboarded: true,
    });
    const linked = await linkExistingBusinessWorkspace(linkOwner.id);
    expect(linked.profile.id).toBe(newProfile.id);
    expect(linked.workspace.kind).toBe("business");
    expect((await resolveWorkspaceContext(linkOwner.id, linked.workspace.id, "business")).profile.id).toBe(newProfile.id);
    expect(await database!.select().from(businessProfiles).where(eq(businessProfiles.userId, linkOwner.id))).toHaveLength(1);

    const foreignProfile = await upsertBusinessProfile({
      userId: foreignProfileOwner.id,
      businessName: "A different account profile",
      businessType: "Independent studio",
      businessCategory: "other",
      targetAudience: "People who value useful, thoughtful services",
      customerMarket: "Nigeria",
      contentPillars: JSON.stringify(["Education", "Service"]),
      postingGoal: "Share helpful ideas",
      weeklyPostGoal: 3,
      brandVoice: "Warm and direct",
      isOnboarded: true,
    });
    const orphanBusiness = await provisionWorkspaceIdentity(missingOwner.id, "business");
    await database!.insert(businessWorkspaceProfiles).values({
      workspaceId: orphanBusiness.id,
      businessProfileId: foreignProfile.id,
    });
    await expect(resolveWorkspaceContext(missingOwner.id, orphanBusiness.id, "business"))
      .rejects.toMatchObject({ code: "PRECONDITION_FAILED" });

    // Invalid linkage must be refused even when the identity is Creator, not ignored.
    await database!.delete(businessWorkspaceProfiles)
      .where(eq(businessWorkspaceProfiles.workspaceId, orphanBusiness.id));
    const corruptCreator = await provisionWorkspaceIdentity(missingOwner.id, "creator");
    await database!.insert(businessWorkspaceProfiles).values({
      workspaceId: corruptCreator.id,
      businessProfileId: foreignProfile.id,
    });
    await expect(caller(missingOwner).workspaces.context({ workspaceId: corruptCreator.id, expectedKind: "creator" }))
      .rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
  });

  it("deleting a workspace or its link never deletes the existing Business profile or content", async () => {
    const first = user(seededOpenIds[0]!);
    const third = user(seededOpenIds[2]!);
    const firstWorkspace = (await listWorkspaces(first.id)).find(row => row.kind === "business")!;
    const thirdWorkspace = (await listWorkspaces(third.id)).find(row => row.kind === "business")!;
    const firstProfile = profileByUserId.get(first.id)!;
    const thirdProfile = profileByUserId.get(third.id)!;
    const firstContent = (legacyRowsBeforeMigration.content as Array<typeof schema.contentItems.$inferSelect>).find(row => row.userId === first.id)!;
    const thirdContent = (legacyRowsBeforeMigration.content as Array<typeof schema.contentItems.$inferSelect>).find(row => row.userId === third.id)!;

    await database!.delete(businessWorkspaceProfiles).where(eq(businessWorkspaceProfiles.workspaceId, firstWorkspace.id));
    expect(await database!.select().from(businessProfiles).where(eq(businessProfiles.id, firstProfile.id))).toHaveLength(1);
    expect(await database!.select().from(contentItems).where(eq(contentItems.id, firstContent.id))).toEqual([firstContent]);

    await database!.delete(workspaces).where(eq(workspaces.id, thirdWorkspace.id));
    expect(await database!.select().from(businessWorkspaceProfiles).where(eq(businessWorkspaceProfiles.workspaceId, thirdWorkspace.id))).toHaveLength(0);
    expect(await database!.select().from(businessProfiles).where(eq(businessProfiles.id, thirdProfile.id))).toHaveLength(1);
    expect(await database!.select().from(contentItems).where(eq(contentItems.id, thirdContent.id))).toEqual([thirdContent]);
  });
});
