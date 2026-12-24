import { randomUUID } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import {
  creatorCalendarIdeas,
  creatorPlanWeeks,
  creatorProfiles,
  workspaces,
  type CreatorFormat,
  type CreatorProfile,
  type CreatorShowUpMode,
} from "../drizzle/schema";
import { getDb } from "./db";
import {
  generateCreatorPlanIdeas,
  type CreatorPlanContext as CreatorAiProfile,
} from "./creatorAi";
import { businessWorkspaceProfiles } from "../drizzle/schema";

export type CreatorDraftInput = {
  niche?: string;
  intendedAudience?: string;
  creatorGoal?: string;
  showUpModes?: CreatorShowUpMode[];
  preferredFormats?: CreatorFormat[];
  creationDays?: number[];
  weeklyContentGoal?: number;
  weeklyPublishingGoal?: number;
  platformPreferences?: string[];
  languagePreference?: string | null;
  styleNotes?: string | null;
};

function fail(
  code: "NOT_FOUND" | "PRECONDITION_FAILED" | "CONFLICT",
  message: string
): never {
  throw new TRPCError({ code, message });
}

async function requireDb() {
  const database = await getDb();
  if (!database)
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Database is unavailable.",
    });
  return database;
}

function parseArray<T extends string | number>(
  value: string | null,
  allowed?: readonly T[]
): T[] {
  if (!value) return [];
  try {
    const result = JSON.parse(value) as unknown;
    if (!Array.isArray(result)) return [];
    return result
      .filter(
        (item): item is T =>
          typeof item === "string" || typeof item === "number"
      )
      .filter(item => !allowed || allowed.includes(item as T));
  } catch {
    return [];
  }
}

const showUpModes = [
  "on_camera",
  "voiceover_faceless",
  "hands_on",
  "screen_based",
  "text_led",
  "undecided",
] as const;
const formats = ["short_video_kit", "carousel_kit"] as const;

export function serializeCreatorProfile(profile: CreatorProfile) {
  return {
    ...profile,
    showUpModes: parseArray(profile.showUpModes, showUpModes),
    preferredFormats: parseArray(profile.preferredFormats, formats),
    creationDays: parseArray<number>(profile.creationDays),
    platformPreferences: parseArray<string>(profile.platformPreferences),
  };
}

async function getCreatorWorkspaceForUser(userId: number) {
  const database = await requireDb();
  const [workspace] = await database
    .select()
    .from(workspaces)
    .where(and(eq(workspaces.userId, userId), eq(workspaces.kind, "creator")))
    .limit(1);
  if (!workspace)
    fail("NOT_FOUND", "Choose Creator to add a Creator workspace first.");
  const [invalidBusinessLink] = await database
    .select({ workspaceId: businessWorkspaceProfiles.workspaceId })
    .from(businessWorkspaceProfiles)
    .where(eq(businessWorkspaceProfiles.workspaceId, workspace.id))
    .limit(1);
  if (invalidBusinessLink)
    fail(
      "PRECONDITION_FAILED",
      "This Creator workspace has an invalid Business profile link."
    );
  return { database, workspace };
}

export async function getCreatorProfileForUser(userId: number) {
  const { database, workspace } = await getCreatorWorkspaceForUser(userId);
  const [profile] = await database
    .select()
    .from(creatorProfiles)
    .where(eq(creatorProfiles.workspaceId, workspace.id))
    .limit(1);
  return profile ? serializeCreatorProfile(profile) : null;
}

