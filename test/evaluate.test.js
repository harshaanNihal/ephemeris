import test from "node:test";
import assert from "node:assert/strict";
import { baselines, evaluate, metrics, simulate } from "../src/evaluate.js";
import { kdj } from "../src/indicators.js";

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);
const day = (i) => new Date(Date.UTC(2026, 0, 1) + i * 86_400_000).toISOString().slice(0, 10);
const bars = (prices) => prices.map((p, i) => ({ date: day(i), open: p, high: p * 1.01, low: p * 0.99, close: p, volume: 1000 }));

test("the paper's four metrics, by their appendix formulas", () => {
  const m = metrics([{ value: 110 }, { value: 99 }, { value: 120 }], 100, 0);
  close(m.cr, 0.2);
  close(m.mdd, 0.1);
  close(m.arr, 1.2 ** (252 / 3) - 1);
  const r = [0.1, -0.1, 120 / 99 - 1];
  const mean = (r[0] + r[1] + r[2]) / 3;
  const sd = Math.sqrt(r.reduce((a, x) => a + (x - mean) ** 2, 0) / 2);
  close(m.sharpe, (mean / sd) * Math.sqrt(252));
  close(metrics([{ value: 110 }, { value: 99 }, { value: 120 }], 100, 0.0504).sharpe, ((mean - 0.0002) / sd) * Math.sqrt(252));
});

test("a signal trades at the next session's open, Hold keeps the position, costs are charged per side", () => {
  const b = [
    { date: "2026-01-01", open: 100, close: 100 },
    { date: "2026-01-02", open: 110, close: 120 },
    { date: "2026-01-05", open: 120, close: 130 },
    { date: "2026-01-06", open: 125, close: 90 },
  ];
  const { curve, trades } = simulate(b, new Map([["2026-01-01", 1], ["2026-01-05", 0]]), { from: "2026-01-01", capital: 1100, costBps: 100 });
  assert.equal(trades, 2);
  const units = 1100 / (110 * 1.01);
  close(curve[0].value, units * 120);
  close(curve[1].value, units * 130);
  close(curve[2].value, units * 125 * 0.99);
  assert.deepEqual(curve.map((p) => p.date), ["2026-01-02", "2026-01-05", "2026-01-06"]);
});

test("a signal dated on a closed day takes effect after the next session", () => {
  const b = [{ date: "2026-01-02", open: 100, close: 100 }, { date: "2026-01-05", open: 100, close: 100 }, { date: "2026-01-06", open: 100, close: 200 }];
  const { curve } = simulate(b, new Map([["2026-01-02", 0], ["2026-01-03", 1]]), { from: "2026-01-02", capital: 1 });
  assert.deepEqual(curve.map((p) => p.value), [1, 2]);
});

test("baselines never read a later session", () => {
  const prices = Array.from({ length: 140 }, (_, i) => 100 + 10 * Math.sin(i / 6) + i / 5);
  const full = baselines(bars(prices), day(60));
  const cut = baselines(bars(prices.slice(0, 100)), day(60));
  for (const [name, signals] of Object.entries(cut)) {
    for (const [date, held] of signals) assert.equal(full[name].get(date), held, `${name} on ${date}`);
  }
  assert.ok([...full.MACD.values()].includes(1) && [...full.MACD.values()].includes(0), "MACD both enters and exits");
});

test("KDJ follows stockstats: K and D start from 50 and move a third of the way", () => {
  const { kdjk, kdjd, kdjj } = kdj([{ high: 10, low: 0, close: 10 }, { high: 10, low: 0, close: 0 }]);
  close(kdjk[0], 50 * (2 / 3) + 100 / 3);
  close(kdjd[0], 50 * (2 / 3) + kdjk[0] / 3);
  close(kdjk[1], kdjk[0] * (2 / 3));
  close(kdjj[1], 3 * kdjk[1] - 2 * kdjd[1]);
});

test("a sweep is scored for the agents and the five baselines", async () => {
  const prices = Array.from({ length: 120 }, (_, i) => 100 + i);
  const data = { closes: async () => bars(prices) };
  const report = await evaluate({ ticker: "X.NS", decisions: [{ date: day(100), rating: "Buy" }, { date: day(105), rating: "Hold" }, { date: day(110), rating: "REVIEW" }], to: day(119), data, capital: 1000 });
  assert.deepEqual(report.results.map((r) => r.name), ["Ephemeris agents", "Buy and hold", "MACD", "KDJ and RSI", "ZMR", "SMA"]);
  const agents = report.results[0];
  const hold = report.results[1];
  assert.equal(agents.trades, 1);
  close(agents.cr, hold.cr);
  close(agents.cr, 219 / 201 - 1);
  close(agents.mdd, 0);
});

test("a sweep's evaluation is saved beside its memory log", async () => {
  const { mkdtemp, readFile } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { storeDecision } = await import("../src/memory.js");
  const { evaluateSweep, formatEvaluation } = await import("../src/backtest.js");
  const { loadConfig } = await import("../src/config.js");
  const dir = await mkdtemp(join(tmpdir(), "ephemeris-eval-"));
  await storeDecision(join(dir, "trading_memory.md"), { ticker: "X.NS", tradeDate: day(100), decision: "**Rating**: Buy", rating: "Buy" });
  const prices = Array.from({ length: 120 }, (_, i) => 100 + i);
  const reports = await evaluateSweep({ dir, to: day(119), data: { closes: async () => bars(prices) }, config: loadConfig({ EPHEMERIS_HOME: dir }) });
  assert.equal(JSON.parse(await readFile(join(dir, "evaluation.json"), "utf8"))[0].ticker, "X.NS");
  assert.equal(reports[0].riskFree, 0.055);
  assert.match(formatEvaluation(reports[0]), /\| Ephemeris agents \| 8\.\d\d% \|/);
});
