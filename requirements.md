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

Groups 2–8 are authorized only within their exact bounds in this document. Group 5 extends transient alternatives only when the Creator explicitly saves them and adds a separate Bank kit source; Group 6 adds saved rough thoughts and explicitly selected developed ideas; Group 7 adds manual Audience Signals as optional, explicitly selected development context; Group 8 adds explicitly confirmed manual publication records linked to ready kit versions. All earlier preservation rules remain except the specifically approved G8 extension to the Creator Library and kit-detail screens. If a wider modification to an existing feature becomes necessary, stop and explain the impact before expanding scope. Groups beyond these still require their own impact explanation and approval.

## Group 6: approved Creator Idea Development

- Extend the Idea Bank so a Creator can save their own rough thought in their own words without first supplying a title, objective, format, or brief. Saving a thought is storage only: no AI call, kit, Calendar entry, or silent rewrite. Keep G5 structured manual ideas and explicitly saved alternatives working as they do today.
- From an active saved thought, the Creator can explicitly choose “Develop with ViraSquare,” select one currently preferred output format, and ask the existing Creator content engine to assess whether the thought can be turned into that format using only the Creator profile and the saved thought. The response may explain that the thought needs clarification or is not suitable for the selected supported format; do not claim audience validation, trends, or research.
- When suitable, return a small bounded set of distinct, structured content directions. The Creator explicitly selects one; that selection becomes a separate developed Idea Bank entry linked to the source thought and source revision. Preserve both the original thought and the selected direction. Unselected suggestions remain transient.
- The Creator can edit the selected developed idea before kit creation. An explicit “Update with ViraSquare” action may regenerate/refine its content from the edited direction. Saving a user edit alone does not trigger AI. All changes are revision-fenced.
- Create a Creator kit only after explicit selection of a saved developed idea, using the existing kit/version engine and an immutable snapshot of the exact selected idea revision. A captured raw thought cannot be used directly as a kit source. Later edits to the source thought or developed idea do not alter existing kits/history.
- The workflow stays unscheduled. It does not rewrite Calendar plans, automatically publish, create media, or change the existing Make Something Different alternative path. Existing supported, fully structured Idea Bank rows retain their direct create/open-kit action.
- Preserve authenticated Creator-workspace ownership, saved format preferences, strict bounded AI validation, no Business context, no untrusted-input instruction following, and no unsupported claims. Add additive Creator-only schema/API/UI changes and validate only in isolated databases. Do not perform carousel visual/output refinement.

### Group 6 acceptance criteria

1. A rough thought can be saved and later edited, searched, archived, and restored without requiring structured content fields or calling AI.
2. Developing a thought is explicit, format-preference checked, bounded and revision-fenced; owner/profile/source are revalidated server-side before any provider call. Fit feedback and directions use only the supplied Creator profile and thought, without unsupported claims.
3. Unselected directions are not persisted. Selecting one creates a distinct developed Bank entry linked to the exact source thought revision; original thought and developed idea remain separately readable/editable.
4. Creator edits to the developed direction are explicit; requesting AI refinement is a separate action. Stale edits cannot overwrite newer revisions.
5. Only an active owned, supported developed idea can create a kit. The kit/version snapshot is immutable and unaffected by later source or developed-idea edits. Existing structured Bank, Calendar, alternative, short-video, carousel, Library and Business paths remain compatible.
6. Isolated migration replay/preservation tests, focused API/prompt/persistence/ownership/UI tests, TypeScript, production build and diff checks pass. No shared/live DDL, provider-paid live generation, release or deployment.
7. Commit and push only to the existing feature branch.

## Group 7: approved manual Creator Audience Signals

- Add a separate Creator-only place to save short, Creator-written summaries of audience questions or feedback, with a source category (question, comment, poll, conversation, other) and optional observation date. Do not collect/import social data automatically.
- Do not store copied raw conversations, usernames, handles, profile links, attachments or personal contact details. Explain in the UI that the Creator should summarize feedback and omit identifying details.
- Creators can search/filter and browse active/archived signals, edit with revision fencing, archive/restore, or permanently delete a signal after confirmation. Signal CRUD never calls AI.
- During Idea Development only, the Creator may explicitly select a bounded number of active signals as optional context. The server resolves them within the authenticated Creator workspace and sends only those user-selected summaries to the existing idea-development provider call. Without selected signals, Group 6 behavior is unchanged.
- Do not attach signal rows or signal snapshots to saved ideas, kits, versions or the Library. Permanent deletion removes the signal from future selection but does not erase or alter already-created ideas/kits/versions; explain this plainly. Do not represent a few notes as verified, representative, or predictive audience research.
- Preserve all G6 ownership, prompt-injection, data-minimization, no-automatic-Calendar, no-publishing, no-Business-change and feature-branch-only boundaries. Use isolated DB migration/preservation and focused regression checks; no live collection, publication or release.
- Bound each summary to 600 characters in one paragraph; reject recognizable handles, emails, phone numbers, web links and transcript markers, while clearly asking the Creator to omit names and other identifying details. This input guard is not a guarantee that every identifier can be detected. Optional observation dates must be valid calendar dates. Search is a literal summary substring, with source-category and active/archived filters, 20-item default cursor pages (maximum 50). Saves use a stable request UUID for retry safety. Permanent deletion requires an explicit confirmation dialog and server confirmation flag plus the captured revision.
- Development accepts at most three unique active signal IDs selected by the Creator; never client-supplied signal text. Selection is optional and separate from the assessment button. Resolve summaries server-side before provider spend. Signals affect that assessment only, not refinement, Calendar planning, Make Something Different, or kit generation.

