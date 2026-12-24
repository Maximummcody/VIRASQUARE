import { readFileSync } from "node:fs";
import { getTableConfig } from "drizzle-orm/mysql-core";
import { describe, expect, it } from "vitest";

import { creatorIdeaBank, creatorKits } from "../drizzle/schema";

const read = (file: string) =>
  readFileSync(new URL(`../drizzle/${file}`, import.meta.url), "utf8");

describe("Creator Idea Bank additive storage", () => {
  it("defines bounded owned Bank rows, stable source uniqueness, and exact workspace kit references", () => {
    const bank = getTableConfig(creatorIdeaBank);
    expect(bank.name).toBe("creator_idea_bank");
    expect(
      bank.columns.map(column => [
        column.name,
        column.getSQLType(),
        column.notNull,
      ])
    ).toEqual(
      expect.arrayContaining([
        ["id", "int", true],
        ["workspaceId", "int", true],
        ["source", "enum('manual','alternative')", true],
        ["sourceKey", "varchar(80)", true],
        ["creationHash", "varchar(64)", true],
        ["title", "varchar(300)", true],
        ["objective", "varchar(100)", true],
        ["format", "enum('short_video_kit','carousel_kit')", true],
        ["brief", "text", true],
        ["status", "enum('active','archived')", true],
        ["revision", "int", true],
        ["contentRevision", "int", true],
      ])
    );
    expect(
      bank.indexes.find(
        index => index.config.name === "creator_idea_bank_source_idx"
      )?.config.unique
    ).toBe(true);
    expect(
      bank.indexes.find(
        index => index.config.name === "creator_idea_bank_workspace_pair_idx"
      )?.config.unique
    ).toBe(true);
    expect(
      bank.indexes.find(
        index => index.config.name === "creator_idea_bank_owner_status_idx"
      )?.config.unique
    ).not.toBe(true);
    expect(
      bank.indexes
        .find(
          index => index.config.name === "creator_idea_bank_owner_status_idx"
        )
        ?.config.columns.map(column => column.name)
    ).toEqual(["workspaceId", "status", "id"]);
    const bankWorkspaceFk = bank.foreignKeys.find(key =>
      key.getName().includes("workspace")
    )!;
    expect(
      bankWorkspaceFk.reference().columns.map(column => column.name)
    ).toEqual(["workspaceId"]);
    expect(
      bankWorkspaceFk.reference().foreignColumns.map(column => column.name)
    ).toEqual(["id"]);

    const kits = getTableConfig(creatorKits);
    expect(
      kits.columns.find(column => column.name === "source")!.enumValues
    ).toEqual(["calendar", "alternative", "idea_bank"]);
    expect(
      kits.columns.find(column => column.name === "ideaBankId")!.notNull
    ).toBe(false);
    expect(
      kits.columns.find(column => column.name === "ideaBankRevision")!.notNull
    ).toBe(false);
    const bankKitFk = kits.foreignKeys.find(key =>
      key.getName().includes("idea_bank")
    )!;
    expect(bankKitFk.reference().columns.map(column => column.name)).toEqual([
      "ideaBankId",
      "workspaceId",
    ]);
    expect(
      bankKitFk.reference().foreignColumns.map(column => column.name)
    ).toEqual(["id", "workspaceId"]);
  });

  it("ships only the additive Bank table and Creator kit ALTER statements, without data writes", () => {
    const migration = read("0022_creator_idea_bank.sql");
    const statements = migration
      .split(/--> statement-breakpoint/)
      .map(statement => statement.trim())
      .filter(Boolean);
    expect(
      statements.some(statement =>
        /^CREATE TABLE `creator_idea_bank`\s*\(/.test(statement)
      )
    ).toBe(true);
    expect(statements.length).toBeGreaterThanOrEqual(2);
    expect(
      statements.every(statement =>
        /^(?:CREATE TABLE `creator_idea_bank`\s*\(|ALTER TABLE `creator_kits`\s|ALTER TABLE `creator_idea_bank` ADD CONSTRAINT `creator_idea_bank_workspace_fk`|CREATE INDEX `creator_(?:idea_bank_owner_status_idx|kit_idea_bank_idx)`)/.test(
          statement
        )
      )
    ).toBe(true);
    expect(migration).not.toMatch(/^\s*(?:INSERT|UPDATE|DELETE|REPLACE)\b/im);
    expect(migration).not.toMatch(
      /^(?:CREATE TABLE|ALTER TABLE|DROP TABLE)\s+`(?:business_profiles|content_items|products|product_media|visual_deliverables|visual_slides|social_accounts|social_publish_attempts|creator_calendar_ideas|creator_profiles|creator_plan_weeks)`/im
    );
    // ON DELETE / ON UPDATE clauses belong to foreign-key definitions; do not mistake
    // those clauses for standalone statements or unrelated table alterations.
    expect(
      statements
        .filter(statement => /\bON (?:DELETE|UPDATE)\b/i.test(statement))
        .every(statement =>
          /^(?:CREATE TABLE `creator_idea_bank`\s*\(|ALTER TABLE `creator_kits`\s|ALTER TABLE `creator_idea_bank` ADD CONSTRAINT `creator_idea_bank_workspace_fk`)/.test(
            statement
          )
        )
    ).toBe(true);
    expect(
      statements.some(statement =>
        /FOREIGN KEY\s*\(`ideaBankId`,\s*`workspaceId`\) REFERENCES `creator_idea_bank`\s*\(`id`,\s*`workspaceId`\)/.test(
          statement
        )
      )
    ).toBe(true);
  });

  it("extends the 0021 snapshot and journal without changing prior tables or seeded Business structure", () => {
    const previous = JSON.parse(read("meta/0021_snapshot.json"));
    const current = JSON.parse(read("meta/0022_snapshot.json"));
    expect(current.prevId).toBe(previous.id);
    for (const [name, table] of Object.entries(previous.tables)) {
      if (name !== "creator_kits") expect(current.tables[name]).toEqual(table);
    }
    expect(current.tables.creator_idea_bank).toBeDefined();
    expect(Object.keys(current.tables)).toHaveLength(
      Object.keys(previous.tables).length + 1
    );
    expect(current.tables.creator_kits.columns.ideaBankId).toMatchObject({
      type: "int",
      notNull: false,
    });
    expect(current.tables.creator_kits.columns.ideaBankRevision).toMatchObject({
      type: "int",
      notNull: false,
    });
    expect(current.tables.creator_idea_bank.foreignKeys).toEqual(
      expect.objectContaining({
        creator_idea_bank_workspace_fk: expect.objectContaining({
          columnsFrom: ["workspaceId"],
          columnsTo: ["id"],
        }),
      })
    );
    expect(
      Object.keys(current.tables).filter(name =>
        [
          "business_profiles",
          "content_items",
          "products",
          "product_media",
          "visual_deliverables",
          "visual_slides",
          "social_accounts",
          "social_publish_attempts",
        ].includes(name)
      )
    ).toHaveLength(8);

    const journal = JSON.parse(read("meta/_journal.json"));
    expect(journal.entries.at(-1)).toMatchObject({
      idx: 22,
      tag: "0022_creator_idea_bank",
    });
    expect(journal.entries.map((entry: { idx: number }) => entry.idx)).toEqual(
      Array.from({ length: 23 }, (_, index) => index)
    );
  });
});
