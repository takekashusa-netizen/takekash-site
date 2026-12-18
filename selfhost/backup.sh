#!/usr/bin/env bash
# Nightly: cron  15 3 * * *  /path/selfhost/backup.sh   Keeps 14 days.
set -euo pipefail
cd "$(dirname "$0")"; mkdir -p backups
docker run --rm -v selfhost_site-data:/data -v "$PWD/backups":/out alpine tar czf "/out/data-$(date +%F).tgz" -C /data .
find backups -name 'data-*.tgz' -mtime +14 -delete
