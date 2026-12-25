import { createHash } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { and, desc, eq, lt, sql } from "drizzle-orm";
import {
  creatorKitVersions,
  creatorKits,
  creatorProfiles,
  creatorPublications,
  type CreatorPublication,
} from "../drizzle/schema";
import type {
  CreatorPublicationListInput,
  CreatorPublicationLogInput,
} from "../shared/creatorPublications";
import { getDb } from "./db";
import { getCreatorProfileForUser } from "./creatorWorkspace";

const notFound = () =>
  new TRPCError({
    code: "NOT_FOUND",
    message:
      "This Creator publication or ready kit version could not be found.",
  });
const conflict = (message: string) =>
  new TRPCError({ code: "CONFLICT", message });
const precondition = (message: string) =>
  new TRPCError({ code: "PRECONDITION_FAILED", message });

async function context(userId: number) {
  const profile = await getCreatorProfileForUser(userId);
  if (!profile || profile.onboardingStatus !== "completed")
    throw precondition("Finish your Creator setup before logging a post.");
  const database = await getDb();
  if (!database)
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Database is unavailable.",
    });
  return { database, workspaceId: profile.workspaceId, userId };
}

type PublicationContext = Awaited<ReturnType<typeof context>>;
type Transaction = Parameters<
  Parameters<PublicationContext["database"]["transaction"]>[0]
>[0];
type PublicationRow = typeof creatorPublications.$inferSelect;

type PublicPublication = Omit<
  PublicationRow,
  "requestKey" | "creationHash" | "workspaceId" | "userId"
> & { confirmationMethod: "manual" };

function publicRow(row: PublicationRow): PublicPublication {
  const {
    requestKey: _requestKey,
    creationHash: _creationHash,
    workspaceId: _workspaceId,
    userId: _userId,
    ...result
  } = row;
  return { ...result, confirmationMethod: "manual" };
}

function normalizedPayload(input: CreatorPublicationLogInput) {
  return {
    kitId: input.kitId,
    versionId: input.versionId,
    platform: input.platform,
    publicationDate: input.publicationDate,
    postUrl: input.postUrl ?? null,
    accountLabel: input.accountLabel?.trim() || null,
  };
}

function payloadHash(input: CreatorPublicationLogInput): string {
  return createHash("sha256")
    .update(JSON.stringify(normalizedPayload(input)))
    .digest("hex");
}

async function lockProfile(transaction: Transaction, workspaceId: number) {
  const [profile] = await transaction
    .select({
      workspaceId: creatorProfiles.workspaceId,
      status: creatorProfiles.onboardingStatus,
    })
    .from(creatorProfiles)
    .where(eq(creatorProfiles.workspaceId, workspaceId))
    .limit(1)
    .for("update");
  if (!profile || profile.status !== "completed")
    throw precondition("Finish your Creator setup before logging a post.");
}

async function assertOwnedReadyVersion(
  transaction: Transaction,
  ctx: PublicationContext,
  input: Pick<CreatorPublicationLogInput, "kitId" | "versionId">
) {
  const [kit] = await transaction
    .select()
    .from(creatorKits)
    .where(
      and(
        eq(creatorKits.id, input.kitId),
        eq(creatorKits.workspaceId, ctx.workspaceId),
        eq(creatorKits.userId, ctx.userId)
      )
    )
    .limit(1)
    .for("update");
  if (!kit) throw notFound();

  const [version] = await transaction
    .select()
    .from(creatorKitVersions)
    .where(
      and(
        eq(creatorKitVersions.id, input.versionId),
        eq(creatorKitVersions.kitId, input.kitId),
        eq(creatorKitVersions.workspaceId, ctx.workspaceId)
      )
    )
    .limit(1)
    .for("update");
  if (!version) throw notFound();
  if (version.status !== "ready")
    throw precondition(
      "Only a ready Creator kit version can be logged as posted."
    );
  return { kit, version };
}

