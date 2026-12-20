#!/usr/bin/env bash
# install-local-model.sh [model]  -> installs Ollama and pulls a model that runs on your own machine. Nothing leaves it.
# 16 GB RAM: qwen2.5-coder:7b (default) or gpt-oss:20b.   64 GB: qwen3-coder-next.   Check `ollama list` after.
set -euo pipefail
model="${1:-qwen2.5-coder:7b}"
command -v ollama >/dev/null || { echo "Install Ollama from your Mac's package manager first: brew install ollama (needs macOS 12+; the Mojave iMac can't run it, use the 2016 MacBook)"; exit 1; }
(ollama list >/dev/null 2>&1) || { nohup ollama serve >/dev/null 2>&1 & sleep 3; }
ollama pull "$model"
echo "ready: http://localhost:11434  model: $model"
echo "To let the site's KashFlow use it, expose it at your own address (e.g. llm.takekash.com through your tunnel) and set LOCAL_LLM_URL, LOCAL_LLM_MODEL=$model, KASHFLOW_HOSTS=llm.takekash.com"
