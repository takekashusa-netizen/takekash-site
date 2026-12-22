#!/bin/bash
# Kash Bots installer for a Mac (Intel or Apple silicon). Safe to re-run: it only adds what is missing.
# Paste in Terminal:  curl -fsSL https://takekash.com/tools/kashbots/install.sh | bash
# Every bot runs inside one Linux container, so nothing is compiled on the Mac itself.
set -euo pipefail
# Whole script lives in main() so bash has read all of it before anything runs; otherwise a command that reads stdin (brew) eats the rest of a piped install.
main() {
K="$HOME/kashbots"; KIT="$K/kit"; SRC="https://takekash.com/tools/kashbots"
mkdir -p "$KIT/searxng" "$K/data" "$K/sites" "$K/oracle" "$K/models" "$K/voices" "$K/bin"
say() { printf '\n== %s\n' "$*"; }

say "1/6 Kit files (kept in $KIT so they can always be found)"
for f in install.sh Dockerfile compose.yml brain.py kash.py ringer.py runner.py scout.py relay.py memory.py postdesk.py talk.html env.example kashbots searxng/settings.yml; do
  curl -fsSL "$SRC/$f" -o "$KIT/$f.new" && mv "$KIT/$f.new" "$KIT/$f"
done
chmod +x "$KIT/kashbots" "$KIT/install.sh"; ln -sf "$KIT/kashbots" "$K/bin/kashbots"
grep -q 'kashbots/bin' "$HOME/.zshrc" 2>/dev/null || echo 'export PATH="$HOME/kashbots/bin:$PATH"' >> "$HOME/.zshrc"
export PATH="$K/bin:$PATH"
[ -f "$K/.env" ] || { cp "$KIT/env.example" "$K/.env"; chmod 600 "$K/.env"; }
if grep -q REPLACED_BY_INSTALLER "$KIT/searxng/settings.yml"; then
  sed -i '' "s/REPLACED_BY_INSTALLER/$(openssl rand -hex 24)/" "$KIT/searxng/settings.yml"; fi
rm -rf "$K/venvs"   # leftovers from the old on-Mac install; the bots live in the container now

say "2/6 Container engine (Colima: free, no Docker Desktop account needed)"
if ! command -v colima >/dev/null; then
  command -v brew >/dev/null || NONINTERACTIVE=1 /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
  HOMEBREW_NO_AUTO_UPDATE=1 HOMEBREW_NO_ENV_HINTS=1 brew install colima docker docker-compose </dev/null
fi
mkdir -p "$HOME/.docker/cli-plugins"; ln -sf "$(brew --prefix)/opt/docker-compose/bin/docker-compose" "$HOME/.docker/cli-plugins/docker-compose" 2>/dev/null || true
if ! colima status >/dev/null 2>&1; then
  # macOS 13+ can use Apple's own virtualization (much faster than emulation on Intel); older macOS falls back to qemu.
  VMT=""; [ "$(sw_vers -productVersion | cut -d. -f1)" -ge 13 ] 2>/dev/null && VMT="--vm-type vz"
  MEM=$(( $(sysctl -n hw.memsize) / 1073741824 )); [ "$MEM" -gt 16 ] && MEM=8 || MEM=$(( MEM / 2 )); [ "$MEM" -lt 4 ] && MEM=4
  colima start $VMT --cpu 4 --memory "$MEM" --disk 100 || { echo "First start timed out; resetting the VM and trying once more"; colima delete -f; colima start $VMT --cpu 4 --memory "$MEM" --disk 100; }
fi

# Point the docker command at Colima's socket (it lives under ~/.colima, not /var/run).
docker context use colima >/dev/null 2>&1 || true
export DOCKER_HOST="unix://$HOME/.colima/default/docker.sock"
docker info >/dev/null 2>&1 || { echo "Docker not answering; restarting the VM"; colima restart; }

say "3/6 Build the Kash Bots image (one time, about 10 minutes)"
docker compose -f "$KIT/compose.yml" -p kashbots --profile tools build bots

say "4/6 Scout's crawler and Herald's social desk"
[ -d "$K/scout-engine" ] || git clone -q --depth 1 https://github.com/firecrawl/firecrawl "$K/scout-engine"
grep -q '^SEARXNG_ENDPOINT' "$K/scout-engine/.env" 2>/dev/null || {
  cp "$K/scout-engine/apps/api/.env.example" "$K/scout-engine/.env"
  printf '\nUSE_DB_AUTHENTICATION=false\nSEARXNG_ENDPOINT=http://host.lima.internal:8888\nNUM_WORKERS_PER_QUEUE=2\nOPENAI_BASE_URL=http://host.lima.internal:8081/v1\nOPENAI_API_KEY=local\nMODEL_NAME=qwen2.5-7b\n' >> "$K/scout-engine/.env"; }
[ -d "$K/herald-engine" ] || { git clone -q --depth 1 https://github.com/gitroomhq/postiz-docker-compose "$K/herald-engine"
  sed -i '' "s/random string that is unique to every install - just type random characters here!/$(openssl rand -hex 32)/" "$K/herald-engine/docker-compose.yaml"; }

say "5/6 Tunnel for Ringer (callers reach it through Cloudflare; your home IP stays hidden)"
if [ ! -x "$K/bin/cloudflared" ]; then
  arch=$(uname -m); [ "$arch" = arm64 ] && a=arm64 || a=amd64
  curl -fsSL "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-darwin-$a.tgz" | tar -xz -C "$K/bin"; chmod +x "$K/bin/cloudflared"
fi

say "6/6 Check every bot"
"$K/bin/kashbots" check
echo; echo "Done. Everything runs free on this Mac. Start it with:  kashbots up"
echo "(The first start downloads the free AI model, about 5 GB.)"
}
main "$@"
