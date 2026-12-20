"""Ringer, the voice Kash Bot. Answers 24/7, books appointments, logs every conversation.

Two ways to reach it, both through a Cloudflare tunnel so the Mac's home address and network are never exposed:
  - Web voice line (free): a "Talk to us" button for any website. Audio streams over the tunnel's websocket,
    never peer-to-peer, so no phone number and no per-minute bill.
  - Phone line (optional): a phone number's voice webhook pointed at /voice.
Ears (Whisper), voice (Piper) and, by default, the brain (a local model) all run on this Mac: no API bill.

  kashbots ringer            # start; prints the embed code for the website button
  python ringer.py --check   # build everything without taking a call
"""
import asyncio, datetime, json, os, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
import brain

from fastapi import FastAPI, Request, WebSocket
from fastapi.responses import HTMLResponse, Response
from pipecat.adapters.llm.schemas.function_schema import FunctionSchema
from pipecat.adapters.llm.schemas.tools_schema import ToolsSchema
from pipecat.audio.vad.silero import SileroVADAnalyzer
from pipecat.frames.frames import InputAudioRawFrame, InterruptionFrame, LLMRunFrame, OutputAudioRawFrame
from pipecat.pipeline.pipeline import Pipeline
from pipecat.pipeline.runner import PipelineRunner
from pipecat.pipeline.task import PipelineParams, PipelineTask
from pipecat.processors.aggregators.llm_context import LLMContext
from pipecat.processors.aggregators.llm_response_universal import LLMContextAggregatorPair, LLMUserAggregatorParams
from pipecat.runner.utils import parse_telephony_websocket
from pipecat.serializers.base_serializer import FrameSerializer
from pipecat.serializers.twilio import TwilioFrameSerializer
from pipecat.services.llm_service import FunctionCallParams
from pipecat.services.piper.tts import PiperTTSService
from pipecat.services.whisper.stt import Model, WhisperSTTService
from pipecat.transports.websocket.fastapi import FastAPIWebsocketParams, FastAPIWebsocketTransport

HOME = Path(os.environ.get("KASHBOTS_HOME", Path.home() / "kashbots"))
DATA = HOME / "data"; DATA.mkdir(parents=True, exist_ok=True)
BUSINESS = os.environ.get("RINGER_BUSINESS", "TakeKash")
HOURS = os.environ.get("RINGER_HOURS", "Monday to Friday, 9 AM to 6 PM Central")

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
    llm = brain.voice_llm()
    llm.register_function("book_appointment", book_appointment)
    llm.register_function("take_message", take_message)
    return stt, tts, llm

class WebPCMSerializer(FrameSerializer):
    """The web voice line's wire format: raw 16 kHz mono 16-bit PCM both ways, plus the text "clear" when the
    caller interrupts so the browser drops the speech it has queued."""
    def __init__(self):
        super().__init__(FrameSerializer.InputParams(audio_in_sample_rate=16000, audio_out_sample_rate=16000))

    async def serialize(self, frame):
        if isinstance(frame, InterruptionFrame):
            return ["clear"]
        if isinstance(frame, OutputAudioRawFrame):
            data = await self._resample_audio_out(frame)
            return [data] if data else []
        return []

    async def deserialize(self, data):
        if not isinstance(data, (bytes, bytearray)):
            return []
        audio = await self._resample_audio_in(bytes(data))
        return [InputAudioRawFrame(audio=audio, num_channels=1, sample_rate=self._sample_rate)] if audio else []

async def converse(websocket: WebSocket, serializer, call_id: str, channel: str, rate: int):
    transport = FastAPIWebsocketTransport(websocket=websocket, params=FastAPIWebsocketParams(
        audio_in_enabled=True, audio_out_enabled=True, serializer=serializer))
    stt, tts, llm = services()
    opener = "The call just connected." if channel == "phone" else "A visitor pressed Talk to us on the website."
    context = LLMContext(messages=[{"role": "system", "content": SYSTEM},
                                   {"role": "user", "content": opener + " Greet them and ask how you can help."}], tools=TOOLS)
    agg = LLMContextAggregatorPair(context, user_params=LLMUserAggregatorParams(vad_analyzer=SileroVADAnalyzer()))
    pipeline = Pipeline([transport.input(), stt, agg.user(), llm, tts, transport.output(), agg.assistant()])
    task = PipelineTask(pipeline, params=PipelineParams(audio_in_sample_rate=rate, audio_out_sample_rate=rate), idle_timeout_secs=120)
    log("calls", {"call": call_id, "channel": channel, "event": "start"})
    await task.queue_frames([LLMRunFrame()])
    await PipelineRunner(handle_sigint=False).run(task)
    transcript = [m for m in context.get_messages() if isinstance(m, dict) and m.get("role") in ("user", "assistant")][1:]
    log("calls", {"call": call_id, "channel": channel, "event": "end", "transcript": transcript})

async def run_call(websocket: WebSocket):
    _, call = await parse_telephony_websocket(websocket)
    serializer = TwilioFrameSerializer(stream_sid=call["stream_id"], call_sid=call["call_id"],
                                       account_sid=os.environ.get("TWILIO_ACCOUNT_SID"), auth_token=os.environ.get("TWILIO_AUTH_TOKEN"))
    await converse(websocket, serializer, call["call_id"], "phone", 8000)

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

ALLOWED = {o.strip() for o in os.environ.get("RINGER_SITES", "").split(",") if o.strip()}   # sites allowed to embed the button

@app.websocket("/web")
async def web(websocket: WebSocket):
    origin = websocket.headers.get("origin", "")
    if ALLOWED and origin not in ALLOWED and not origin.endswith(".trycloudflare.com"):
        await websocket.close(code=1008); return
    await websocket.accept()
    await converse(websocket, WebPCMSerializer(), "web-" + datetime.datetime.now().strftime("%Y%m%d%H%M%S%f"), "web", 16000)

@app.get("/talk")
async def talk():
    return HTMLResponse((Path(__file__).resolve().parent / "talk.html").read_text())

@app.get("/widget.js")
async def widget(request: Request):
    host = os.environ.get("RINGER_PUBLIC_HOST") or request.headers.get("host")
    js = ("(function(){var b=document.createElement('button');b.textContent='\\u260E Talk to us';"
          "b.style.cssText='position:fixed;right:18px;bottom:18px;z-index:99999;padding:12px 18px;border-radius:999px;border:0;background:#f5a623;color:#000;font:700 15px system-ui;cursor:pointer;box-shadow:0 6px 20px rgba(0,0,0,.35)';"
          f"b.onclick=function(){{var f=document.getElementById('kb-talk');if(f){{f.remove();return}}f=document.createElement('iframe');f.id='kb-talk';f.src='https://{host}/talk';f.allow='microphone';"
          "f.style.cssText='position:fixed;right:18px;bottom:76px;width:320px;height:300px;border:0;border-radius:16px;z-index:99999;box-shadow:0 10px 30px rgba(0,0,0,.4)';document.body.appendChild(f)}};"
          "document.body.appendChild(b)})();")
    return Response(content=js, media_type="application/javascript")

if __name__ == "__main__":
    if "--check" in sys.argv:
        brain.voice_llm(); WebPCMSerializer(); TOOLS; print("ringer: ok"); sys.exit(0)
    import uvicorn
    # 127.0.0.1 on a bare Mac; 0.0.0.0 inside the container, whose port is published to 127.0.0.1 only. The tunnel carries calls in.
    uvicorn.run(app, host=os.environ.get("RINGER_HOST", "127.0.0.1"), port=int(os.environ.get("RINGER_PORT", 8765)))
