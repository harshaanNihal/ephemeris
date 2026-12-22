import test from "node:test";
import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readFile, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { renderPortfolioDecision, renderTraderProposal } from "../src/agents/schemas.js";
import { callOf, loadCalls, loadOutcomes, settleOutcomes, trackOf, writeCall } from "../src/calls.js";
import { scoreWords } from "../src/agents/rating.js";
import { loadConfig } from "../src/config.js";

const decision = { rating: "Overweight", executive_summary: "Build in stages.", investment_thesis: "Deal wins.", price_target: "₹2,625", time_horizon: "6-12 months" };

// A run as the graph leaves it: the typed output and the sections rendered from it.
const typed = (trader, pm = decision) => ({
  company_of_interest: "TCS.NS", trade_date: "2026-11-04", final_rating: pm.rating,
  trader_proposal: trader, portfolio_decision: pm,
  trader_investment_plan: renderTraderProposal(trader), final_trade_decision: renderPortfolioDecision(pm, { days: 5, index: "Nifty 50" }),
});
// The same run when the agents fell back to free text, or as an old state.json has it.
const textOnly = (trader, pm) => ({ ...typed(trader, pm), trader_proposal: null, portfolio_decision: null });
const plan = (state) => callOf(state, {}, "2026-11-04T11:00:00.000Z").plan;

test("a call's view comes from the typed output or its View line, and is null before views", () => {
  const trader = { action: "Sell", reasoning: "r" };
  const pm = { ...decision, rating: "Sell", view: "In line" };
  assert.equal(callOf(typed(trader, pm), {}, "2026-11-04T11:00:00.000Z").view, "In line");
  assert.equal(callOf(textOnly(trader, pm), {}, "2026-11-04T11:00:00.000Z").view, "In line");
  assert.equal(callOf(textOnly(trader, decision), {}, "2026-11-04T11:00:00.000Z").view, null);
});

test("a call's plan comes from the typed output, and the rendered text reads the same", () => {
  const cases = [
    [{ action: "Buy", reasoning: "r", entry_price: 2436, stop_loss: "2,360" }, decision,
      { action: "Buy", entry: 2436, stop: 2360, shortStop: null, target: 2625, timeFrame: "6-12 months" }],
    [{ action: "Sell", reasoning: "r", entry_price: "5%" }, { ...decision, price_target: null, time_horizon: null },
      { action: "Sell", entry: null, stop: null, shortStop: null, target: null, timeFrame: null }],
    [{ action: "Sell", reasoning: "r", entry_price: 1163, stop_loss: 1232, short_stop: 1232 }, decision,
      { action: "Sell", entry: 1163, stop: null, shortStop: 1232, target: 2625, timeFrame: "6-12 months" }],
    [{ action: "Sell", reasoning: "r", entry_price: 1163, stop_loss: 1060, short_stop: 1100 }, decision,
      { action: "Sell", entry: 1163, stop: 1060, shortStop: null, target: 2625, timeFrame: "6-12 months" }],
  ];
  for (const [trader, pm, want] of cases) {
    assert.deepEqual(plan(typed(trader, pm)), want);
    assert.deepEqual(plan(textOnly(trader, pm)), want);
  }
  assert.equal(plan(typed({ action: "Sell", reasoning: "r", stop_loss: 1232 })).stop, 1232);
});

test("a call carries the rating, the benchmark and the run's settings", () => {
  const call = callOf({ ...typed({ action: "Buy", reasoning: "r" }), company_of_interest: "EXAMPLE.BO" },
    { llm_provider: "openrouter", quick_think_llm: "q", deep_think_llm: "d", model_tiers: "paper", analysts: ["market"], max_debate_rounds: 1, max_risk_discuss_rounds: 2 }, "2026-11-04T11:00:00.000Z");
  assert.deepEqual([call.rating, call.benchmark, call.models, call.analysts, call.rounds],
    ["Overweight", "^BSESN", { provider: "openrouter", quick: "q", deep: "d", tiers: "paper" }, ["market"], { debate: 1, risk: 2 }]);
});

test("a run saved before call.json gets one from its state on the first read, and keeps it", async () => {
  const results = await mkdtemp(join(tmpdir(), "ephemeris-calls-"));
  const run = join(results, "KETTLEWK.NS", "2026-11-03_160455");
  await cp(new URL("./fixtures/invented/KETTLEWK.NS-2026-11-03", import.meta.url), run, { recursive: true });
  const [call] = await loadCalls(results);
  assert.equal(call.runId, "KETTLEWK.NS/2026-11-03_160455");
  assert.deepEqual([call.rating, call.plan.action, call.plan.entry, call.plan.stop], ["Underweight", "Sell", 428.6, 405]);
  const file = join(run, "call.json");
  const written = await readFile(file, "utf8");
  const { mtimeMs } = await stat(file);
  assert.deepEqual(await loadCalls(results), [call]);
  assert.equal(await readFile(file, "utf8"), written);
  assert.equal((await stat(file)).mtimeMs, mtimeMs);
});

