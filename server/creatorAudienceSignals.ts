import { createHash } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { and, desc, eq, inArray, lt, sql } from "drizzle-orm";
import { creatorAudienceSignals, creatorProfiles } from "../drizzle/schema";
import {
  canonicalAudienceSignal,
  type AudienceSignalCategory,
  type AudienceSignalContext,
} from "../shared/creatorAudienceSignals";
import { getDb } from "./db";
import { getCreatorProfileForUser } from "./creatorWorkspace";

const notFound = () =>
  new TRPCError({
    code: "NOT_FOUND",
    message: "This Creator audience signal could not be found.",
  });
const conflict = (message: string) =>
  new TRPCError({ code: "CONFLICT", message });
const precondition = (message: string) =>
  new TRPCError({ code: "PRECONDITION_FAILED", message });

async function context(userId: number) {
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

type SignalContext = Awaited<ReturnType<typeof context>>;
type Transaction = Parameters<
  Parameters<SignalContext["database"]["transaction"]>[0]
>[0];

type SignalStatus = "active" | "archived";
type SignalInput = {
  summary: string;
  category: AudienceSignalCategory;
  observationDate?: string | null;
};
type SignalRow = typeof creatorAudienceSignals.$inferSelect;

function publicRow(row: SignalRow) {
  const {
    requestKey: _requestKey,
    creationHash: _creationHash,
    ...result
  } = row;
  return result;
}

function canonical(input: SignalInput): AudienceSignalContext {
  const result = canonicalAudienceSignal(
    input.summary,
    input.category,
    input.observationDate
  );
  if (!result.success)
    throw new TRPCError({ code: "BAD_REQUEST", message: result.message });
  return result.data;
}

function hashSignal(input: AudienceSignalContext) {
  return createHash("sha256").update(JSON.stringify(input)).digest("hex");
}

async function lockProfile(transaction: Transaction, workspaceId: number) {
  const [profile] = await transaction
    .select()
    .from(creatorProfiles)
    .where(eq(creatorProfiles.workspaceId, workspaceId))
    .limit(1)
    .for("update");
  if (!profile || profile.onboardingStatus !== "completed")
    throw precondition("Continue Creator setup from your workspace first.");
  return profile;
}

async function lockSignal(
  transaction: Transaction,
  workspaceId: number,
  signalId: number
): Promise<SignalRow> {
  const [row] = await transaction
    .select()
    .from(creatorAudienceSignals)
    .where(
      and(
        eq(creatorAudienceSignals.id, signalId),
        eq(creatorAudienceSignals.workspaceId, workspaceId)
      )
    )
    .limit(1)
    .for("update");
  if (!row) throw notFound();
  return row;
}

export async function listCreatorAudienceSignals(
  userId: number,
  input: {
    status: SignalStatus;
    search?: string;
    category?: AudienceSignalCategory;
    limit?: number;
    cursor?: number;
  }
) {
  const { database, workspaceId } = await context(userId);
  const limit = Math.max(1, Math.min(50, input.limit ?? 20));
  const search = input.search?.trim();
  const rows = await database
    .select()
    .from(creatorAudienceSignals)
    .where(
      and(
        eq(creatorAudienceSignals.workspaceId, workspaceId),
        eq(creatorAudienceSignals.status, input.status),
        input.category
          ? eq(creatorAudienceSignals.category, input.category)
          : undefined,
        input.cursor ? lt(creatorAudienceSignals.id, input.cursor) : undefined,
        search
          ? sql`LOCATE(LOWER(${search}), LOWER(${creatorAudienceSignals.summary})) > 0`
          : undefined
      )
    )
    .orderBy(desc(creatorAudienceSignals.id))
    .limit(limit + 1);
  const items = rows.slice(0, limit);
  return {
    items: items.map(publicRow),
    nextCursor: rows.length > limit ? items.at(-1)!.id : null,
  };
}

export async function saveCreatorAudienceSignal(
  userId: number,
  input: SignalInput & { requestKey: string }
) {
  const { database, workspaceId } = await context(userId);
  const signal = canonical(input);
  const creationHash = hashSignal(signal);
  return database.transaction(async transaction => {
    await lockProfile(transaction, workspaceId);
    const [existing] = await transaction
      .select()
      .from(creatorAudienceSignals)
      .where(
        and(
          eq(creatorAudienceSignals.workspaceId, workspaceId),
          eq(creatorAudienceSignals.requestKey, input.requestKey)
        )
      )
      .limit(1)
      .for("update");
    if (existing) {
      if (existing.creationHash !== creationHash)
        throw conflict(
          "This save request key was already used for different feedback."
        );
      return { ...publicRow(existing), alreadySaved: true };
    }
    const [inserted] = await transaction.insert(creatorAudienceSignals).values({
      workspaceId,
      summary: signal.summary,
      category: signal.category,
      observationDate: signal.observationDate,
      requestKey: input.requestKey,
      creationHash,
    });
    const [row] = await transaction
      .select()
      .from(creatorAudienceSignals)
      .where(eq(creatorAudienceSignals.id, inserted.insertId))
      .limit(1);
    if (!row) throw new Error("Audience signal could not be saved.");
    return { ...publicRow(row), alreadySaved: false };
  });
}

export async function updateCreatorAudienceSignal(
  userId: number,
  input: SignalInput & { signalId: number; expectedRevision: number }
) {
  const { database, workspaceId } = await context(userId);
  const signal = canonical(input);
  return database.transaction(async transaction => {
    await lockProfile(transaction, workspaceId);
    const row = await lockSignal(transaction, workspaceId, input.signalId);
    if (row.status !== "active")
      throw precondition("Restore this signal before editing it.");
    if (row.revision !== input.expectedRevision)
      throw conflict("This signal changed. Refresh it before saving again.");
    await transaction
      .update(creatorAudienceSignals)
      .set({
        summary: signal.summary,
        category: signal.category,
        observationDate: signal.observationDate,
        revision: row.revision + 1,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(creatorAudienceSignals.id, row.id),
          eq(creatorAudienceSignals.workspaceId, workspaceId),
          eq(creatorAudienceSignals.revision, input.expectedRevision)
        )
      );
    const [updated] = await transaction
      .select()
      .from(creatorAudienceSignals)
      .where(eq(creatorAudienceSignals.id, row.id))
      .limit(1);
    if (!updated) throw notFound();
    return publicRow(updated);
  });
}

export async function setCreatorAudienceSignalStatus(
  userId: number,
  input: {
    signalId: number;
    expectedRevision: number;
    status: SignalStatus;
  }
) {
  const { database, workspaceId } = await context(userId);
  return database.transaction(async transaction => {
    await lockProfile(transaction, workspaceId);
    const row = await lockSignal(transaction, workspaceId, input.signalId);
    if (row.revision !== input.expectedRevision)
      throw conflict(
        "This signal changed. Refresh it before updating its status."
      );
    if (row.status === input.status) return publicRow(row);
    await transaction
      .update(creatorAudienceSignals)
      .set({
        status: input.status,
        revision: row.revision + 1,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(creatorAudienceSignals.id, row.id),
          eq(creatorAudienceSignals.workspaceId, workspaceId),
          eq(creatorAudienceSignals.revision, input.expectedRevision)
        )
      );
    const [updated] = await transaction
      .select()
      .from(creatorAudienceSignals)
      .where(eq(creatorAudienceSignals.id, row.id))
      .limit(1);
    if (!updated) throw notFound();
    return publicRow(updated);
  });
}

export async function deleteCreatorAudienceSignal(
  userId: number,
  input: { signalId: number; expectedRevision: number; confirm: true }
) {
  if (input.confirm !== true)
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Confirm permanent deletion of this audience signal.",
    });
  const { database, workspaceId } = await context(userId);
  return database.transaction(async transaction => {
    await lockProfile(transaction, workspaceId);
    const row = await lockSignal(transaction, workspaceId, input.signalId);
    if (row.revision !== input.expectedRevision)
      throw conflict("This signal changed. Refresh it before deleting.");
    await transaction
      .delete(creatorAudienceSignals)
      .where(
        and(
          eq(creatorAudienceSignals.id, row.id),
          eq(creatorAudienceSignals.workspaceId, workspaceId),
          eq(creatorAudienceSignals.revision, input.expectedRevision)
        )
      );
    return { deleted: true } as const;
  });
}

