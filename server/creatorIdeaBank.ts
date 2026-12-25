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
import {
  getCreatorProfileForUser,
  serializeCreatorProfile,
} from "./creatorWorkspace";
import type { CreatorPlanContext } from "./creatorAi";
import {
  developCreatorIdea,
  refineCreatorIdea,
} from "./creatorIdeaDevelopmentAi";
import { resolveCreatorAudienceSignals } from "./creatorAudienceSignals";
import {
  createSelectionProof,
  verifySelectionProof,
} from "./creatorIdeaSelectionProof";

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
function requireIdeaFields(
  row: typeof creatorIdeaBank.$inferSelect
): CreatorIdeaInput {
  if (!row.title || !row.objective || !row.format || !row.brief)
    throw precondition(
      "This raw thought must be developed and selected before using structured idea actions."
    );
  return {
    title: row.title,
    objective: row.objective,
    format: row.format,
    brief: row.brief,
  };
}
function canonicalThought(value: string) {
  if (!value.trim() || value.length > 4000)
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Enter a thought within 4000 characters.",
    });
  return value;
}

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
  return { profile, preferredFormats };
}
function assertSupported(formats: string[], format: CreatorFormat) {
  if (!formats.includes(format))
    throw precondition("Choose a format from your saved Creator preferences.");
}
function creatorAiProfile(
  profile: typeof creatorProfiles.$inferSelect
): CreatorPlanContext {
  if (
    profile.onboardingStatus !== "completed" ||
    !profile.niche ||
    !profile.intendedAudience ||
    !profile.creatorGoal ||
    !profile.showUpModes ||
    !profile.preferredFormats
  )
    throw precondition("Finish your Creator setup before developing ideas.");
  const ready = serializeCreatorProfile(profile);
  if (!ready.showUpModes.length || !ready.preferredFormats.length)
    throw precondition("Finish your Creator setup before developing ideas.");
  return {
    niche: ready.niche!,
    intendedAudience: ready.intendedAudience!,
    creatorGoal: ready.creatorGoal!,
    showUpModes: ready.showUpModes,
    preferredFormats: ready.preferredFormats,
    platformPreferences: ready.platformPreferences,
    languagePreference: ready.languagePreference,
    styleNotes: ready.styleNotes,
  };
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
          ? sql`(LOCATE(LOWER(${search}), LOWER(COALESCE(${creatorIdeaBank.title}, ''))) > 0 OR LOCATE(LOWER(${search}), LOWER(COALESCE(${creatorIdeaBank.objective}, ''))) > 0 OR LOCATE(LOWER(${search}), LOWER(COALESCE(${creatorIdeaBank.brief}, ''))) > 0 OR LOCATE(LOWER(${search}), LOWER(COALESCE(${creatorIdeaBank.rawThought}, ''))) > 0)`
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
    const { preferredFormats } = await lockProfile(transaction, workspaceId);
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
      if (
        input.source === "manual" &&
        (existing.entryType !== "structured" ||
          existing.creationHash !== creationHash)
      )
        throw conflict(
          "This save request key was already used for a different idea."
        );
      return { ...publicRow(existing), alreadySaved: true };
    }
    assertSupported(preferredFormats, idea.format);
    const [inserted] = await transaction.insert(creatorIdeaBank).values({
      workspaceId,
      source: input.source,
      entryType: "structured",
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
    const { preferredFormats } = await lockProfile(transaction, workspaceId);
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
    if (row.entryType === "raw_thought")
      throw precondition("Edit a raw thought using updateThought.");
    requireIdeaFields(row);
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
    const { preferredFormats } = await lockProfile(transaction, workspaceId);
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
    if (
      row.status === "archived" &&
      input.status === "active" &&
      row.entryType !== "raw_thought"
    )
      assertSupported(preferredFormats, requireIdeaFields(row).format);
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

export async function saveCreatorThought(
  userId: number,
  input: { thought: string; requestKey: string }
) {
  const { database, workspaceId } = await context(userId);
  const thought = canonicalThought(input.thought);
  const creationHash = createHash("sha256").update(thought).digest("hex");
  const sourceKey = `manual:${input.requestKey}`;
  return database.transaction(async transaction => {
    await lockProfile(transaction, workspaceId);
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
      if (
        existing.entryType !== "raw_thought" ||
        existing.creationHash !== creationHash
      )
        throw conflict(
          "This save request key was already used for different content."
        );
      return { ...publicRow(existing), alreadySaved: true };
    }
    const [inserted] = await transaction.insert(creatorIdeaBank).values({
      workspaceId,
      source: "manual",
      entryType: "raw_thought",
      sourceKey,
      creationHash,
      rawThought: thought,
      title: null,
      objective: null,
      format: null,
      brief: null,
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
        message: "Creator thought could not be saved.",
      });
    return { ...publicRow(saved), alreadySaved: false };
  });
}

export async function updateCreatorThought(
  userId: number,
  input: { ideaId: number; expectedRevision: number; thought: string }
) {
  const { database, workspaceId } = await context(userId);
  const thought = canonicalThought(input.thought);
  return database.transaction(async transaction => {
    await lockProfile(transaction, workspaceId);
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
    if (row.entryType !== "raw_thought")
      throw precondition("Only raw thoughts can be edited with updateThought.");
    if (row.revision !== input.expectedRevision)
      throw conflict("This thought changed. Refresh it before saving again.");
    if (row.status !== "active")
      throw conflict("Restore this thought before editing it.");
    const changed = row.rawThought !== thought;
    await transaction
      .update(creatorIdeaBank)
      .set({
        rawThought: thought,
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
        message: "Creator thought could not be updated.",
      });
    return publicRow(saved);
  });
}

async function lockedProviderContext(
  transaction: Transaction,
  workspaceId: number,
  ideaId: number,
  expectedRevision: number,
  format: CreatorFormat,
  expectedEntryType: "raw_thought" | "developed"
) {
  const { profile, preferredFormats } = await lockProfile(
    transaction,
    workspaceId
  );
  const [row] = await transaction
    .select()
    .from(creatorIdeaBank)
    .where(
      and(
        eq(creatorIdeaBank.id, ideaId),
        eq(creatorIdeaBank.workspaceId, workspaceId)
      )
    )
    .limit(1)
    .for("update");
  if (!row) throw notFound();
  if (row.revision !== expectedRevision)
    throw conflict(
      "This idea changed. Refresh it before requesting development."
    );
  if (row.status !== "active")
    throw precondition("Restore this idea before requesting development.");
  if (row.entryType !== expectedEntryType)
    throw precondition(
      expectedEntryType === "raw_thought"
        ? "Only raw thoughts can be developed."
        : "Only developed ideas can be refined."
    );
  if (expectedEntryType === "developed" && row.format !== format)
    throw precondition("Refine this idea in its current saved format.");
  assertSupported(preferredFormats, format);
  const aiProfile = creatorAiProfile(profile);
  assertSupported(aiProfile.preferredFormats, format);
  return { row, aiProfile };
}

export async function developCreatorThought(
  userId: number,
  input: {
    ideaId: number;
    expectedRevision: number;
    format: CreatorFormat;
    signalIds?: number[];
  }
) {
  const { database, workspaceId } = await context(userId);
  const validated = await database.transaction(async transaction => {
    const { row, aiProfile } = await lockedProviderContext(
      transaction,
      workspaceId,
      input.ideaId,
      input.expectedRevision,
      input.format,
      "raw_thought"
    );
    if (!row.rawThought)
      throw precondition(
        "This raw thought is empty; add your thought before developing it."
      );
    const audienceSignals = input.signalIds?.length
      ? await resolveCreatorAudienceSignals(
          transaction,
          workspaceId,
          input.signalIds
        )
      : [];
    return { aiProfile, thought: row.rawThought, audienceSignals };
  });
  // Validation is serialized under the profile and row locks; release both before awaiting the provider.
  const response = await developCreatorIdea(
    validated.aiProfile,
    validated.thought,
    input.format,
    validated.audienceSignals
  );
  return {
    ...response,
    selectionProofs: response.ideas.map(idea =>
      createSelectionProof({
        userId,
        workspaceId,
        thoughtId: input.ideaId,
        revision: input.expectedRevision,
        idea,
      })
    ),
  };
}

export async function selectDevelopedCreatorIdea(
  userId: number,
  input: {
    thoughtId: number;
    expectedRevision: number;
    idea: CreatorIdeaInput;
    requestKey: string;
    selectionProof: string;
  }
) {
  const { database, workspaceId } = await context(userId);
  const idea = canonicalIdea(input.idea);
  const sourceKey = `developed:${input.thoughtId}:${input.expectedRevision}:${input.requestKey}`;
  if (sourceKey.length > 80)
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Invalid selection request key.",
    });
  const creationHash = hashIdea(idea);
  return database.transaction(async transaction => {
    const { preferredFormats } = await lockProfile(transaction, workspaceId);
    const [thought] = await transaction
      .select()
      .from(creatorIdeaBank)
      .where(
        and(
          eq(creatorIdeaBank.id, input.thoughtId),
          eq(creatorIdeaBank.workspaceId, workspaceId)
        )
      )
      .limit(1)
      .for("update");
    if (!thought) throw notFound();
    if (thought.entryType !== "raw_thought")
      throw precondition("Select directions only from a raw thought.");
    if (thought.status !== "active")
      throw precondition(
        "Restore this thought before selecting a developed idea."
      );
    if (thought.revision !== input.expectedRevision)
      throw conflict(
        "This thought changed. Refresh it before selecting a direction."
      );
    verifySelectionProof(
      {
        userId,
        workspaceId,
        thoughtId: thought.id,
        revision: thought.revision,
        idea,
      },
      input.selectionProof
    );
    assertSupported(preferredFormats, idea.format);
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
      if (existing.creationHash !== creationHash)
        throw conflict(
          "This selection request key was already used for a different idea."
        );
      return { ...publicRow(existing), alreadySaved: true };
    }
    const [inserted] = await transaction.insert(creatorIdeaBank).values({
      workspaceId,
      source: "developed",
      entryType: "developed",
      sourceKey,
      creationHash,
      ...idea,
      rawThought: null,
      sourceIdeaId: thought.id,
      sourceIdeaRevision: thought.revision,
      sourceThoughtSnapshot: thought.rawThought,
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
        message: "Developed idea could not be saved.",
      });
    return { ...publicRow(saved), alreadySaved: false };
  });
}

export async function refineCreatorDevelopedIdea(
  userId: number,
  input: { ideaId: number; expectedRevision: number; idea: CreatorIdeaInput }
) {
  const { database, workspaceId } = await context(userId);
  const idea = canonicalIdea(input.idea);
  const validated = await database.transaction(async transaction => {
    const { row, aiProfile } = await lockedProviderContext(
      transaction,
      workspaceId,
      input.ideaId,
      input.expectedRevision,
      idea.format,
      "developed"
    );
    requireIdeaFields(row);
    if (row.sourceThoughtSnapshot === null)
      throw precondition(
        "This developed idea has no original thought snapshot to refine from."
      );
    return { aiProfile, sourceThoughtSnapshot: row.sourceThoughtSnapshot };
  });
  // Refinement is transient; only the returned strict idea is exposed and the saved row is unchanged.
  return refineCreatorIdea(
    validated.aiProfile,
    validated.sourceThoughtSnapshot,
    idea,
    idea.format
  );
}
