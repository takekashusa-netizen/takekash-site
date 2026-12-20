"""One switch for every Kash Bot's brain.

KASHBOTS_BRAIN=local (default): a free model running on this Mac through llama.cpp's server (OpenAI-compatible,
  http://127.0.0.1:8081/v1). No API bill, nothing leaves the Mac.
KASHBOTS_BRAIN=claude: Claude through the API key in ~/kashbots/.env, for jobs that need the stronger model.
"""
import os

BRAIN = os.environ.get("KASHBOTS_BRAIN", "local")
LOCAL_URL = os.environ.get("LOCAL_URL", "http://127.0.0.1:8081/v1")
LOCAL_FAST = os.environ.get("LOCAL_FAST", "llama-3.2-3b")   # live calls: fast replies
LOCAL_SMART = os.environ.get("LOCAL_SMART", "qwen2.5-7b")   # planning, tools, writing

def crew_model(smart=False):
    """Model string + kwargs for crewAI's LLM()."""
    if BRAIN == "claude":
        return dict(model=os.environ.get("KASH_BOSS_MODEL" if smart else "KASH_MODEL",
                                         "anthropic/claude-sonnet-5-5" if smart else "anthropic/claude-haiku-5-5"))
    return dict(model=f"openai/{LOCAL_SMART}", base_url=LOCAL_URL, api_key="local")

def voice_llm():
    """pipecat LLM service for Ringer."""
    if BRAIN == "claude":
        from pipecat.services.anthropic.llm import AnthropicLLMService, AnthropicLLMSettings
        return AnthropicLLMService(api_key=os.environ.get("ANTHROPIC_API_KEY", "missing"),
                                   settings=AnthropicLLMSettings(model=os.environ.get("RINGER_MODEL", "claude-haiku-5-5"),
                                                                 max_tokens=300, enable_prompt_caching=True))
    from pipecat.services.openai.llm import OpenAILLMService
    return OpenAILLMService(settings=OpenAILLMService.Settings(model=os.environ.get("RINGER_LOCAL_MODEL", LOCAL_FAST), max_tokens=200), base_url=LOCAL_URL.replace("8081", os.environ.get("LOCAL_FAST_PORT", "8082")), api_key="local")

def browser_llm():
    """browser-use chat model for Runner."""
    if BRAIN == "claude":
        from browser_use import ChatAnthropic
        return ChatAnthropic(model=os.environ.get("RUNNER_MODEL", "claude-haiku-5-5"))
    from browser_use import ChatOpenAI
    return ChatOpenAI(model=LOCAL_SMART, base_url=LOCAL_URL, api_key="local")

def builder_args():
    """cline CLI provider flags for Builder."""
    if BRAIN == "claude":
        return ["-P", "anthropic", "-m", os.environ.get("BUILDER_MODEL", "claude-sonnet-5-5")]
    return ["-P", "openai", "-m", LOCAL_SMART]
