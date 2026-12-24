import { COOKIE_NAME } from "@shared/const";
import { getSessionCookieOptions } from "./_core/cookies";
import { systemRouter } from "./_core/systemRouter";
import { publicProcedure, router } from "./_core/trpc";
import { viraSquareRouter } from "./routers/virasquare";
import { workspaceRouter } from "./routers/workspaces";
import { creatorRouter } from "./routers/creator";

export const appRouter = router({
  system: systemRouter,
  auth: router({
    me: publicProcedure.query(opts => opts.ctx.user),
    logout: publicProcedure.mutation(({ ctx }) => {
      const cookieOptions = getSessionCookieOptions(ctx.req);
      ctx.res.clearCookie(COOKIE_NAME, { ...cookieOptions, maxAge: -1 });
      return { success: true } as const;
    }),
  }),
  virasquare: viraSquareRouter,
  workspaces: workspaceRouter,
  creator: creatorRouter,
});

export type AppRouter = typeof appRouter;
