import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { quantile, summarize, tradingDaysAfter } from "../src/agents/kronos.js";
import { loadKronosLog, scoreForecast, settleKronos } from "../src/kronosRecord.js";
import { loadConfig } from "../src/config.js";
import { runAnalysis } from "../src/graph.js";
import { addDays } from "../src/india.js";
import { parseAnalysts } from "../src/run.js";
import { fakeData, fakeModel } from "./fakes.js";

const instrument = { symbol: "RELIANCE.NS", base: "RELIANCE", exchange: "NSE", name: "Reliance Industries Limited" };
const bars = (n, last = "2026-11-03") => Array.from({ length: n }, (_, i) => {
  const close = 1000 + i;
  return { date: addDays(last, i - n + 1), open: close - 2, high: close + 5, low: close - 5, close, volume: 1e6 };
});

// A sidecar that answers like kronos/server.py: path k of 20 ends 10(k - 10)
// rupees from the last close, so 9 of 20 end higher.
async function fakeSidecar() {
  const seen = [];
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c)).on("end", () => {
      res.setHeader("content-type", "application/json");
      if (req.url === "/health") return res.end(JSON.stringify({ ok: true, model: "NeoQuasar/Kronos-small", tokenizer: "NeoQuasar/Kronos-Tokenizer-base", context: 512, min_candles: 20 }));
      const request = JSON.parse(body);
      seen.push(request);
      const last = request.candles.at(-1).close;
      const paths = Array.from({ length: request.samples }, (_, k) =>
        request.future.map((_, i) => { const c = last + (10 * (k - 10) * (i + 1)) / request.future.length; return [c, c + 3, c - 3, c]; }));
      res.end(JSON.stringify({ model: "NeoQuasar/Kronos-small", tokenizer: "NeoQuasar/Kronos-Tokenizer-base", context: 512, lookback: request.candles.length, samples: request.samples, seed: request.seed, T: request.T, top_p: request.top_p, paths }));
    });
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  return { url: `http://127.0.0.1:${server.address().port}`, seen, close: () => server.close() };
}

async function run(url, tradeDate = "2026-11-03") {
  const home = await mkdtemp(join(tmpdir(), "ephemeris-kronos-"));
  const config = loadConfig({ EPHEMERIS_HOME: home, EPHEMERIS_KRONOS: "on", EPHEMERIS_KRONOS_URL: url });
  const model = fakeModel();
  const events = [];
  const data = { ...fakeData(), bars: async () => bars(450, tradeDate) };
  const state = await runAnalysis({ instrument, tradeDate, analysts: ["market", "kronos"], deps: { quick: model, deep: model, data, config, onEvent: (e) => events.push(e) } });
  const bull = model.calls.find((c) => c.includes("You are a Bull Analyst"));
  return { state, events, bull };
}

test("the summary takes the median path, the 10th to 90th percentile range and the share of paths that end up", () => {
  assert.equal(quantile([1, 2, 3, 4, 5], 0.5), 3);
  assert.equal(quantile([0, 10], 0.1), 1);
  const paths = [900, 980, 1010, 1040, 1100].map((c) => [[c, c + 1, c - 1, c]]);
  const s = summarize(paths, 1000, ["2026-11-04"]);
  assert.equal(s.steps[0].close, 1010);
  assert.equal(s.pathsUp, 3);
  assert.equal(s.direction, "Up");
  assert.ok(Math.abs(s.move - 0.01) < 1e-9);
  assert.ok(Math.abs(s.steps[0].p10 - 932) < 1e-9 && Math.abs(s.steps[0].p90 - 1076) < 1e-9);
  assert.equal(summarize(paths.slice(0, 3), 1000, ["2026-11-04"]).direction, "Down");
  assert.equal(summarize(paths.slice(1, 5), 1000, ["2026-11-04"]).direction, "Up");
  assert.equal(summarize([980, 990, 1010, 1020].map((c) => [[c, c, c, c]]), 1000, ["2026-11-04"]).direction, "No clear direction");
});

test("the horizon counts NSE trading days, skipping weekends and holidays", () => {
  // 7 and 8 November are a weekend and 10 November is Diwali Balipratipada.
  assert.deepEqual(tradingDaysAfter("2026-11-06", 2), ["2026-11-09", "2026-11-11"]);
});

test("Kronos is offered only when it is turned on", () => {
  assert.deepEqual(parseAnalysts("", { kronos: false }), ["market", "sentiment", "news", "fundamentals"]);
  assert.deepEqual(parseAnalysts("", { kronos: true }), ["market", "sentiment", "news", "fundamentals", "kronos"]);
  assert.throws(() => parseAnalysts("kronos", { kronos: false }), /EPHEMERIS_KRONOS=on/);
});

