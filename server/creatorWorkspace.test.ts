import { describe, expect, it } from "vitest";
import { TRPCError } from "@trpc/server";
import { assignCreationDates } from "./creatorWorkspace";

describe("assignCreationDates", () => {
  it("assigns each idea only to a confirmed weekday when available days outnumber the goal", () => {
    expect(assignCreationDates("2026-12-21", [1, 2, 4, 6], 3)).toEqual([
      "2026-12-21",
      "2026-12-24",
      "2026-12-26",
    ]);
  });

  it("batches idea dates across confirmed days when the goal exceeds making days", () => {
    expect(assignCreationDates("2026-12-21", [2, 5], 5)).toEqual([
      "2026-12-22",
      "2026-12-25",
      "2026-12-22",
      "2026-12-25",
      "2026-12-22",
    ]);
  });

  it("rejects malformed, impossible, and non-Monday week starts", () => {
    for (const weekStart of ["2026-12-22", "2026-02-30", "2026-2-02", "not-a-date"]) {
      expect(() => assignCreationDates(weekStart, [1], 1)).toThrowError(TRPCError);
      try {
        assignCreationDates(weekStart, [1], 1);
      } catch (error) {
        expect((error as TRPCError).code).toBe("BAD_REQUEST");
      }
    }
  });

  it.each([{ count: 0 }, { count: -1 }, { count: 8 }, { count: 2.5 }, { count: Number.NaN }])("rejects invalid idea count $count", ({ count }) => {
    expect(() => assignCreationDates("2026-12-21", [1], count)).toThrowError(TRPCError);
    try {
      assignCreationDates("2026-12-21", [1], count);
    } catch (error) {
      expect((error as TRPCError).code).toBe("BAD_REQUEST");
    }
  });

  it.each([{ days: [0] }, { days: [8] }, { days: [1.5] }, { days: [Number.NaN] }])("rejects invalid creation weekday values $days", ({ days }) => {
    expect(() => assignCreationDates("2026-12-21", days, 1)).toThrowError(TRPCError);
    try {
      assignCreationDates("2026-12-21", days, 1);
    } catch (error) {
      expect((error as TRPCError).code).toBe("BAD_REQUEST");
    }
  });

  it("rejects when no creation day is selected", () => {
    expect(() => assignCreationDates("2026-12-21", [], 1)).toThrowError(TRPCError);
    try {
      assignCreationDates("2026-12-21", [], 1);
    } catch (error) {
      expect((error as TRPCError).code).toBe("PRECONDITION_FAILED");
    }
  });
});