export async function saveCreatorDraft(
  userId: number,
  input: CreatorDraftInput,
  step: number,
  expectedRevision: number
) {
  const { database, workspace } = await getCreatorWorkspaceForUser(userId);
  return database.transaction(async transaction => {
    const [profile] = await transaction
      .select()
      .from(creatorProfiles)
      .where(eq(creatorProfiles.workspaceId, workspace.id))
      .limit(1)
      .for("update");
    if (!profile)
      fail(
        "PRECONDITION_FAILED",
        "Continue Creator setup from your workspace first."
      );
    if (profile.onboardingStatus === "completed")
      fail(
        "CONFLICT",
        "Creator setup is already complete. Your saved profile has not changed."
      );
    if (profile.revision !== expectedRevision)
      fail(
        "CONFLICT",
        "Your saved Creator setup changed. Refresh it before saving again."
      );

    await transaction
      .update(creatorProfiles)
      .set({
        ...(input.niche !== undefined ? { niche: input.niche || null } : {}),
        ...(input.intendedAudience !== undefined
          ? { intendedAudience: input.intendedAudience || null }
          : {}),
        ...(input.creatorGoal !== undefined
          ? { creatorGoal: input.creatorGoal || null }
          : {}),
        ...(input.showUpModes !== undefined
          ? { showUpModes: JSON.stringify(input.showUpModes) }
          : {}),
        ...(input.preferredFormats !== undefined
          ? { preferredFormats: JSON.stringify(input.preferredFormats) }
          : {}),
        ...(input.creationDays !== undefined
          ? { creationDays: JSON.stringify(input.creationDays) }
          : {}),
        ...(input.weeklyContentGoal !== undefined
          ? { weeklyContentGoal: input.weeklyContentGoal }
          : {}),
        ...(input.weeklyPublishingGoal !== undefined
          ? { weeklyPublishingGoal: input.weeklyPublishingGoal }
          : {}),
        ...(input.platformPreferences !== undefined
          ? { platformPreferences: JSON.stringify(input.platformPreferences) }
          : {}),
        ...(input.languagePreference !== undefined
          ? { languagePreference: input.languagePreference || null }
          : {}),
        ...(input.styleNotes !== undefined
          ? { styleNotes: input.styleNotes || null }
          : {}),
        onboardingStep: step,
        revision: profile.revision + 1,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(creatorProfiles.workspaceId, workspace.id),
          eq(creatorProfiles.revision, expectedRevision)
        )
      );
    const [updated] = await transaction
      .select()
      .from(creatorProfiles)
      .where(eq(creatorProfiles.workspaceId, workspace.id))
      .limit(1);
    if (!updated)
      fail(
        "CONFLICT",
        "Your saved Creator setup changed. Refresh it before saving again."
      );
    return serializeCreatorProfile(updated);
  });
}

function requireCompleteCreator(profile: CreatorProfile) {
  if (
    profile.onboardingStatus !== "completed" ||
    !profile.niche ||
    !profile.intendedAudience ||
    !profile.creatorGoal ||
    !profile.weeklyContentGoal ||
    !profile.creationDays ||
    !profile.preferredFormats
  ) {
    fail(
      "PRECONDITION_FAILED",
      "Finish the required Creator setup before planning content."
    );
  }
  const parsed = serializeCreatorProfile(profile);
  if (!parsed.creationDays.length || !parsed.preferredFormats.length) {
    fail(
      "PRECONDITION_FAILED",
      "Choose at least one creation day and one content format before planning."
    );
  }
  return parsed;
}

export async function completeCreatorOnboarding(
  userId: number,
  input: CreatorDraftInput,
  expectedRevision: number,
  initialWeekStart?: string
) {
  const { database, workspace } = await getCreatorWorkspaceForUser(userId);
  const saved = await database.transaction(async transaction => {
    const [profile] = await transaction
      .select()
      .from(creatorProfiles)
      .where(eq(creatorProfiles.workspaceId, workspace.id))
      .limit(1)
      .for("update");
    if (!profile)
      fail(
        "PRECONDITION_FAILED",
        "Continue Creator setup from your workspace first."
      );
    if (profile.onboardingStatus === "completed") return profile;
    if (profile.revision !== expectedRevision)
      fail(
        "CONFLICT",
        "Your saved Creator setup changed. Refresh it before finishing."
      );
    const merged = {
      niche: input.niche ?? profile.niche,
      intendedAudience: input.intendedAudience ?? profile.intendedAudience,
      creatorGoal: input.creatorGoal ?? profile.creatorGoal,
      showUpModes:
        input.showUpModes ?? parseArray(profile.showUpModes, showUpModes),
      preferredFormats:
        input.preferredFormats ?? parseArray(profile.preferredFormats, formats),
      creationDays:
        input.creationDays ?? parseArray<number>(profile.creationDays),
      weeklyContentGoal: input.weeklyContentGoal ?? profile.weeklyContentGoal,
      weeklyPublishingGoal:
        input.weeklyPublishingGoal ?? profile.weeklyPublishingGoal,
    };
    if (
      !merged.niche?.trim() ||
      !merged.intendedAudience?.trim() ||
      !merged.creatorGoal?.trim() ||
      !merged.showUpModes.length ||
      !merged.preferredFormats.length ||
      !merged.creationDays.length ||
      !merged.weeklyContentGoal ||
      merged.weeklyPublishingGoal == null
    ) {
      fail(
        "PRECONDITION_FAILED",
        "Complete the required Creator questions before finishing setup."
      );
    }
    await transaction
      .update(creatorProfiles)
      .set({
        niche: merged.niche.trim(),
        intendedAudience: merged.intendedAudience.trim(),
        creatorGoal: merged.creatorGoal.trim(),
        showUpModes: JSON.stringify(merged.showUpModes),
        preferredFormats: JSON.stringify(merged.preferredFormats),
        creationDays: JSON.stringify(merged.creationDays),
        weeklyContentGoal: merged.weeklyContentGoal,
        weeklyPublishingGoal: merged.weeklyPublishingGoal,
        ...(input.platformPreferences !== undefined
          ? { platformPreferences: JSON.stringify(input.platformPreferences) }
          : {}),
        ...(input.languagePreference !== undefined
          ? { languagePreference: input.languagePreference || null }
          : {}),
        ...(input.styleNotes !== undefined
          ? { styleNotes: input.styleNotes || null }
          : {}),
        onboardingStatus: "completed",
        initialWeekStart: initialWeekStart ?? null,
        onboardingStep: 4,
        revision: profile.revision + 1,
        completedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(creatorProfiles.workspaceId, workspace.id),
          eq(creatorProfiles.revision, expectedRevision)
        )
      );
    const [updated] = await transaction
      .select()
      .from(creatorProfiles)
      .where(eq(creatorProfiles.workspaceId, workspace.id))
      .limit(1);
    if (!updated)
      fail(
        "CONFLICT",
        "Your saved Creator setup changed. Refresh it before finishing."
      );
    return updated;
  });
  return serializeCreatorProfile(saved);
}

