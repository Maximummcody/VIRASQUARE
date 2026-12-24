import { createHash } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { and, desc, eq, lt, sql } from "drizzle-orm";
import {
  creatorIdeaBank,
  creatorKits,
  creatorProfiles,
  type CreatorFormat,
} from "../drizzle/schema";
import { getDb } from "./db";
import { getCreatorProfileForUser } from "./creatorWorkspace";

export type CreatorIdeaInput = {
  title: string;
  objective: string;
  format: CreatorFormat;
  brief: string;
};

const notFound = () =>
  new TRPCError({
    code: "NOT_FOUND",
    message: "This Creator idea could not be found.",
  });
const conflict = (message: string) =>
  new TRPCError({ code: "CONFLICT", message });
const precondition = (message: string) =>
  new TRPCError({ code: "PRECONDITION_FAILED", message });

function canonicalIdea(idea: CreatorIdeaInput): CreatorIdeaInput {
  const normalized = {
    title: idea.title.trim(),
    objective: idea.objective.trim(),
    format: idea.format,
    brief: idea.brief.trim(),
  };
  if (
    !normalized.title ||
    normalized.title.length > 300 ||
    !normalized.objective ||
    normalized.objective.length > 100 ||
    !normalized.brief ||
    normalized.brief.length > 2000
  ) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Complete the idea within the allowed field lengths.",
    });
  }
  return normalized;
}
function hashIdea(idea: CreatorIdeaInput) {
  return createHash("sha256")
    .update(JSON.stringify(canonicalIdea(idea)))
    .digest("hex");
}
function publicRow(row: typeof creatorIdeaBank.$inferSelect) {
  const { creationHash: _creationHash, ...result } = row;
  return result;
}

async function context(userId: number) {
  // This established resolver enforces authenticated ownership and Creator-kind context.
  const profile = await getCreatorProfileForUser(userId);
  if (!profile || profile.onboardingStatus !== "completed")
    throw precondition("Continue Creator setup from your workspace first.");
  const database = await getDb();
  if (!database)
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Database is unavailable.",
    });
  return { database, workspaceId: profile.workspaceId };
}

type BankContext = Awaited<ReturnType<typeof context>>;
type Transaction = Parameters<
  Parameters<BankContext["database"]["transaction"]>[0]
>[0];

async function lockProfile(transaction: Transaction, workspaceId: number) {
  const [profile] = await transaction
    .select()
    .from(creatorProfiles)
    .where(eq(creatorProfiles.workspaceId, workspaceId))
    .limit(1)
    .for("update");
  if (!profile)
    throw precondition("Continue Creator setup from your workspace first.");
  let preferredFormats: string[] = [];
  try {
    const parsed: unknown = JSON.parse(profile.preferredFormats ?? "[]");
    if (Array.isArray(parsed))
      preferredFormats = parsed.filter(
        (item): item is string => typeof item === "string"
      );
  } catch {
    preferredFormats = [];
  }
  return preferredFormats;
}
function assertSupported(formats: string[], format: CreatorFormat) {
  if (!formats.includes(format))
    throw precondition("Choose a format from your saved Creator preferences.");
}

export async function listCreatorIdeaBank(
  userId: number,
  input: {
    status: "active" | "archived";
    search?: string;
    format?: CreatorFormat;
    limit?: number;
    cursor?: number;
  }
) {
  const { database, workspaceId } = await context(userId);
  const limit = Math.max(1, Math.min(50, input.limit ?? 20));
  const search = input.search?.trim();
  const rows = await database
    .select({ idea: creatorIdeaBank, kitId: creatorKits.id })
    .from(creatorIdeaBank)
    .leftJoin(
      creatorKits,
      and(
        eq(creatorKits.workspaceId, workspaceId),
        eq(creatorKits.userId, userId),
        eq(creatorKits.source, "idea_bank"),
        eq(creatorKits.ideaBankId, creatorIdeaBank.id),
        eq(creatorKits.ideaBankRevision, creatorIdeaBank.contentRevision)
      )
    )
    .where(
      and(
        eq(creatorIdeaBank.workspaceId, workspaceId),
        eq(creatorIdeaBank.status, input.status),
        input.format ? eq(creatorIdeaBank.format, input.format) : undefined,
        input.cursor ? lt(creatorIdeaBank.id, input.cursor) : undefined,
        search
          ? sql`(LOCATE(LOWER(${search}), LOWER(${creatorIdeaBank.title})) > 0 OR LOCATE(LOWER(${search}), LOWER(${creatorIdeaBank.objective})) > 0 OR LOCATE(LOWER(${search}), LOWER(${creatorIdeaBank.brief})) > 0)`
          : undefined
      )
    )
    .orderBy(desc(creatorIdeaBank.id))
    .limit(limit + 1);
  const items = rows.slice(0, limit);
  return {
    items: items.map(({ idea, kitId }) => ({
      ...publicRow(idea),
      kitId: kitId ?? null,
    })),
    nextCursor: rows.length > limit ? items.at(-1)!.idea.id : null,
  };
}

