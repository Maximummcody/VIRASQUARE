import { createHash, randomUUID } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { and, asc, desc, eq, gt, inArray, lt } from "drizzle-orm";
import {
  creatorCalendarIdeas,
  creatorIdeaBank,
  creatorKits,
  creatorKitVersions,
  creatorKitSlides,
  creatorProfiles,
  type CreatorFormat,
  type CreatorKitVersion,
} from "../drizzle/schema";
import { getDb } from "./db";
import { getCreatorProfileForUser } from "./creatorWorkspace";
import type { CreatorPlanContext } from "./creatorAi";
import {
  generateCreatorAlternatives,
  generateCreatorShortVideoKit,
  type CreatorKitIdea,
  type CreatorKitOutput,
} from "./creatorKitAi";
import { generateCreatorCarouselKit } from "./creatorCarouselAi";
import {
  carouselOutputSchema,
  renderCreatorCarouselSlide,
  type CreatorCarouselOutput,
} from "../shared/creatorCarousel";

export type CreatorKitSource =
  | { source: "calendar"; ideaId: number }
  | { source: "alternative"; idea: CreatorKitIdea }
  | { source: "idea_bank"; ideaId: number; expectedRevision: number };
const leaseMs = 120_000;
const notFound = () =>
  new TRPCError({
    code: "NOT_FOUND",
    message: "This Creator kit or idea could not be found.",
  });
const conflict = (message: string) =>
  new TRPCError({ code: "CONFLICT", message });

async function context(userId: number) {
  // This established resolver also rejects an invalid Business link or wrong workspace kind.
  const profile = await getCreatorProfileForUser(userId);
  if (
    !profile ||
    profile.onboardingStatus !== "completed" ||
    !profile.niche ||
    !profile.intendedAudience ||
    !profile.creatorGoal ||
    !profile.showUpModes.length
  ) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "Finish your Creator setup before creating kits.",
    });
  }
  const database = await getDb();
  if (!database)
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Database is unavailable.",
    });
  const aiProfile: CreatorPlanContext = {
    niche: profile.niche,
    intendedAudience: profile.intendedAudience,
    creatorGoal: profile.creatorGoal,
    showUpModes: profile.showUpModes,
    preferredFormats: profile.preferredFormats,
    platformPreferences: profile.platformPreferences,
    languagePreference: profile.languagePreference,
    styleNotes: profile.styleNotes,
  };
  return { database, workspaceId: profile.workspaceId, userId, aiProfile };
}

function publicVersion(version: CreatorKitVersion) {
  const {
    generationToken: _token,
    requestKey: _request,
    profileSnapshot: _profile,
    ...result
  } = version;
  return result;
}
function latestVersions(
  versions: Array<{
    id: number;
    versionNumber: number;
    status: "generating" | "ready" | "retry_needed";
    errorCode: string | null;
    leaseExpiresAt: Date | null;
  }>
) {
  const latest = versions[0];
  const ready = versions.find(version => version.status === "ready");
  return {
    latestVersion: latest
      ? {
          id: latest.id,
          versionNumber: latest.versionNumber,
          status: latest.status,
          errorCode: latest.errorCode,
          leaseExpiresAt: latest.leaseExpiresAt,
        }
      : null,
    latestReadyVersion: ready
      ? { id: ready.id, versionNumber: ready.versionNumber }
      : null,
  };
}

export async function getCreatorKit(userId: number, kitId: number) {
  const { database, workspaceId } = await context(userId);
  const [kit] = await database
    .select()
    .from(creatorKits)
    .where(
      and(
        eq(creatorKits.id, kitId),
        eq(creatorKits.workspaceId, workspaceId),
        eq(creatorKits.userId, userId)
      )
    )
    .limit(1);
  if (!kit) throw notFound();
  const versions = await database
    .select()
    .from(creatorKitVersions)
    .where(
      and(
        eq(creatorKitVersions.kitId, kitId),
        eq(creatorKitVersions.workspaceId, workspaceId)
      )
    )
    .orderBy(desc(creatorKitVersions.versionNumber));
  const slides = versions.length
    ? await database
        .select()
        .from(creatorKitSlides)
        .where(
          and(
            eq(creatorKitSlides.workspaceId, workspaceId),
            eq(creatorKitSlides.kitId, kitId),
            inArray(
              creatorKitSlides.versionId,
              versions.map(version => version.id)
            )
          )
        )
        .orderBy(asc(creatorKitSlides.slideNumber))
    : [];
  return {
    ...kit,
    ...latestVersions(versions),
    versions: versions.map(version => ({
      ...publicVersion(version),
      slides: slides.filter(slide => slide.versionId === version.id),
    })),
  };
}

