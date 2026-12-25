#!/bin/sh
set -eu

repo_root=$(git rev-parse --show-toplevel)
branch_ref=$(git symbolic-ref --quiet HEAD) || {
  echo "Check out the branch whose changes you want to commit." >&2
  exit 1
}
branch=${branch_ref#refs/heads/}
message_file="$repo_root/.commit-messages/$branch"

if [ ! -f "$message_file" ] || [ ! -s "$message_file" ]; then
  echo "Write a commit message to .commit-messages/$branch first." >&2
  exit 1
fi

git commit --file="$message_file"

case "$branch" in
  local-pr/*)
    git switch --no-guess main
    git merge --ff --no-edit "$branch"
    git branch -d -- "$branch"
    ;;
esac
