import { createHmac, timingSafeEqual } from "node:crypto";
import { TRPCError } from "@trpc/server";

export type SelectionContext = {
  userId: number;
  workspaceId: number;
  thoughtId: number;
  revision: number;
  idea: { title: string; objective: string; format: string; brief: string };
};

function signature(context: SelectionContext, expires: number) {
  const secret = process.env.JWT_SECRET;
  if (!secret)
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Idea selection verification is unavailable.",
    });
  const { idea } = context;
  return createHmac("sha256", secret)
    .update(
      JSON.stringify([
        "creator-idea-selection-v1",
        context.userId,
        context.workspaceId,
        context.thoughtId,
        context.revision,
        idea.title.trim(),
        idea.objective.trim(),
        idea.format,
        idea.brief.trim(),
        expires,
      ])
    )
    .digest("hex");
}

export function createSelectionProof(
  context: SelectionContext,
  now = Date.now()
) {
  const expires = now + 60 * 60 * 1000;
  return `${expires}.${signature(context, expires)}`;
}

export function verifySelectionProof(
  context: SelectionContext,
  proof: string,
  now = Date.now()
) {
  const match = /^(\d{13})\.([a-f0-9]{64})$/.exec(proof);
  const expires = match ? Number(match[1]) : 0;
  if (!match || expires <= now || expires > now + 60 * 60 * 1000)
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Develop this thought again before selecting a direction.",
    });
  const expected = Buffer.from(signature(context, expires), "hex");
  const supplied = Buffer.from(match[2]!, "hex");
  if (!timingSafeEqual(expected, supplied))
    throw new TRPCError({
      code: "BAD_REQUEST",
      message:
        "Select an unchanged direction returned by ViraSquare, then edit the saved idea.",
    });
}