export async function saveCreatorIdea(
  userId: number,
  input: {
    source: "manual" | "alternative";
    idea: CreatorIdeaInput;
    requestKey: string;
  }
) {
  const { database, workspaceId } = await context(userId);
  const idea = canonicalIdea(input.idea);
  const creationHash = hashIdea(idea);
  const sourceKey =
    input.source === "manual"
      ? `manual:${input.requestKey}`
      : `alternative:${creationHash}`;
  if (sourceKey.length > 80)
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Invalid save request key.",
    });

  return database.transaction(async transaction => {
    const preferredFormats = await lockProfile(transaction, workspaceId);
    const [existing] = await transaction
      .select()
      .from(creatorIdeaBank)
      .where(
        and(
          eq(creatorIdeaBank.workspaceId, workspaceId),
          eq(creatorIdeaBank.sourceKey, sourceKey)
        )
      )
      .limit(1)
      .for("update");
    if (existing) {
      if (input.source === "manual" && existing.creationHash !== creationHash)
        throw conflict(
          "This save request key was already used for a different idea."
        );
      return { ...publicRow(existing), alreadySaved: true };
    }

    assertSupported(preferredFormats, idea.format);
    const [inserted] = await transaction.insert(creatorIdeaBank).values({
      workspaceId,
      source: input.source,
      sourceKey,
      creationHash,
      ...idea,
    });
    const [saved] = await transaction
      .select()
      .from(creatorIdeaBank)
      .where(
        and(
          eq(creatorIdeaBank.id, Number(inserted.insertId)),
          eq(creatorIdeaBank.workspaceId, workspaceId)
        )
      )
      .limit(1);
    if (!saved)
      throw new TRPCError({
        code: "INTERNAL_SERVER_ERROR",
        message: "Creator idea could not be saved.",
      });
    return { ...publicRow(saved), alreadySaved: false };
  });
}

export async function updateCreatorIdea(
  userId: number,
  input: { ideaId: number; expectedRevision: number; idea: CreatorIdeaInput }
) {
  const { database, workspaceId } = await context(userId);
  const idea = canonicalIdea(input.idea);
  return database.transaction(async transaction => {
    const preferredFormats = await lockProfile(transaction, workspaceId);
    const [row] = await transaction
      .select()
      .from(creatorIdeaBank)
      .where(
        and(
          eq(creatorIdeaBank.id, input.ideaId),
          eq(creatorIdeaBank.workspaceId, workspaceId)
        )
      )
      .limit(1)
      .for("update");
    if (!row) throw notFound();
    if (row.revision !== input.expectedRevision)
      throw conflict("This idea changed. Refresh it before saving again.");
    if (row.status !== "active")
      throw conflict("Restore this idea before editing it.");
    assertSupported(preferredFormats, idea.format);

    const changed =
      row.title !== idea.title ||
      row.objective !== idea.objective ||
      row.format !== idea.format ||
      row.brief !== idea.brief;
    await transaction
      .update(creatorIdeaBank)
      .set({
        ...idea,
        revision: row.revision + 1,
        contentRevision: row.contentRevision + (changed ? 1 : 0),
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(creatorIdeaBank.id, row.id),
          eq(creatorIdeaBank.workspaceId, workspaceId)
        )
      );
    const [saved] = await transaction
      .select()
      .from(creatorIdeaBank)
      .where(
        and(
          eq(creatorIdeaBank.id, row.id),
          eq(creatorIdeaBank.workspaceId, workspaceId)
        )
      )
      .limit(1);
    if (!saved)
      throw new TRPCError({
        code: "INTERNAL_SERVER_ERROR",
        message: "Creator idea could not be updated.",
      });
    return publicRow(saved);
  });
}

export async function setCreatorIdeaStatus(
  userId: number,
  input: {
    ideaId: number;
    expectedRevision: number;
    status: "active" | "archived";
  }
) {
  const { database, workspaceId } = await context(userId);
  return database.transaction(async transaction => {
    const preferredFormats = await lockProfile(transaction, workspaceId);
    const [row] = await transaction
      .select()
      .from(creatorIdeaBank)
      .where(
        and(
          eq(creatorIdeaBank.id, input.ideaId),
          eq(creatorIdeaBank.workspaceId, workspaceId)
        )
      )
      .limit(1)
      .for("update");
    if (!row) throw notFound();
    if (row.revision !== input.expectedRevision)
      throw conflict(
        "This idea changed. Refresh it before changing its status."
      );
    if (row.status === "archived" && input.status === "active")
      assertSupported(preferredFormats, row.format);
    if (row.status === input.status) return publicRow(row);

    await transaction
      .update(creatorIdeaBank)
      .set({
        status: input.status,
        revision: row.revision + 1,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(creatorIdeaBank.id, row.id),
          eq(creatorIdeaBank.workspaceId, workspaceId)
        )
      );
    const [saved] = await transaction
      .select()
      .from(creatorIdeaBank)
      .where(
        and(
          eq(creatorIdeaBank.id, row.id),
          eq(creatorIdeaBank.workspaceId, workspaceId)
        )
      )
      .limit(1);
    if (!saved)
      throw new TRPCError({
        code: "INTERNAL_SERVER_ERROR",
        message: "Creator idea status could not be updated.",
      });
    return publicRow(saved);
  });
}
