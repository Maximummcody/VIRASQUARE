# ViraSquare requirements

## Product direction

ViraSquare serves Business and Creator users through distinct contexts under one account. Reuse suitable infrastructure, but do not rename Business as Creator or mix their profile, content, AI prompts, Library, or social account context. At this stage an account can have at most one Business and one Creator workspace.

Creator onboarding distinguishes how the person wants to show up from the format they want to make. Creation availability differs from publishing goals. After setup, Creator Today and Calendar guide a realistic plan. The Creator kit prepares people to make content: short-form kits include hooks, scripts, filming guidance and captions; carousel kits include designed slides and captions. ViraSquare does not make or edit Creator videos. Direct Creator publishing/scheduling is deferred and must later be a separate approved phase.

Ideas, assets/kits, versions, publications, and Audience Signals are distinct concepts. Ideas must not overwrite work. Research-backed claims require actual sources. Existing Business behavior must be preserved.

## Group 1: approved workspace foundation

- Add persistent Business/Creator workspace identity, unique per user and kind.
- Add a Business workspace-to-existing-profile link without copying/replacing profile or content IDs.
- Prepare an additive migration/backfill, server-side owner/kind checks, and authenticated read APIs.
- Keep Business UI, onboarding, content, Calendar, Library, products, visual generation and Instagram behavior unchanged and independent of new tables before migration.
- Test schema/migration and data integrity in isolated MySQL only.
- Keep work on a separate feature branch. Do not run live DDL, merge/push `main`, deploy, or activate Creator in Group 1.

## Group 2: approved onboarding, workspace entry, and first Creator plan

- Add first-entry choice Business, Creator, or Both. Existing onboarded Business users keep landing in Business without a forced choice or re-onboarding. A Business user may add Creator later. For Both, create both workspace identities and let the user complete either one first; the other stays resumable.
- Add compact, resumable Creator onboarding with essential niche, intended audience, goal, show-up mode, preferred content format(s), creation-availability weekdays, weekly content goal, and a separate weekly publishing goal. A publishing target of zero is valid while preparing content; it never activates publishing. Platform/language/style can be optional; platform preference is never described as publishing capability.
- Show-up mode and format are separate choices: being off camera does not imply the creator wants carousel graphics.
- Save Creator answers durably while onboarding and resume after route change/reload. Do not use Business-profile fields or Business generation context for Creator.
- On completion, generate one personalized weekly plan from the Creator profile. It is profile-based, not research or a current trend claim. Plan only on confirmed creation-availability days. Weekly content goal determines the number of ideas. If the user has fewer creation days than content goals, ideas may be batched on their available creation days.
- Calendar entries are planned ideas/tasks to make content, not completed kits, publish dates/times, provider schedules, or publication records. Publishing cadence is just a goal.
- Generate the initial plan once at completion and retain its week across duplicate completion requests. Give an honest retry state on provider failure or interrupted generation. Retrying or revisiting must not duplicate, overwrite or silently replace a saved plan. Future week generation is explicit.
- Add Creator Today/Calendar and an additive workspace selector for moving between completed Business and Creator workspaces. An incomplete workspace says “Continue setup.” Existing Business navigation and flows stay the same apart from the selector control.
- New Business onboarding still uses the existing form and profile save semantics; after save it associates the existing profile with its workspace. Do not change the optional Business plan-refresh behavior.
- No Creator Make Something Different, persistent Idea Bank, generated kits/scripts, carousel graphics, Creator Library, Audience Signals, research provider, direct Creator publishing/scheduling, redesign of Business, live DB migration, or deployment in this group.

### Group 2 acceptance criteria

1. Existing onboarded Business accounts enter the same Business shell. Existing profile/API, content/calendar/Library/products, visual, Instagram connection/publishing/scheduling behavior and IDs remain unchanged.
2. New accounts can choose Business, Creator, or Both; identities persist; in Both either setup can be first and the unfinished one can be resumed.
3. Ownership and expected workspace kind are derived/checked server-side; foreign IDs, kind mismatch and caller-supplied owner are denied. Creator generation never receives Business profile data.
4. Creator essential fields validate; optional fields can be skipped. Draft autosave survives route changes/reload and stale requests cannot overwrite later answers.
5. Completion creates one initial plan or an explicit retry-needed state if AI is unavailable. A retry is idempotent and does not replace a saved plan. No current-trend claim is made.
6. Plan dates are only confirmed creation days, match weekly content goal with batching when needed, and contain no publish date/time/platform schedule.
7. Group 2 generates no Creator script, video, image, carousel graphics, publication, or provider schedule.
8. TypeScript, focused Business regression tests, isolated migration and data-preservation tests, Creator tRPC/database tests, and production build pass.
9. All Group 2 code/migrations remain on the feature branch; no shared/live DDL, merge to main or deploy occurs.

