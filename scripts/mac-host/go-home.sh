#!/bin/bash
# One command: run takekash.com from this Mac again, on the data already on this Mac, behind TakeKash Edge (Cloudflare).
# No data or keys are pulled from the cloud host: the Mac keeps its own copy (from before the move to Railway).
# Paid orders live in Stripe either way; the hourly order intake re-reads them.
#   bash ~/takekash-site/scripts/mac-host/go-home.sh
# Railway keeps running as the backup until the domain is pointed at Cloudflare; nothing is deleted anywhere.
set -euo pipefail
SITE_DIR="${SITE_DIR:-$HOME/takekash-site}"
cd "$SITE_DIR" && git fetch -q origin && git reset -q --hard origin/main
. "$SITE_DIR/scripts/mac-host/node-path.sh" && takekash_find_node || { echo "Node 20+ is needed: https://nodejs.org (macOS installer), then run this again."; exit 1; }
sudo -n true 2>/dev/null || echo "Keeping the Mac awake needs your password once:"
sudo pmset -c sleep 0 disksleep 0 standby 0 autorestart 1 >/dev/null 2>&1 || true   # always on while plugged in, restart after power loss
bash scripts/mac-host/install.sh                                                   # server + edge agent + Cloudflare edge (asks for a token once)
bash scripts/mac-host/autopilot.sh on >/dev/null 2>&1 || true
bash scripts/mac-host/install.sh status
