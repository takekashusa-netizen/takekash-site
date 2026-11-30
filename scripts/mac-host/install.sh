#!/bin/bash
# TakeKash site on this Mac, published through TakeKash Edge (our own tunnel on a Cloudflare Worker).
#   bash ~/takekash-site/scripts/mac-host/install.sh          # install / update (safe to re-run)
#   bash ~/takekash-site/scripts/mac-host/install.sh status   # health of server + tunnel
#   bash ~/takekash-site/scripts/mac-host/install.sh uninstall
#
# Security: the Mac only dials OUT to the edge. No router ports are opened, the Mac's home IP is
# never in DNS, and visitors only ever see Cloudflare. The server listens on 127.0.0.1 only.
set -euo pipefail

SITE_DIR="${SITE_DIR:-$HOME/takekash-site}"
HOME_DIR="$HOME/.takekash"
DATA_DIR="$HOME_DIR/site-data"
ENV_FILE="$HOME_DIR/site.env"
PORT=8787
DOMAIN="takekash.com"
EDGE_ENV="$HOME_DIR/edge.env"
LA="$HOME/Library/LaunchAgents"
SITE_PLIST="$LA/com.takekash.site.plist"
TUN_PLIST="$LA/com.takekash.edge.plist"
LOGS="$HOME/Library/Logs"
say() { printf '\n\033[1;32m==> %s\033[0m\n' "$*"; }
die() { printf '\n\033[1;31mStopped: %s\033[0m\n' "$*"; exit 1; }

status() {
  local ok=1
  if curl -fsS --max-time 5 "http://127.0.0.1:$PORT/healthz" >/dev/null; then echo "server: running on 127.0.0.1:$PORT"; else echo "server: DOWN (log: $LOGS/takekash-site.log)"; ok=0; fi
  if pgrep -f "edge-agent.mjs" >/dev/null; then echo "edge agent: running"; else echo "edge agent: DOWN (log: $LOGS/takekash-edge.log)"; ok=0; fi
  echo "edge: $(curl -fsS --max-time 10 "https://$DOMAIN/__edge/status" 2>/dev/null || echo 'not reachable yet')"
  if curl -fsS --max-time 10 "https://$DOMAIN/healthz" >/dev/null 2>&1; then echo "public: https://$DOMAIN reachable"; else echo "public: https://$DOMAIN not reachable yet (DNS can take a few minutes)"; fi
  [ -f "$DATA_DIR/blobs/.imported" ] && echo "data: imported $(cat "$DATA_DIR/blobs/.imported")" || echo "data: not imported yet"
  [ $ok = 1 ]
}

uninstall() {
  for p in "$SITE_PLIST" "$TUN_PLIST"; do launchctl bootout "gui/$(id -u)" "$p" 2>/dev/null || true; rm -f "$p"; done
  echo "Stopped and removed the auto-start entries. Data kept in $DATA_DIR and settings in $ENV_FILE."
}

case "${1:-install}" in status) status; exit $?;; uninstall) uninstall; exit 0;; install) ;; *) die "unknown command $1";; esac

# ---- 1. tools ----
say "1/7 Tools (Node)"
export PATH="$HOME/.takekash/bin:$HOME/.takekash/node/bin:$PATH"   # tools from mac-bootstrap.sh (no Homebrew needed)
command -v node >/dev/null && [ "$(node -p 'process.versions.node.split(".")[0]')" -ge 20 ] || die "Node 20+ is missing. Run mac-bootstrap.sh first."
NODE="$(command -v node)"

# ---- 2. code ----
say "2/7 Site code"
[ -d "$SITE_DIR/.git" ] || git clone https://github.com/takekashusa-netizen/takekash-site "$SITE_DIR"
git -C "$SITE_DIR" pull --ff-only || echo "(could not fast-forward; keeping the local copy)"
[ -f "$SITE_DIR/server/scheduler.mjs" ] || die "server/scheduler.mjs missing. Apply self-host-scheduler.patch first: cd $SITE_DIR && git am ~/Downloads/self-host-scheduler.patch"
(cd "$SITE_DIR" && npm install --no-save --no-package-lock --no-audit --no-fund --silent ws@8 >/dev/null)   # edge agent
# Netlify Blobs -> files on this Mac (same as the Dockerfile)
rm -rf "$SITE_DIR/node_modules/@netlify/blobs"; mkdir -p "$SITE_DIR/node_modules/@netlify"
cp -R "$SITE_DIR/server/blobs-shim" "$SITE_DIR/node_modules/@netlify/blobs"
mkdir -p "$DATA_DIR" "$LA" "$LOGS"; chmod 700 "$HOME_DIR" "$DATA_DIR"

