#!/usr/bin/env bash
# Safe to re-run: pulls the latest main, rebuilds, restarts, checks health, rolls back on failure.
set -euo pipefail
cd "$(dirname "$0")"
[ -f .env ] || { echo "Create .env first (copy .env.example)"; exit 1; }
PREV=$(git rev-parse HEAD); git pull --ff-only origin main
if docker compose up -d --build && sleep 15 && docker compose ps --format '{{.Service}} {{.Health}}' | grep -q 'site healthy'; then
  echo "Deployed $(git rev-parse --short HEAD)"
else
  echo "Unhealthy: rolling back to $PREV"; git checkout -q "$PREV"; docker compose up -d --build; exit 1
fi
