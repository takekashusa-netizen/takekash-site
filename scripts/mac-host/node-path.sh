#!/bin/bash
# Find node for background jobs. launchd starts jobs with a bare PATH, so a node installed by nvm, volta, fnm or
# a custom prefix is invisible there: the auto-update syntax check then failed and rolled back every update.
# Sourced by auto-update.sh and autopilot.sh. Remembers the node an interactive shell found in
# ~/.takekash/node-path so later background runs use the same one.
takekash_find_node(){
  local hint="$HOME/.takekash/node-path" d
  if command -v node >/dev/null 2>&1; then
    mkdir -p "$HOME/.takekash"; dirname "$(command -v node)" > "$hint" 2>/dev/null
    return 0
  fi
  for d in "$(cat "$hint" 2>/dev/null)" \
           $(ls -1d "$HOME"/.nvm/versions/node/*/bin 2>/dev/null | sort -V -r) \
           "$HOME/.volta/bin" "$HOME/.local/bin" "$HOME/.fnm/aliases/default/bin" \
           /usr/local/bin /opt/homebrew/bin /opt/local/bin; do
    if [ -n "$d" ] && [ -x "$d/node" ]; then export PATH="$d:$PATH"; return 0; fi
  done
  return 1
}
