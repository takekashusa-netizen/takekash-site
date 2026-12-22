# Every Kash Bot runs in this one Linux image, so nothing is compiled on the Mac.
# Intel Macs no longer get ready-made packages for several bot libraries (they tried to compile Rust and failed);
# Linux x86_64 still gets ready-made packages for every one of them.
FROM node:22-bookworm-slim AS node
FROM python:3.12-slim-bookworm
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=node /usr/local/lib/node_modules /usr/local/lib/node_modules
RUN ln -s /usr/local/lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm \
 && apt-get update && apt-get install -y --no-install-recommends git ca-certificates libgomp1 libsndfile1 \
 && rm -rf /var/lib/apt/lists/*
RUN pip install --no-cache-dir uv==0.14.0 \
 && uv venv -q /opt/venvs/crew && VIRTUAL_ENV=/opt/venvs/crew uv pip install --no-cache "crewai==1.15.54" "firecrawl-py==4.63.0" requests \
 && uv venv -q /opt/venvs/ringer && VIRTUAL_ENV=/opt/venvs/ringer uv pip install --no-cache "pipecat-ai[whisper,piper,silero,websocket,openai,anthropic]==1.19.0" fastapi uvicorn \
 && uv venv -q /opt/venvs/runner && VIRTUAL_ENV=/opt/venvs/runner uv pip install --no-cache "browser-use==1.0.12" playwright
RUN echo 'Acquire::Retries "8"; Acquire::http::Timeout "60";' > /etc/apt/apt.conf.d/80retries \
 && (apt-get update || apt-get update || apt-get update) && apt-get install -y --no-install-recommends libatomic1 \
 && /opt/venvs/runner/bin/python -m playwright install-deps chromium && /opt/venvs/runner/bin/browser-use install \
 && npm install -g --silent cline@3.0.77 && rm -rf /var/lib/apt/lists/* /root/.npm
# Extra tools: MarkItDown (documents to clean text) and HyperFrames (video written as a web page, rendered to MP4)
RUN (apt-get update || apt-get update) && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/* \
 && VIRTUAL_ENV=/opt/venvs/crew uv pip install --no-cache markitdown \
 && npm install -g --silent hyperframes && rm -rf /root/.npm
# Mem0 (agent memory kept on this Mac; local embeddings, no cloud)
RUN VIRTUAL_ENV=/opt/venvs/crew uv pip install --no-cache mem0ai fastembed
ENV KASHBOTS_HOME=/kb RUNNER_PY=/opt/venvs/runner/bin/python PYTHONUNBUFFERED=1
WORKDIR /kb/kit
COPY postdesk.py memory.py brain.py kash.py ringer.py runner.py scout.py relay.py talk.html ./
RUN cline auth openai -k local -b http://brain:8080/v1 -m qwen2.5-7b >/dev/null 2>&1 || true
