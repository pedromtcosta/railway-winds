#!/bin/sh
set -eu

repo_root=$(git rev-parse --show-toplevel)
branch_ref=$(git symbolic-ref --quiet HEAD) || {
  echo "Check out the branch whose changes you want to commit." >&2
  exit 1
}
branch=${branch_ref#refs/heads/}
message_file="$repo_root/.commit-messages/$branch"

# Commit the staged files using the message prepared for the current branch.
commit_staged() {
  if [ ! -f "$message_file" ] || [ ! -s "$message_file" ]; then
    echo "Write a commit message to .commit-messages/$branch first." >&2
    exit 1
  fi
  git commit --file="$message_file"
}

case "$branch" in
  local-pr/*) ;;
  *) commit_staged; exit 0 ;;
esac

if git diff --cached --quiet; then
  if git merge-base --is-ancestor HEAD refs/heads/main; then
    echo "Stage changes to commit. This branch has no commits waiting to merge." >&2
    exit 1
  fi
  echo "Finishing the existing commit on $branch."
else
  commit_staged
fi

if [ -z "$(git status --porcelain --untracked-files=normal)" ]; then
  git switch --no-guess --no-overwrite-ignore main
  git merge --ff --no-edit "$branch"
else
  # main may lack a newly committed file that already has more local edits.
  # Merge first in a clean worktree so switching never removes that file.
  merge_dir=$(mktemp -d)
  if ! git worktree add --quiet "$merge_dir" main; then
    [ ! -d "$merge_dir" ] || rmdir "$merge_dir"
    exit 1
  fi
  if ! git -C "$merge_dir" merge --ff --no-edit "$branch"; then
    if git -C "$merge_dir" rev-parse --verify --quiet MERGE_HEAD >/dev/null; then
      git -C "$merge_dir" merge --abort
    fi
    git worktree remove "$merge_dir"
    echo "Merge failed. Your commit and local edits are on $branch." >&2
    exit 1
  fi
  git worktree remove "$merge_dir"
  if ! git switch --no-guess --no-overwrite-ignore main; then
    echo "main includes $branch. After resolving the switch above, run git branch -d \"$branch\" from main." >&2
    exit 1
  fi
fi

git branch -d -- "$branch"
