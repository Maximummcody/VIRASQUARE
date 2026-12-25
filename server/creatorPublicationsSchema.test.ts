import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { getTableConfig } from "drizzle-orm/mysql-core";
import { describe, expect, it } from "vitest";
import { creatorPublications } from "../drizzle/schema";
import {
  creatorPublicationListSchema,
  creatorPublicationLogSchema,
  creatorPublicationPlatformLabels,
  creatorPublicationPlatformValues,
} from "../shared/creatorPublications";

const validInput = () => ({
  kitId: 1,
  versionId: 2,
  platform: "instagram" as const,
  publicationDate: "2026-12-25",
  confirm: true as const,
  requestKey: randomUUID(),
});

describe("Creator publication shared validation", () => {
  it("exports the approved platform set with user-facing labels", () => {
    expect(creatorPublicationPlatformValues).toEqual([
      "instagram",
      "tiktok",
      "youtube",
      "facebook",
      "linkedin",
      "x",
      "other",
    ]);
    expect(creatorPublicationPlatformLabels).toMatchObject({
      instagram: "Instagram",
      tiktok: "TikTok",
      youtube: "YouTube",
      facebook: "Facebook",
      linkedin: "LinkedIn",
      x: "X",
      other: "Other",
    });
  });

  it("accepts real dates, HTTPS links without credentials, and normalizes optional strings", () => {
    expect(
      creatorPublicationLogSchema.parse({
        ...validInput(),
        publicationDate: "2024-02-29",
        postUrl: "  https://example.test/posts/1  ",
        accountLabel: "  Studio channel  ",
      })
    ).toMatchObject({
      publicationDate: "2024-02-29",
      postUrl: "https://example.test/posts/1",
      accountLabel: "Studio channel",
    });
    expect(
      creatorPublicationLogSchema.parse({
        ...validInput(),
        postUrl: "  ",
        accountLabel: "\t",
      })
    ).toMatchObject({ postUrl: null, accountLabel: null });
    expect(
      creatorPublicationLogSchema.parse({
        ...validInput(),
        postUrl: null,
        accountLabel: null,
      })
    ).toMatchObject({ postUrl: null, accountLabel: null });
  });

  it.each([
    "2025-02-29",
    "2026-04-31",
    "2026-13-01",
    "2026-00-12",
    "0000-01-01",
    "2026/12/25",
  ])("rejects impossible or noncanonical calendar date %s", publicationDate => {
    expect(
      creatorPublicationLogSchema.safeParse({
        ...validInput(),
        publicationDate,
      }).success
    ).toBe(false);
  });

  it.each([
    "http://example.test/post",
    "javascript:alert(1)",
    "https://user:secret@example.test/post",
    "https://example.test/post\nheader",
    `https://example.test/${"a".repeat(2050)}`,
  ])("rejects unsafe or overlong post URL %s", postUrl => {
    expect(
      creatorPublicationLogSchema.safeParse({ ...validInput(), postUrl })
        .success
    ).toBe(false);
  });

  it("requires literal confirmation, positive IDs and UUID keys, and rejects extra input fields", () => {
    expect(
      creatorPublicationLogSchema.safeParse({ ...validInput(), confirm: false })
        .success
    ).toBe(false);
    expect(
      creatorPublicationLogSchema.safeParse({ ...validInput(), kitId: 0 })
        .success
    ).toBe(false);
    expect(
      creatorPublicationLogSchema.safeParse({
        ...validInput(),
        requestKey: "no",
      }).success
    ).toBe(false);
    expect(
      creatorPublicationLogSchema.safeParse({
        ...validInput(),
        ownerId: 99,
      }).success
    ).toBe(false);
  });

  it("defaults list pagination and enforces strict filters and bounded pages", () => {
    expect(creatorPublicationListSchema.parse({})).toEqual({ limit: 20 });
    expect(
      creatorPublicationListSchema.parse({ limit: 50, search: "  mug  " })
    ).toEqual({
      limit: 50,
      search: "mug",
    });
    expect(creatorPublicationListSchema.safeParse({ limit: 51 }).success).toBe(
      false
    );
    expect(
      creatorPublicationListSchema.safeParse({ versionId: 1, accountId: 3 })
        .success
    ).toBe(false);
  });
});

describe("Creator publication additive storage", () => {
  const read = (file: string) =>
    readFileSync(new URL(`../drizzle/${file}`, import.meta.url), "utf8");

  it("enforces workspace request uniqueness and the exact owned version tuple", () => {
    const table = getTableConfig(creatorPublications);
    expect(table.name).toBe("creator_publications");
    const requestIndex = table.indexes.find(
      index => index.config.name === "creator_publication_request_idx"
    )!;
    expect(requestIndex.config.unique).toBe(true);
    expect(
      requestIndex.config.columns.map(
        column => (column as { name?: string }).name
      )
    ).toEqual(["workspaceId", "requestKey"]);
    const versionFk = table.foreignKeys.find(
      key => key.getName() === "creator_publication_version_owner_fk"
    )!;
    expect(versionFk.reference().columns.map(column => column.name)).toEqual([
      "versionId",
      "kitId",
      "workspaceId",
    ]);
    expect(
      versionFk.reference().foreignColumns.map(column => column.name)
    ).toEqual(["id", "kitId", "workspaceId"]);
    expect(
      table.columns.find(column => column.name === "publicationDate")?.dataType
    ).toBe("string");
  });

  it("adds only the publication table and preserves every earlier snapshot table", () => {
    const previous = JSON.parse(read("meta/0024_snapshot.json"));
    const current = JSON.parse(read("meta/0025_snapshot.json"));
    expect(current.prevId).toBe(previous.id);
    expect(Object.keys(current.tables).sort()).toEqual(
      [...Object.keys(previous.tables), "creator_publications"].sort()
    );
    for (const [name, table] of Object.entries(previous.tables))
      expect(current.tables[name]).toEqual(table);
    const journal = JSON.parse(read("meta/_journal.json"));
    expect(journal.entries[25]).toMatchObject({
      idx: 25,
      tag: "0025_creator_publications",
    });
    const migration = read("0025_creator_publications.sql");
    expect(migration).toContain(
      "FOREIGN KEY (`versionId`,`kitId`,`workspaceId`)"
    );
    expect(migration).not.toMatch(
      /^\s*(?:INSERT|UPDATE|DELETE|REPLACE|DROP|TRUNCATE)\b/im
    );
    expect(migration).not.toMatch(/ALTER TABLE `(?!creator_publications`)/);
  });
});