export async function logCreatorPublication(
  userId: number,
  input: CreatorPublicationLogInput
) {
  const ctx = await context(userId);
  const creationHash = payloadHash(input);
  return ctx.database.transaction(async transaction => {
    // One Creator-profile lock serializes all request keys across this workspace,
    // including simultaneous attempts against different kits.
    await lockProfile(transaction, ctx.workspaceId);

    const [existing] = await transaction
      .select()
      .from(creatorPublications)
      .where(
        and(
          eq(creatorPublications.workspaceId, ctx.workspaceId),
          eq(creatorPublications.requestKey, input.requestKey)
        )
      )
      .limit(1)
      .for("update");
    if (existing) {
      if (existing.creationHash !== creationHash)
        throw conflict(
          "This request key was already used for a different post."
        );
      return { ...publicRow(existing), alreadySaved: true };
    }

    await assertOwnedReadyVersion(transaction, ctx, input);
    const [inserted] = await transaction.insert(creatorPublications).values({
      workspaceId: ctx.workspaceId,
      userId: ctx.userId,
      kitId: input.kitId,
      versionId: input.versionId,
      platform: input.platform,
      publicationDate: input.publicationDate,
      postUrl: input.postUrl ?? null,
      accountLabel: input.accountLabel?.trim() || null,
      requestKey: input.requestKey,
      creationHash,
    });
    const [row] = await transaction
      .select()
      .from(creatorPublications)
      .where(eq(creatorPublications.id, Number(inserted.insertId)))
      .limit(1);
    if (!row) throw new Error("Creator publication could not be saved.");
    return { ...publicRow(row), alreadySaved: false };
  });
}

export async function listCreatorPublications(
  userId: number,
  input: CreatorPublicationListInput
) {
  const ctx = await context(userId);
  const { database, workspaceId } = ctx;

  if (input.kitId !== undefined) {
    const [kit] = await database
      .select({ id: creatorKits.id })
      .from(creatorKits)
      .where(
        and(
          eq(creatorKits.id, input.kitId),
          eq(creatorKits.workspaceId, workspaceId),
          eq(creatorKits.userId, userId)
        )
      )
      .limit(1);
    if (!kit) throw notFound();
  }

  if (input.versionId !== undefined) {
    const [version] = await database
      .select({
        id: creatorKitVersions.id,
        kitId: creatorKitVersions.kitId,
      })
      .from(creatorKitVersions)
      .innerJoin(
        creatorKits,
        and(
          eq(creatorKits.id, creatorKitVersions.kitId),
          eq(creatorKits.workspaceId, creatorKitVersions.workspaceId)
        )
      )
      .where(
        and(
          eq(creatorKitVersions.id, input.versionId),
          eq(creatorKitVersions.workspaceId, workspaceId),
          eq(creatorKits.userId, userId),
          input.kitId !== undefined
            ? eq(creatorKitVersions.kitId, input.kitId)
            : undefined
        )
      )
      .limit(1);
    if (!version) throw notFound();
  }

  const limit = input.limit ?? 20;
  const search = input.search?.trim();
  const rows = await database
    .select({
      publication: creatorPublications,
      kitTitle: creatorKits.title,
      format: creatorKits.format,
      versionNumber: creatorKitVersions.versionNumber,
    })
    .from(creatorPublications)
    .innerJoin(
      creatorKits,
      and(
        eq(creatorKits.id, creatorPublications.kitId),
        eq(creatorKits.workspaceId, creatorPublications.workspaceId),
        eq(creatorKits.userId, userId)
      )
    )
    .innerJoin(
      creatorKitVersions,
      and(
        eq(creatorKitVersions.id, creatorPublications.versionId),
        eq(creatorKitVersions.kitId, creatorPublications.kitId),
        eq(creatorKitVersions.workspaceId, creatorPublications.workspaceId)
      )
    )
    .where(
      and(
        eq(creatorPublications.workspaceId, workspaceId),
        input.kitId !== undefined
          ? eq(creatorPublications.kitId, input.kitId)
          : undefined,
        input.versionId !== undefined
          ? eq(creatorPublications.versionId, input.versionId)
          : undefined,
        input.platform
          ? eq(creatorPublications.platform, input.platform)
          : undefined,
        input.cursor ? lt(creatorPublications.id, input.cursor) : undefined,
        search
          ? sql`LOCATE(LOWER(${search}), LOWER(${creatorKits.title})) > 0`
          : undefined
      )
    )
    .orderBy(desc(creatorPublications.id))
    .limit(limit + 1);
  const page = rows.slice(0, limit);
  return {
    items: page.map(row => ({
      ...publicRow(row.publication),
      kitTitle: row.kitTitle,
      format: row.format,
      versionNumber: row.versionNumber,
    })),
    nextCursor: rows.length > limit ? page.at(-1)!.publication.id : null,
  };
}
