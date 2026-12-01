#!/usr/bin/env bash
# Runs every tests/*.test.mjs file in parallel and prints one line per file. Exit 1 if any file fails.
# Usage: scripts/test-all.sh [jobs]   (default: CPU count)
set -u
cd "$(dirname "$0")/.."
JOBS="${1:-$(getconf _NPROCESSORS_ONLN 2>/dev/null || echo 4)}"
run_one() {
  local f="$1" out rc
  out=$(timeout 240 node "$f" 2>&1); rc=$?
  if [ $rc -eq 0 ]; then echo "PASS $f"; else echo "FAIL $f"; echo "$out" | tail -5; fi
  return $rc
}
export -f run_one
ls tests/*.test.mjs | xargs -P "$JOBS" -I{} bash -c 'run_one "{}"' | tee /tmp/test-all.log
fails=$(grep -c '^FAIL ' /tmp/test-all.log)
total=$(grep -c -E '^(PASS|FAIL) ' /tmp/test-all.log)
echo "files: $total  failing: $fails"
[ "$fails" -eq 0 ]
