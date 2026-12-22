"""The Kronos sidecar for Ephemeris (docs/kronos.md).

One Kronos model on the CPU behind a local HTTP API. `ephemeris kronos` starts
it from the Kronos virtualenv; nothing else does.

  GET  /health    the model, its tokenizer, its context length and the fewest
                  candles a forecast accepts
  POST /forecast  {candles: [{date, open, high, low, close, volume}],
                   future: [date, ...], samples, seed, T, top_p}
                  -> one path of [open, high, low, close] per sample

Kronos (MIT) is imported from the pinned clone; none of its source is copied.
"""

import json
import os
import re
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit

sys.path.insert(0, os.path.expanduser(os.environ.get("EPHEMERIS_KRONOS_DIR") or "~/workspace/Kronos"))

import pandas as pd  # noqa: E402
import torch  # noqa: E402
from model import Kronos, KronosPredictor, KronosTokenizer  # noqa: E402

# Each model and tokenizer is pinned to the Hugging Face commit the forecasts
# were checked against, so an upstream change cannot alter them silently.
# Kronos-base was first run here on 6 November 2026. Kronos-mini has not been
# run here, so it follows upstream until it is pinned.
MODELS = {
    "small": (("NeoQuasar/Kronos-small", "901c26c1332695a2a8f243eb2f37243a37bea320"),
              ("NeoQuasar/Kronos-Tokenizer-base", "0e0117387f39004a9016484a186a908917e22426"), 512),
    "base": (("NeoQuasar/Kronos-base", "2b554741eca47781b64468546e77fef3e85130e6"), ("NeoQuasar/Kronos-Tokenizer-base", "0e0117387f39004a9016484a186a908917e22426"), 512),
    "mini": (("NeoQuasar/Kronos-mini", None), ("NeoQuasar/Kronos-Tokenizer-2k", None), 2048),
}
FIELDS = ["open", "high", "low", "close", "volume"]
DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
MIN_CANDLES, MAX_STEPS, MAX_SAMPLES, MAX_BODY = 20, 60, 64, 2_000_000

# One or more models, comma-separated; the first is the one a request gets
# when it names none, so the desk can track several side by side.
NAMES = [n.strip().lower() for n in (os.environ.get("EPHEMERIS_KRONOS_MODEL") or "small").split(",") if n.strip()]
if not NAMES or any(n not in MODELS for n in NAMES):
    sys.exit(f"EPHEMERIS_KRONOS_MODEL must be one or more of {', '.join(MODELS)}, got {os.environ.get('EPHEMERIS_KRONOS_MODEL')}")
url = urlsplit(os.environ.get("EPHEMERIS_KRONOS_URL") or "http://127.0.0.1:4901")
PORT = url.port or 4901
HOSTS = {f"127.0.0.1:{PORT}", f"localhost:{PORT}"}

LOADED = {}
for name in NAMES:
    (model, model_revision), (tokenizer, tokenizer_revision), context = MODELS[name]
    print(f"Loading {model} with {tokenizer} (the first start downloads the weights)...", flush=True)
    LOADED[name] = {
        "predictor": KronosPredictor(Kronos.from_pretrained(model, revision=model_revision),
                                     KronosTokenizer.from_pretrained(tokenizer, revision=tokenizer_revision), device="cpu", max_context=context),
        "about": {"name": name, "model": model, "tokenizer": tokenizer, "revision": model_revision, "context": context},
    }
lock = threading.Lock()


def forecast(body):
    candles, future = body["candles"], body["future"]
    loaded = LOADED.get(body.get("model") or NAMES[0])
    if loaded is None:
        raise ValueError(f"model must be one of {', '.join(NAMES)}")
    about = loaded["about"]
    samples, seed = int(body.get("samples", 20)), int(body.get("seed", 0))
    temperature, top_p = float(body.get("T", 0.6)), float(body.get("top_p", 0.9))
    if not isinstance(candles, list) or len(candles) < MIN_CANDLES:
        raise ValueError(f"candles must be a list of at least {MIN_CANDLES} daily candles")
    if not isinstance(future, list) or not 1 <= len(future) <= MAX_STEPS or not all(isinstance(d, str) and DATE.match(d) for d in future):
        raise ValueError(f"future must be 1 to {MAX_STEPS} dates, YYYY-MM-DD")
    if not 1 <= samples <= MAX_SAMPLES or not 0 < temperature <= 2 or not 0 < top_p <= 1:
        raise ValueError(f"samples must be 1 to {MAX_SAMPLES}, T in (0, 2], top_p in (0, 1]")
    candles = candles[-about["context"]:]
    if not all(isinstance(c.get("date"), str) and DATE.match(c["date"]) for c in candles):
        raise ValueError("every candle needs a date, YYYY-MM-DD")
    frame = pd.DataFrame([{k: float(c[k]) for k in FIELDS} for c in candles])
    past = pd.Series(pd.to_datetime([c["date"] for c in candles]))
    ahead = pd.Series(pd.to_datetime(future))
    # predict_batch with N copies and sample_count=1 keeps the N paths apart;
    # sample_count=N would average them into one (auto_regressive_inference).
    with lock:
        torch.manual_seed(seed)
        paths = loaded["predictor"].predict_batch([frame] * samples, [past] * samples, [ahead] * samples,
                                        pred_len=len(future), T=temperature, top_p=top_p, sample_count=1, verbose=False)
    return {
        **{k: about[k] for k in ("name", "model", "tokenizer", "revision", "context")}, "lookback": len(candles),
        "samples": samples, "seed": seed, "T": temperature, "top_p": top_p,
        "paths": [[[round(float(v), 4) for v in row] for row in p[["open", "high", "low", "close"]].to_numpy()] for p in paths],
    }


class Handler(BaseHTTPRequestHandler):
    def send(self, code, payload):
        data = json.dumps(payload).encode()
        self.send_response(code)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    # A page in the browser can reach 127.0.0.1 too: refuse other hosts (DNS
    # rebinding) and bodies that are not JSON (a form post needs no preflight).
    def allowed(self):
        if self.headers.get("host") not in HOSTS:
            self.send(403, {"error": "unexpected host"})
            return False
        return True

    def do_GET(self):
        if not self.allowed():
            return
        if self.path == "/health":
            return self.send(200, {"ok": True, **LOADED[NAMES[0]]["about"], "min_candles": MIN_CANDLES,
                                   "models": [LOADED[n]["about"] for n in NAMES]})
        self.send(404, {"error": "not found"})

    def do_POST(self):
        if not self.allowed():
            return
        if self.path != "/forecast":
            return self.send(404, {"error": "not found"})
        if (self.headers.get("content-type") or "").split(";")[0].strip() != "application/json":
            return self.send(415, {"error": "send application/json"})
        length = int(self.headers.get("content-length") or 0)
        if not 0 < length <= MAX_BODY:
            return self.send(413, {"error": "body too large or empty"})
        try:
            result = forecast(json.loads(self.rfile.read(length)))
        except KeyError as error:
            return self.send(400, {"error": f"missing field {error}"})
        except (TypeError, ValueError) as error:
            return self.send(400, {"error": str(error)})
        self.send(200, result)

    def log_message(self, fmt, *args):
        sys.stderr.write(f"kronos: {self.command} {self.path} {fmt % args}\n")


if __name__ == "__main__":
    server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    print(f"Kronos sidecar ({', '.join(NAMES)}) is at http://127.0.0.1:{PORT}/ on this machine only. Ctrl-C stops it.", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
