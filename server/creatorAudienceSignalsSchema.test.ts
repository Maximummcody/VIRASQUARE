import { readFileSync } from "node:fs";
import { getTableConfig } from "drizzle-orm/mysql-core";
import { describe, expect, it } from "vitest";

import {
  creatorAudienceSignalCategoryValues,
  creatorAudienceSignals,
} from "../drizzle/schema";

const read = (file: string) =>
  readFileSync(new URL(`../drizzle/${file}`, import.meta.url), "utf8");

describe("Creator Audience Signals additive storage", () => {
  it("defines a bounded Creator-owned signal record and private idempotency fields", () => {
    expect(creatorAudienceSignalCategoryValues).toEqual([
      "question",
      "comment",
      "poll",
      "conversation",
      "other",
    ]);
    const signals = getTableConfig(creatorAudienceSignals);
    expect(signals.name).toBe("creator_audience_signals");
    expect(
      signals.columns.map(column => [
        column.name,
        column.getSQLType(),
        column.notNull,
      ])
    ).toEqual(
      expect.arrayContaining([
        ["id", "int", true],
        ["workspaceId", "int", true],
        ["summary", "varchar(600)", true],
        [
          "category",
          "enum('question','comment','poll','conversation','other')",
          true,
        ],
        ["observationDate", "date", false],
        ["status", "enum('active','archived')", true],
        ["revision", "int", true],
        ["requestKey", "varchar(36)", true],
        ["creationHash", "varchar(64)", true],
      ])
    );
    expect(
      signals.columns.find(column => column.name === "observationDate")
        ?.dataType
    ).toBe("string");
    expect(
      signals.indexes.find(
        index => index.config.name === "creator_audience_signal_request_idx"
      )?.config.unique
    ).toBe(true);
    expect(
      signals.indexes
        .find(
          index => index.config.name === "creator_audience_signal_request_idx"
        )
        ?.config.columns.map(column => (column as { name?: string }).name)
    ).toEqual(["workspaceId", "requestKey"]);
    expect(
      signals.indexes
        .find(
          index =>
            index.config.name === "creator_audience_signal_owner_status_idx"
        )
        ?.config.columns.map(column => (column as { name?: string }).name)
    ).toEqual(["workspaceId", "status", "id"]);
    const workspaceFk = signals.foreignKeys.find(key =>
      key.getName().includes("workspace")
    )!;
    expect(workspaceFk.reference().columns.map(column => column.name)).toEqual([
      "workspaceId",
    ]);
    expect(
      workspaceFk.reference().foreignColumns.map(column => column.name)
    ).toEqual(["id"]);
  });

  it("creates only the additive G7 signal table and its indexes in migration 0024", () => {
    const migration = read("0024_creator_audience_signals.sql");
    const statements = migration
      .split(/--> statement-breakpoint/)
      .map(statement => statement.trim())
      .filter(Boolean);
    expect(statements.length).toBeGreaterThanOrEqual(3);
    expect(
      statements.some(statement =>
        /^CREATE TABLE `creator_audience_signals`\s*\(/.test(statement)
      )
    ).toBe(true);
    expect(
      statements.every(statement =>
        /^(?:CREATE TABLE `creator_audience_signals`\s*\(|CREATE (?:UNIQUE )?INDEX `creator_audience_signal_[^`]+` ON `creator_audience_signals`\s*\()/.test(
          statement
        )
      )
    ).toBe(true);
    expect(migration).not.toMatch(/^\s*(?:INSERT|UPDATE|DELETE|REPLACE)\b/im);
    expect(migration).not.toMatch(
      /^\s*(?:ALTER TABLE|DROP TABLE|TRUNCATE)\b/im
    );
    expect(migration).not.toMatch(
      /REFERENCES `(?:business_profiles|content_items|products|creator_idea_bank|creator_kits|creator_kit_versions)`/
    );
    expect(migration).toContain(
      "FOREIGN KEY (`workspaceId`) REFERENCES `workspaces`(`id`)"
    );
  });

  it("links snapshot 0024 to 0023 and changes only by adding the signal table", () => {
    const previous = JSON.parse(read("meta/0023_snapshot.json"));
    const current = JSON.parse(read("meta/0024_snapshot.json"));
    expect(current.prevId).toBe(previous.id);
    expect(Object.keys(current.tables).sort()).toEqual(
      [...Object.keys(previous.tables), "creator_audience_signals"].sort()
    );
    for (const [name, table] of Object.entries(previous.tables))
      expect(current.tables[name]).toEqual(table);
    expect(current.tables.creator_audience_signals.columns).toMatchObject({
      summary: { type: "varchar(600)", notNull: true },
      category: {
        type: "enum('question','comment','poll','conversation','other')",
        notNull: true,
      },
      observationDate: { type: "date", notNull: false },
      requestKey: { type: "varchar(36)", notNull: true },
      creationHash: { type: "varchar(64)", notNull: true },
    });
    expect(
      current.tables.creator_audience_signals.indexes
        .creator_audience_signal_request_idx
    ).toEqual({
      name: "creator_audience_signal_request_idx",
      columns: ["workspaceId", "requestKey"],
      isUnique: true,
    });
    expect(
      current.tables.creator_audience_signals.indexes
        .creator_audience_signal_owner_status_idx
    ).toEqual({
      name: "creator_audience_signal_owner_status_idx",
      columns: ["workspaceId", "status", "id"],
      isUnique: false,
    });
    expect(
      current.tables.creator_audience_signals.foreignKeys
        .creator_audience_signal_workspace_fk
    ).toMatchObject({
      columnsFrom: ["workspaceId"],
      columnsTo: ["id"],
      tableTo: "workspaces",
      onDelete: "cascade",
    });

    const journal = JSON.parse(read("meta/_journal.json"));
    expect(journal.entries[24]).toMatchObject({
      idx: 24,
      tag: "0024_creator_audience_signals",
    });
    expect(journal.entries.map((entry: { idx: number }) => entry.idx)).toEqual(
      Array.from({ length: journal.entries.length }, (_, index) => index)
    );
  });
});
