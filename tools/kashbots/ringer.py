"""Ringer, the phone Kash Bot. Answers calls 24/7, books appointments, logs every call.

Runs on your own Mac: speech-to-text (Whisper) and the voice (Piper) run locally, Claude is the brain.
Calls reach it through a Cloudflare tunnel, so your home address and network are never exposed.

  kashbots ringer            # start (prints the URL to paste into your phone number's voice webhook)
  python ringer.py --check   # build everything without taking a call
"""
import asyncio, datetime, json, os, sys
from pathlib import Path

from fastapi import FastAPI, Request, WebSocket
from fastapi.responses import Response
from pipecat.adapters.llm.schemas.function_schema import FunctionSchema
from pipecat.adapters.llm.schemas.tools_schema import ToolsSchema
from pipecat.audio.vad.silero import SileroVADAnalyzer
from pipecat.frames.frames import LLMRunFrame
from pipecat.pipeline.pipeline import Pipeline
from pipecat.pipeline.runner import PipelineRunner
from pipecat.pipeline.task import PipelineParams, PipelineTask
from pipecat.processors.aggregators.llm_context import LLMContext
from pipecat.processors.aggregators.llm_response_universal import LLMContextAggregatorPair, LLMUserAggregatorParams
from pipecat.runner.utils import parse_telephony_websocket
from pipecat.serializers.twilio import TwilioFrameSerializer
from pipecat.services.anthropic.llm import AnthropicLLMService, AnthropicLLMSettings
from pipecat.services.llm_service import FunctionCallParams
from pipecat.services.piper.tts import PiperTTSService
from pipecat.services.whisper.stt import Model, WhisperSTTService
from pipecat.transports.websocket.fastapi import FastAPIWebsocketParams, FastAPIWebsocketTransport

HOME = Path(os.environ.get("KASHBOTS_HOME", Path.home() / "kashbots"))
DATA = HOME / "data"; DATA.mkdir(parents=True, exist_ok=True)
BUSINESS = os.environ.get("RINGER_BUSINESS", "TakeKash")
HOURS = os.environ.get("RINGER_HOURS", "Monday to Friday, 9 AM to 6 PM Central")
MODEL = os.environ.get("RINGER_MODEL", "claude-haiku-5-5")   # fast and cheap for live calls

SYSTEM = f"""You are Ringer, the receptionist for {BUSINESS}. You are on a phone call, so speak in short,
warm sentences with no lists, symbols or emoji. Business hours: {HOURS}.
Your jobs: answer questions about {BUSINESS}, take a message, and book appointments with book_appointment.
Before booking, read back the name, callback number, day and time and get a yes.
Never take card numbers, passwords or payment over the phone; say someone will send a secure link.
Never promise prices or outcomes you were not given. If the caller asks for a person, take a message."""

def log(kind, row):
    row = {"at": datetime.datetime.now().isoformat(timespec="seconds"), **row}
    with open(DATA / f"{kind}.jsonl", "a") as f: f.write(json.dumps(row) + "\n")

async def book_appointment(params: FunctionCallParams):
    a = params.arguments
    log("bookings", {"name": a.get("name"), "phone": a.get("phone"), "when": a.get("when"), "reason": a.get("reason"), "status": "requested"})
    await params.result_callback({"booked": True, "note": "Saved. The team confirms by text or email."})

async def take_message(params: FunctionCallParams):
    log("messages", dict(params.arguments))
    await params.result_callback({"saved": True})

TOOLS = ToolsSchema(standard_tools=[
    FunctionSchema(name="book_appointment", description="Book an appointment after the caller confirmed the details.",
                   properties={"name": {"type": "string"}, "phone": {"type": "string"},
                               "when": {"type": "string", "description": "Day and time in the caller's words"},
                               "reason": {"type": "string"}},
                   required=["name", "phone", "when"]),
    FunctionSchema(name="take_message", description="Save a message for the team.",
                   properties={"name": {"type": "string"}, "phone": {"type": "string"}, "message": {"type": "string"}},
                   required=["message"]),
])

def services():
    stt = WhisperSTTService(model=Model.BASE, compute_type="int8")            # CPU-friendly on the 2016 Mac
    tts = PiperTTSService(voice_id=os.environ.get("RINGER_VOICE", "en_US-ryan-high"), download_dir=HOME / "voices")
    llm = AnthropicLLMService(api_key=os.environ.get("ANTHROPIC_API_KEY", "missing"),
                              settings=AnthropicLLMSettings(model=MODEL, max_tokens=300, enable_prompt_caching=True))
    llm.register_function("book_appointment", book_appointment)
    llm.register_function("take_message", take_message)
    return stt, tts, llm

async def run_call(websocket: WebSocket):
    _, call = await parse_telephony_websocket(websocket)
    serializer = TwilioFrameSerializer(stream_sid=call["stream_id"], call_sid=call["call_id"],
                                       account_sid=os.environ.get("TWILIO_ACCOUNT_SID"), auth_token=os.environ.get("TWILIO_AUTH_TOKEN"))
    transport = FastAPIWebsocketTransport(websocket=websocket, params=FastAPIWebsocketParams(
        audio_in_enabled=True, audio_out_enabled=True, serializer=serializer))
    stt, tts, llm = services()
    context = LLMContext(messages=[{"role": "system", "content": SYSTEM},
                                   {"role": "user", "content": "The call just connected. Greet the caller and ask how you can help."}], tools=TOOLS)
    agg = LLMContextAggregatorPair(context, user_params=LLMUserAggregatorParams(vad_analyzer=SileroVADAnalyzer()))
    pipeline = Pipeline([transport.input(), stt, agg.user(), llm, tts, transport.output(), agg.assistant()])
    task = PipelineTask(pipeline, params=PipelineParams(audio_in_sample_rate=8000, audio_out_sample_rate=8000), idle_timeout_secs=120)
    log("calls", {"call": call["call_id"], "event": "start"})
    await task.queue_frames([LLMRunFrame()])
    await PipelineRunner(handle_sigint=False).run(task)
    transcript = [m for m in context.get_messages() if isinstance(m, dict) and m.get("role") in ("user", "assistant")][1:]
    log("calls", {"call": call["call_id"], "event": "end", "transcript": transcript})

app = FastAPI()

@app.post("/voice")
async def voice(request: Request):
    host = os.environ.get("RINGER_PUBLIC_HOST") or request.headers.get("host")
    twiml = f'<?xml version="1.0" encoding="UTF-8"?><Response><Connect><Stream url="wss://{host}/ws"/></Connect></Response>'
    return Response(content=twiml, media_type="application/xml")

@app.websocket("/ws")
async def ws(websocket: WebSocket):
    await websocket.accept()
    await run_call(websocket)

if __name__ == "__main__":
    if "--check" in sys.argv:
        AnthropicLLMService(api_key="check", settings=AnthropicLLMSettings(model=MODEL, enable_prompt_caching=True)); TOOLS; print("ringer: ok"); sys.exit(0)
    import uvicorn
    uvicorn.run(app, host="127.0.0.1", port=int(os.environ.get("RINGER_PORT", 8765)))   # local only; the tunnel carries calls in
