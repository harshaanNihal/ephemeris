import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { grid, runBacktest } from "../src/backtest.js";
import { loadConfig } from "../src/config.js";
import { addDays, isWeekend, resolvesOn } from "../src/india.js";
import { pastContext } from "../src/memory.js";
import { fakeModel } from "./fakes.js";

const sessions = [];
for (let d = "2026-08-24"; d <= "2026-11-04"; d = addDays(d, 1)) if (!isWeekend(d)) sessions.push(d);
const series = (seed) => sessions.map((date, i) => ({ date, open: 100 + i, close: 100 + i + ((i * seed) % 7) - 3 }));
const data = { closes: async (symbol, from, to) => ({ "TCS.NS": series(3), "INFY.NS": series(5), "^NSEI": series(2) })[symbol].filter((b) => b.date >= from && b.date <= to) };
const instruments = [{ symbol: "TCS.NS" }, { symbol: "INFY.NS" }];
const dates = grid("2026-09-01", "2026-10-09", 1);

async function sweep(concurrency) {
  const home = await mkdtemp(join(tmpdir(), "ephemeris-sweep-"));
  const config = loadConfig({ EPHEMERIS_HOME: home, EPHEMERIS_SWEEP_CONCURRENCY: String(concurrency) });
  const seen = {};
  let live = 0;
  let peak = 0;
  // What each cell's Portfolio Manager would read, taken as the cell starts.
  const analyze = async (instrument, date, local) => {
    peak = Math.max(peak, ++live);
    seen[`${instrument.symbol} ${date}`] = await pastContext(local.memoryLogPath, instrument.symbol, { asOf: date });
    await sleep((Number(date.slice(8)) * 7 + instrument.symbol.length) % 11);
    live--;
    const rating = Number(date.slice(8)) % 2 ? "Buy" : "Sell";
    return { final_trade_decision: `**Rating**: ${rating}\n\n${instrument.symbol} as of ${date}`, final_rating: rating };
  };
  const result = await runBacktest({ instruments, dates, config, runId: "t", analyze, quick: fakeModel(), data });
  return { seen, peak, result };
}

test("a call resolves on the fifth session after the first one after its date, by the NSE calendar", () => {
  // 2 October and 10 November 2026 are NSE holidays.
  assert.equal(resolvesOn("2026-09-24", 5), "2026-10-05");
  assert.equal(resolvesOn("2026-10-01", 5), "2026-10-12");
  assert.equal(resolvesOn("2026-11-06", 5), "2026-11-17");
});

test("cells run side by side and each reads the lessons a sweep taken one date at a time gives it", async () => {
  const one = await sweep(1);
  const four = await sweep(4);
  assert.equal(one.peak, 1);
  assert.ok(four.peak > 1, `ran ${four.peak} at once`);
  assert.equal(Object.keys(four.seen).length, 2 * dates.length);
  assert.ok(Object.values(one.seen).filter(Boolean).length > 40, "most cells had lessons to read");
  assert.deepEqual(four.seen, one.seen);
  assert.deepEqual([four.result.failures, four.result.ran], [[], 2 * dates.length]);
});

test("a variant replays the stages it shares with the base and is compared with it cell by cell", async () => {
  const { analyzeCell, compareSweeps } = await import("../src/backtest.js");
  const { fakeData } = await import("./fakes.js");
  const home = await mkdtemp(join(tmpdir(), "ephemeris-variants-"));
  const config = loadConfig({ EPHEMERIS_HOME: home });
  const cellDates = ["2026-09-01", "2026-09-02", "2026-09-03"];
  const stock = [{ symbol: "TCS.NS", base: "TCS", exchange: "NSE", name: "Tata Consultancy Services Limited" }];
  // Counts the analysts' tool-loop calls, which the fake does not log.
  const counted = () => {
    const model = fakeModel();
    const bind = model.bindTools.bind(model);
    model.bound = 0;
    model.bindTools = (tools) => {
      const bound = bind(tools);
      return { invoke: (...args) => (model.bound++, bound.invoke(...args)) };
    };
    return model;
  };
  const sweepOf = async (runId, analysts) => {
    const model = counted();
    const deps = { quick: model, deep: model, data: { ...fakeData(), closes: data.closes }, onEvent: () => {} };
    const result = await runBacktest({ instruments: stock, dates: cellDates, config, runId, sample: "v", quick: model, data,
      analyze: (instrument, date, local, sample) => analyzeCell({ instrument, date, local, sample, analysts, deps }) });
    return { model, config: result.config };
  };
  const base = await sweepOf("v", ["market", "sentiment", "news", "fundamentals"]);
  const variant = await sweepOf("v-no-sentiment", ["market", "news", "fundamentals"]);
  assert.ok(base.model.bound > 0, "the base ran its analysts");
  assert.equal(variant.model.bound, 0, "the variant replayed every analyst tool call");
  assert.ok(variant.model.calls.some((c) => c.includes("Bull Analyst")), "the debate ran again on the changed reports");
  const text = await compareSweeps([{ variant: "base", sample: 1, config: base.config }, { variant: "no-sentiment", sample: 1, config: variant.config }], 5);
  assert.match(text, /\| no-sentiment \| 3 \(\d+ independent\) \| 0 \|/);
});

test("a resumed sweep settles the cells it already has before any new cell reads its lessons", async () => {
  const { storeDecision } = await import("../src/memory.js");
  const { sweepConfig } = await import("../src/config.js");
  const whole = await sweep(1);
  const home = await mkdtemp(join(tmpdir(), "ephemeris-resume-"));
  const config = loadConfig({ EPHEMERIS_HOME: home, EPHEMERIS_SWEEP_CONCURRENCY: "4" });
  // A sweep stopped after 15 September: its cells are in the log, unsettled.
  const before = dates.filter((d) => d <= "2026-09-15");
  for (const date of before) {
    for (const { symbol } of instruments) {
      const rating = Number(date.slice(8)) % 2 ? "Buy" : "Sell";
      await storeDecision(sweepConfig(config, "t").memoryLogPath, { ticker: symbol, tradeDate: date, decision: `**Rating**: ${rating}\n\n${symbol} as of ${date}`, rating });
    }
  }
  const seen = {};
  const analyze = async (instrument, date, local) => {
    seen[`${instrument.symbol} ${date}`] = await pastContext(local.memoryLogPath, instrument.symbol, { asOf: date });
    const rating = Number(date.slice(8)) % 2 ? "Buy" : "Sell";
    return { final_trade_decision: `**Rating**: ${rating}\n\n${instrument.symbol} as of ${date}`, final_rating: rating };
  };
  await runBacktest({ instruments, dates, config, runId: "t", analyze, quick: fakeModel(), data });
  for (const [cell, context] of Object.entries(seen)) assert.equal(context, whole.seen[cell], cell);
});