// Sessions from 2 October 2026: the stock climbs 1% a session, the index 0.5%.
const sessions = ["2026-10-01", "2026-10-02", "2026-10-05", "2026-10-06", "2026-10-07", "2026-10-08", "2026-10-09", "2026-10-12"];
const series = (step) => sessions.map((date, i) => ({ date, open: 100 * (1 + step) ** i, close: 100 * (1 + step) ** i }));

test("a window that ends on a session with no volume is untraded, and one whose volume is not reported is not", async () => {
  const { fetchReturns } = await import("../src/memory.js");
  const index = series(0.005);
  const over = (stock) => ({ closes: async (symbol, from, to) => (symbol === "^NSEI" ? index : stock).filter((b) => b.date >= from && b.date <= to) });
  // From the 1 October close, the window enters on 2 October and exits five sessions later, on 9 October.
  const stale = series(0.01).map((b) => ({ ...b, volume: b.date === "2026-10-09" ? 0 : 1000 }));
  assert.equal((await fetchReturns(over(stale), "TCS.NS", "2026-10-01", 5, "^NSEI")).untraded, true);
  assert.equal((await fetchReturns(over(series(0.01)), "TCS.NS", "2026-10-01", 5, "^NSEI")).untraded, undefined);
});

test("two runs for one stock and date are each scored, once per horizon that has traded", async () => {
  const home = await mkdtemp(join(tmpdir(), "ephemeris-outcomes-"));
  const config = loadConfig({ EPHEMERIS_HOME: home });
  for (const [stamp, rating] of [["2026-10-01_101500", "Buy"], ["2026-10-01_143000", "Sell"]]) {
    const dir = join(config.resultsDir, "TCS.NS", stamp);
    await mkdir(dir, { recursive: true });
    await writeCall(dir, callOf({ ...typed({ action: rating, reasoning: "r" }, { ...decision, rating }), trade_date: "2026-10-01" }, {}, `2026-10-01T${stamp.slice(11, 13)}:00:00Z`));
  }
  const bars = { "TCS.NS": series(0.01), "^NSEI": series(0.005) };
  const data = { closes: async (symbol, from, to) => bars[symbol].filter((b) => b.date >= from && b.date <= to) };

  const first = await settleOutcomes({ config, data });
  assert.deepEqual(first.added.map((o) => [o.runId, o.days, o.entered, o.resolved]), [
    ["TCS.NS/2026-10-01_101500", 5, "2026-10-02", "2026-10-09"],
    ["TCS.NS/2026-10-01_143000", 5, "2026-10-02", "2026-10-09"],
  ]);
  const [buy, sell] = first.added;
  assert.match(scoreWords({ rating: "Buy" }, buy.raw, buy.alpha, "Nifty 50"), /^Right: rose 5\.1%/);
  assert.match(scoreWords({ rating: "Sell" }, sell.raw, sell.alpha, "Nifty 50"), /^Wrong: rose 5\.1%/);
  // A view is the forecast: a Sell that says stay out of a stock it expects to beat the index was right.
  assert.match(scoreWords({ rating: "Sell", view: "Outperform" }, sell.raw, sell.alpha, "Nifty 50"), /^Right: rose 5\.1%/);
  assert.equal(scoreWords({ rating: "Sell", view: "In line" }, sell.raw, sell.alpha, "Nifty 50"), "rose 5.1%, 2.6% ahead of the Nifty 50");

  assert.deepEqual((await settleOutcomes({ config, data })).added, []);
  assert.equal((await loadOutcomes(config.outcomesPath)).length, 2);
});

test("a call's track so far reaches the figures its window settles on, and skips a session the index lacks", async () => {
  const home = await mkdtemp(join(tmpdir(), "ephemeris-track-"));
  const config = loadConfig({ EPHEMERIS_HOME: home });
  const dir = join(config.resultsDir, "TCS.NS", "2026-10-01_101500");
  await mkdir(dir, { recursive: true });
  await writeCall(dir, callOf({ ...typed({ action: "Buy", reasoning: "r" }), trade_date: "2026-10-01" }, {}, "2026-10-01T10:00:00Z"));
  const index = series(0.005).filter((b) => b.date !== "2026-10-06");
  const data = { closes: async (symbol, from, to) => (symbol === "^NSEI" ? index : series(0.01)).filter((b) => b.date >= from && b.date <= to) };
  const call = { symbol: "TCS.NS", asOf: "2026-10-01", benchmark: "^NSEI" };

  const track = await trackOf(data, call, 63, config.cacheDir);
  assert.deepEqual(track.map((p) => [p.sessions, p.date]), [[1, "2026-10-05"], [3, "2026-10-07"], [4, "2026-10-08"], [5, "2026-10-09"], [6, "2026-10-12"]]);
  const [settled] = (await settleOutcomes({ config, data })).added;
  const fifth = track.find((p) => p.sessions === 5);
  assert.deepEqual([fifth.date, fifth.raw, fifth.alpha], [settled.resolved, settled.raw, settled.alpha]);
  assert.equal((await trackOf(data, call, 2, config.cacheDir)).length, 1, "stops at the longest horizon");
  assert.deepEqual(await trackOf(data, { ...call, asOf: "2026-10-09" }, 63, config.cacheDir), [], "nothing has traded after the entry");
});

