import os, sys
from mem0 import Memory
D = os.environ.get("KB_DATA", "/kb/data") + "/memory"
cfg = {
  "vector_store": {"provider": "qdrant", "config": {"path": D + "/qdrant", "collection_name": "kash", "embedding_model_dims": 384}},
  "embedder": {"provider": "fastembed", "config": {"model": "BAAI/bge-small-en-v1.5"}},
  "llm": {"provider": "openai", "config": {"model": "qwen2.5-7b", "openai_base_url": os.environ.get("LOCAL_URL", "http://brain:8080/v1"), "api_key": "local"}},
  "history_db_path": D + "/history.db",
}
m = Memory.from_config(cfg)
cmd, text = (sys.argv[1] if len(sys.argv) > 1 else ""), " ".join(sys.argv[2:])
if cmd == "add" and text:
    m.add(text, user_id="takekash", infer=False); print("remembered.")
elif cmd == "ask" and text:
    for r in m.search(text, user_id="takekash", limit=5).get("results", []): print("-", r["memory"])
elif cmd == "list":
    for r in m.get_all(user_id="takekash").get("results", []): print("-", r["memory"])
else:
    print('usage: kashbots memory add "text" | ask "question" | list')
