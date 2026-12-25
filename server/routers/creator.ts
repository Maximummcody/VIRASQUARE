import { z } from "zod";
import { audienceSignalCategoryValues } from "../../shared/creatorAudienceSignals";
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

import {
  createCreatorKit,
  createCreatorKitVersion,
  getCreatorAlternatives,
  getCreatorKit,
  listCreatorKits,
  retryCreatorKitVersion,
} from "../creatorKits";
import {
  developCreatorThought,
  listCreatorIdeaBank,
  refineCreatorDevelopedIdea,
  saveCreatorThought,
  saveCreatorIdea,
  selectDevelopedCreatorIdea,
  setCreatorIdeaStatus,
  updateCreatorThought,
  updateCreatorIdea,
} from "../creatorIdeaBank";
import {
  deleteCreatorAudienceSignal,
  listCreatorAudienceSignals,
  saveCreatorAudienceSignal,
  setCreatorAudienceSignalStatus,
  updateCreatorAudienceSignal,
} from "../creatorAudienceSignals";
import {
  creatorPublicationListSchema,
  creatorPublicationLogSchema,
} from "../../shared/creatorPublications";
import {
  listCreatorPublications,
  logCreatorPublication,
} from "../creatorPublications";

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

const ownedId = z.number().int().positive();
const kitIdea = z
  .object({
    title: z.string().trim().min(1).max(300),
    objective: z.string().trim().min(1).max(100),
    format: z.enum(creatorFormatValues),
    brief: z.string().trim().min(1).max(2000),
  })
  .strict();
const bankIdea = z
  .object({
    title: z.string().trim().min(1).max(300),
    objective: z.string().trim().min(1).max(100),
    format: z.enum(creatorFormatValues),
    brief: z.string().trim().min(1).max(2000),
  })
  .strict();
const audienceSignal = z
  .object({
    summary: z.string().trim().min(1).max(600),
    category: z.enum(audienceSignalCategoryValues),
    observationDate: z.string().nullable().optional(),
  })
  .strict();