export async function listCreatorKits(
  userId: number,
  input: { limit?: number; cursor?: number } = {}
) {
  const { database, workspaceId } = await context(userId);
  const limit = Math.max(1, Math.min(50, input.limit ?? 20));
  const rows = await database
    .select()
    .from(creatorKits)
    .where(
      and(
        eq(creatorKits.workspaceId, workspaceId),
        eq(creatorKits.userId, userId),
        input.cursor ? lt(creatorKits.id, input.cursor) : undefined
      )
    )
    .orderBy(desc(creatorKits.id))
    .limit(limit + 1);
  const kits = rows.slice(0, limit);
  const versions = kits.length
    ? await database
        .select({
          kitId: creatorKitVersions.kitId,
          id: creatorKitVersions.id,
          versionNumber: creatorKitVersions.versionNumber,
          status: creatorKitVersions.status,
          errorCode: creatorKitVersions.errorCode,
          leaseExpiresAt: creatorKitVersions.leaseExpiresAt,
        })
        .from(creatorKitVersions)
        .where(
          and(
            eq(creatorKitVersions.workspaceId, workspaceId),
            inArray(
              creatorKitVersions.kitId,
              kits.map(kit => kit.id)
            )
          )
        )
        .orderBy(desc(creatorKitVersions.versionNumber))
    : [];
  return {
    items: kits.map(kit => ({
      ...kit,
      ...latestVersions(versions.filter(version => version.kitId === kit.id)),
    })),
    nextCursor: rows.length > limit ? kits.at(-1)!.id : null,
  };
}

export async function getCreatorAlternatives(
  userId: number,
  direction?: string,
  format: CreatorFormat = "short_video_kit"
) {
  const { aiProfile } = await context(userId);
  assertPreferredFormat(aiProfile, format);
  try {
    return await generateCreatorAlternatives(aiProfile, direction, format);
  } catch {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message:
        "Alternative ideas are unavailable right now. Your Calendar has not changed; try again when you choose.",
    });
  }
}

function assertPreferredFormat(
  profile: CreatorPlanContext,
  format: CreatorFormat
) {
  if (!profile.preferredFormats.includes(format)) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message:
        "Choose a format from your saved Creator preferences. Your Calendar has not changed.",
    });
  }
}

type Claim = {
  kitId: number;
  versionId: number;
  token: string;
  idea: CreatorKitIdea;
  profile: CreatorPlanContext;
};
type KitContext = Awaited<ReturnType<typeof context>>;
type Transaction = Parameters<
  Parameters<KitContext["database"]["transaction"]>[0]
>[0];

async function reserveVersion(
  transaction: Transaction,
  ctx: KitContext,
  kitId: number,
  versionNumber: number,
  requestKey: string,
  idea: CreatorKitIdea
): Promise<Claim> {
  const token = randomUUID();
  const result = await transaction.insert(creatorKitVersions).values({
    kitId,
    workspaceId: ctx.workspaceId,
    versionNumber,
    requestKey,
    profileSnapshot: JSON.stringify(ctx.aiProfile),
    generationToken: token,
    leaseExpiresAt: new Date(Date.now() + leaseMs),
    status: "generating",
  });
  return {
    kitId,
    versionId: Number(result[0].insertId),
    token,
    idea,
    profile: ctx.aiProfile,
  };
}

async function finishGeneration(ctx: KitContext, claim: Claim) {
  let output: CreatorKitOutput | undefined;
  let carousel: CreatorCarouselOutput | undefined;
  try {
    if (claim.idea.format === "carousel_kit") {
      carousel = carouselOutputSchema.parse(
        await generateCreatorCarouselKit(claim.profile, claim.idea)
      );
      carousel.slides.forEach((slide, index) =>
        renderCreatorCarouselSlide(
          slide,
          carousel!.designSystem,
          index,
          carousel!.slides.length,
          "v1"
        )
      );
    } else {
      output = await generateCreatorShortVideoKit(claim.profile, claim.idea);
    }
  } catch {
    carousel = undefined;
    /* Provider errors are deliberately sanitized; no automatic retry or fallback output. */
  }
  // The status/lease fence and complete slide set commit atomically. A stale
  // provider response cannot insert slides, overwrite a retry, or erase history.
  await ctx.database.transaction(async transaction => {
    const [completed] = await transaction
      .update(creatorKitVersions)
      .set(
        output || carousel
          ? {
              ...(carousel
                ? {
                    caption: carousel.caption,
                    designSystem: carousel.designSystem,
                    rendererVersion: "v1",
                  }
                : output),
              status: "ready",
              errorCode: null,
              generationToken: null,
              leaseExpiresAt: null,
              updatedAt: new Date(),
            }
          : {
              status: "retry_needed",
              errorCode: "generation_unavailable",
              generationToken: null,
              leaseExpiresAt: null,
              updatedAt: new Date(),
            }
      )
      .where(
        and(
          eq(creatorKitVersions.id, claim.versionId),
          eq(creatorKitVersions.kitId, claim.kitId),
          eq(creatorKitVersions.workspaceId, ctx.workspaceId),
          eq(creatorKitVersions.status, "generating"),
          eq(creatorKitVersions.generationToken, claim.token),
          gt(creatorKitVersions.leaseExpiresAt, new Date())
        )
      );
    if (completed.affectedRows && carousel) {
      await transaction.insert(creatorKitSlides).values(
        carousel.slides.map((slide, index) => ({
          versionId: claim.versionId,
          kitId: claim.kitId,
          workspaceId: ctx.workspaceId,
          slideNumber: index + 1,
          ...slide,
        }))
      );
    }
  });
}

