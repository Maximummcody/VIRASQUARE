import { z } from "zod";

export const creatorPublicationPlatformValues = [
  "instagram",
  "tiktok",
  "youtube",
  "facebook",
  "linkedin",
  "x",
  "other",
] as const;

export type CreatorPublicationPlatform =
  (typeof creatorPublicationPlatformValues)[number];

export const creatorPublicationPlatformLabels: Record<
  CreatorPublicationPlatform,
  string
> = {
  instagram: "Instagram",
  tiktok: "TikTok",
  youtube: "YouTube",
  facebook: "Facebook",
  linkedin: "LinkedIn",
  x: "X",
  other: "Other",
};

const controlCharacters = /[\u0000-\u001f\u007f-\u009f]/;

export function isValidCreatorPublicationDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  // MySQL DATE values support years 1000–9999; validate the Gregorian
  // calendar directly so parsing cannot normalize impossible dates.
  if (year < 1000 || year > 9999 || month < 1 || month > 12 || day < 1)
    return false;
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [
    31,
    leapYear ? 29 : 28,
    31,
    30,
    31,
    30,
    31,
    31,
    30,
    31,
    30,
    31,
  ][month - 1];
  return daysInMonth !== undefined && day <= daysInMonth;
}

export function isSafeCreatorPublicationUrl(value: string): boolean {
  if (controlCharacters.test(value) || !/^https:\/\//i.test(value))
    return false;
  try {
    const parsed = new URL(value);
    return (
      parsed.protocol === "https:" &&
      parsed.hostname.length > 0 &&
      parsed.username.length === 0 &&
      parsed.password.length === 0
    );
  } catch {
    return false;
  }
}

const optionalUrl = z.preprocess(
  value =>
    typeof value === "string" && value.trim().length === 0 ? null : value,
  z
    .string()
    .refine(
      value => !controlCharacters.test(value),
      "URL cannot contain control characters."
    )
    .transform(value => value.trim())
    .pipe(
      z
        .string()
        .max(2048, "URL must be 2048 characters or fewer.")
        .refine(
          isSafeCreatorPublicationUrl,
          "Enter a safe HTTPS URL without credentials."
        )
    )
    .nullable()
    .optional()
);

const optionalLabel = z.preprocess(
  value =>
    typeof value === "string" && value.trim().length === 0 ? null : value,
  z.string().trim().max(100).nullable().optional()
);

export const creatorPublicationLogSchema = z
  .object({
    kitId: z.number().int().positive(),
    versionId: z.number().int().positive(),
    platform: z.enum(creatorPublicationPlatformValues),
    publicationDate: z
      .string()
      .refine(
        isValidCreatorPublicationDate,
        "Enter a real publication date in YYYY-MM-DD format."
      ),
    postUrl: optionalUrl,
    accountLabel: optionalLabel,
    confirm: z.literal(true),
    requestKey: z.string().uuid(),
  })
  .strict();

export const creatorPublicationListSchema = z
  .object({
    kitId: z.number().int().positive().optional(),
    versionId: z.number().int().positive().optional(),
    search: z.string().trim().max(200).optional(),
    platform: z.enum(creatorPublicationPlatformValues).optional(),
    limit: z.number().int().min(1).max(50).default(20),
    cursor: z.number().int().positive().optional(),
  })
  .strict();

export type CreatorPublicationLogInput = z.infer<
  typeof creatorPublicationLogSchema
>;
export type CreatorPublicationListInput = z.infer<
  typeof creatorPublicationListSchema
>;
