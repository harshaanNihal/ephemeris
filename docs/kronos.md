# Kronos

Kronos is a foundation model for candlesticks (K-lines) by Yu Shi and
colleagues: [github.com/shiyu-coder/Kronos](https://github.com/shiyu-coder/Kronos),
MIT licence, paper [arXiv:2508.02739](https://arxiv.org/abs/2508.02739)
(AAAI 2026). Not Amazon's Chronos. Ephemeris shows its
forecast beside the desk's call and scores it. It has no part in the call.

The clone is at `~/workspace/Kronos`, pinned at `67b630e` (13 April 2026),
read-only, like the TradingAgents clone. Its virtualenv is
`~/workspace/Kronos/.venv` (Python 3.13, torch 2.15.0 for the CPU, 743 MB),
built from `kronos/requirements.txt`; [the guide](guide.md#kronos) has the setup commands.

## What it predicts

Given a run of past candles, Kronos predicts the next candles: open, high,
low, close, volume and amount for each future step. It is a decoder-only
transformer. A tokenizer first turns each candle into two discrete tokens (a
coarse and a fine one), and the model then generates future tokens one step at
a time, sampling like a language model. Each call gives one possible future
path; many calls give a spread of paths.

It reads price history only. It knows nothing of news, results, filings or
the market around the stock.

## Inputs

`KronosPredictor.predict(df, x_timestamp, y_timestamp, pred_len, T, top_k, top_p, sample_count)`
(`model/kronos.py`):

- `df`: the past candles, with `open`, `high`, `low` and `close` required.
  `volume` and `amount` are optional. A missing volume is filled with zeros, and
  a missing amount becomes volume times the mean of OHLC. NaN is refused.
- `x_timestamp`: one timestamp per past candle. The model reads minute, hour,
  weekday, day and month from it, so dates matter, not only order. Daily
  candles use midnight.
- `y_timestamp`: one timestamp per future step, `pred_len` of them.
- Each series is normalised by its own mean and standard deviation, clipped at
  5 standard deviations, and mapped back at the end.

## Model sizes

| Model | Tokenizer | Context | Parameters | Weights |
|---|---|---:|---:|---|
| Kronos-mini | Kronos-Tokenizer-2k | 2048 | 4.1M | NeoQuasar/Kronos-mini, MIT |
| Kronos-small | Kronos-Tokenizer-base | 512 | 24.7M | NeoQuasar/Kronos-small, MIT |
| Kronos-base | Kronos-Tokenizer-base | 512 | 102.3M | NeoQuasar/Kronos-base, MIT |
| Kronos-large | Kronos-Tokenizer-base | 512 | 499.2M | not released |

**The context limit.** Kronos-small and Kronos-base can read at most 512
candles; the predictor keeps only the latest 512 tokens as it generates. The
README asks for a lookback no longer than that. Kronos-mini reads 2048.

The paper reports that larger models forecast better (average IC: small
0.0431, base 0.0435, large 0.0440). It doesn't evaluate mini.

## Sampling

- `T` (temperature) and `top_p` control how adventurous each path is. For
  price forecasting the paper uses T 0.6, top_p 0.9 and 10 samples (Table 6),
  and says lower temperatures suit forecasting.
- `sample_count` does not return separate paths: it **averages** them
  (`np.mean(preds, axis=1)` in `auto_regressive_inference`). Averaging more
  samples improves the paper's IC, but it hides the spread.
- There is no seed parameter. Sampling uses torch's global generator.

## Training data and point-in-time

- The pre-training data is over 12 billion candles from more than 40
  exchanges, at frequencies from 1 minute to weekly.
- NSE and BSE are in it: the paper lists India (XNSE) among its
  in-distribution exchanges.
- The data ends in **June 2024**, and the paper's test period starts in July
  2024.

So a forecast dated on or before 30 June 2024 comes from a model that may have
seen what happened next. Ephemeris marks such forecasts as not point-in-time.
A backtest over those dates is not a fair test of Kronos.

## How Ephemeris calls it

Kronos is Python and PyTorch, and Ephemeris stays JavaScript, so Kronos runs
as a small sidecar the app calls over HTTP.

- **The sidecar** (`kronos/server.py`):
  - built on Python's standard library `http.server`;
  - listens on `127.0.0.1:4901` only;
  - loads one model at start (`EPHEMERIS_KRONOS_MODEL`: `small` by default,
    `base`, or `mini`), each pinned to a Hugging Face revision, and runs on
    the CPU;
  - `GET /health` returns the model, its tokenizer and its context;
  - `POST /forecast` takes past candles, the future dates, a sample count and a
    seed, and returns one path per sample;
  - one lock means one forecast at a time.
- **Ranges.** To get separate paths it sends the same series N times through
  `predict_batch` with `sample_count=1`: one batched pass, N independent paths.
  It seeds torch first, so the same request gives the same paths.
- **Start it** with `ephemeris kronos`. Nothing starts it on its own.
- **The analyst** (`src/agents/kronos.js`) is the fifth analyst, `kronos`. It
  runs beside the other four, only when `EPHEMERIS_KRONOS=on`.
  - It takes the last 120 daily candles from `barsAsOf`, not the 400 of the
    official daily example (see [Measured](#measured)). It needs at least 20;
    a forecast read from fewer than 60 (a recent listing) is flagged as short
    history in the report and the GUI, since Kronos's own daily tests read 40. That's the same
    point-in-time, split-adjusted data the Market Analyst reads; Kronos gets
    no data pipeline of its own.
  - It names the next 5 NSE trading days (`EPHEMERIS_KRONOS_HORIZON`, the
    same window calls are scored over) and asks for 20 paths
    (`EPHEMERIS_KRONOS_SAMPLES`) at T 0.6 and top_p 0.9.
  - From the paths, JavaScript works out the summary:
    - the direction (Up when at least 60% of paths end above the last close,
      Down at 40% or fewer, otherwise no clear direction);
    - the median move;
    - the 10th to 90th percentile range at the horizon;
    - a band for each day.
  - The report is plain markdown built from those numbers. No model writes
    it, so it costs no credits and can't make figures up.
- **Not in the debate.** Until 26 December 2026 the Bull and Bear researchers
  and the three risk analysts read the report. No agent reads it now, because
  its record is no better than guessing no change (see [Measured](#measured)).
  It can go back in once it clearly beats that guess over about 100 new
  forecasts.
- **When the sidecar is off or down.** The analyst checks `/health` first. If
  that fails it warns and writes nothing, and the run goes on.
- **What a run saves.** The forecast (median candles, the band, each
  sampled path's closes, the input candles shown in the chart, the model,
  horizon and seed) is saved in the
  run's `state.json`, so the GUI and the read-only page draw it. The text
  report is `1_analysts/kronos.md`.

## Measured

On a Mac CPU, with 400 candles (the lookback then), 5 days and 20 paths (November 2026):

Kronos-small took about 5 s a forecast and Kronos-base about 8 s. The same seed
gave the same forecast.

The two sizes disagree. Kronos-large was never released, so Kronos-base (102.3M
parameters, 4 times small) is the largest model there is. On some stocks each
was nearly unanimous in the opposite direction from the other, so either model's
10th to 90th percentile band understates how uncertain the forecast is. Some
moves are also implausible. A rise of 20% or 30% in a week is not a forecast to
act on. The paper ranks base slightly ahead of small (average IC 0.0435 against
0.0431).

To compare them, set `EPHEMERIS_KRONOS_MODEL=base,small`. One sidecar loads
both, each run asks both, the first is the forecast drawn, and the report sets
them side by side. When they disagree on the direction, the report says
to give the forecast no weight. Each model's forecast is scored on its own in
the Kronos record, so the record shows which earns its place.

### The lookback

Until December 2026 Ephemeris sent 400 candles. Kronos pulls a daily forecast
toward the average price of the candles it reads
([issue 422](https://github.com/shiyu-coder/Kronos/issues/422)), so after a
long rise it forecast a large, false fall, and after a long fall a false rise. On 26 December 2026 the desk's own
past forecasts were made again with 120 candles and compared with what prices
did over the next 5 sessions:

| Model | Forecasts | Mean error, 400 candles | Mean error, 120 candles | Mean error, guessing no change |
|---|---:|---:|---:|---:|
| Kronos-small | 85 | 9.4% | 5.9% | 5.7% |
| Kronos-base | 76 | 17.5% | 5.8% | 5.5% |

With 400 candles, 15 and 24 of those forecasts were moves over 10%; with 120,
none were. The direction was right about half the time either way. So the
shorter window stops the false swings, but on this sample Kronos still does no
better than guessing no change.

The upstream code also leaves the model in training mode
([issue 415](https://github.com/shiyu-coder/Kronos/issues/415)) and drops
positions in one attention layer
([issue 423](https://github.com/shiyu-coder/Kronos/issues/423)). Correcting
both did not improve the forecasts here, so the sidecar runs the upstream code
as it is. Each new line of the record holds its `lookback`, to tell the two
settings apart.

## The Kronos record

Every saved forecast is scored once its horizon has traded, during the
settle pass: at the start of each run, from `ephemeris settle`, and from the
Calls view's settle button. Each forecast is scored once, and the result is
appended as one JSON line to `memory/kronos_log.jsonl`, beside the memory log.
The memory log keeps TradingAgents' own format, so Kronos scores don't go
there.

- **Actual move:** the close after the horizon against the forecast's last
  candle, both on today's price adjustment, so a split in between can't fake
  a hit.
- **Direction right:** Up means the actual move is above zero, and Down means
  below. A forecast with no clear direction isn't scored on direction.
- **Inside the range:** whether the actual move landed between the 10th and
  90th percentile moves.
- **Median error:** the actual move minus the median move.

The Calls view shows the record: how many forecasts are scored, how many
called the direction, how many landed inside the range, and how far off the
median was on average. Short-history and not-point-in-time forecasts are
flagged there too.
