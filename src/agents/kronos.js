// The Kronos forecast analyst (docs/kronos.md). The last daily candles go to
// the local Kronos sidecar, which samples future paths; the summary and the
// report are worked out here from those numbers, with no language model, so
// the analyst costs no credits and cannot make a figure up.

import { formatINR, holidaysKnown, nextTradingDay } from "../india.js";
import { kronosNotes, SHORT_HISTORY } from "./kronosNotes.js";

// Kronos pulls a daily forecast toward the mean of the candles it is given, so
// a long window turns any trend into a false reversal (docs/kronos.md, Measured).
const LOOKBACK = 120;
const SHOWN = 60; // past candles kept for the chart
const SAMPLING = { T: 0.6, top_p: 0.9, seed: 0 }; // the paper's price-forecasting settings (Table 6)
// "The pre-training data for Kronos extends up to June 2024" (arXiv:2508.02739, appendix D).
export const TRAINED_THROUGH = "2024-06-30";

const pct = (x) => `${x >= 0 ? "+" : ""}${(x * 100).toFixed(1)}%`;

export function quantile(sorted, q) {
  const i = (sorted.length - 1) * q;
  const lo = Math.floor(i), hi = Math.ceil(i);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
}

export function tradingDaysAfter(date, n) {
  const days = [];
  for (let d = date; days.length < n;) days.push((d = nextTradingDay(d)));
  return days;
}

// paths: one [open, high, low, close] row per future day, per sample. Each day
// gets the median candle and the 10th to 90th percentile band of closes.
export function summarize(paths, lastClose, dates) {
  const steps = dates.map((date, i) => {
    const sorted = (k) => paths.map((p) => p[i][k]).sort((a, b) => a - b);
    const [open, high, low, close] = [0, 1, 2, 3].map((k) => quantile(sorted(k), 0.5));
    const closes = sorted(3);
    return { date, open, high: Math.max(high, open, close), low: Math.min(low, open, close), close, p10: quantile(closes, 0.1), p90: quantile(closes, 0.9) };
  });
  const end = steps.at(-1);
  const up = paths.filter((p) => p.at(-1)[3] > lastClose).length;
  return {
    steps,
    direction: up >= 0.6 * paths.length ? "Up" : up <= 0.4 * paths.length ? "Down" : "No clear direction",
    pathsUp: up, samples: paths.length,
    move: end.close / lastClose - 1, low: end.p10 / lastClose - 1, high: end.p90 / lastClose - 1,
  };
}

// Two or more models on the same candles, and whether they agree; when they
// do not, the forecast carries no signal the debate should lean on.
export function sideBySide(forecasts) {
  if (forecasts.length < 2) return "";
  const sides = new Set(forecasts.map((f) => f.direction));
  const agree = sides.size === 1 && !sides.has("No clear direction");
  return [
    "**Kronos models side by side**, on the same candles:", "",
    "| Model | Direction | Median move | 10th to 90th percentile | Paths up |", "|---|---|---:|---:|---:|",
    ...forecasts.map((f) => `| ${f.model.replace("NeoQuasar/", "")} | ${f.direction} | ${pct(f.move)} | ${pct(f.low)} to ${pct(f.high)} | ${f.pathsUp} of ${f.samples} |`), "",
    agree ? `The models agree: ${forecasts[0].direction.toLowerCase()}.`
      : "The models do not agree on the direction, and each is more certain than that allows: give this forecast no weight.",
  ].join("\n");
}

export function renderKronos(f) {
  const end = f.steps.at(-1);
  return [
    `**Kronos forecast**: ${f.model}, ${f.samples} sampled paths over the next ${f.horizon} NSE trading days (to ${end.date}), from ${f.lookback} daily candles up to ${f.asOf}.`, "",
    `- **Direction**: ${f.direction}. ${f.pathsUp} of ${f.samples} paths close above the last close of ${formatINR(f.lastClose)}.`,
    `- **Expected move**: ${pct(f.move)}, a median close of ${formatINR(end.close)}.`,
    `- **Range, 10th to 90th percentile**: ${formatINR(end.p10)} to ${formatINR(end.p90)} (${pct(f.low)} to ${pct(f.high)}).`, "",
    "| Day | Date | Median close | 10th percentile | 90th percentile |", "|---:|---|---:|---:|---:|",
    ...f.steps.map((s, i) => `| ${i + 1} | ${s.date} | ${formatINR(s.close)} | ${formatINR(s.p10)} | ${formatINR(s.p90)} |`), "",
    "Kronos is a statistical model of past candles only: it reads no news, filings or results. It is shown and scored, and the agents who make the call do not read it.",
    ...kronosNotes(f).flatMap((n) => ["", `**${n.title}**: ${n.text}`]),
  ].join("\n");
}