test("the forecast reaches the debate as a labelled signal and the state for the chart", async () => {
  const sidecar = await fakeSidecar();
  try {
    const { state, bull } = await run(sidecar.url);
    const [request] = sidecar.seen;
    assert.equal(request.candles.length, 400);
    assert.deepEqual(request.future, ["2026-11-04", "2026-11-05", "2026-11-06", "2026-11-09", "2026-11-11"]);
    assert.equal(request.samples, 20);
    const f = state.kronos_forecast;
    assert.equal(f.asOf, "2026-11-03");
    assert.equal(f.history.length, 60);
    assert.equal(f.steps.length, 5);
    assert.equal(f.paths.length, 20);
    assert.equal(f.paths[0].length, 5);
    assert.equal(f.direction, "No clear direction");
    assert.equal(f.pointInTime, true);
    assert.match(state.kronos_report, /^\*\*Kronos forecast\*\*: NeoQuasar\/Kronos-small, 20 sampled paths over the next 5 NSE trading days \(to 2026-11-11\)/);
    assert.match(bull, /Kronos candlestick forecast \(a statistical forecast from price history alone, one signal among several\): \*\*Kronos forecast\*\*/);
  } finally {
    sidecar.close();
  }
});

test("a forecast dated inside Kronos's training data is marked as not point-in-time", async () => {
  const sidecar = await fakeSidecar();
  try {
    const { state } = await run(sidecar.url, "2024-06-28");
    assert.equal(state.kronos_forecast.pointInTime, false);
    assert.match(state.kronos_report, /\*\*Not point-in-time\*\*/);
  } finally {
    sidecar.close();
  }
});

test("a forecast from a short history says so, and too short a history is skipped", async () => {
  const sidecar = await fakeSidecar();
  try {
    const run = async (n) => {
      const home = await mkdtemp(join(tmpdir(), "ephemeris-kronos-"));
      const config = loadConfig({ EPHEMERIS_HOME: home, EPHEMERIS_KRONOS: "on", EPHEMERIS_KRONOS_URL: sidecar.url });
      const model = fakeModel();
      const data = { ...fakeData(), bars: async () => bars(n) };
      return runAnalysis({ instrument, tradeDate: "2026-11-03", analysts: ["kronos"], deps: { quick: model, deep: model, data, config, onEvent: () => {} } });
    };
    const short = await run(22);
    assert.equal(short.kronos_forecast.shortHistory, true);
    assert.match(short.kronos_report, /\*\*Short history\*\*: only 22 daily candles/);
    assert.equal((await run(450)).kronos_forecast.shortHistory, false);
    const tiny = await run(12);
    assert.equal(tiny.kronos_forecast, null);
    assert.match(tiny.kronos_note, /only 12 daily candles/);
  } finally {
    sidecar.close();
  }
});

test("with the sidecar down the run goes on and the debate reads as it would without Kronos", async () => {
  const { state, events, bull } = await run("http://127.0.0.1:9");
  assert.equal(state.kronos_forecast, null);
  assert.match(state.kronos_note, /^skipped \(the sidecar is not reachable/);
  assert.ok(events.some((e) => e.type === "warn" && e.agent === "kronos"));
  assert.doesNotMatch(bull, /Kronos/);
  assert.match(bull, /Company fundamentals report: [^\n]*\nConversation history of the debate:/);
  assert.ok(state.final_rating);
});

test("a forecast is scored once its horizon has traded: direction, range and median error", async () => {
  const f = { asOf: "2026-11-03", horizon: 2, direction: "Up", move: 0.05, low: -0.02, high: 0.08, model: "NeoQuasar/Kronos-small", pointInTime: true };
  const closes = [{ date: "2026-11-03", close: 100 }, { date: "2026-11-04", close: 101 }, { date: "2026-11-05", close: 103 }];
  const score = scoreForecast(f, closes);
  assert.equal(score.resolved, "2026-11-05");
  assert.ok(Math.abs(score.actualMove - 0.03) < 1e-9 && Math.abs(score.medianError + 0.02) < 1e-9);
  assert.equal(score.directionRight, true);
  assert.equal(score.inRange, true);
  assert.equal(scoreForecast(f, closes.slice(0, 2)), null);
  assert.equal(scoreForecast({ ...f, direction: "No clear direction" }, closes).directionRight, null);

  const home = await mkdtemp(join(tmpdir(), "ephemeris-kronos-"));
  const config = loadConfig({ EPHEMERIS_HOME: home });
  const write = async (stamp, forecast) => {
    const dir = join(config.resultsDir, "TCS.NS", stamp);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "state.json"), JSON.stringify({ kronos_forecast: forecast }));
  };
  await write("2026-11-03_100000", f);
  await write("2026-11-05_100000", { ...f, asOf: "2026-11-05" });
  const data = { closes: async (symbol, from) => closes.filter((b) => b.date >= from) };
  const added = await settleKronos({ config, data });
  assert.deepEqual(added.map((e) => e.runId), ["TCS.NS/2026-11-03_100000"]);
  assert.deepEqual(await settleKronos({ config, data }), []);
  const [entry] = await loadKronosLog(config.kronosLogPath);
  assert.equal(entry.inRange, true);
  assert.equal(entry.symbol, "TCS.NS");
});

