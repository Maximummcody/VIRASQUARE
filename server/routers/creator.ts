import { z } from "zod";
import {
  creatorFormatValues,
  creatorShowUpModeValues,
} from "../../drizzle/schema";
import { protectedProcedure, router } from "../_core/trpc";
import {
  completeCreatorOnboarding,
  generateCreatorWeek,
  getCreatorProfileForUser,
  getCreatorWeek,
  saveCreatorDraft,
} from "../creatorWorkspace";

const unique = <T>(items: T[]) => new Set(items).size === items.length;
const draft = z
  .object({
    niche: z.string().trim().max(240).optional(),
    intendedAudience: z.string().trim().max(2000).optional(),
    creatorGoal: z.string().trim().max(500).optional(),
    showUpModes: z
      .array(z.enum(creatorShowUpModeValues))
      .max(6)
      .refine(unique, "Choose each show-up mode once.")
      .optional(),
    preferredFormats: z
      .array(z.enum(creatorFormatValues))
      .max(2)
      .refine(unique, "Choose each format once.")
      .optional(),
    creationDays: z
      .array(z.number().int().min(1).max(7))
      .max(7)
      .refine(unique, "Choose each creation day once.")
      .optional(),
    weeklyContentGoal: z.number().int().min(1).max(7).optional(),
    weeklyPublishingGoal: z.number().int().min(0).max(7).optional(),
    platformPreferences: z
      .array(z.string().trim().min(1).max(80))
      .max(10)
      .refine(unique)
      .optional(),
    languagePreference: z.string().trim().max(100).nullable().optional(),
    styleNotes: z.string().trim().max(2000).nullable().optional(),
  })
  .strict();
const weekStart = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(value => {
    const date = new Date(`${value}T00:00:00Z`);
    return (
      !Number.isNaN(date.valueOf()) &&
      date.toISOString().slice(0, 10) === value &&
      date.getUTCDay() === 1
    );
  }, "Choose a valid Monday for the Creator planning week.");
const expectedRevision = z.number().int().nonnegative();

export const creatorRouter = router({
  profile: protectedProcedure.query(({ ctx }) =>
    getCreatorProfileForUser(ctx.user.id)
  ),
  saveDraft: protectedProcedure
    .input(
      z
        .object({
          draft,
          step: z.number().int().min(0).max(3),
          expectedRevision,
        })
        .strict()
    )
    .mutation(({ ctx, input }) =>
      saveCreatorDraft(
        ctx.user.id,
        input.draft,
        input.step,
        input.expectedRevision
      )
    ),
  complete: protectedProcedure
    .input(z.object({ draft, expectedRevision, weekStart }).strict())
    .mutation(async ({ ctx, input }) => {
      const profile = await completeCreatorOnboarding(
        ctx.user.id,
        input.draft,
        input.expectedRevision,
        input.weekStart
      );
      const week = await generateCreatorWeek(
        ctx.user.id,
        profile.initialWeekStart ?? input.weekStart
      );
      return { profile, week };
    }),
  week: protectedProcedure
    .input(z.object({ weekStart }).strict())
    .query(({ ctx, input }) => getCreatorWeek(ctx.user.id, input.weekStart)),
  planWeek: protectedProcedure
    .input(z.object({ weekStart, retry: z.boolean().optional() }).strict())
    .mutation(({ ctx, input }) =>
      generateCreatorWeek(ctx.user.id, input.weekStart, input.retry)
    ),
});