test("the chance of beating the index reads as a fraction however the model writes it", async () => {
  const { toProbability } = await import("../src/agents/schemas.js");
  assert.deepEqual([0.62, 62, "62%", "0.62", " 55 ", 0, 1, 150, -0.1, "n/a", null, undefined].map(toProbability),
    [0.62, 0.62, 0.62, 0.62, 0.55, 0, 1, null, null, null, null, null]);
  const pm = { ...decision, beat_probability: "64%" };
  assert.equal(callOf(typed({ action: "Buy", reasoning: "r" }, pm), {}, "2026-11-04T11:00:00.000Z").beatProbability, 0.64);
  assert.equal(callOf(textOnly({ action: "Buy", reasoning: "r" }, pm), {}, "2026-11-04T11:00:00.000Z").beatProbability, 0.64);
  assert.equal(callOf(textOnly({ action: "Buy", reasoning: "r" }, decision), { holding_period_days: 5 }, "2026-11-04T11:00:00.000Z").beatProbability, null);
});

test("a call is out of sample when made on its own date, or dated after its models' knowledge", () => {
  const settings = { quick_think_llm: "deepseek/deepseek-v4.1-flash", deep_think_llm: "deepseek/deepseek-v4-pro" };
  const at = (asOf, savedAt, s = settings) => {
    const call = callOf({ ...typed({ action: "Buy", reasoning: "r" }), trade_date: asOf }, s, savedAt);
    return [call.modelsKnowUntil, call.outOfSample];
  };
  // Saved at 21:30 IST on the day it is dated: a live call.
  assert.deepEqual(at("2026-11-04", "2026-11-04T16:00:00.000Z"), ["2026-09-10", true]);
  assert.deepEqual(at("2026-10-27", "2026-11-04T16:00:00.000Z"), ["2026-09-10", true]);
  assert.deepEqual(at("2026-09-10", "2026-11-04T16:00:00.000Z"), ["2026-09-10", false]);
  assert.deepEqual(at("2025-03-03", "2026-11-04T16:00:00.000Z", { quick_think_llm: "q", deep_think_llm: "d" }), [null, null]);
  assert.deepEqual(at("2025-03-03", "2026-11-04T16:00:00.000Z", { quick_think_llm: "q", deep_think_llm: "d", models_know_until: "2025-01-31" }), ["2025-01-31", true]);
});

test("a call's target or stop is scored by which traded first, in the units the levels were set in", async () => {
  const { levelsOf, settleLevels } = await import("../src/calls.js");
  const bar = (date, high, low) => ({ date, open: low, high, low, close: low });
  const buy = { rating: "Buy", plan: { entry: 100, target: 110, stop: 95, shortStop: null } };
  const two = [bar("2026-11-02", 104, 98), bar("2026-11-03", 111, 101)];
  assert.deepEqual(levelsOf(buy, { bars: two, splits: [] }, 63), { first: "target", date: "2026-11-03", sessions: 2, target: 110, stop: 95 });
  assert.equal(levelsOf(buy, { bars: two.slice(0, 1), splits: [] }, 63), undefined, "still open");
  assert.equal(levelsOf(buy, { bars: two.slice(0, 1), splits: [] }, 1).first, "neither");
  // A 2-for-1 split: 56 and 66 after it are 112 and 132 in the call's units, not a stop.
  const split = { bars: [bar("2026-11-02", 104, 98), bar("2026-11-03", 66, 56)], splits: [{ date: "2026-11-03", ratio: 2 }] };
  assert.equal(levelsOf({ ...buy, plan: { ...buy.plan, target: 130 } }, split, 63).first, "target");
  // A Sell's stop_loss guards the shares a trim leaves; only a short stop above entry stops the call.
  const sell = { rating: "Sell", plan: { entry: 100, target: 92, stop: 90, shortStop: null } };
  assert.deepEqual(levelsOf(sell, { bars: [bar("2026-11-02", 101, 89)], splits: [] }, 63), { first: "target", date: "2026-11-02", sessions: 1, target: 92, stop: null });
  assert.equal(levelsOf({ ...sell, plan: { ...sell.plan, shortStop: 104 } }, { bars: [bar("2026-11-02", 105, 91)], splits: [] }, 63).first, "both");
  assert.equal(levelsOf({ rating: "Hold", plan: buy.plan }, { bars: two, splits: [] }, 63), null);
  // A Sell on a stock not held names no entry; its target is read from the close before the call.
  const unheld = { rating: "Sell", plan: { entry: null, target: 92, stop: null, shortStop: null } };
  assert.equal(levelsOf(unheld, { bars: [bar("2026-11-02", 101, 91)], splits: [] }, 63), null);
  assert.equal(levelsOf(unheld, { bars: [bar("2026-11-02", 101, 91)], splits: [] }, 63, 100).first, "target");

  const home = await mkdtemp(join(tmpdir(), "ephemeris-levels-"));
  const config = loadConfig({ EPHEMERIS_HOME: home });
  const dir = join(config.resultsDir, "TCS.NS", "2026-10-30_163000");
  await mkdir(dir, { recursive: true });
  await writeCall(dir, { symbol: "TCS.NS", asOf: "2026-10-30", ...buy });
  const data = { closes: async (t, from, to) => two.filter((b) => b.date >= from && b.date <= to) };
  assert.equal((await settleLevels({ config, data })).added[0].first, "target");
  assert.equal((await settleLevels({ config, data })).added.length, 0, "settled once");
  assert.equal((await loadOutcomes(config.levelsPath)).length, 1);
});

