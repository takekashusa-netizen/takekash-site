#!/bin/bash
# Kash Bots installer for the 2016 MacBook Pro (macOS 12 Monterey). Safe to re-run: it only adds what is missing.
# Paste in Terminal:  curl -fsSL https://takekash.com/tools/kashbots/install.sh | bash
set -euo pipefail
K="$HOME/kashbots"; KIT="$K/kit"; SRC="https://takekash.com/tools/kashbots"
mkdir -p "$KIT/searxng" "$K/data" "$K/venvs" "$K/sites" "$K/oracle" "$K/bin"
say() { printf '\n== %s\n' "$*"; }

say "1/8 Kit files (kept in $KIT so they can always be found)"
for f in install.sh brain.py kash.py ringer.py runner.py scout.py talk.html compose.yml env.example kashbots searxng/settings.yml; do
  curl -fsSL "$SRC/$f" -o "$KIT/$f.new" && mv "$KIT/$f.new" "$KIT/$f"
done
chmod +x "$KIT/kashbots" "$KIT/install.sh"; ln -sf "$KIT/kashbots" "$K/bin/kashbots"
grep -q 'kashbots/bin' "$HOME/.zshrc" 2>/dev/null || echo 'export PATH="$HOME/kashbots/bin:$HOME/.local/bin:$PATH"' >> "$HOME/.zshrc"
export PATH="$K/bin:$HOME/.local/bin:$PATH"
[ -f "$K/.env" ] || { cp "$KIT/env.example" "$K/.env"; chmod 600 "$K/.env"; }
if grep -q REPLACED_BY_INSTALLER "$KIT/searxng/settings.yml"; then
  sed -i '' "s/REPLACED_BY_INSTALLER/$(openssl rand -hex 24)/" "$KIT/searxng/settings.yml"; fi

say "2/8 Python manager (uv) and Python 3.12"
command -v uv >/dev/null || curl -LsSf https://astral.sh/uv/install.sh | sh
uv python install 3.12

say "3/8 One private environment per bot (they never break each other)"
mk() { [ -x "$K/venvs/$1/bin/python" ] || uv venv -q --python 3.12 "$K/venvs/$1"; VIRTUAL_ENV="$K/venvs/$1" uv pip install -q "${@:2}"; }
mk crew   "crewai==1.15.54" "firecrawl-py==4.63.0" requests
mk ringer "pipecat-ai[whisper,piper,silero,websocket]==1.19.0" "pipecat-ai[openai,anthropic]==1.19.0" fastapi uvicorn
mk runner "browser-use==1.0.12"
"$K/venvs/runner/bin/browser-use" install >/dev/null

say "4/8 Builder (Node + the coding agent CLI, installed in $K only)"
if [ ! -x "$K/node/bin/node" ]; then
  NV=v22.21.1; curl -fsSL "https://nodejs.org/dist/$NV/node-$NV-darwin-x64.tar.gz" | tar -xz -C "$K" && mv "$K/node-$NV-darwin-x64" "$K/node"; fi
export PATH="$K/node/bin:$PATH"; npm install -g --silent --prefix "$K/node" cline@3.0.77 >/dev/null
"$K/node/bin/cline" auth openai -k local -b http://127.0.0.1:8081/v1 -m qwen2.5-7b >/dev/null 2>&1 || true

say "5/8 Tunnel for Ringer (calls come in through Cloudflare; your home IP stays hidden)"
[ -x "$K/bin/cloudflared" ] || { curl -fsSL https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-darwin-amd64.tgz | tar -xz -C "$K/bin"; chmod +x "$K/bin/cloudflared"; }

say "6/8 Containers for Oracle, Scout's crawler and search, and Herald (Colima: free, runs on Monterey)"
if ! command -v colima >/dev/null; then
  command -v brew >/dev/null || /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
  brew install colima docker docker-compose
fi
mkdir -p "$HOME/.docker/cli-plugins"; ln -sf "$(brew --prefix)/opt/docker-compose/bin/docker-compose" "$HOME/.docker/cli-plugins/docker-compose" 2>/dev/null || true
colima status >/dev/null 2>&1 || colima start --cpu 4 --memory 6 --disk 80
[ -d "$K/scout-engine" ] || git clone -q --depth 1 https://github.com/firecrawl/firecrawl "$K/scout-engine"
grep -q '^SEARXNG_ENDPOINT' "$K/scout-engine/.env" 2>/dev/null || {
  cp "$K/scout-engine/apps/api/.env.example" "$K/scout-engine/.env"
  printf '\nUSE_DB_AUTHENTICATION=false\nSEARXNG_ENDPOINT=http://host.lima.internal:8888\nNUM_WORKERS_PER_QUEUE=2\nOPENAI_BASE_URL=http://host.lima.internal:8081/v1\nOPENAI_API_KEY=local\nMODEL_NAME=qwen2.5-7b\n' >> "$K/scout-engine/.env"; }
[ -d "$K/herald-engine" ] || { git clone -q --depth 1 https://github.com/gitroomhq/postiz-docker-compose "$K/herald-engine"
  sed -i '' "s/random string that is unique to every install - just type random characters here!/$(openssl rand -hex 32)/" "$K/herald-engine/docker-compose.yaml"; }

say "7/8 Free local brain (llama.cpp + two open models, about 7 GB, downloaded once)"
command -v llama-server >/dev/null || brew install llama.cpp
for m in "bartowski/Qwen2.5-7B-Instruct-GGUF:Q4_K_M" "bartowski/Llama-3.2-3B-Instruct-GGUF:Q4_K_M"; do
  llama-cli -hf "$m" -p "ok" -n 1 --no-warmup >/dev/null 2>&1 || true    # pulls the model into the local cache
done

say "8/8 Check every bot"
cd "$KIT"; set -a; . "$K/.env"; set +a
"$K/venvs/crew/bin/python" kash.py --check; "$K/venvs/crew/bin/python" scout.py --check
"$K/venvs/ringer/bin/python" ringer.py --check; "$K/venvs/runner/bin/python" runner.py --check
"$K/node/bin/cline" --version >/dev/null && echo "builder: ok"
echo; echo "Done. Everything runs free on this Mac. Run:  kashbots up"