test("a forecast reaching into a year without NSE's holiday list says its days may fall on a holiday", async () => {
  const { kronosNotes } = await import("../src/agents/kronosNotes.js");
  const forecast = { lookback: 400, history: [{ date: "2025-01-01" }], asOf: "2099-12-24", pointInTime: true, shortHistory: false, steps: [{ date: "2099-12-31" }, { date: "2100-01-01" }] };
  assert.deepEqual(kronosNotes({ ...forecast, calendarKnown: true }), []);
  assert.match(kronosNotes({ ...forecast, calendarKnown: false })[0].text, /holidays for 2100 are not in Ephemeris/);
});

test("with two models loaded, each forecasts the same candles, both are kept and scored, and disagreement is called no signal", async () => {
  const { kronosAnalyst, sideBySide } = await import("../src/agents/kronos.js");
  const { settleKronos } = await import("../src/kronosRecord.js");
  const { createServer } = await import("node:http");
  const { mkdtemp, mkdir, writeFile } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const asked = [];
  // A stand-in sidecar with base and small loaded: base says up, small says down.
  const sidecar = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c)).on("end", () => {
      const about = (name) => ({ name, model: `NeoQuasar/Kronos-${name}`, tokenizer: "NeoQuasar/Kronos-Tokenizer-base", revision: "r", context: 512 });
      if (req.url === "/health") return res.end(JSON.stringify({ ok: true, ...about("base"), min_candles: 20, models: [about("base"), about("small")] }));
      const { model, future, samples } = JSON.parse(body);
      asked.push(model);
      const step = model === "base" ? 1.02 : 0.98;
      res.end(JSON.stringify({ ...about(model), lookback: 30, samples, seed: 0, T: 0.6, top_p: 0.9,
        paths: Array.from({ length: samples }, () => future.map((_, i) => { const c = 100 * step ** (i + 1); return [c, c, c, c]; }) ) }));
    });
  });
  await new Promise((r) => sidecar.listen(0, "127.0.0.1", r));
  const days = Array.from({ length: 30 }, (_, i) => ({ date: `2026-10-${String(i + 1).padStart(2, "0")}`, open: 100, high: 100, low: 100, close: 100, volume: 1 }));
  const config = { kronosUrl: `http://127.0.0.1:${sidecar.address().port}`, kronosHorizon: 2, kronosSamples: 4 };
  const out = await kronosAnalyst({ config, data: { bars: async () => days } })({ run: {}, trade_date: "2026-10-30" });
  sidecar.close();
  assert.deepEqual(asked, ["base", "small"]);
  assert.deepEqual(out.kronos_forecasts.map((f) => [f.model, f.direction]), [["NeoQuasar/Kronos-base", "Up"], ["NeoQuasar/Kronos-small", "Down"]]);
  assert.equal(out.kronos_forecast.model, "NeoQuasar/Kronos-base", "the first model is the one drawn");
  assert.match(out.kronos_report, /do not agree on the direction[^]*give Kronos no weight/);
  assert.equal(sideBySide([out.kronos_forecasts[0]]), "");

  const home = await mkdtemp(join(tmpdir(), "ephemeris-kronos2-"));
  const dir = join(home, "results", "TCS.NS", "2026-10-30_163000");
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "state.json"), JSON.stringify({ kronos_forecast: out.kronos_forecast, kronos_forecasts: out.kronos_forecasts }));
  const closes = async () => [{ date: "2026-10-30", close: 100 }, { date: "2026-11-02", close: 101 }, { date: "2026-11-03", close: 103 }];
  const scored = await settleKronos({ config: { resultsDir: join(home, "results"), kronosLogPath: join(home, "kronos_log.jsonl"), cacheDir: home }, data: { closes } });
  assert.deepEqual(scored.map((e) => [e.model, e.directionRight]), [["NeoQuasar/Kronos-base", true], ["NeoQuasar/Kronos-small", false]]);
});

test("a continued run replays its Kronos forecast, even with the sidecar stopped", async () => {
  const { openJournal } = await import("../src/journal.js");
  const sidecar = await fakeSidecar();
  const home = await mkdtemp(join(tmpdir(), "ephemeris-kronos-journal-"));
  const config = loadConfig({ EPHEMERIS_HOME: home, EPHEMERIS_KRONOS: "on", EPHEMERIS_KRONOS_URL: sidecar.url });
  const data = { ...fakeData(), bars: async () => bars(450) };
  const path = join(home, "journal.jsonl");
  const go = async () => {
    const journal = await openJournal(path);
    const model = fakeModel();
    const state = await runAnalysis({ instrument, tradeDate: "2026-11-03", analysts: ["market", "kronos"], deps: { quick: model, deep: model, data, config, journal, onEvent: () => {} } });
    await journal.flush();
    return state;
  };
  let first;
  try {
    first = await go();
  } finally {
    sidecar.close();
  }
  const again = await go();
  assert.ok(first.kronos_report.length > 0);
  assert.equal(again.kronos_report, first.kronos_report);
  assert.equal(sidecar.seen.length, 1, "the forecast was asked once");
});