## Group 3: approved short-form Creator kits and Creator Library

- From a planned Creator Calendar idea whose format is `short_video_kit`, let the creator request its complete text kit using their Creator profile.
- Add “Make Something Different”: generate a small choice of alternative short-video ideas from the Creator profile, optionally guided by a brief creator-provided direction, and generate a kit only after the creator chooses one.
- Keep alternatives as a transient choice, not an Idea Bank; do not automatically insert them into the Calendar or replace any plan idea.
- A complete short-video kit contains a hook, script, filming guidance matched to Creator show-up preferences, and caption. It is text preparation only: no video generation/editing or media calls.
- Store Creator kits and their exact source-idea snapshot in Creator-owned records, separate from Business `content_items`, Library, visual, and publishing records.
- Add a separate Creator Library for these kits. Preserve each explicit new version as an immutable version record. A new version is requested by the user and never silently overwrites a prior version. Library displays the latest ready version and permits opening prior versions.
- Generation failures remain visible and retry is explicit/idempotent; safe ownership checks apply to all kit/version/library operations.
- Only `short_video_kit` is implemented in this group. Carousel ideas remain clearly identified as not yet kit-ready; designed carousel slides/captions are deferred to a later approved group.
- No Creator publishing/scheduling, direct publication, Idea Bank, Audience Signals, research provider, carousel graphics, deletion/archiving/version editing, Business Library changes, live/shared DDL, merge to main, deployment, or release in Group 3.

### Group 3 acceptance criteria

1. A selected owned short-video Calendar idea can create one idempotent kit; unsupported carousel ideas cannot create a misleading short-video kit.
2. “Make Something Different” produces a bounded set of profile-only alternatives, never claims trends/research, stores no Idea Bank records, and does not alter the saved Calendar plan.
3. The generated kit contains a validated hook, complete short-form script, practical show-up-aware filming guidance, and caption; no video/image/graphic/publishing APIs are called.
4. Creator-owned kit and immutable version rows are isolated from Business tables; repeated requests and concurrent generation do not duplicate or overwrite records.
5. A user-requested new version preserves all older versions. Failed generation can be retried explicitly, and the Library retains any prior ready version throughout.
6. Creator Library lists only the authenticated user’s Creator kits and their versions; a different user/admin cannot read or operate them.
7. Business behavior remains unchanged and is covered by regression checks.
8. TypeScript, focused Creator unit/UI/router/database tests, isolated full-migration-chain and legacy Business preservation tests, production build, and diff validation pass.
9. Group 3 code stays on the feature branch; no shared/live migration, merge to main, deployment or app release occurs.

## Group 4: approved Creator carousel kits

- Allow an owned planned `carousel_kit` Calendar idea or explicitly selected carousel alternative to produce a complete designed carousel kit and caption. Creator alternatives remain transient and do not change the saved Calendar.
- Only offer formats supported by the Creator's saved `preferredFormats`; retain the short-video choice and behavior for creators who chose short video.
- Produce a coherent, useful multi-slide sequence with cover, distinct teaching/practice slides, and close. Select a suitable visual system per content (for example editorial explainer, action path, checklist, comparison, myth/fact, or story arc) instead of repeating one card layout.
- Render text, shapes and diagrams as deterministic editable-quality vector layouts from the saved structured slide copy; do not ask an image model to draw text. No research, current-trend claims, invented statistics, or unsupported personal outcomes; use only Creator profile plus the selected idea.
- Deliver independent 4:5 portrait PNG slides (1080×1350) and a download-all ZIP. Use a generous platform-tolerant safe area: at least 10% left/right and 13.5% top/bottom. All important text, labels, and focal graphics remain inside this area; only nonessential background decoration may bleed to canvas edges. Never crop the safe-area content to fit another placement.
- Validate text and layout bounds before saving a version. If the copy cannot fit, reject/split it into more slides within the slide limit rather than shrink text illegibly or overflow; generation failure is visible and explicitly retryable.
- Preserve saved versions and exact slide/caption content. A failed new version cannot erase an earlier ready short-video or carousel version. Creator Library and kit detail clearly distinguish both kit formats and their deliverables.
- No Business Library/visual/publishing changes, Creator publishing/scheduling, external image/video generation, persistent Idea Bank, Audience Signals, editing/archiving/deleting kits, live/shared DDL, merge to main, deployment, or release in Group 4.

### Group 4 acceptance criteria