# ---- 3. data + settings from Netlify (first run only) ----
say "3/7 Data and settings from Netlify"
if [ -f "$DATA_DIR/blobs/.imported" ] && [ "${REIMPORT:-0}" != 1 ]; then
  echo "Already imported $(cat "$DATA_DIR/blobs/.imported"). (REIMPORT=1 to copy again.)"
else
  echo "Paste a Netlify personal access token (Netlify -> User settings -> Applications -> New access token)."
  echo "It is used once for this copy and not saved."
  read -rsp "Token: " NETLIFY_TOKEN; echo
  MIG="$HOME_DIR/migrate"; mkdir -p "$MIG"
  (cd "$MIG" && [ -d node_modules/@netlify/blobs ] || npm install --silent --no-audit --no-fund @netlify/blobs@^11 >/dev/null)
  cp "$SITE_DIR/scripts/mac-host/export-netlify.mjs" "$MIG/"
  [ -f "$ENV_FILE" ] && cp "$ENV_FILE" "$ENV_FILE.bak.$(date +%s)"
  (cd "$MIG" && NETLIFY_TOKEN="$NETLIFY_TOKEN" DATA_DIR="$DATA_DIR" ENV_OUT="$ENV_FILE" "$NODE" export-netlify.mjs)
  unset NETLIFY_TOKEN
  date '+%Y-%m-%d %H:%M' > "$DATA_DIR/blobs/.imported"
fi

