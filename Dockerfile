# takekash site on Railway (static pages + API). Netlify ignores this file.
FROM node:22-slim
WORKDIR /app
# ffmpeg + a bold font: draws the custom thumbnail for every posted video (lib/thumb.cjs). Before COPY so it stays cached.
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg fonts-dejavu-core && rm -rf /var/lib/apt/lists/*
COPY . .
# Netlify Blobs -> files on the /data volume (same API, see server/blobs-shim)
RUN rm -rf node_modules && mkdir -p node_modules/@netlify && cp -r server/blobs-shim node_modules/@netlify/blobs
# WebSocket library for Ringer's web voice line (server/voice-relay.mjs). Installed on its own so nothing else changes.
RUN mkdir -p /opt/ws && cd /opt/ws && npm init -y >/dev/null && npm install --silent ws@8.23.1 && cp -r /opt/ws/node_modules/ws /app/node_modules/ws
ENV NODE_ENV=production DATA_DIR=/data PORT=8080
EXPOSE 8080
CMD ["node", "server/server.mjs"]