1. An owned supported carousel Calendar idea or an explicitly chosen carousel alternative creates a Creator-only carousel kit; unsupported preferred formats, foreign ideas and carousel-to-video mismatches are rejected before provider calls.
2. The AI returns strict, bounded slide copy and caption in one structured request, with 5–8 distinct role-based slides and a per-kit visual system; no provider call draws/renders text or invokes research/media/publishing.
3. Text, labels and focal graphic bounds stay within the exact 10% horizontal and 13.5% vertical safe-area rectangle on every slide. Layout overflow is rejected before persistence; preview/PNG export uses the saved layout version and exact saved copy.
4. Each slide downloads as a standalone 1080×1350 PNG; download-all ZIP contains those individual PNGs with stable slide order/names. No slide is published or sent automatically.
5. Creator Library displays carousel and short-video kits without mixing Business rows; versions/history remain immutable, failed versions preserve prior ready output, and explicit retry/version creation is idempotent/fenced.
6. Authenticated user/workspace ownership and FK pairing cover all kit, version, slide and query/download paths; application admins do not bypass owner checks.
7. Isolated full migration replay and seeded legacy Business preservation pass; focused AI/layout/export/UI/tRPC/persistence/ownership/version tests, previous Group 3 and Business regressions, TypeScript, production build and diff checks pass.
8. All changes stay on `creator-g1-workspace-foundation`; no shared/live migration, merge to main, deployment or release occurs.

## Group 5: approved Creator Idea Bank

- Add a separate Creator-only Idea Bank for ideas the Creator explicitly saves from Make Something Different or adds manually. Alternatives remain transient unless Save idea is chosen; do not auto-copy Calendar ideas or insert Bank ideas into the Calendar.
- The Creator can search title, objective and brief; filter by short-video/carousel format; browse active or archived entries; edit active entries; archive and restore without permanent deletion. Bound and paginate results from the server.
- Title, objective, format and brief are the saved idea. Only currently preferred Creator formats can be newly saved, edited or used for generation. Existing entries remain readable/archivable if preferences later change; restore requires a currently supported format.
- Add a visible Idea Bank destination to Creator navigation using the existing visual identity. Keep Calendar (planned creation days), Idea Bank (saved unscheduled ideas), and Library (kits and immutable versions) distinct. No new Business navigation or Library changes.
- Create a kit only after explicit selection of an active owned saved idea, through the existing kit engine. Snapshot the exact saved title, objective, format and brief when reserving generation. Subsequent edits, archiving and restoration never change existing kit/version/slide rows.
- Repeated saves and repeated create/open requests are idempotent. Concurrent edits use revision checks rather than overwriting silently. Content changes may create a kit for the new content revision; archiving/restoring alone must not create duplicate kits.
- All ownership comes from authenticated user/Creator workspace resolution. No admin bypass, caller-supplied owner, Business-profile context or shared records. Saving/managing ideas never calls AI; only existing explicitly requested alternatives/kit actions may use their established provider.
- No Audience Signals, external research, automatic social collection, manual publication tracking, Creator publishing/scheduling, automatic Calendar placement, permanent deletion, or carousel layout/output refinement. Carousel polish and additional visual/live-output testing are deferred at the user's request.
- Prepare additive migration 0022 and retain old Calendar/alternative kit sources and nullable backward-compatible fields. Perform only necessary focused automated safety/regression/build checks in isolated databases; no browser/visual or paid provider tests for Group 5.
- Keep all code on the existing feature branch and push it. No shared/live migrations, merge/push to main, checkpoint, deployment or release.

### Group 5 acceptance criteria

1. Saving an alternative or adding a manual idea persists only an owned Bank entry; no AI, Calendar, kit or Library write occurs.
2. Search matches the saved title/objective/brief and respects workspace, status, format and pagination filters; SQL wildcard characters in user text are treated literally.
3. Edits are explicit and revision-fenced; archive/restore is recoverable and preference-checked where applicable. Duplicate/concurrent saves do not duplicate an entry.
4. A selected supported active Bank entry creates/opens one kit per content revision; stale/foreign/archived sources cannot spend provider calls. Existing source paths and short-video/carousel outputs remain unchanged.
5. Existing Bank-sourced kits keep their immutable source snapshot and all saved versions after Bank edit/archive/restore. Bank status changes alone do not fork the kit.
6. New APIs, navigation, save form, list/search/filter/empty/error states and kit-source labels are coherent. Owner checks, migration compatibility and seeded Business preservation pass focused tests; TypeScript/build/diff validation pass.
7. No production/shared data or publication effects occur; only the feature branch is committed/pushed.

## Change control

Groups 2, 3, 4 and 5 are authorized only within their exact bounds above. Group 5 extends transient alternatives only when the Creator explicitly saves them and adds a separate Bank kit source; all earlier preservation rules remain. If a wider modification to an existing feature becomes necessary, stop and explain the impact before expanding scope. Later groups still require their own impact explanation and approval.