# ---- 4. settings this Mac needs ----
say "4/7 Settings"
setkey() { "$NODE" -e '
  const fs=require("fs"),[f,k,v]=process.argv.slice(1); let t=fs.existsSync(f)?fs.readFileSync(f,"utf8"):"";
  const line=k+"="+JSON.stringify(v), re=new RegExp("^"+k+"=.*$","m");
  t=re.test(t)?t.replace(re,line):(t&&!t.endsWith("\n")?t+"\n":t)+line+"\n"; fs.writeFileSync(f,t,{mode:0o600});' "$ENV_FILE" "$1" "$2"; }
touch "$ENV_FILE"; chmod 600 "$ENV_FILE"
setkey SITE_URL "https://$DOMAIN"
setkey SITE_ORIGINS "https://$DOMAIN,https://www.$DOMAIN"
# anything Netlify hid (marked secret) or that is still empty: ask once, hidden
for k in $(grep -E '^[A-Z0-9_]+=$' "$ENV_FILE" | cut -d= -f1); do
  read -rsp "Value for $k (paste, hidden; Enter to leave empty): " v; echo
  [ -n "$v" ] && setkey "$k" "$v"
done
for k in BUCKET_ACCESS_KEY_ID BUCKET_SECRET_ACCESS_KEY; do
  grep -qE "^$k=.+" "$ENV_FILE" || { read -rsp "Backblaze $k (paste, hidden): " v; echo; [ -n "$v" ] && setkey "$k" "$v"; }
done

# ---- 5. run the site on login, restart if it stops ----
say "5/7 Site server (auto-start)"
cat > "$SITE_PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>com.takekash.site</string>
  <key>ProgramArguments</key><array>
    <string>$NODE</string><string>--env-file=$ENV_FILE</string><string>$SITE_DIR/server/server.mjs</string>
  </array>
  <key>WorkingDirectory</key><string>$SITE_DIR</string>
  <key>EnvironmentVariables</key><dict>
    <key>NODE_ENV</key><string>production</string><key>DATA_DIR</key><string>$DATA_DIR</string>
    <key>PORT</key><string>$PORT</string><key>HOST</key><string>127.0.0.1</string>
  </dict>
  <key>RunAtLoad</key><true/><key>KeepAlive</key><true/><key>ThrottleInterval</key><integer>10</integer>
  <key>StandardOutPath</key><string>$LOGS/takekash-site.log</string>
  <key>StandardErrorPath</key><string>$LOGS/takekash-site.log</string>
</dict></plist>
EOF
launchctl bootout "gui/$(id -u)" "$SITE_PLIST" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$SITE_PLIST"
for i in $(seq 1 20); do curl -fsS --max-time 2 "http://127.0.0.1:$PORT/healthz" >/dev/null && break; sleep 1; done
curl -fsS "http://127.0.0.1:$PORT/healthz" >/dev/null || die "site did not start; see $LOGS/takekash-site.log"
echo "Site is running on 127.0.0.1:$PORT (local only)."

# ---- 6. TakeKash Edge (our tunnel) ----
say "6/7 TakeKash Edge for $DOMAIN"
[ -f "$EDGE_ENV" ] || { umask 077; echo "EDGE_SECRET=$("$NODE" -e 'process.stdout.write(require("crypto").randomBytes(32).toString("base64url"))')" > "$EDGE_ENV"; }
chmod 600 "$EDGE_ENV"
if [ ! -f "$HOME_DIR/.edge-deployed" ] || [ "${REDEPLOY:-0}" = 1 ]; then
  echo "Paste a Cloudflare API token (dash.cloudflare.com -> My Profile -> API Tokens -> Create Token ->"
  echo "'Edit Cloudflare Workers' template, Zone Resources: takekash.com). Used once, not saved."
  read -rsp "Token: " CF_API_TOKEN; echo
  CF_API_TOKEN="$CF_API_TOKEN" "$NODE" --env-file="$EDGE_ENV" "$SITE_DIR/scripts/mac-host/deploy-edge.mjs"
  unset CF_API_TOKEN; date '+%Y-%m-%d %H:%M' > "$HOME_DIR/.edge-deployed"
fi
cat > "$TUN_PLIST" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>com.takekash.edge</string>
  <key>ProgramArguments</key><array>
    <string>$NODE</string><string>--env-file=$EDGE_ENV</string><string>$SITE_DIR/scripts/mac-host/edge-agent.mjs</string>
  </array>
  <key>WorkingDirectory</key><string>$SITE_DIR</string>
  <key>EnvironmentVariables</key><dict>
    <key>EDGE_URL</key><string>wss://$DOMAIN/__edge/connect</string>
    <key>LOCAL_ORIGIN</key><string>http://127.0.0.1:$PORT</string>
  </dict>
  <key>RunAtLoad</key><true/><key>KeepAlive</key><true/><key>ThrottleInterval</key><integer>10</integer>
  <key>StandardOutPath</key><string>$LOGS/takekash-edge.log</string>
  <key>StandardErrorPath</key><string>$LOGS/takekash-edge.log</string>
</dict></plist>
PLIST
launchctl bootout "gui/$(id -u)" "$LA/com.takekash.tunnel.plist" 2>/dev/null || true; rm -f "$LA/com.takekash.tunnel.plist"
launchctl bootout "gui/$(id -u)" "$TUN_PLIST" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$TUN_PLIST"

# ---- 7. keep the Mac awake on power ----
say "7/7 Keep this Mac awake while plugged in (asks for your Mac password)"
sudo pmset -c sleep 0 disksleep 0 || echo "(skipped; set Energy settings -> prevent sleep when plugged in)"
sudo pmset -a autorestart 1 2>/dev/null || true   # come back on after a power cut where supported
# firewall on + stealth mode: the Mac ignores unsolicited connections from the network (the edge agent only dials out)
FW=/usr/libexec/ApplicationFirewall/socketfilterfw
sudo "$FW" --setglobalstate on >/dev/null && sudo "$FW" --setstealthmode on >/dev/null && echo "Firewall on, stealth mode on." || echo "(firewall not changed)"

# point the Mac's own workers at the new address
WENV="$HOME_DIR/engine.env"; touch "$WENV"; chmod 600 "$WENV"
grep -q '^TAKEKASH_SITE=' "$WENV" && sed -i '' "s|^TAKEKASH_SITE=.*|TAKEKASH_SITE=https://$DOMAIN|" "$WENV" || echo "TAKEKASH_SITE=https://$DOMAIN" >> "$WENV"

sleep 5
say "Done"
status || true
echo
echo "Check any time:  bash $SITE_DIR/scripts/mac-host/install.sh status"