test("each outcome records the stock's lead on its index before the call, from closes the call could see", async () => {
  const home = await mkdtemp(join(tmpdir(), "ephemeris-prior-"));
  const config = loadConfig({ EPHEMERIS_HOME: home });
  const dir = join(config.resultsDir, "TCS.NS", "2026-10-15_163000");
  await mkdir(dir, { recursive: true });
  await writeCall(dir, { symbol: "TCS.NS", asOf: "2026-10-15", rating: "Buy", benchmark: "^NSEI", plan: {} });
  const days = [];
  for (let d = "2026-09-01"; d <= "2026-10-31"; d = new Date(Date.parse(d) + 864e5).toISOString().slice(0, 10)) days.push(d);
  // The stock gains a rupee a day from 100 on 1 September; the index stays put.
  const bars = { "TCS.NS": days.map((date, i) => ({ date, close: 100 + i })), "^NSEI": days.map((date) => ({ date, close: 25000 })) };
  const data = { closes: async (t, from, to) => bars[t].filter((b) => b.date >= from && b.date <= to) };
  const { added } = await settleOutcomes({ config: { ...config, outcomeHorizons: [5] }, data });
  // Five sessions before 15 October, the call's own day left out: 14 October against 9 October.
  assert.ok(Math.abs(added[0].prior - (143 - 138) / 138) < 1e-12, `prior ${added[0].prior}`);
});

test("a settle pass that only checks a call's levels still commits them to the data folder's history", async () => {
  const { execFileSync } = await import("node:child_process");
  const { settle } = await import("../src/settle.js");
  const home = await mkdtemp(join(tmpdir(), "ephemeris-levels-commit-"));
  const env = { ...process.env, GIT_CONFIG_COUNT: "3", GIT_CONFIG_KEY_0: "user.name", GIT_CONFIG_VALUE_0: "t", GIT_CONFIG_KEY_1: "user.email", GIT_CONFIG_VALUE_1: "t@example.com", GIT_CONFIG_KEY_2: "commit.gpgsign", GIT_CONFIG_VALUE_2: "false" };
  const git = (...args) => execFileSync("git", ["-C", home, ...args], { env }).toString();
  const saved = { ...process.env };
  Object.assign(process.env, env);
  try {
    const config = loadConfig({ EPHEMERIS_HOME: home });
    const dir = join(config.resultsDir, "TCS.NS", "2026-11-06_134108");
    await mkdir(dir, { recursive: true });
    await writeCall(dir, { symbol: "TCS.NS", asOf: "2026-11-06", rating: "Hold", plan: {} });
    git("init", "-q");
    git("add", "-A");
    git("commit", "-q", "-m", "run: TCS.NS 2026-11-06");
    const data = { closes: async () => [] };
    const done = await settle({ config, data, quick: null });
    assert.deepEqual(done.levels, ["TCS.NS/2026-11-06_134108"]);
    assert.equal(git("status", "--porcelain"), "", "nothing is left uncommitted");
    assert.match(git("log", "-1", "--format=%s"), /^settle: TCS\.NS\/2026-11-06_134108 levels/);
  } finally {
    for (const key of Object.keys(env)) if (!(key in saved)) delete process.env[key];
  }
});
