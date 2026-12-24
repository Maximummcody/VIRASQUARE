import { TRPCError } from "@trpc/server";
import { and, asc, eq, sql } from "drizzle-orm";
import {
  businessProfiles,
  businessWorkspaceProfiles,
  workspaces,
  type BusinessProfile,
  type Workspace,
  type WorkspaceKind,
} from "../drizzle/schema";
import { getDb } from "./db";

export type WorkspaceContext =
  | { workspace: Workspace & { kind: "business" }; profile: BusinessProfile }
  | { workspace: Workspace & { kind: "creator" }; profile: null };

async function requireDatabase() {
  const database = await getDb();
  if (!database) {
    throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database is unavailable." });
  }
  return database;
}

function unavailableWorkspace(): never {
  // Use the same response for missing, foreign-account and wrong-kind IDs.
  throw new TRPCError({ code: "NOT_FOUND", message: "This workspace is unavailable." });
}

/** Read-only: no automatic provisioning or migration during login/listing. */
export async function listWorkspaces(userId: number) {
  const database = await requireDatabase();
  return database.select().from(workspaces)
    .where(eq(workspaces.userId, userId)).orderBy(asc(workspaces.id));
}

/** Trusted server helper; owner identity must come from authenticated context, not input. */
export async function provisionWorkspaceIdentity(userId: number, kind: WorkspaceKind) {
  const database = await requireDatabase();
  return database.transaction(async transaction => {
    await transaction.insert(workspaces).values({ userId, kind }).onDuplicateKeyUpdate({
      set: { id: sql`${workspaces.id}` },
    });
    const [workspace] = await transaction.select().from(workspaces)
      .where(and(eq(workspaces.userId, userId), eq(workspaces.kind, kind))).limit(1).for("update");
    if (!workspace) unavailableWorkspace();
    return workspace;
  });
}

/** Explicit ID and expected-kind authorization. Creator never falls back to Business. */
export async function resolveWorkspaceContext(
  userId: number,
  workspaceId: number,
  expectedKind: WorkspaceKind,
): Promise<WorkspaceContext> {
  const database = await requireDatabase();
  const [workspace] = await database.select().from(workspaces).where(and(
    eq(workspaces.id, workspaceId),
    eq(workspaces.userId, userId),
    eq(workspaces.kind, expectedKind),
  )).limit(1);
  if (!workspace) unavailableWorkspace();

  if (workspace.kind === "creator") {
    const [invalidLink] = await database.select({ workspaceId: businessWorkspaceProfiles.workspaceId })
      .from(businessWorkspaceProfiles)
      .where(eq(businessWorkspaceProfiles.workspaceId, workspace.id)).limit(1);
    if (invalidLink) {
      throw new TRPCError({ code: "PRECONDITION_FAILED", message: "This Creator workspace has an invalid Business profile link." });
    }
    // Creator identity is provisionable infrastructure only; there is no Creator profile yet.
    return { workspace: { ...workspace, kind: "creator" }, profile: null };
  }

  const [linked] = await database.select({ profile: businessProfiles })
    .from(businessWorkspaceProfiles)
    .innerJoin(businessProfiles, eq(businessProfiles.id, businessWorkspaceProfiles.businessProfileId))
    .where(and(
      eq(businessWorkspaceProfiles.workspaceId, workspace.id),
      eq(businessProfiles.userId, userId),
    )).limit(1);
  if (!linked) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "This Business workspace has no valid profile link. Your existing Business access is unchanged.",
    });
  }
  return { workspace: { ...workspace, kind: "business" }, profile: linked.profile };
}

/** Link the EXISTING profile only. Never insert, update, regenerate or replace Business data. */
export async function linkExistingBusinessWorkspace(userId: number): Promise<WorkspaceContext> {
  const database = await requireDatabase();
  return database.transaction(async transaction => {
    const [profile] = await transaction.select().from(businessProfiles)
      .where(eq(businessProfiles.userId, userId)).limit(1).for("update");
    if (!profile) {
      throw new TRPCError({ code: "PRECONDITION_FAILED", message: "An existing Business profile is required." });
    }

    await transaction.insert(workspaces).values({ userId, kind: "business" }).onDuplicateKeyUpdate({
      set: { id: sql`${workspaces.id}` },
    });
    const [workspace] = await transaction.select().from(workspaces)
      .where(and(eq(workspaces.userId, userId), eq(workspaces.kind, "business"))).limit(1).for("update");
    if (!workspace) unavailableWorkspace();

    await transaction.insert(businessWorkspaceProfiles).values({
      workspaceId: workspace.id,
      businessProfileId: profile.id,
    }).onDuplicateKeyUpdate({ set: { workspaceId: sql`${businessWorkspaceProfiles.workspaceId}` } });
    const [link] = await transaction.select().from(businessWorkspaceProfiles).where(and(
      eq(businessWorkspaceProfiles.workspaceId, workspace.id),
      eq(businessWorkspaceProfiles.businessProfileId, profile.id),
    )).limit(1).for("update");
    if (!link) {
      throw new TRPCError({ code: "CONFLICT", message: "This Business profile already has a conflicting workspace link." });
    }
    return { workspace: { ...workspace, kind: "business" }, profile };
  });
}