function isoWeekday(date: Date) {
  const day = date.getUTCDay();
  return day === 0 ? 7 : day;
}

export function assignCreationDates(
  weekStart: string,
  days: number[],
  count: number
) {
  const monday = new Date(`${weekStart}T00:00:00.000Z`);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(weekStart) ||
    Number.isNaN(monday.valueOf()) ||
    monday.toISOString().slice(0, 10) !== weekStart ||
    isoWeekday(monday) !== 1
  ) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message:
        "Choose a valid Monday as the start of the Creator planning week.",
    });
  }
  if (
    !Number.isInteger(count) ||
    count < 1 ||
    count > 7 ||
    days.some(day => !Number.isInteger(day) || day < 1 || day > 7)
  ) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message:
        "Choose valid creation weekdays and a weekly goal between 1 and 7.",
    });
  }
  const daySet = new Set(days);
  const allowedDates = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(monday);
    date.setUTCDate(monday.getUTCDate() + index);
    return date;
  }).filter(date => daySet.has(isoWeekday(date)));
  if (!allowedDates.length)
    fail(
      "PRECONDITION_FAILED",
      "Choose at least one available creation day before planning."
    );
  return Array.from({ length: count }, (_, index) => {
    const selectedIndex =
      allowedDates.length <= count
        ? index % allowedDates.length
        : Math.min(
            allowedDates.length - 1,
            Math.floor(((index + 0.5) * allowedDates.length) / count)
          );
    return allowedDates[selectedIndex]!.toISOString().slice(0, 10);
  });
}

async function loadCreatorPlanContext(
  userId: number
): Promise<{
  workspaceId: number;
  profile: CreatorProfile;
  aiProfile: CreatorAiProfile;
}> {
  const { database, workspace } = await getCreatorWorkspaceForUser(userId);
  const [profile] = await database
    .select()
    .from(creatorProfiles)
    .where(eq(creatorProfiles.workspaceId, workspace.id))
    .limit(1);
  if (!profile)
    fail(
      "PRECONDITION_FAILED",
      "Continue Creator setup from your workspace first."
    );
  const ready = requireCompleteCreator(profile);
  const aiProfile: CreatorAiProfile = {
    niche: ready.niche!,
    intendedAudience: ready.intendedAudience!,
    creatorGoal: ready.creatorGoal!,
    showUpModes: ready.showUpModes,
    preferredFormats: ready.preferredFormats,
    platformPreferences: ready.platformPreferences,
    languagePreference: ready.languagePreference,
    styleNotes: ready.styleNotes,
  };
  return { workspaceId: workspace.id, profile, aiProfile };
}

export async function getCreatorWeek(userId: number, weekStart: string) {
  const { database, workspace } = await getCreatorWorkspaceForUser(userId);
  const workspaceId = workspace.id;
  const [plan] = await database
    .select()
    .from(creatorPlanWeeks)
    .where(
      and(
        eq(creatorPlanWeeks.workspaceId, workspaceId),
        eq(creatorPlanWeeks.weekStart, weekStart)
      )
    )
    .limit(1);
  if (!plan) return null;
  const ideas = await database
    .select()
    .from(creatorCalendarIdeas)
    .where(
      and(
        eq(creatorCalendarIdeas.planWeekId, plan.id),
        eq(creatorCalendarIdeas.workspaceId, workspaceId)
      )
    )
    .orderBy(asc(creatorCalendarIdeas.slotNumber));
  const { generationToken: _privateToken, ...publicPlan } = plan;
  return { plan: publicPlan, ideas };
}

