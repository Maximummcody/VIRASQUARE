import { z } from "zod";
import { workspaceKindValues } from "../../drizzle/schema";
import { protectedProcedure, router } from "../_core/trpc";
import {
  chooseWorkspaceSetup,
  linkExistingBusinessWorkspace,
  listWorkspaces,
  listWorkspaceSummaries,
  resolveWorkspaceContext,
} from "../workspaces";

export const workspaceRouter = router({
  list: protectedProcedure.query(({ ctx }) => listWorkspaces(ctx.user.id)),
  summaries: protectedProcedure.query(({ ctx }) =>
    listWorkspaceSummaries(ctx.user.id)
  ),
  chooseSetup: protectedProcedure
    .input(
      z
        .object({
          choice: z.enum(["business", "creator", "both"]),
        })
        .strict()
    )
    .mutation(({ ctx, input }) =>
      chooseWorkspaceSetup(ctx.user.id, input.choice)
    ),
  linkBusiness: protectedProcedure.mutation(({ ctx }) =>
    linkExistingBusinessWorkspace(ctx.user.id)
  ),
  context: protectedProcedure
    .input(
      z
        .object({
          workspaceId: z.number().int().positive(),
          expectedKind: z.enum(workspaceKindValues),
        })
        .strict()
    )
    .query(({ ctx, input }) =>
      resolveWorkspaceContext(
        ctx.user.id,
        input.workspaceId,
        input.expectedKind
      )
    ),
});
