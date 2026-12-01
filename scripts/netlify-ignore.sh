#!/usr/bin/env bash
# Netlify build gate: build only when a live-affecting file changed.
base="${CACHED_COMMIT_REF:-}"; head="${COMMIT_REF:-HEAD}"
# First build, unknown base, or forced: always build.
if [ -z "$base" ] || [ "$base" = "$head" ] || git log -1 --format=%B "$head" | grep -q '\[deploy\]'; then exit 1; fi
changed=$(git diff --name-only "$base" "$head" 2>/dev/null) || exit 1
[ -z "$changed" ] && exit 0
live=$(printf '%s\n' "$changed" | grep -vE '^(tests/|\.github/|docs/|scripts/mac-host/|scripts/test-all\.sh$|.*\.md$|ADMIN-SETUP\.txt$)' || true)
[ -n "$live" ] && exit 1 || exit 0
