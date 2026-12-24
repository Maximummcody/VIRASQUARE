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

Creator profile/onboarding and planned Calendar slots are implemented in Group 2; short-video text kits and retained versions are implemented in Group 3. Group 4 now implements Creator-only carousel kits and saved slide previews/exports. Remaining extensions are a persistent Idea Bank; manual publication records tied to exact versions; Audience Signals with raw-text preservation and deletion policy. Direct Creator publishing requires a separate later approval and finished platform-eligible media, never a script or carousel design alone.

## Visual and runtime preservation

Existing approved navy/electric-blue identity and Business layouts/navigation are retained. Group 2 adds a Creator shell and workspace selector; Group 3 adds Creator-only Library/detail navigation and kit actions. New Creator URLs reuse the established authenticated Home gate. Auth, cookies, Vite/runtime setup and identity assets remain unchanged. No new visual assets are required.

## Group 2: Creator onboarding and plan architecture

Add `creator_profiles` keyed by Creator workspace, with explicit structured fields for niche, intended audience, goal, show-up modes, preferred output formats, creation weekdays and weekly content goal; optional platforms, language and style preferences; durable onboarding step/revision, completion state and initial planning week. Draft fields are nullable until the essential completion gate is met. Server APIs always resolve the authenticated account's Creator workspace before reading or writing this row. Use monotonically increasing draft revisions and serialized writes so stale debounced autosaves cannot overwrite newer answers.

Add `creator_plan_weeks` unique by workspace/week and `creator_calendar_ideas` with plan/week/workspace ownership, slot number, creation date, title, objective, format and brief. There are no publish date/time, social account, direct-post or publication fields. AI creates only the requested number of profile-based ideas; application code assigns them deterministically across the selected available creation dates. If weekly goal exceeds available days, multiple preparation ideas may share an available day. The app rejects dates outside the confirmed availability. A short-lived generation lease with a private fencing token prevents concurrent duplicate generation and late responses from overwriting a newer retry. Ideas and ready state are committed atomically. An existing ready plan is returned unchanged unless a separately scoped replacement action is later approved.

The first-plan mutation marks onboarding complete and pins the initial week before attempting optional external generation, so AI-provider failure cannot lock the creator out. It returns either the saved plan or an explicit retry-needed state. Duplicate completion uses the pinned initial week, not a new automatic plan. A retry is user initiated and safe against duplicate rows; expired leases also require an explicit retry. Later-week planning is explicit; no weekly unattended API spend or publishing schedule.

`workspaces.chooseSetup` creates Business, Creator, or both identity shells without trusting a caller-supplied user ID. `workspaces.summaries` returns completion metadata while `workspaces.list` preserves its Group 1 raw-list contract. New Business onboarding continues to use the current Business profile and only adds an idempotent profile-to-workspace association after its existing save succeeds. Existing onboarded Business login keeps its current default destination. When both workspace choices are available, active selection is only navigation state; every endpoint still performs server-side ownership and kind validation.

Creator UI is a new, small Today/Calendar shell in the approved ViraSquare styling and uses separate profile/plan APIs. The workspace selector is an additive header control; preserve existing Business layout, view order, forms, Today plan generation and provider flows. There is no Creator content-kit generation in this group. The LLM may generate idea/brief text for one plan, with a single bounded request; no source adapters, trend claims, image generation or provider publication.

Group 2 requires both additive migrations 0018 (workspace identity/backfill) and 0019 (Creator profile/plan). Replay the full chain only in an ephemeral isolated MySQL-compatible database. Seed legacy Business users/data, apply both migrations, verify exact business table preservation and migration linkage, then test Creator onboarding/revisions/plans and real tRPC ownership. Because the project is still on an unpublished feature branch and main auto-publishes, do not run managed DDL, merge main or deploy.

## Group 3: short-video kits, transient alternatives, and Creator Library

This section records the Group 3 baseline. Group 4 below extends its supported kit formats, alternative format choice, and Creator-only preview/export capability; all other boundaries remain intact.

Keep the approved Group 2 plan and `creator_calendar_ideas` immutable as a source of planned work. A Creator can request a kit only from an owned idea with format `short_video_kit`; carousel items remain planned ideas and receive no placeholder or mislabeled kit. “Make Something Different” makes one bounded profile-only idea request for three short-video alternatives and returns them to the caller for selection. The choices are not persisted to an Idea Bank or Calendar. Only after explicit selection does the API persist a Creator kit source snapshot and request its first kit version.

