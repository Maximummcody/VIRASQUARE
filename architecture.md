# ViraSquare architecture

## Existing application

React 19, TypeScript, Tailwind 4, Express, tRPC 11, Drizzle ORM/MySQL and S3-compatible storage. Existing authentication resolves a users record; user/admin is an application privilege, not a workspace kind. Home and the Business router resolve one business_profiles row per user. content_items.profileId references that Business profile, while products, media and Instagram records are user-owned. The existing Business navigation and design are retained without changes in Group 1.

## Group 1 boundary

Add two tables without altering Business tables:

- `workspaces`: ID, userId, kind (business/creator), timestamps; unique (userId, kind), user FK.
- `business_workspace_profiles`: workspaceId (primary key/FK), businessProfileId (unique/FK). Links the existing Business profile without copying, changing or deleting it.

Backfill existing Business profiles into workspace identity and links through an explicit migration. No startup migration or writes are added. Deleting a workspace link or identity must not delete the Business profile or content. The link is not a substitute for owner checks: resolution joins workspaces, the link and business_profiles and verifies the current user owns both sides and that the workspace is Business.

This is a bounded compatibility foundation. It does not claim that current Business content/visual/social tables have been converted to workspace ownership; they remain exclusive to the legacy Business domain. Future Creator records must carry explicit workspace ownership and use the workspace context helper. Creator routes must not call existing Business profile/generation services. No workspace membership/team model or extra identities are shipped now.

## Server services and API

A standalone workspace service takes the authenticated account ID from trusted server context. Helpers provide listing, identity provisioning, explicit ID/kind authorization, additive linking for existing Business profiles, and Business profile resolution through a validated link. Provisioning runs in database transactions and uses uniqueness constraints to tolerate retries/concurrency without overwriting profile data.

Read-only `workspaces.list` and `workspaces.context` API procedures are additive. No customer-facing mutation activates Creator, chooses an active workspace, or changes existing Business routing. The current Business router and db profile functions stay unchanged and do not query new tables, ensuring compatibility before live migration. A missing/unavailable foundation must not be mistaken for a valid workspace; new APIs fail explicitly, while old Business paths remain independent.

## Migration, testing and release

Generate a new Drizzle migration/snapshot; append additive backfill SQL. Replay old migrations and the new migration only with manus-webdev-test in an empty ephemeral DB. Seed legacy test records before applying the new migration in isolated tests and assert exact preservation. Test services and real tRPC caller behavior against that database; do not mock the workspace persistence layer. External provider calls are excluded.

The managed database is shared by Preview and production, so no managed writes or DDL are authorized. Main currently auto-publishes. Work on a named feature branch and push that branch only. No main merge, checkpoint-triggered publication, live migration, or deployment occurs in Group 1. Backup via an authorized existing GitHub mirror, if available, must use the same feature branch rather than advancing its main.

## Future extension points (not implemented)

Creator profile and resumable onboarding; creation versus publishing availability; planned calendar slots; persistent ideas; workspace-owned content kits and immutable versions; carousel graphics via reusable rendering infrastructure; manual publication records tied to exact versions; Audience Signals with raw-text preservation and deletion policy. Direct Creator publishing requires a separate later approval and finished platform-eligible media, never a script alone.

## Visual and runtime preservation

Existing approved navy/electric-blue identity, layouts, navigation, auth, cookies, Vite/runtime setup and assets are untouched. No new visual assets or services are required for this backend-only group.
