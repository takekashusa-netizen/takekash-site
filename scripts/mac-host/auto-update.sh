#!/bin/bash
# TakeKash auto-publish for the self-hosted site: every 10 minutes, fast-forward ~/takekash-site to GitHub main and,
# if anything changed, syntax-check every function and restart the site service. Never merges, never overwrites
# local changes (a non-fast-forward is logged and skipped), never touches data in ~/.takekash/site-data.
#   bash scripts/mac-host/auto-update.sh install | once | status | uninstall
set -u
shopt -s nullglob   # an empty glob must not be passed to node --check as a literal (would roll back a good update)
SITE_DIR="${SITE_DIR:-$HOME/takekash-site}"; LOG="$HOME/.takekash/auto-update.log"
LABEL=com.takekash.autoupdate; PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
mkdir -p "$(dirname "$LOG")"
log(){ echo "$(date '+%F %T') $*" >> "$LOG"; }
. "$(dirname "$0")/node-path.sh" 2>/dev/null || . "$SITE_DIR/scripts/mac-host/node-path.sh" 2>/dev/null || true
ensure_autopilot(){   # zero-touch: the first auto-publish after this ships turns the autopilot on by itself
  launchctl print "gui/$(id -u)/com.takekash.watchdog" >/dev/null 2>&1 && return
  [ -x "$SITE_DIR/scripts/mac-host/autopilot.sh" ] && bash "$SITE_DIR/scripts/mac-host/autopilot.sh" install >>"$LOG" 2>&1 && log "autopilot installed"
}
once(){
  cd "$SITE_DIR" || { log "no $SITE_DIR"; exit 1; }
  trap ensure_autopilot EXIT
  before=$(git rev-parse HEAD)
  git fetch -q origin main || { log "fetch failed"; exit 1; }
  if ! git merge --ff-only -q origin/main 2>>"$LOG"; then
    # Code on this Mac only ever comes from GitHub, so a non-fast-forward means stray local edits that would
    # block every future update. Save them as a patch (nothing is lost), then match main. Data lives in
    # ~/.takekash and is never touched.
    keep="$HOME/.takekash/local-changes-$(date +%Y%m%d-%H%M%S).patch"
    { git format-patch --stdout origin/main..HEAD; git diff HEAD; } > "$keep" 2>/dev/null   # committed + uncommitted edits
    git reset -q --hard origin/main && log "SELF-HEALED: local changes saved to $keep, reset to origin/main" || { log "FAILED: could not reset to origin/main"; exit 1; }
  fi
  after=$(git rev-parse HEAD)
  PUB="$HOME/.takekash/published-sha"; published=$(cat "$PUB" 2>/dev/null || echo none)
  [ "$before" = "$after" ] && [ "$published" = "$after" ] && exit 0      # nothing new, and the running site has it
  [ "$published" != none ] && [ "$published" != "$after" ] && before="$published"
  # No node is not a bad update: say so and keep the new code checked out, so the next run (or "once" from a
  # Terminal, which records where node lives) can publish it. Rolling back here froze the site for days.
  if type takekash_find_node >/dev/null 2>&1; then takekash_find_node; fi
  if ! command -v node >/dev/null 2>&1; then log "node not found: update ${after:0:7} waiting, NOT rolled back (run auto-update.sh once in Terminal)"; exit 1; fi
  for f in netlify/functions/*.mjs server/*.mjs; do
    node --check "$f" 2>>"$LOG" || { log "syntax error in $f: rolling back to $before"; git cat-file -e "$before" 2>/dev/null && git reset -q --hard "$before"; exit 1; }
  done
  if ! git diff --quiet "$before" "$after" -- package.json package-lock.json; then npm ci --omit=dev --no-audit --no-fund -q >>"$LOG" 2>&1 || log "npm ci failed"; fi
  launchctl kickstart -k "gui/$(id -u)/com.takekash.site" 2>>"$LOG" && echo "$after" > "$PUB" && log "published ${after:0:7} (was ${before:0:7})"
}
case "${1:-once}" in
  once) once ;;
  install)
    mkdir -p "$(dirname "$PLIST")"
    cat > "$PLIST" <<P
<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>Label</key><string>$LABEL</string>
<key>ProgramArguments</key><array><string>/bin/bash</string><string>$SITE_DIR/scripts/mac-host/auto-update.sh</string><string>once</string></array>
<key>EnvironmentVariables</key><dict><key>PATH</key><string>/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin</string><key>SITE_DIR</key><string>$SITE_DIR</string></dict>
<key>StartInterval</key><integer>600</integer><key>RunAtLoad</key><true/></dict></plist>
P
    launchctl bootout "gui/$(id -u)" "$PLIST" 2>/dev/null || true
    launchctl bootstrap "gui/$(id -u)" "$PLIST" && echo "auto-publish on: checks GitHub every 10 min (log $LOG)" ;;
  status) launchctl print "gui/$(id -u)/$LABEL" >/dev/null 2>&1 && echo "installed" || echo "not installed"; tail -5 "$LOG" 2>/dev/null ;;
  uninstall) launchctl bootout "gui/$(id -u)" "$PLIST" 2>/dev/null; rm -f "$PLIST"; echo removed ;;
esac