export async function createCreatorKit(
  userId: number,
  source: CreatorKitSource
) {
  const ctx = await context(userId);
  let idea: CreatorKitIdea | undefined;
  let calendarIdeaId: number | null = null;
  let ideaBankId: number | null = null;
  let ideaBankRevision: number | null = null;
  if (source.source === "calendar") {
    const [ownedIdea] = await ctx.database
      .select()
      .from(creatorCalendarIdeas)
      .where(
        and(
          eq(creatorCalendarIdeas.id, source.ideaId),
          eq(creatorCalendarIdeas.workspaceId, ctx.workspaceId)
        )
      )
      .limit(1);
    if (!ownedIdea) throw notFound();
    idea = {
      title: ownedIdea.title,
      objective: ownedIdea.objective || "Develop this Creator idea",
      format: ownedIdea.format,
      brief: ownedIdea.brief,
    };
    calendarIdeaId = ownedIdea.id;
  } else if (source.source === "alternative") {
    idea = source.idea;
  }
  if (idea) assertPreferredFormat(ctx.aiProfile, idea.format);
  let sourceKey =
    calendarIdeaId !== null
      ? `calendar:${calendarIdeaId}`
      : source.source === "alternative"
        ? `alternative:${createHash("sha256").update(JSON.stringify(idea)).digest("hex")}`
        : "";
  const reservation = await ctx.database.transaction(async transaction => {
    // Serialize first kit creation under the existing workspace-owned profile row, not a Business row.
    const [lockedProfile] = await transaction
      .select({
        workspaceId: creatorProfiles.workspaceId,
        preferredFormats: creatorProfiles.preferredFormats,
      })
      .from(creatorProfiles)
      .where(eq(creatorProfiles.workspaceId, ctx.workspaceId))
      .limit(1)
      .for("update");
    if (!lockedProfile) throw notFound();
    if (source.source === "idea_bank") {
      const [savedIdea] = await transaction
        .select()
        .from(creatorIdeaBank)
        .where(
          and(
            eq(creatorIdeaBank.id, source.ideaId),
            eq(creatorIdeaBank.workspaceId, ctx.workspaceId)
          )
        )
        .limit(1)
        .for("update");
      if (!savedIdea) throw notFound();
      if (savedIdea.entryType === "raw_thought")
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message:
            "Develop and select an idea before creating a kit from a raw thought.",
        });
      const savedFields =
        savedIdea.title &&
        savedIdea.objective &&
        savedIdea.format &&
        savedIdea.brief
          ? {
              title: savedIdea.title,
              objective: savedIdea.objective,
              format: savedIdea.format,
              brief: savedIdea.brief,
            }
          : null;
      if (!savedFields)
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "This saved idea is incomplete and cannot create a kit.",
        });
      if (savedIdea.status !== "active")
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "Restore this saved idea before creating a kit.",
        });
      if (savedIdea.revision !== source.expectedRevision)
        throw conflict(
          "This saved idea changed. Refresh it before creating a kit."
        );
      let preferredFormats: string[] = [];
      try {
        const parsed: unknown = JSON.parse(
          lockedProfile.preferredFormats ?? "[]"
        );
        if (Array.isArray(parsed))
          preferredFormats = parsed.filter(
            (item): item is string => typeof item === "string"
          );
      } catch {
        preferredFormats = [];
      }
      if (!preferredFormats.includes(savedFields.format))
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "Choose a format from your saved Creator preferences.",
        });
      idea = savedFields;
      ideaBankId = savedIdea.id;
      ideaBankRevision = savedIdea.contentRevision;
      sourceKey = `idea_bank:${savedIdea.id}:${savedIdea.contentRevision}`;
    }
    if (!idea) throw notFound();
    const [existing] = await transaction
      .select()
      .from(creatorKits)
      .where(
        and(
          eq(creatorKits.workspaceId, ctx.workspaceId),
          eq(creatorKits.userId, userId),
          eq(creatorKits.sourceKey, sourceKey)
        )
      )
      .limit(1);
    if (existing) return { kitId: existing.id, claim: null };
    const inserted = await transaction.insert(creatorKits).values({
      workspaceId: ctx.workspaceId,
      userId,
      source: source.source,
      sourceKey,
      calendarIdeaId,
      ideaBankId,
      ideaBankRevision,
      ...idea,
    });
    const kitId = Number(inserted[0].insertId);
    const claim = await reserveVersion(
      transaction,
      ctx,
      kitId,
      1,
      `initial:${kitId}`,
      idea
    );
    return { kitId, claim };
  });
  if (reservation.claim) await finishGeneration(ctx, reservation.claim);
  return getCreatorKit(userId, reservation.kitId);
}

