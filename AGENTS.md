# Working in Railway Winds

Be pragmatic and cordial. Use Bun from the repository root and keep workspaces
under `packages/`. Keep the Game Engine independent of the UI and networking.

## Local pull requests

1. Give each change one purpose and a local branch named `local-pr/<topic>`.
   Start from `main` by default. For work that depends on an open local PR,
   branch from that PR and record its branch name as the base.
2. Commit the change on its branch. A local PR is the difference between the
   base and branch tip, across all commits on the branch.
3. Limit each local PR to **2,000 added plus deleted text lines**. A replaced
   line counts as two. Count source, tests, docs, generated files and lockfiles.
   Git reports binary files separately. Identify them in the review summary.
   Split oversized work into independently reviewable branches.
4. Run `bun install --frozen-lockfile`, `bun run typecheck` and `bun test`.
   Inspect `git status --short` for omitted changes. After committing, run
   `bun run pr:size <base>`, `git diff --check <base>...HEAD` and review
   `git diff <base>...HEAD`.
5. Hand off the local PR with its purpose, base, branch, measured size, checks
   and a command to view the diff. Leave the branch available for review.
   Merge or publish when the user requests it.
6. After merging a local PR, delete its local branch from the target branch
   with `git branch -d <pr-branch>`. When merging a stack, delete each merged
   PR branch.
