import { describe, expect, it } from "vitest";
import { defaultInstagramScheduleInput, instagramScheduleCron, validateInstagramScheduleTime } from "./instagramScheduling";

describe("Instagram scheduling", () => {
  const now = new Date("2026-12-22T10:00:00.000Z");

  it("accepts a time at least five minutes ahead", () => {
    const value = new Date("2026-12-22T10:05:00.000Z");
    expect(validateInstagramScheduleTime(value, now)).toBe(value);
  });

  it("rejects invalid and too-soon times", () => {
    expect(() => validateInstagramScheduleTime(new Date("invalid"), now)).toThrow("valid date");
    expect(() => validateInstagramScheduleTime(new Date("2026-12-22T10:04:59.999Z"), now)).toThrow("at least 5 minutes");
  });

  it("converts a scheduled instant to Heartbeat's six-field UTC cron", () => {
    expect(instagramScheduleCron(new Date("2026-12-22T10:07:09.000Z"))).toBe("0 7 10 22 12 *");
  });

  it("provides a browser-local one-hour default without seconds", () => {
    const result = defaultInstagramScheduleInput(new Date("2026-12-22T10:00:00.000Z"));
    expect(result).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
  });
});
