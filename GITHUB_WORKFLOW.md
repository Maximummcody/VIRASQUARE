# ViraSquare Continuation and GitHub Workflow

ViraSquare is maintained in this managed workspace as the authoritative working copy during continued product development. Current Creator development is unreleased on `creator-g1-workspace-foundation`; the existing public Business site remains unchanged.

## Development loop

Use the managed project preview to review each change. The project includes the following verification commands:

| Command | Purpose |
|---|---|
| `pnpm test` | Runs the application’s automated behavior tests. |
| `pnpm check` | Runs the TypeScript type check. |
| `pnpm build` | Creates a production-ready build. |

## GitHub handoff

The configured GitHub backup repository is **[Maximummcody/VIRASQUARE](https://github.com/Maximummcody/VIRASQUARE)**. Approved Creator groups use the existing `creator-g1-workspace-foundation` feature branch in both the managed repository and GitHub.

For each approved build group, run affected automated tests, TypeScript checks, the production build, and diff checks. Database writes and migration replay must use an isolated test environment, never the shared/live database. Commit the intended files, push only the feature branch to both repositories, and verify the remote feature commit and unchanged `main` in each. Group 6 must be verified and pushed before Group 7 starts; keep them as separate commits. These feature-branch pushes do not create managed Version history checkpoints or publish the website. Do not merge or push `main`, run shared/live migrations, release, or deploy without a separately approved release step; managed `main` currently auto-publishes.

## Product-change safeguard

Before implementing a correction, determine whether it would materially change an existing workflow outside the feature the user asked to adjust. If it would, explain the affected existing workflow and the proposed impact in plain language, then obtain explicit user approval before making that broader change. Do not treat a resilience measure, simplification, or adjacent “improvement” as permission to change the product direction. The full working rule is maintained in [PRODUCT_CHANGE_GUARDRAILS.md](./PRODUCT_CHANGE_GUARDRAILS.md).

## Preserved product foundation

The managed project retains the existing public ViraSquare landing page, managed sign-in entry point, business-profile onboarding, personalized daily-content workspace, weekly planning, content ideation, post generation, completion tracking, and supporting data model. Future feature requirements from the product brief should extend this foundation rather than replace it.
