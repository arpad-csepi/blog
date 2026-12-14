#!/usr/bin/env bash
# Check for, and apply, updates from the upstream astro-paper theme.
#
# This repo is not a GitHub fork, so history is unrelated to upstream. The
# base upstream release is recorded in package.json (astroPaper.base), and an update
# applies the upstream diff between that tag and the latest one with a
# 3-way merge.
#
# Usage: scripts/upstream.sh check|update|latest
# The update branch is UPSTREAM_BRANCH (default: chore/upstream-update).
set -euo pipefail

UPSTREAM_URL="https://github.com/satnaing/astro-paper.git"
REMOTE="upstream"
# Files that are specific to this repo and never taken from upstream.
EXCLUDES=(':!pnpm-lock.yaml' ':!.github' ':!README.md' ':!CHANGELOG.md')

cd "$(git rev-parse --show-toplevel)"

base=$(node -p 'require("./package.json").astroPaper?.base ?? ""')
[ -n "$base" ] || { echo 'Missing "astroPaper.base" in package.json' >&2; exit 1; }

if ! git remote get-url "$REMOTE" >/dev/null 2>&1; then
  git remote add "$REMOTE" "$UPSTREAM_URL"
fi
git fetch --quiet --tags --no-recurse-submodules "$REMOTE" \
  '+refs/tags/v*:refs/tags/upstream/v*'

# Stable releases only (vX.Y.Z); the value ends up in branch names and PRs.
latest=$(git tag --list 'upstream/v*' | sed 's#upstream/##' |
  grep -E '^v[0-9]+\.[0-9]+\.[0-9]+$' | sort -V | tail -1 || true)
[ -n "$latest" ] || { echo "No upstream release tags found" >&2; exit 1; }

git rev-parse --verify --quiet "refs/tags/upstream/$base" >/dev/null ||
  { echo "Base tag $base not found upstream; fix astroPaper.base in package.json" >&2; exit 1; }

cmd=${1:-check}
case "$cmd" in
latest)
  echo "$latest"
  ;;
check)
  echo "Base:   $base"
  echo "Latest: $latest"
  if [ "$base" = "$latest" ]; then
    echo "Up to date."
    exit 0
  fi
  echo
  echo "Upstream changes $base..$latest (excluding repo-specific files):"
  git diff --stat "upstream/$base" "upstream/$latest" -- . "${EXCLUDES[@]}"
  echo
  echo "Run: pnpm upstream:update"
  ;;
update)
  if [ "$base" = "$latest" ]; then
    echo "Already up to date ($base)."
    exit 0
  fi
  if [ -n "$(git status --porcelain)" ]; then
    echo "Working tree is not clean; commit or stash first." >&2
    exit 1
  fi
  branch="${UPSTREAM_BRANCH:-chore/upstream-update}"
  git switch -c "$branch"
  echo "Merging upstream $base..$latest on $branch"
  tmp=$(mktemp -d)
  trap 'rm -rf "$tmp"' EXIT
  conflicts=() skipped=() merged=0
  # git apply is all-or-nothing and aborts when a file was deleted locally, so
  # merge file by file: ours = working tree, base/theirs = upstream tags.
  while IFS= read -r -d '' st && IFS= read -r -d '' path; do
    if [ "$st" != D ]; then
      git show "upstream/$latest:$path" >"$tmp/theirs"
    fi
    case "$st" in
    A)
      if [ -e "$path" ]; then
        skipped+=("$path (added upstream, already exists locally)")
      else
        mkdir -p "$(dirname "$path")"
        cp "$tmp/theirs" "$path"
        merged=$((merged + 1))
      fi
      ;;
    D)
      if [ ! -e "$path" ]; then
        :
      elif git show "upstream/$base:$path" | cmp -s - "$path"; then
        rm "$path"
        merged=$((merged + 1))
      else
        skipped+=("$path (deleted upstream, modified locally)")
      fi
      ;;
    M)
      if [ ! -e "$path" ]; then
        skipped+=("$path (changed upstream, deleted locally)")
        continue
      fi
      git show "upstream/$base:$path" >"$tmp/base"
      if cmp -s "$tmp/base" "$path"; then
        cp "$tmp/theirs" "$path"
        merged=$((merged + 1))
      elif git merge-file -L ours -L "$base" -L "upstream $latest" \
        "$path" "$tmp/base" "$tmp/theirs" 2>/dev/null; then
        merged=$((merged + 1))
      else
        rc=$?
        if [ "$rc" -gt 0 ] && [ "$rc" -lt 127 ]; then
          conflicts+=("$path")
        else
          skipped+=("$path (binary, modified locally)")
        fi
      fi
      ;;
    *)
      skipped+=("$path (unhandled status $st)")
      ;;
    esac
  done < <(git diff --name-status --no-renames -z "upstream/$base" "upstream/$latest" -- . "${EXCLUDES[@]}")
  # Plain text edit: package.json may contain conflict markers at this point.
  sed -i.bak -E 's/("base": *")[^"]*(")/\1'"$latest"'\2/' package.json
  rm -f package.json.bak
  echo
  echo "Merged: $merged file(s)"
  if [ "${#skipped[@]}" -gt 0 ]; then
    echo "Skipped (review manually):"
    printf '  %s\n' "${skipped[@]}"
  fi
  if [ "${#conflicts[@]}" -gt 0 ]; then
    echo "Conflicts (resolve the <<<<<<< markers):"
    printf '  %s\n' "${conflicts[@]}"
  fi
  echo
  echo "Not touched: pnpm-lock.yaml, .github, README.md, CHANGELOG.md."
  echo "Next: pnpm install && pnpm run build, review with git diff, then commit."
  [ "${#conflicts[@]}" -eq 0 ] || exit 1
  ;;
*)
  echo "Usage: $0 check|update|latest" >&2
  exit 1
  ;;
esac
