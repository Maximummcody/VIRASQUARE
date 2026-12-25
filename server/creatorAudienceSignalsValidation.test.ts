import { describe, expect, it } from "vitest";

import {
  audienceSignalCategoryValues,
  canonicalAudienceSignal,
  isValidAudienceSignalDate,
  validateAudienceSignalSummary,
} from "../shared/creatorAudienceSignals";

describe("Creator Audience Signal shared validation", () => {
  it("exports the exact fixed category vocabulary and canonicalizes valid summaries", () => {
    expect(audienceSignalCategoryValues).toEqual([
      "question",
      "comment",
      "poll",
      "conversation",
      "other",
    ]);
    expect(
      canonicalAudienceSignal(
        "  Several people asked about gentle mug care.  ",
        "question",
        "2024-02-29"
      )
    ).toEqual({
      success: true,
      data: {
        summary: "Several people asked about gentle mug care.",
        category: "question",
        observationDate: "2024-02-29",
      },
    });
    expect(
      canonicalAudienceSignal("A short note without a date.", "other")
    ).toEqual({
      success: true,
      data: {
        summary: "A short note without a date.",
        category: "other",
        observationDate: null,
      },
    });
  });

  it("accepts one-paragraph 1–600 character summaries and rejects empty, oversized, and multiline values", () => {
    expect(validateAudienceSignalSummary(" A concise note. ")).toEqual({
      success: true,
      summary: "A concise note.",
    });
    expect(validateAudienceSignalSummary("x".repeat(600)).success).toBe(true);
    for (const invalid of [
      "",
      "   ",
      "x".repeat(601),
      "First\nSecond",
      "First\rSecond",
    ]) {
      expect(validateAudienceSignalSummary(invalid).success).toBe(false);
    }
  });

  it("rejects recognizable identifying, contact, link, and transcript content", () => {
    const invalid = [
      "Follow @ceramicsclub for more.",
      "Email alex@example.test with questions.",
      "Call +1 (555) 123-4567 about this.",
      "See https://example.test/guide for details.",
      "Visit www.example.com for more.",
      "TRANSCRIPT: I asked how the mug dries.",
      "Speaker 2: The rack is useful.",
      "Copied chat log - I need help with mugs.",
    ];
    for (const summary of invalid) {
      expect(validateAudienceSignalSummary(summary)).toMatchObject({
        success: false,
        message: expect.any(String),
      });
    }
  });

  it("accepts null or omitted dates and validates exact real YYYY-MM-DD calendar dates", () => {
    expect(isValidAudienceSignalDate(null)).toBe(true);
    expect(isValidAudienceSignalDate(undefined)).toBe(true);
    for (const valid of ["2024-02-29", "2000-02-29", "2025-12-31"])
      expect(isValidAudienceSignalDate(valid)).toBe(true);
    for (const invalid of [
      "2025-02-29",
      "1900-02-29",
      "2024-02-30",
      "2024-2-09",
      "24-02-09",
      "2024-02-09T00:00:00Z",
      "not-a-date",
    ]) {
      expect(isValidAudienceSignalDate(invalid)).toBe(false);
      expect(
        canonicalAudienceSignal("A valid summary.", "comment", invalid).success
      ).toBe(false);
    }
  });
});
