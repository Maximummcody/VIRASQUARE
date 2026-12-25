export const audienceSignalCategoryValues = [
  "question",
  "comment",
  "poll",
  "conversation",
  "other",
] as const;

export type AudienceSignalCategory =
  (typeof audienceSignalCategoryValues)[number];

export type AudienceSignalContext = {
  summary: string;
  category: AudienceSignalCategory;
  observationDate: string | null;
};

export type AudienceSignalInput = AudienceSignalContext;

export type AudienceSignalValidationResult =
  | { success: true; data: AudienceSignalContext }
  | { success: false; message: string };

const emailPattern = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i;
const handlePattern = /(?:^|[\s(])@[A-Z0-9_][A-Z0-9_.-]{0,63}\b/i;
const urlPattern =
  /(?:\bhttps?:\/\/|\bwww\.|\b[a-z0-9-]+\.(?:com|org|net|io|co|me|app|dev|edu|gov|info|biz|ng|uk|us|ca|au)\b)/i;
const transcriptPattern =
  /\b(?:transcript|transcription|speaker\s*\d+|begin\s+transcript|end\s+transcript|verbatim|chat\s+log|message\s+log)\s*[:#-]?/i;
const phonePattern = /(?:^|\D)(?:\+?\d[\d\s().-]{7,}\d)(?:\D|$)/;

export function validateAudienceSignalSummary(
  value: string
): { success: true; summary: string } | { success: false; message: string } {
  const summary = value.trim();
  if (!summary || summary.length > 600) {
    return {
      success: false,
      message: "Write a one-paragraph summary of 1–600 characters.",
    };
  }
  if (/\r|\n/.test(summary)) {
    return {
      success: false,
      message: "Keep the summary to one paragraph.",
    };
  }
  if (
    emailPattern.test(summary) ||
    handlePattern.test(summary) ||
    urlPattern.test(summary) ||
    phonePattern.test(summary) ||
    transcriptPattern.test(summary)
  ) {
    return {
      success: false,
      message:
        "Summarize feedback without names, usernames, contact details, links, or copied conversation text.",
    };
  }
  return { success: true, summary };
}

export function isValidAudienceSignalDate(
  value: string | null | undefined
): value is string | null | undefined {
  if (value === undefined || value === null) return true;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return (
    !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value
  );
}

export function canonicalAudienceSignal(
  summary: string,
  category: AudienceSignalCategory,
  observationDate?: string | null
): AudienceSignalValidationResult {
  const checked = validateAudienceSignalSummary(summary);
  if (!checked.success) return checked;
  if (!isValidAudienceSignalDate(observationDate)) {
    return {
      success: false,
      message: "Choose a valid calendar date or leave the date blank.",
    };
  }
  return {
    success: true,
    data: {
      summary: checked.summary,
      category,
      observationDate: observationDate ?? null,
    },
  };
}
