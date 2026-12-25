# Working in Railway Winds

Be pragmatic and cordial. Use Bun from the repository root and keep workspaces
under `packages/`. Keep the Game Engine independent of the UI and networking.

## Local pull requests

1. Check the current branch at the start of each request. When starting from
   `main`, create `local-pr/<topic>` for the change. On any other branch,
   continue on that branch unless the user explicitly requests a new one.
   When creating a branch, record its starting branch as the review base.
2. When finishing a change, stage its files on the current branch. Write the
   proposed Git commit message to `.commit-messages/<branch>` at the repo root.
   Use the full branch name, including slashes, and create parent directories
   as needed. For example, `local-pr/game-map` uses `.commit-messages/local-pr/game-map`.
   Leave the changes staged for the user to commit with `bun run pr:commit`.
   If user asks for changes on a `local-pr/*` branch, the message at `.commit-messages/<branch>`
   should be revisited.
3. Limit each local PR to **2,000 added plus deleted text lines**. A replaced
   line counts as two. Count source, tests, docs, generated files and lockfiles.
   Git reports binary files separately. Identify them in the review summary.
   Split oversized work into independently reviewable changes under rule 1.
4. Run `bun install --frozen-lockfile`, `bun run typecheck` and `bun test`.
   Inspect `git status --short` for omitted changes. Run `bun run pr:size <base>`
   and `git diff --cached --check --merge-base <base>`. Review the full diff,
   including earlier branch commits and the staged changes, with
   `git diff --cached --merge-base <base>`.
5. Hand off the local PR with its purpose, base, branch, measured size, checks
   and a command to view the diff. Leave the branch available for review.
   Running `bun run pr:commit` on a `local-pr/*` branch commits the staged
   changes, merges the PR into `main`, switches to `main`, and deletes the
   merged branch. With unstaged edits, it merges in a temporary worktree first.
   If the commit succeeded and the merge is still pending, rerun the command
   with an empty index diff to finish the existing PR.
   On other branches the command commits in place. Publish when the user asks.
6. After merging a local PR, delete its local branch from the target branch
   with `git branch -d <pr-branch>`. When merging a stack, delete each merged
   PR branch.
