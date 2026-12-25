#!/bin/sh
set -eu

base=${1:-main}
stats=$(git diff --cached --merge-base --numstat --no-ext-diff --no-textconv --find-renames "$base" --)

printf '%s\n' "$stats" | awk -F '\t' '
  $1 == "-" { binaries++; next }
  { added += $1; deleted += $2 }
  END {
    total = added + deleted
    printf "%d additions + %d deletions = %d / 2000 changed lines\n", added, deleted, total
    if (binaries) printf "%d binary file(s) to review separately\n", binaries
    exit (total > 2000)
  }
'
