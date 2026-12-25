import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { getTableConfig } from "drizzle-orm/mysql-core";
import {
  creatorKits,
  creatorKitVersions,
  creatorKitSlides,
} from "../drizzle/schema";

const read = (file: string) =>
  readFileSync(new URL(`../drizzle/${file}`, import.meta.url), "utf8");

describe("Creator carousel additive storage", () => {
  it("adds only Creator DDL and keeps migration 0020 unchanged", () => {
    const migration = read("0021_creator_carousel_slides.sql");
    expect(migration).toContain("enum('short_video_kit','carousel_kit')");
    expect(migration).toContain(
      "REFERENCES `creator_kit_versions` (`id`,`kitId`,`workspaceId`)"
    );
    expect(migration).toContain("UNIQUE (`versionId`,`slideNumber`)");
    expect(migration).not.toMatch(
      /(?:ALTER TABLE|CREATE TABLE|REFERENCES) `(?:content_items|visual_slides|visual_deliverables|business_profiles|social_accounts|social_publish_attempts|products)`/
    );
    expect(migration).not.toMatch(/^\s*(?:INSERT|UPDATE|DELETE)\s/im);
    expect(read("0020_creator_kits.sql")).toContain(
      "`format` enum('short_video_kit') NOT NULL"
    );
  });

  it("keeps short-video metadata optional and pairs slides to exact version, kit and workspace", () => {
    const kits = getTableConfig(creatorKits);
    expect(
      kits.columns.find(column => column.name === "format")!.enumValues
    ).toEqual(["short_video_kit", "carousel_kit"]);
    const versions = getTableConfig(creatorKitVersions);
    for (const field of ["designSystem", "rendererVersion"]) {
      expect(
        versions.columns.find(column => column.name === field)!.notNull
      ).toBe(false);
    }
    const slides = getTableConfig(creatorKitSlides);
    const ownership = slides.foreignKeys.find(
      key => key.getName() === "creator_slide_version_owner_fk"
    )!;
    expect(ownership.reference().columns.map(column => column.name)).toEqual([
      "versionId",
      "kitId",
      "workspaceId",
    ]);
    expect(
      ownership.reference().foreignColumns.map(column => column.name)
    ).toEqual(["id", "kitId", "workspaceId"]);
    expect(
      slides.indexes.find(
        index => index.config.name === "creator_slide_order_idx"
      )!.config.unique
    ).toBe(true);
  });

  it("records a complete snapshot without altering any existing Business table", () => {
    const previous = JSON.parse(read("meta/0020_snapshot.json"));
    const current = JSON.parse(read("meta/0021_snapshot.json"));
    expect(current.prevId).toBe(previous.id);
    for (const [name, table] of Object.entries(previous.tables)) {
      if (!["creator_kits", "creator_kit_versions"].includes(name))
        expect(current.tables[name]).toEqual(table);
    }
    expect(Object.keys(current.tables).length).toBe(
      Object.keys(previous.tables).length + 1
    );
    expect(
      current.tables.creator_kit_slides.foreignKeys
        .creator_slide_version_owner_fk.columnsFrom
    ).toEqual(["versionId", "kitId", "workspaceId"]);
    const journal = JSON.parse(read("meta/_journal.json"));
    expect(journal.entries[21]).toMatchObject({
      idx: 21,
      tag: "0021_creator_carousel_slides",
    });
    expect(journal.entries.map((entry: { idx: number }) => entry.idx)).toEqual(
      Array.from({ length: journal.entries.length }, (_, index) => index)
    );
  });
});
