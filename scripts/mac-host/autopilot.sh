#!/bin/bash
# TakeKash autopilot for the host Mac: keeps everything running with nobody watching.
#   bash scripts/mac-host/autopilot.sh install     one time: turns on every guard below
#   bash scripts/mac-host/autopilot.sh check       what the watchdog runs every 2 minutes (safe to run by hand)
#   bash scripts/mac-host/autopilot.sh status
# Guards:
#   awake      the Mac doesn't sleep while plugged in (caffeinate -s, no admin password needed)
#   services   every com.takekash.* agent that's installed is loaded and running; a stopped one is restarted
#   site       the local site must answer with the real homepage; 2 failed checks in a row -> restart it
#   publish    auto-publish (auto-update.sh) runs every 10 min; this makes sure it's installed
#   backup     last good backup older than 26 h -> run one now
#   disk       less than 2 GB free -> old logs trimmed; logged loudly
# Everything is logged to ~/.takekash/autopilot.log; ~/.takekash/autopilot.json holds the latest state.
set -u
SITE_DIR="${SITE_DIR:-$HOME/takekash-site}"; H="$HOME/.takekash"; LOG="$H/autopilot.log"; STATE="$H/autopilot.json"
mkdir -p "$H"; U=$(id -u); LA="$HOME/Library/LaunchAgents"
log(){ echo "$(date '+%F %T') $*" >> "$LOG"; }
. "$SITE_DIR/scripts/mac-host/node-path.sh" 2>/dev/null && takekash_find_node || true   # nightly backup needs node; launchd PATH is bare
port(){ p=$(grep -E '^PORT=' "$H/site.env" 2>/dev/null | tail -1 | cut -d= -f2); echo "${p:-8080}"; }
loaded(){ launchctl print "gui/$U/$1" >/dev/null 2>&1; }
running(){ launchctl print "gui/$U/$1" 2>/dev/null | grep -q "state = running"; }
plist(){ # label, program args (xml), extra keys
  cat > "$LA/$1.plist" <<P
<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>Label</key><string>$1</string><key>ProgramArguments</key><array>$2</array>
<key>EnvironmentVariables</key><dict><key>PATH</key><string>/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin</string><key>SITE_DIR</key><string>$SITE_DIR</string></dict>$3</dict></plist>
P
  launchctl bootout "gui/$U" "$LA/$1.plist" 2>/dev/null || true; launchctl bootstrap "gui/$U" "$LA/$1.plist"
}
check(){
  fixes=""
  # services
  for f in "$LA"/com.takekash.*.plist; do
    [ -e "$f" ] || continue; l=$(basename "$f" .plist)
    case "$l" in com.takekash.autoupdate|com.takekash.backup|com.takekash.watchdog) continue;; esac   # interval jobs: idle between runs
    if ! loaded "$l"; then launchctl bootstrap "gui/$U" "$f" 2>>"$LOG" && fixes="$fixes reloaded:$l"
    elif ! running "$l"; then launchctl kickstart -k "gui/$U/$l" 2>>"$LOG" && fixes="$fixes restarted:$l"; fi
  done
  # site answers with the real page
  if curl -fs --max-time 10 "http://127.0.0.1:$(port)/" | grep -qF "short, high-impact clips"; then rm -f "$H/.site-fail"
  else
    n=$(( $(cat "$H/.site-fail" 2>/dev/null || echo 0) + 1 )); echo $n > "$H/.site-fail"
    if [ $n -ge 2 ] && loaded com.takekash.site; then launchctl kickstart -k "gui/$U/com.takekash.site" 2>>"$LOG"; fixes="$fixes restarted:site(no answer x$n)"; rm -f "$H/.site-fail"; fi
  fi
  # publish + backup agents present
  loaded com.takekash.autoupdate || { [ -x "$SITE_DIR/scripts/mac-host/auto-update.sh" ] && bash "$SITE_DIR/scripts/mac-host/auto-update.sh" install >/dev/null 2>&1 && fixes="$fixes installed:autoupdate"; }
  # backup freshness (only once backup settings exist)
  if grep -q '^BACKUP_PASSPHRASE=' "$H/site.env" 2>/dev/null; then
    last=$(grep "backup ok" "$H/backup.log" 2>/dev/null | tail -1 | cut -d' ' -f1)
    age=999999; [ -n "$last" ] && age=$(( $(date +%s) - $(date -j -f '%Y-%m-%dT%H:%M:%S' "${last%%.*}" +%s 2>/dev/null || echo 0) ))
    if [ $age -gt 93600 ]; then (cd "$SITE_DIR" && node scripts/mac-host/backup.mjs run >>"$LOG" 2>&1) && fixes="$fixes backup:ran" || fixes="$fixes backup:FAILED"; fi
  fi
  # disk
  free=$(df -k "$HOME" | awk 'NR==2{print $4}')
  if [ "${free:-9999999}" -lt 2097152 ]; then find "$H" -name '*.log' -size +5M -exec sh -c 'tail -c 1000000 "$1" > "$1.t" && mv "$1.t" "$1"' _ {} \; ; fixes="$fixes disk:low"; fi
  [ -n "$fixes" ] && log "fixed:$fixes"
  printf '{"at":"%s","fixes":"%s","freeKB":%s}\n' "$(date -u +%FT%TZ)" "${fixes# }" "${free:-0}" > "$STATE"
}
case "${1:-check}" in
  check) check ;;
  install)
    mkdir -p "$LA"
    plist com.takekash.awake "<string>/usr/bin/caffeinate</string><string>-s</string>" "<key>KeepAlive</key><true/><key>RunAtLoad</key><true/>"
    plist com.takekash.watchdog "<string>/bin/bash</string><string>$SITE_DIR/scripts/mac-host/autopilot.sh</string><string>check</string>" "<key>StartInterval</key><integer>120</integer><key>RunAtLoad</key><true/>"
    loaded com.takekash.autoupdate || bash "$SITE_DIR/scripts/mac-host/auto-update.sh" install >/dev/null; echo "auto-publish: on"
    loaded com.takekash.backup || (cd "$SITE_DIR" && node scripts/mac-host/backup.mjs install >/dev/null 2>&1); echo "nightly backup: on"
    echo "autopilot on: Mac stays awake on power; services, site, publishing and backups checked every 2 minutes (log $LOG)" ;;
  status) for l in awake watchdog autoupdate backup site edge; do printf '%-11s %s\n' "$l" "$(loaded com.takekash.$l && { running com.takekash.$l && echo running || echo 'loaded (idle)'; } || echo 'not installed')"; done; cat "$STATE" 2>/dev/null; tail -5 "$LOG" 2>/dev/null ;;
  *) echo "usage: autopilot.sh install | check | status" ;;
esac