### Group 7 acceptance criteria

1. A Creator can manually create, view, search/filter, edit, archive, restore and permanently delete only their own signals; foreign IDs/workspaces and Business contexts are denied.
2. Signal CRUD makes no AI or external social call. No automatic social collection, raw conversation import, usernames, links or attachments are stored.
3. Only explicitly selected active signals can inform idea development; server verifies ownership/status and bounds selection before provider spend. No selected signal leaves G6 behavior unchanged.
4. Signals are not persisted into generated ideas/kits/version records. Deletion removes future use and never deletes or mutates existing user-selected content.
5. Strict API validation, privacy/deletion/ownership/AI-context tests, isolated migration and Business preservation, TypeScript, build and diff checks pass; only the existing feature branch is committed/pushed.

**Approval update:** The user approved revised Group 6 Creator Idea Development and also approved implementing the previously proposed Audience Signals feature afterward as Group 7, within the boundaries above. All other change-control limits remain; later groups still require their own approval.

## Group 8: approved Creator Posted Log

- From a selected ready Creator kit version, the Creator can explicitly choose “Log a post” and confirm that they already published content based on that version outside ViraSquare. Require platform and a valid publication date; allow an optional HTTPS post URL and optional account/channel label. Display “Manually confirmed,” never platform-verified or automatically published.
- Allow separate publication instances for the same version, including repeat posts or different platforms/accounts. Use a stable request UUID and original-payload hash for retry safety; a retry never duplicates a record and reusing the same key with a different payload conflicts.
- Add a Creator-only Posted view inside the existing Creator Library. Records link back to the exact kit/version used as the starting point, not a duplicated content store. Include literal kit-title search, optional platform filter, bounded cursor pagination, and coherent loading/error/empty states. Keep existing kit browsing/version history intact.
- A record is a manual claim, not proof that an externally edited video/carousel matches the saved kit. Make this distinction explicit. Kit/version outputs and generation states remain immutable; saving/downloading/copying, dismissing the form, or generating a version never creates a publication record.
- Add only a Creator-specific publication table with server-derived user/workspace ownership and exact kit/version/workspace FK pairing. Do not reuse or change Business publishing-attempt records, Business Library, Calendar plans, Audience Signals, existing auth/runtime, or generation providers. Logging/listing calls no AI, media or social provider.
- Do not add social connections, publishing, scheduling, automatic check-ins/reminders, feedback linkage, publication editing/deletion, or carousel output refinement. Later phases need separate approval.
- Validate schema/migrations and real authenticated API/persistence behavior only in isolated MySQL. Preserve seeded Business rows and all earlier Creator versions. Add focused validation/UI tests, run TypeScript/build/diff checks, and push the existing feature branch to managed origin and the existing configured GitHub backup. No shared/live DDL, main push/merge, checkpoint, deployment or release.

### Group 8 acceptance criteria

1. Explicitly confirmed logging succeeds only for an owned ready version in its exact kit/Creator workspace. Foreign/mismatched versions, non-ready versions, missing confirmation, caller-supplied owner and unauthenticated requests are rejected, including for admins.
2. Valid dates/platforms and bounded optional fields are validated on the server. URLs are safe HTTPS links without credentials; no network request fetches them. Duplicate concurrent/retried requests create one record; key reuse with a different payload conflicts.
3. Multiple publication instances remain separate. Posted lists/searches/filters only the owner's records and opens the exact saved version even when a newer version exists. Generation readiness is not replaced by publication status.
4. Form cancellation, copy/download and new-version generation produce no publication rows. No AI/social/media calls or Calendar/Business/Audience Signals writes occur.
5. Isolated migration replay, tuple/ownership/idempotency and Business-preservation tests, focused UI validation tests, TypeScript, production build and diff checks pass. Only feature-branch commits/pushes occur.

**G8 approval:** After the scope and screen impact above were explained, the user said “Okay go on” and requested a neat, clean implementation. This authorizes only the described G8 phase, not release or later proposal phases.
