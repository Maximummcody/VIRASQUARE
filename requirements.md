# ViraSquare requirements

## Product direction

ViraSquare supports business owners today. The approved Creator direction adds a distinct workspace under the same account, rather than renaming or replacing the Business experience. One account may eventually have one Business workspace and one Creator workspace, or both.

Creator onboarding will distinguish how someone wants to show up from the content format they want to make. Availability for creating content and intended publishing rhythm are separate. After onboarding, a realistic Calendar and Today surface will guide the creator through a planned idea or Make Something Different. Ideas must not silently replace existing work. Creator kits prepare people to make content: short-form kits include hooks, scripts, filming guidance and captions; carousel kits include designed slides and captions. ViraSquare does not make or edit Creator videos. These Creator workflows are later groups, not implemented in Group 1.

Idea Bank, generated content Library, versions, manual publication records and Audience Signals are distinct concepts. Creator direct publishing and scheduling are excluded for now. Existing Business publishing remains unchanged.

## Group 1: approved implementation scope

- Add persistent workspace identity with a server-controlled account owner and kind (Business or Creator).
- Permit at most one workspace of each kind per account at this stage.
- Add an explicit link from the existing Business profile to its Business workspace. Preserve Business profile and content IDs, existing foreign keys and stored content.
- Prepare an additive, one-time migration to backfill Business workspace identity and links for existing profiles. Do not execute it against the managed/live database.
- Add isolated server-side provisioning, ownership and context helpers plus read-only authenticated workspace APIs. Creator identity provisioning is backend infrastructure only, not a customer activation flow.
- Preserve all existing Business endpoints, profile resolution, screens, onboarding, Calendar, Library, products, visual generation, Instagram connection, publishing and scheduling. No existing flow depends on the new tables before migration.
- Test actual migration and database behavior only in an ephemeral isolated database. Test cross-account denial, expected workspace kind, linkage integrity, repeat provisioning and legacy Business access.
- Save the work on a separate branch: the bound project's main branch currently auto-publishes. Do not merge/push this group to main, deploy it, or apply its migration live.

## Explicit exclusions

No Creator onboarding, switcher, active-workspace selection UI, Creator profile answers, kits, Calendar/Library/Idea Bank UI, Audience Signals, research integration, direct Creator publishing or scheduling, redesign, live data changes, or deployment. No broad conversion of existing user-owned Business content into a new asset model.

## Acceptance criteria

1. Replaying the existing migration chain plus the new migration succeeds in isolation.
2. Migrating seeded legacy Business profiles creates exactly one matching Business workspace and profile link each; existing Business profile/content/media/publication rows and IDs remain unchanged.
3. Same-owner Business and Creator identities can coexist without the Creator identity resolving the Business profile.
4. Unauthenticated workspace calls are denied; callers cannot supply or override the owner ID.
5. Foreign-account IDs, mismatched kinds and invalid profile links cannot resolve as an authorized context; existing user/admin roles do not bypass workspace ownership.
6. Repeated/concurrent provisioning preserves one identity of each kind and does not overwrite Business profile data.
7. Existing Business profile/API resolution remains independent of workspace tables, including before the new migration is installed.
8. TypeScript checks, targeted tests and the production build succeed, with results and remaining limits reported accurately.
9. This group is saved off main, unpublished, and not yet in Manus Version history. GitHub backup is attempted only through an available authorized project mirror; absence/access failure is reported rather than changing repositories.

## Change control

If implementation requires a broader impact on an existing feature than this approved scope, stop and explain that impact before proceeding. Later groups need their own impact explanation and approval.