Add workspace-owned `creator_kits` records with immutable source type/key, optional Calendar idea FK, and a snapshot of the chosen idea title, objective, format and brief. The unique workspace/source key makes a planned idea or selected alternative idempotent. Add `creator_kit_versions` owned by both the kit and workspace, unique by kit/version number and by workspace/request key. A version stores the validated hook, script, filming guidance and caption as an immutable output. There are no video/media asset, publish, schedule, platform account, or publication columns.

Version generation state and its short lease/fencing token are stored on that version, not on a prior ready version. Initial failure is retry-needed and retry is user initiated against its saved Creator-profile snapshot. An explicit “Create new version” allocates the next version only when the latest version is ready; a failed or expired generation must be retried first. Ready version rows and outputs are immutable. Pending/failed state can change only through fenced generation completion or an explicit retry of that same version. Latest-ready selection is separate from generation status so the Library can continue to show prior working output if a later version fails. API projections omit private generation tokens, request keys and profile snapshots.

Creator alternative and kit endpoints always derive owner identity from authenticated context and resolve the Creator-kind workspace. Planned idea lookups include workspace ownership; Library and version queries also filter by that workspace. The kit provider receives only Creator profile fields and the selected Creator idea; it returns strict structured text and cannot call image, video, research or publication services. Show-up modes influence filming guidance, and a carousel preference alone never converts an off-camera mode into a carousel kit.

Add a Creator-only Library route to the Creator shell. It lists the owner’s kits, latest ready version and prior versions, and distinguishes generating/retry-needed state. Business `content_items`, Business Library, visual and social/publishing services remain unchanged. No kit deletion/archiving, editing, export, Idea Bank, Audience Signals or carousel-graphic system is introduced.

Migration 0020 is additive. Verify 0000–0020 replay only in an empty isolated MySQL-compatible DB, seed Business rows before workspace backfill, and compare all relevant Business/profile/library/product/media/visual/social rows before and after Creator kit activity. Mock only the external text provider; run real tRPC callers and persistence against the isolated DB. Keep the feature branch separate from auto-publishing `main`; do not apply managed DDL, merge, checkpoint or deploy.

## Group 4: Creator carousel kits and platform-tolerant slide renderer

Keep the `creator_kits`/`creator_kit_versions` owner boundary introduced in Group 3. Extend only Creator kit format values and add normalized immutable slide rows to a version. Each slide belongs to the same `(versionId, kitId, workspaceId)` tuple through a composite FK; order is unique within a version. Store a bounded role, layout, short eyebrow, headline, body, and up to four concise list items. The version stores caption, selected design system, and renderer version. Short-video output columns remain intact; Business content/visual rows are never reused.

Use one structured AI response for the selected Creator profile + idea: a 5–8-slide sequence, exact slide copy, caption and one of a small allowlisted design systems (editorial explainer, action path, checklist, comparison, myth/fact, story arc). Validate language, lengths, count, distinct roles/layout variation, and no unsupported research claims before persistence. The model supplies content only; it does not render pixels or select image assets. No external research, image/video generation, or publication call occurs.

Render each version as independent SVG vectors at 1080×1350 with an immutable renderer version (v1); deterministic line wrapping and fit checks fail closed when anything exceeds the protected content region. The safe region is x=108..972 (10% side margins), y=183..1167 (13.5% top/bottom clear space rounded inward); all text, diagrams and focal graphics remain within it. Only decorative background shapes may bleed. PNG export rasterizes each SVG at native size in the user's browser; download all packages each same-sequence PNG as a ZIP. No generated text raster, arbitrary crop, or changed aspect-ratio crop. Old version rendering uses its saved system and renderer version.

Creator Library previews and version history query the saved immutable slide rows. New explicit versions preserve previous ready versions; retry regenerates the same version from its saved Creator profile/idea snapshot. Every route enforces authenticated user and Creator workspace ownership (including ZIP and direct kit routes); application admin role does not grant access. Alternative carousel choices are transient until explicitly selected; Calendar ideas are never rewritten.

Migration 0021 is additive and follows 0020. Replay 0000–0021 only in an empty isolated MySQL-compatible DB with seeded legacy Business records. Verify FK pairings, unique order/idempotency and exact Business row preservation before/after carousel generation/export. Mock external structured text only; test real tRPC/persistence. No shared/live DDL, main merge, checkpoint or deployment.