export async function createCreatorKitVersion(
  userId: number,
  kitId: number,
  requestKey: string
) {
  const ctx = await context(userId);
  const claim = await ctx.database.transaction(async transaction => {
    const [kit] = await transaction
      .select()
      .from(creatorKits)
      .where(
        and(
          eq(creatorKits.id, kitId),
          eq(creatorKits.workspaceId, ctx.workspaceId),
          eq(creatorKits.userId, userId)
        )
      )
      .limit(1)
      .for("update");
    if (!kit) throw notFound();
    const [requested] = await transaction
      .select()
      .from(creatorKitVersions)
      .where(
        and(
          eq(creatorKitVersions.workspaceId, ctx.workspaceId),
          eq(creatorKitVersions.requestKey, requestKey)
        )
      )
      .limit(1);
    if (requested) {
      if (requested.kitId !== kitId)
        throw conflict("This request belongs to another Creator kit.");
      return null;
    }
    assertPreferredFormat(ctx.aiProfile, kit.format);
    const [latest] = await transaction
      .select()
      .from(creatorKitVersions)
      .where(
        and(
          eq(creatorKitVersions.kitId, kitId),
          eq(creatorKitVersions.workspaceId, ctx.workspaceId)
        )
      )
      .orderBy(desc(creatorKitVersions.versionNumber))
      .limit(1);
    if (!latest || latest.status !== "ready")
      throw conflict(
        "Finish or explicitly retry the latest version before creating another. Your earlier versions are preserved."
      );
    return reserveVersion(
      transaction,
      ctx,
      kitId,
      latest.versionNumber + 1,
      requestKey,
      {
        title: kit.title,
        objective: kit.objective,
        format: kit.format,
        brief: kit.brief,
      }
    );
  });
  if (claim) await finishGeneration(ctx, claim);
  return getCreatorKit(userId, kitId);
}

export async function retryCreatorKitVersion(
  userId: number,
  kitId: number,
  versionId: number
) {
  const ctx = await context(userId);
  const claim = await ctx.database.transaction(async transaction => {
    const [kit] = await transaction
      .select()
      .from(creatorKits)
      .where(
        and(
          eq(creatorKits.id, kitId),
          eq(creatorKits.workspaceId, ctx.workspaceId),
          eq(creatorKits.userId, userId)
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
          eq(creatorKitVersions.id, versionId),
          eq(creatorKitVersions.kitId, kitId),
          eq(creatorKitVersions.workspaceId, ctx.workspaceId)
        )
      )
      .limit(1)
      .for("update");
    if (!version) throw notFound();
    if (
      version.status === "ready" ||
      (version.status === "generating" &&
        version.leaseExpiresAt &&
        version.leaseExpiresAt.getTime() > Date.now())
    )
      return null;
    const token = randomUUID();
    await transaction
      .update(creatorKitVersions)
      .set({
        status: "generating",
        generationToken: token,
        leaseExpiresAt: new Date(Date.now() + leaseMs),
        errorCode: null,
        updatedAt: new Date(),
      })
      .where(eq(creatorKitVersions.id, versionId));
    // Reuse the exact initial profile snapshot, not an silently updated profile on retry.
    return {
      kitId,
      versionId,
      token,
      profile: JSON.parse(version.profileSnapshot) as CreatorPlanContext,
      idea: {
        title: kit.title,
        objective: kit.objective,
        format: kit.format,
        brief: kit.brief,
      },
    };
  });
  if (claim) await finishGeneration(ctx, claim);
  return getCreatorKit(userId, kitId);
}
