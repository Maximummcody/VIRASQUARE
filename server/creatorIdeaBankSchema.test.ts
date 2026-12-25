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
        ["source", "enum('manual','alternative','developed')", true],
        ["entryType", "enum('structured','raw_thought','developed')", true],
        ["sourceKey", "varchar(80)", true],
        ["creationHash", "varchar(64)", true],
        ["rawThought", "text", false],
        ["title", "varchar(300)", false],
        ["objective", "varchar(100)", false],
        ["format", "enum('short_video_kit','carousel_kit')", false],
        ["brief", "text", false],
        ["sourceIdeaId", "int", false],
        ["sourceIdeaRevision", "int", false],
        ["sourceThoughtSnapshot", "text", false],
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
        ?.config.columns.map(column => (column as { name?: string }).name)
    ).toEqual(["workspaceId", "status", "id"]);
    expect(
      bank.indexes
        .find(
          index =>
            index.config.name === "creator_idea_bank_owner_type_status_idx"
        )
        ?.config.columns.map(column => (column as { name?: string }).name)
    ).toEqual(["workspaceId", "entryType", "status", "id"]);
    const bankWorkspaceFk = bank.foreignKeys.find(key =>
      key.getName().includes("workspace")
    )!;
    expect(
      bankWorkspaceFk.reference().columns.map(column => column.name)
    ).toEqual(["workspaceId"]);
    expect(
      bankWorkspaceFk.reference().foreignColumns.map(column => column.name)
    ).toEqual(["id"]);
    const sourceIdeaFk = bank.foreignKeys.find(key =>
      key.getName().includes("source_idea")
    )!;
    expect(sourceIdeaFk.reference().columns.map(column => column.name)).toEqual(
      ["sourceIdeaId", "workspaceId"]
    );
    expect(
      sourceIdeaFk.reference().foreignColumns.map(column => column.name)
    ).toEqual(["id", "workspaceId"]);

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
    expect(journal.entries[22]).toMatchObject({
      idx: 22,
      tag: "0022_creator_idea_bank",
    });
    expect(journal.entries.map((entry: { idx: number }) => entry.idx)).toEqual(
      Array.from({ length: journal.entries.length }, (_, index) => index)
    );
  });

  it("adds only the Idea Bank entry-type delta in migration 0023", () => {
    const migration = read("0023_creator_idea_development.sql");
    const statements = migration
      .split(/--> statement-breakpoint/)
      .map(statement => statement.trim())
      .filter(Boolean);

    expect(statements.length).toBeGreaterThan(0);
    expect(
      statements.every(statement =>
        /^(?:ALTER TABLE `creator_idea_bank`(?=\s)|CREATE (?:UNIQUE )?INDEX `creator_idea_bank_[^`]+` ON `creator_idea_bank`(?=\s))/i.test(
          statement
        )
      )
    ).toBe(true);
    expect(migration).not.toMatch(
      /^\s*(?:CREATE TABLE|ALTER TABLE|DROP TABLE)\s+`(?!creator_idea_bank(?:_[^`]+)?`)[^`]+`/im
    );
    expect(migration).not.toMatch(/^\s*(?:DROP TABLE|TRUNCATE)\b/im);
    expect(migration).not.toMatch(/^\s*(?:INSERT|UPDATE|DELETE|REPLACE)\b/im);
  });

  it("clones the 0022 snapshot for 0023 without changing prior tables outside the Idea Bank delta", () => {
    const previous = JSON.parse(read("meta/0022_snapshot.json"));
    const current = JSON.parse(read("meta/0023_snapshot.json"));
    expect(current.prevId).toBe(previous.id);
    expect(Object.keys(current.tables).sort()).toEqual(
      Object.keys(previous.tables).sort()
    );
    for (const [name, table] of Object.entries(previous.tables)) {
      if (name !== "creator_idea_bank")
        expect(current.tables[name]).toEqual(table);
    }
    const previousBank = previous.tables.creator_idea_bank;
    const currentBank = current.tables.creator_idea_bank;
    const expectedColumns = {
      ...previousBank.columns,
      source: {
        ...previousBank.columns.source,
        type: "enum('manual','alternative','developed')",
      },
      entryType: {
        name: "entryType",
        type: "enum('structured','raw_thought','developed')",
        primaryKey: false,
        notNull: true,
        autoincrement: false,
        default: "'structured'",
      },
      rawThought: {
        name: "rawThought",
        type: "text",
        primaryKey: false,
        notNull: false,
        autoincrement: false,
      },
      title: { ...previousBank.columns.title, notNull: false },
      objective: { ...previousBank.columns.objective, notNull: false },
      format: {
        ...previousBank.columns.format,
        type: "enum('short_video_kit','carousel_kit')",
        notNull: false,
      },
      brief: { ...previousBank.columns.brief, notNull: false },
      sourceIdeaId: {
        name: "sourceIdeaId",
        type: "int",
        primaryKey: false,
        notNull: false,
        autoincrement: false,
      },
      sourceIdeaRevision: {
        name: "sourceIdeaRevision",
        type: "int",
        primaryKey: false,
        notNull: false,
        autoincrement: false,
      },
      sourceThoughtSnapshot: {
        name: "sourceThoughtSnapshot",
        type: "text",
        primaryKey: false,
        notNull: false,
        autoincrement: false,
      },
    };
    expect(currentBank.columns).toEqual(expectedColumns);
    expect(currentBank.indexes.creator_idea_bank_owner_status_idx).toEqual(
      previousBank.indexes.creator_idea_bank_owner_status_idx
    );
    expect(currentBank.indexes.creator_idea_bank_source_idx).toEqual(
      previousBank.indexes.creator_idea_bank_source_idx
    );
    expect(currentBank.indexes.creator_idea_bank_workspace_pair_idx).toEqual(
      previousBank.indexes.creator_idea_bank_workspace_pair_idx
    );
    expect(currentBank.indexes).toEqual({
      ...previousBank.indexes,
      creator_idea_bank_owner_type_status_idx: {
        name: "creator_idea_bank_owner_type_status_idx",
        columns: ["workspaceId", "entryType", "status", "id"],
        isUnique: false,
      },
      creator_idea_bank_source_idea_idx: {
        name: "creator_idea_bank_source_idea_idx",
        columns: ["sourceIdeaId", "workspaceId"],
        isUnique: false,
      },
    });
    expect(currentBank.foreignKeys).toEqual({
      ...previousBank.foreignKeys,
      creator_idea_bank_source_idea_fk: {
        name: "creator_idea_bank_source_idea_fk",
        tableFrom: "creator_idea_bank",
        tableTo: "creator_idea_bank",
        columnsFrom: ["sourceIdeaId", "workspaceId"],
        columnsTo: ["id", "workspaceId"],
        onDelete: "no action",
        onUpdate: "no action",
      },
    });
    expect(currentBank.compositePrimaryKeys).toEqual(
      previousBank.compositePrimaryKeys
    );
    expect(currentBank.uniqueConstraints).toEqual(
      previousBank.uniqueConstraints
    );
    expect(currentBank.checkConstraint).toEqual(previousBank.checkConstraint);
    expect(current.tables.creator_idea_bank.columns.entryType).toMatchObject({
      type: "enum('structured','raw_thought','developed')",
      notNull: true,
    });

    const journal = JSON.parse(read("meta/_journal.json"));
    expect(journal.entries[23]).toMatchObject({
      idx: 23,
      tag: "0023_creator_idea_development",
    });
    expect(journal.entries.map((entry: { idx: number }) => entry.idx)).toEqual(
      Array.from({ length: journal.entries.length }, (_, index) => index)
    );
  });
});
