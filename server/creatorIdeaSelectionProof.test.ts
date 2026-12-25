import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createSelectionProof,
  verifySelectionProof,
  type SelectionContext,
} from "./creatorIdeaSelectionProof";
const context: SelectionContext = {
  userId: 1,
  workspaceId: 2,
  thoughtId: 3,
  revision: 0,
  idea: {
    title: "Dry a handmade mug",
    objective: "Teach a habit",
    format: "short_video_kit",
    brief: "Show a calm everyday drying routine.",
  },
};
const now = 1800000000000;
beforeEach(() => vi.stubEnv("JWT_SECRET", "isolated-proof-test-secret"));
afterEach(() => vi.unstubAllEnvs());
describe("transient Creator suggestion selection proofs", () => {
  it("verifies the generated direction and canonical surrounding whitespace", () => {
    const proof = createSelectionProof(context, now);
    expect(() => verifySelectionProof(context, proof, now)).not.toThrow();
    expect(() =>
      verifySelectionProof(
        {
          ...context,
          idea: { ...context.idea, title: ` ${context.idea.title} ` },
        },
        proof,
        now
      )
    ).not.toThrow();
  });
  it("rejects forged content, foreign context and altered tokens", () => {
    const proof = createSelectionProof(context, now);
    for (const changed of [
      { ...context, userId: 4 },
      { ...context, workspaceId: 4 },
      { ...context, thoughtId: 4 },
      { ...context, revision: 1 },
      { ...context, idea: { ...context.idea, title: "Forged title" } },
      { ...context, idea: { ...context.idea, format: "carousel_kit" } },
    ])
      expect(() => verifySelectionProof(changed, proof, now)).toThrow();
    expect(() =>
      verifySelectionProof(context, `${proof.slice(0, -1)}x`, now)
    ).toThrow();
  });
  it("expires after one hour and fails closed on invalid or missing config", () => {
    const proof = createSelectionProof(context, now);
    expect(() => verifySelectionProof(context, proof, now + 3600000)).toThrow();
    for (const invalid of [
      "",
      "invalid",
      "1.abcd",
      "9999999999999." + "a".repeat(64),
    ])
      expect(() => verifySelectionProof(context, invalid, now)).toThrow();
    vi.stubEnv("JWT_SECRET", "");
    expect(() => createSelectionProof(context, now)).toThrow("unavailable");
  });
});