export async function generateCreatorWeek(
  userId: number,
  weekStart: string,
  retry = false
) {
  const { workspaceId, profile, aiProfile } =
    await loadCreatorPlanContext(userId);
  const count = profile.weeklyContentGoal;
  if (!count || count < 1 || count > 7)
    fail(
      "PRECONDITION_FAILED",
      "Choose a weekly Creator content goal between 1 and 7."
    );
  const days = parseArray<number>(profile.creationDays);
  assignCreationDates(weekStart, days, count);
  const database = await requireDb();
  const token = randomUUID();
  const now = new Date();
  const leaseExpiresAt = new Date(now.getTime() + 300_000);

  const planId = await database.transaction(async transaction => {
    await transaction
      .insert(creatorPlanWeeks)
      .values({
        workspaceId,
        weekStart,
        status: "generating",
        expectedItemCount: count,
      })
      .onDuplicateKeyUpdate({ set: { id: sql`${creatorPlanWeeks.id}` } });
    const [plan] = await transaction
      .select()
      .from(creatorPlanWeeks)
      .where(
        and(
          eq(creatorPlanWeeks.workspaceId, workspaceId),
          eq(creatorPlanWeeks.weekStart, weekStart)
        )
      )
      .limit(1)
      .for("update");
    if (!plan)
      throw new TRPCError({
        code: "INTERNAL_SERVER_ERROR",
        message: "Creator plan could not be reserved.",
      });
    if (plan.status === "ready") return plan.id;
    if (
      plan.status === "generating" &&
      plan.leaseExpiresAt &&
      plan.leaseExpiresAt > now
    )
      return null;
    if ((plan.status === "retry_needed" || plan.generationToken) && !retry)
      return null;
    await transaction
      .update(creatorPlanWeeks)
      .set({
        status: "generating",
        expectedItemCount: count,
        errorCode: null,
        generationToken: token,
        leaseExpiresAt,
        updatedAt: now,
      })
      .where(eq(creatorPlanWeeks.id, plan.id));
    return plan.id;
  });

  if (planId === null) return getCreatorWeek(userId, weekStart);
  const planState = await database
    .select()
    .from(creatorPlanWeeks)
    .where(eq(creatorPlanWeeks.id, planId))
    .limit(1);
  if (planState[0]?.status === "ready")
    return getCreatorWeek(userId, weekStart);

  try {
    const recent = await database
      .select({ title: creatorCalendarIdeas.title })
      .from(creatorCalendarIdeas)
      .where(eq(creatorCalendarIdeas.workspaceId, workspaceId))
      .orderBy(desc(creatorCalendarIdeas.creationDate))
      .limit(30);
    const ideas = await generateCreatorPlanIdeas(
      aiProfile,
      count,
      recent.map(row => row.title)
    );
    const assignedDates = assignCreationDates(weekStart, days, ideas.length);
    await database.transaction(async transaction => {
      const [activePlan] = await transaction
        .select()
        .from(creatorPlanWeeks)
        .where(
          and(
            eq(creatorPlanWeeks.id, planId),
            eq(creatorPlanWeeks.workspaceId, workspaceId),
            eq(creatorPlanWeeks.generationToken, token)
          )
        )
        .limit(1)
        .for("update");
      if (!activePlan) return;
      await transaction.insert(creatorCalendarIdeas).values(
        ideas.map((idea, index) => ({
          planWeekId: planId,
          workspaceId,
          slotNumber: index + 1,
          creationDate: assignedDates[index]!,
          title: idea.title,
          objective: idea.objective,
          format: idea.format,
          brief: idea.brief,
          status: "planned" as const,
        }))
      );
      await transaction
        .update(creatorPlanWeeks)
        .set({
          status: "ready",
          expectedItemCount: ideas.length,
          generationToken: null,
          leaseExpiresAt: null,
          errorCode: null,
          updatedAt: new Date(),
        })
        .where(eq(creatorPlanWeeks.id, planId));
    });
  } catch (error) {
    console.error(
      "[Creator planning] generation unavailable; saved profile preserved."
    );
    await database
      .update(creatorPlanWeeks)
      .set({
        status: "retry_needed",
        generationToken: null,
        leaseExpiresAt: null,
        errorCode: "generation_unavailable",
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(creatorPlanWeeks.id, planId),
          eq(creatorPlanWeeks.workspaceId, workspaceId),
          eq(creatorPlanWeeks.generationToken, token)
        )
      );
  }
  return getCreatorWeek(userId, weekStart);
}
