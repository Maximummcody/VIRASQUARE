import { z } from "zod";
import { workspaceKindValues } from "../../drizzle/schema";
import { protectedProcedure, router } from "../_core/trpc";
import { listWorkspaces, resolveWorkspaceContext } from "../workspaces";

// No activation/switch mutation in Group 1. The frontend continues using Business routes.
export const workspaceRouter = router({
  list: protectedProcedure.query(({ ctx }) => listWorkspaces(ctx.user.id)),
  context: protectedProcedure.input(z.object({
    workspaceId: z.number().int().positive(),
    expectedKind: z.enum(workspaceKindValues),
  }).strict()).query(({ ctx, input }) =>
    resolveWorkspaceContext(ctx.user.id, input.workspaceId, input.expectedKind)),
});
