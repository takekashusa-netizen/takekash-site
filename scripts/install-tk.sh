#!/bin/bash
# Installs the "tk" command on a Mac (scripts/tk.mjs). Safe to run again. Keeps its own copy of the site's public code in ~/.takekash/site
# and refreshes it once a day, so tk works from any folder and never depends on where Terminal is.
set -e
B="$HOME/.takekash"; mkdir -p "$B/bin"
[ -d "$B/site/.git" ] || git clone -q --depth 1 https://github.com/takekashusa-netizen/takekash-site.git "$B/site"
cat > "$B/bin/tk" <<'T'
#!/bin/bash
S="$HOME/.takekash/site"; M="$S/.git/tk-updated"
if [ -n "$TK_UPDATE" ] || [ -z "$(find "$M" -mmin -1440 2>/dev/null)" ]; then
  GIT_TERMINAL_PROMPT=0 git -C "$S" -c http.lowSpeedLimit=1000 -c http.lowSpeedTime=8 fetch -q --depth 1 origin main 2>/dev/null && git -C "$S" reset -q --hard FETCH_HEAD && touch "$M"
fi
N=$(command -v node || ls /usr/local/bin/node /opt/homebrew/bin/node 2>/dev/null | head -1)
[ -n "$N" ] || { echo "tk needs Node, which is not on this Mac."; exit 1; }
exec "$N" "$S/scripts/tk.mjs" "$@"
T
chmod +x "$B/bin/tk"
for f in "$HOME/.zshrc" "$HOME/.bash_profile"; do grep -qs '.takekash/bin' "$f" || printf '\nexport PATH="$HOME/.takekash/bin:$PATH"  # TakeKash tk command\n' >> "$f"; done
[ -w /usr/local/bin ] && [ ! -e /usr/local/bin/tk ] && ln -s "$B/bin/tk" /usr/local/bin/tk || true
echo "tk is installed. It works from any folder. If this window says 'command not found', open a new Terminal window."
TK_UPDATE=1 "$B/bin/tk" "${@:-help}" < /dev/tty