const audienceSignalIds = z
  .array(ownedId)
  .max(3)
  .refine(unique, "Select each audience signal once.");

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
  alternatives: protectedProcedure
    .input(
      z
        .object({
          direction: z.string().trim().max(1000).optional(),
          format: z.enum(creatorFormatValues).optional(),
        })
        .strict()
    )
    .mutation(({ ctx, input }) =>
      getCreatorAlternatives(ctx.user.id, input.direction, input.format)
    ),
  createKit: protectedProcedure
    .input(
      z.discriminatedUnion("source", [
        z.object({ source: z.literal("calendar"), ideaId: ownedId }).strict(),
        z.object({ source: z.literal("alternative"), idea: kitIdea }).strict(),
        z
          .object({
            source: z.literal("idea_bank"),
            ideaId: ownedId,
            expectedRevision,
          })
          .strict(),
      ])
    )
    .mutation(({ ctx, input }) => createCreatorKit(ctx.user.id, input)),
  library: protectedProcedure
    .input(
      z
        .object({
          limit: z.number().int().min(1).max(50).optional(),
          cursor: ownedId.optional(),
        })
        .strict()
    )
    .query(({ ctx, input }) => listCreatorKits(ctx.user.id, input)),
  kit: protectedProcedure
    .input(z.object({ kitId: ownedId }).strict())
    .query(({ ctx, input }) => getCreatorKit(ctx.user.id, input.kitId)),
  newKitVersion: protectedProcedure
    .input(z.object({ kitId: ownedId, requestKey: z.string().uuid() }).strict())
    .mutation(({ ctx, input }) =>
      createCreatorKitVersion(ctx.user.id, input.kitId, input.requestKey)
    ),
  retryKitVersion: protectedProcedure
    .input(z.object({ kitId: ownedId, versionId: ownedId }).strict())
    .mutation(({ ctx, input }) =>
      retryCreatorKitVersion(ctx.user.id, input.kitId, input.versionId)
    ),
  ideaBank: router({
    list: protectedProcedure
      .input(
        z
          .object({
            status: z.enum(["active", "archived"]).default("active"),
            search: z.string().trim().max(2000).optional(),
            format: z.enum(creatorFormatValues).optional(),
            limit: z.number().int().min(1).max(50).optional(),
            cursor: ownedId.optional(),
          })
          .strict()
      )
      .query(({ ctx, input }) => listCreatorIdeaBank(ctx.user.id, input)),
    save: protectedProcedure
      .input(
        z
          .object({
            source: z.enum(["manual", "alternative"]),
            idea: bankIdea,
            requestKey: z.string().uuid(),
          })
          .strict()
      )
      .mutation(({ ctx, input }) => saveCreatorIdea(ctx.user.id, input)),
    update: protectedProcedure
      .input(
        z.object({ ideaId: ownedId, expectedRevision, idea: bankIdea }).strict()
      )
      .mutation(({ ctx, input }) => updateCreatorIdea(ctx.user.id, input)),
    setStatus: protectedProcedure
      .input(
        z
          .object({
            ideaId: ownedId,
            expectedRevision,
            status: z.enum(["active", "archived"]),
          })
          .strict()
      )
      .mutation(({ ctx, input }) => setCreatorIdeaStatus(ctx.user.id, input)),
    saveThought: protectedProcedure
      .input(
        z
          .object({
            thought: z
              .string()
              .min(1)
              .max(4000)
              .refine(
                value => value.trim().length > 0,
                "Thought cannot be empty."
              ),
            requestKey: z.string().uuid(),
          })
          .strict()
      )
      .mutation(({ ctx, input }) => saveCreatorThought(ctx.user.id, input)),
    updateThought: protectedProcedure
      .input(
        z
          .object({
            ideaId: ownedId,
            expectedRevision,
            thought: z
              .string()
              .min(1)
              .max(4000)
              .refine(
                value => value.trim().length > 0,
                "Thought cannot be empty."
              ),
          })
          .strict()
      )
      .mutation(({ ctx, input }) => updateCreatorThought(ctx.user.id, input)),
    develop: protectedProcedure
      .input(
        z
          .object({
            ideaId: ownedId,
            expectedRevision,
            format: z.enum(creatorFormatValues),
            signalIds: audienceSignalIds.optional(),
          })
          .strict()
      )
      .mutation(({ ctx, input }) => developCreatorThought(ctx.user.id, input)),
    selectDeveloped: protectedProcedure
      .input(
        z
          .object({
            thoughtId: ownedId,
            expectedRevision,
            idea: bankIdea,
            requestKey: z.string().uuid(),
            selectionProof: z.string().min(1).max(100),
          })
          .strict()
      )
      .mutation(({ ctx, input }) =>
        selectDevelopedCreatorIdea(ctx.user.id, input)
      ),
    refineDeveloped: protectedProcedure
      .input(
        z.object({ ideaId: ownedId, expectedRevision, idea: bankIdea }).strict()
      )
      .mutation(({ ctx, input }) =>
        refineCreatorDevelopedIdea(ctx.user.id, input)
      ),
  }),
  audienceSignals: router({
    list: protectedProcedure
      .input(
        z
          .object({
            status: z.enum(["active", "archived"]).default("active"),
            search: z.string().trim().max(200).optional(),
            category: z.enum(audienceSignalCategoryValues).optional(),
            limit: z.number().int().min(1).max(50).optional(),
            cursor: ownedId.optional(),
          })
          .strict()
      )
      .query(({ ctx, input }) =>
        listCreatorAudienceSignals(ctx.user.id, input)
      ),
    save: protectedProcedure
      .input(audienceSignal.extend({ requestKey: z.string().uuid() }).strict())
      .mutation(({ ctx, input }) =>
        saveCreatorAudienceSignal(ctx.user.id, input)
      ),
    update: protectedProcedure
      .input(
        audienceSignal
          .extend({ signalId: ownedId, expectedRevision })
          .strict()
      )
      .mutation(({ ctx, input }) =>
        updateCreatorAudienceSignal(ctx.user.id, input)
      ),
    setStatus: protectedProcedure
      .input(
        z
          .object({
            signalId: ownedId,
            expectedRevision,
            status: z.enum(["active", "archived"]),
          })
          .strict()
      )
      .mutation(({ ctx, input }) =>
        setCreatorAudienceSignalStatus(ctx.user.id, input)
      ),
    delete: protectedProcedure
      .input(
        z
          .object({
            signalId: ownedId,
            expectedRevision,
            confirm: z.literal(true),
          })
          .strict()
      )
      .mutation(({ ctx, input }) =>
        deleteCreatorAudienceSignal(ctx.user.id, input)
      ),
  }),
  publications: router({
    log: protectedProcedure
      .input(creatorPublicationLogSchema)
      .mutation(({ ctx, input }) => logCreatorPublication(ctx.user.id, input)),
    list: protectedProcedure
      .input(creatorPublicationListSchema)
      .query(({ ctx, input }) => listCreatorPublications(ctx.user.id, input)),
  }),
});