function validateSignalIds(ids: number[]): void {
  if (
    !Array.isArray(ids) ||
    ids.length > 3 ||
    ids.some(id => !Number.isInteger(id) || id <= 0) ||
    new Set(ids).size !== ids.length
  ) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Select up to three different saved audience signals.",
    });
  }
}

/** Resolve only explicitly selected active, owned signals while holding row locks. */
export async function resolveCreatorAudienceSignals(
  transaction: Transaction,
  workspaceId: number,
  ids: number[]
): Promise<AudienceSignalContext[]> {
  validateSignalIds(ids);
  if (ids.length === 0) return [];
  const sortedIds = [...ids].sort((a, b) => a - b);
  const rows = await transaction
    .select({
      id: creatorAudienceSignals.id,
      workspaceId: creatorAudienceSignals.workspaceId,
      summary: creatorAudienceSignals.summary,
      category: creatorAudienceSignals.category,
      observationDate: creatorAudienceSignals.observationDate,
      status: creatorAudienceSignals.status,
    })
    .from(creatorAudienceSignals)
    .where(
      and(
        eq(creatorAudienceSignals.workspaceId, workspaceId),
        inArray(creatorAudienceSignals.id, sortedIds)
      )
    )
    .orderBy(creatorAudienceSignals.id)
    .for("update");
  if (rows.length !== sortedIds.length) throw notFound();
  const byId = new Map(rows.map(row => [row.id, row]));
  const orderedRows = sortedIds.map(id => byId.get(id)!);
  const results: AudienceSignalContext[] = [];
  for (const row of orderedRows) {
    if (row.status !== "active")
      throw precondition("Restore every selected signal before using it.");
    const checked = canonicalAudienceSignal(
      row.summary,
      row.category,
      row.observationDate
    );
    if (!checked.success)
      throw precondition(
        "A selected signal needs to be corrected before it can be used."
      );
    results.push(checked.data);
  }
  return results;
}
