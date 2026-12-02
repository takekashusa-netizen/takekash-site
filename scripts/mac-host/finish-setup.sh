#!/bin/bash
# One command for the Mac steps in the handoff. Safe to re-run; deletes nothing.
#   cd ~/takekash-site && git pull && bash scripts/mac-host/finish-setup.sh
# 1. brings this clone to GitHub main and publishes it (auto-publish "once"), and makes sure auto-publish is installed
# 2. backups: makes a passphrase if none is set (shown once: save it), runs a backup, test-restores it, turns on nightly
# 3. Telegram agent: finishes setup if TELEGRAM_BOT_TOKEN is in ~/.takekash/site.env (else says what to do)
# 4. prints disk use and whether the live site serves this Mac's commit
set -u
cd "$(dirname "$0")/../.." || exit 1
H="$HOME/.takekash"; ok(){ echo "OK   $*"; }; todo(){ echo "TODO $*"; }
echo "== 1. publish"
bash scripts/mac-host/auto-update.sh once; tail -2 "$H/auto-update.log" 2>/dev/null
launchctl print "gui/$(id -u)/com.takekash.autoupdate" >/dev/null 2>&1 && ok "auto-publish installed (every 10 min)" || { bash scripts/mac-host/auto-update.sh install && ok "auto-publish installed now"; }
head=$(git rev-parse --short HEAD); pub=$(cut -c1-7 "$H/published-sha" 2>/dev/null)
[ "$head" = "$pub" ] && ok "published $head" || todo "published ${pub:-none}, main is $head: see $H/auto-update.log"
echo "== 2. backups"
node scripts/mac-host/backup.mjs setup && ok "backups on, restore tested" || todo "backup setup failed (message above)"
echo "== 3. Telegram"
if grep -Eq '^TELEGRAM_BOT_TOKEN=.+' "$H/site.env" 2>/dev/null; then
  node scripts/mac-host/telegram-setup.mjs && ok "Telegram agent live" || todo "Telegram setup stopped (message above)"
else
  todo "Telegram: message @BotFather /newbot, add TELEGRAM_BOT_TOKEN=<token> to $H/site.env, send /start to your bot, run this again"
fi
echo "== 4. disk and live check"
df -h "$HOME" | awk 'NR==2{print "free on this Mac: "$4" of "$2}'
du -sh "$HOME/Downloads" "$HOME/Movies" "$HOME/Desktop" "$H" 2>/dev/null
live=$(curl -sI https://takekash.com/ | tr -d '\r' | awk -F': ' 'tolower($1)=="x-site-version"{print $2}')
[ "$live" = "$head" ] && ok "takekash.com serves $live" || todo "takekash.com serves ${live:-?}, this Mac has $head (wait a minute and re-run)"
