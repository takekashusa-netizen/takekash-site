# Own hosting for takekash.com (Railway replacement)

The site is already one container (`../Dockerfile`) with its data on one volume, so it runs on any server.

**Where to run it (never your home connection, so your home IP stays hidden):**
1. A small VPS (2 GB RAM is plenty). Point takekash.com DNS at it; Caddy gets the HTTPS certificate itself.
2. Or any machine at home behind a Cloudflare Tunnel, which hides the home IP: replace the `caddy` service with `cloudflare/cloudflared` and a tunnel token.

**Move over (about 20 minutes, with a rollback):**
1. Install Docker on the server, clone the repo, `cd selfhost`, copy `.env.example` to `.env`, fill it in there.
2. Copy the live data: download Railway's /data volume backup and untar it into the `site-data` volume.
3. `./deploy.sh`, test on the server's IP with a hosts-file entry, then switch DNS. Keep Railway running until the new server has run a full day.
4. `backup.sh` nightly via cron; copy the backups off the server.

The X queue, link inbox, scheduler and Agent Lab all run unchanged: they only need `.env` and the `/data` volume.
