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

## Group 2: Creator onboarding and plan architecture

Add `creator_profiles` keyed by Creator workspace, with explicit structured fields for niche, intended audience, goal, show-up modes, preferred output formats, creation weekdays and weekly content goal; optional platforms, language and style preferences; durable onboarding step/revision, completion state and initial planning week. Draft fields are nullable until the essential completion gate is met. Server APIs always resolve the authenticated account's Creator workspace before reading or writing this row. Use monotonically increasing draft revisions and serialized writes so stale debounced autosaves cannot overwrite newer answers.

Add `creator_plan_weeks` unique by workspace/week and `creator_calendar_ideas` with plan/week/workspace ownership, slot number, creation date, title, objective, format and brief. There are no publish date/time, social account, direct-post or publication fields. AI creates only the requested number of profile-based ideas; application code assigns them deterministically across the selected available creation dates. If weekly goal exceeds available days, multiple preparation ideas may share an available day. The app rejects dates outside the confirmed availability. A short-lived generation lease with a private fencing token prevents concurrent duplicate generation and late responses from overwriting a newer retry. Ideas and ready state are committed atomically. An existing ready plan is returned unchanged unless a separately scoped replacement action is later approved.

The first-plan mutation marks onboarding complete and pins the initial week before attempting optional external generation, so AI-provider failure cannot lock the creator out. It returns either the saved plan or an explicit retry-needed state. Duplicate completion uses the pinned initial week, not a new automatic plan. A retry is user initiated and safe against duplicate rows; expired leases also require an explicit retry. Later-week planning is explicit; no weekly unattended API spend or publishing schedule.

`workspaces.chooseSetup` creates Business, Creator, or both identity shells without trusting a caller-supplied user ID. `workspaces.summaries` returns completion metadata while `workspaces.list` preserves its Group 1 raw-list contract. New Business onboarding continues to use the current Business profile and only adds an idempotent profile-to-workspace association after its existing save succeeds. Existing onboarded Business login keeps its current default destination. When both workspace choices are available, active selection is only navigation state; every endpoint still performs server-side ownership and kind validation.

Creator UI is a new, small Today/Calendar shell in the approved ViraSquare styling and uses separate profile/plan APIs. The workspace selector is an additive header control; preserve existing Business layout, view order, forms, Today plan generation and provider flows. There is no Creator content-kit generation in this group. The LLM may generate idea/brief text for one plan, with a single bounded request; no source adapters, trend claims, image generation or provider publication.

Group 2 requires both additive migrations 0018 (workspace identity/backfill) and 0019 (Creator profile/plan). Replay the full chain only in an ephemeral isolated MySQL-compatible database. Seed legacy Business users/data, apply both migrations, verify exact business table preservation and migration linkage, then test Creator onboarding/revisions/plans and real tRPC ownership. Because the project is still on an unpublished feature branch and main auto-publishes, do not run managed DDL, merge main or deploy.
