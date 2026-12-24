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

## Change control

The Group 2 implementation is authorized within the exact bounds above. If a wider modification to an existing feature becomes necessary, stop and explain the impact before expanding scope. Later groups still require their own impact explanation and approval.