async function sidecar(url, path, body) {
  const response = await fetch(new URL(path, url), body
    ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(300_000) }
    : { signal: AbortSignal.timeout(2_000) });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error ?? `the sidecar answered ${response.status}`);
  return payload;
}

// The sidecar's model and limits when it is up, null when it is not.
export const kronosHealth = (config) => sidecar(config.kronosUrl, "/health").then((h) => (h.ok === true ? h : null), () => null);

// With the sidecar off or down the run goes on without Kronos and every
// prompt reads as it would without it; the report header says why.
export const kronosAnalyst = (deps) => async (state) => {
  const { config, data, journal, stage, onEvent = () => {} } = deps;
  // The sidecar's answers go through the run's journal like any data, so a
  // continued run reads the same report even if the sidecar has changed or
  // stopped since. A sidecar that is down is asked again next time.
  const ask = (fn, args, call, keep) => (journal ? journal.remember(stage, "data", { fn, args }, call, keep ? { keep } : {}) : call());
  const skip = (why) => {
    onEvent({ type: "warn", agent: "kronos", text: `Kronos skipped: ${why}` });
    return { kronos_note: `skipped (${why})` };
  };
  const health = await ask("kronos_health", [], () => kronosHealth(config), (h) => h != null);
  if (!health) return skip(`the sidecar is not reachable at ${config.kronosUrl}; start it with ephemeris kronos`);
  let bars;
  try {
    bars = (await data.bars(state.run, state.trade_date)).slice(-Math.min(LOOKBACK, health.context));
  } catch (error) {
    return skip(`no price history: ${error.message}`);
  }
  if (bars.length < health.min_candles) return skip(`only ${bars.length} daily candles; Kronos needs at least ${health.min_candles}`);
  const last = bars.at(-1);
  const future = tradingDaysAfter(last.date, config.kronosHorizon);
  // Every model the sidecar loaded forecasts the same candles; the first is
  // the one drawn, and all are kept and scored, so they can be compared.
  const forecasts = [];
  const failures = [];
  for (const m of health.models ?? [health]) {
    onEvent({ type: "tool", agent: "kronos", name: "kronos_forecast", args: { model: m.name ?? m.model, candles: bars.length, horizon: future.length, samples: config.kronosSamples } });
    let answer;
    try {
      const request = {
        // The sidecar needs a number: a volume not reported goes as none.
        candles: bars.map(({ date, open, high, low, close, volume }) => ({ date, open, high, low, close, volume: volume ?? 0 })),
        future, samples: config.kronosSamples, ...SAMPLING, ...(m.name && { model: m.name }),
      };
      answer = await ask("kronos_forecast", [request], () => sidecar(config.kronosUrl, "/forecast", request));
    } catch (error) {
      failures.push(`${m.name ?? m.model}: ${error.message}`);
      continue;
    }
    forecasts.push(forecastOf(answer, bars, future));
  }
  if (!forecasts.length) return skip(`the forecast failed: ${failures.join("; ")}`);
  for (const f of failures) onEvent({ type: "warn", agent: "kronos", text: `Kronos ${f}` });
  const [forecast] = forecasts;
  return { kronos_report: [renderKronos(forecast), sideBySide(forecasts)].filter(Boolean).join("\n\n"), kronos_forecast: forecast, kronos_forecasts: forecasts };
};

function forecastOf(answer, bars, future) {
  const last = bars.at(-1);
  return {
    model: answer.model, tokenizer: answer.tokenizer, revision: answer.revision ?? null, context: answer.context, lookback: answer.lookback,
    horizon: future.length, seed: answer.seed, T: answer.T, top_p: answer.top_p,
    asOf: last.date, lastClose: last.close, pointInTime: last.date > TRAINED_THROUGH, shortHistory: bars.length < SHORT_HISTORY,
    calendarKnown: future.every(holidaysKnown),
    history: bars.slice(-SHOWN).map(({ date, open, high, low, close }) => ({ date, open, high, low, close })),
    // Each sampled path's daily closes, for drawing the paths themselves.
    paths: answer.paths.map((p) => p.map((row) => Math.round(row[3] * 100) / 100)),
    ...summarize(answer.paths, last.close, future),
  };
};
