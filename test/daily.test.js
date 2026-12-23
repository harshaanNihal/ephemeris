import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig } from "../src/config.js";
import { runWatchlist } from "../src/run.js";

async function desk() {
  const config = loadConfig({ EPHEMERIS_HOME: await mkdtemp(join(tmpdir(), "ephemeris-daily-")) });
  await mkdir(join(config.resultsDir, "TCS.NS", "2026-11-06_163000"), { recursive: true });
  const asked = [];
  const analyze = async ({ ticker, date }) => {
    asked.push(ticker);
    if (ticker === "BROKEN.NS") throw new Error("Yahoo has no quote");
    return { runId: `${ticker}/${date}_170000`, state: { final_rating: "Hold" }, usd: 2.5 };
  };
  return { config, asked, analyze };
}

test("the daily run skips a stock already run that day, carries on past a failure and adds up the cost", async () => {
  const { config, asked, analyze } = await desk();
  const result = await runWatchlist({ config, batches: [{ symbols: ["TCS.NS", "BROKEN.NS", "RELIANCE.NS", "not a symbol!"] }], date: "2026-11-06", analyze });
  assert.deepEqual(asked, ["BROKEN.NS", "RELIANCE.NS"]);
  assert.deepEqual(result.ran, [["RELIANCE.NS/2026-11-06_170000", "Hold"]]);
  assert.deepEqual(result.skipped, [["TCS.NS", "already run for this date"]]);
  assert.deepEqual(result.failed.map(([t]) => t), ["BROKEN.NS", "not a symbol!"]);
  assert.equal(result.usd, 2.5);
  const again = await runWatchlist({ config, batches: [{ symbols: ["TCS.NS"] }], date: "2026-11-06", analyze, again: true });
  assert.deepEqual(again.ran.map(([id]) => id), ["TCS.NS/2026-11-06_170000"], "--again runs it beside the first");
});

test("the daily run stops starting runs at its run or spending limit", async () => {
  const { config, asked, analyze } = await desk();
  const byRuns = await runWatchlist({ config, batches: [{ symbols: ["INFY.NS", "RELIANCE.NS"] }], date: "2026-11-06", analyze, maxRuns: 1 });
  assert.deepEqual(byRuns.skipped, [["RELIANCE.NS", "the 1-run limit is reached"]]);
  const priced = { ...config, llmProvider: "claude-code", quickModel: "claude-haiku-5-5", deepModel: "claude-sonnet-5-5" };
  const bySpend = await runWatchlist({ config: priced, batches: [{ symbols: ["WIPRO.NS", "HDFCBANK.NS", "SBIN.NS"] }], date: "2026-11-07", analyze, maxUsd: 5 });
  assert.deepEqual(bySpend.ran.map(([id]) => id.split("/")[0]), ["WIPRO.NS", "HDFCBANK.NS"]);
  assert.deepEqual(asked, ["INFY.NS", "WIPRO.NS", "HDFCBANK.NS"]);
});

test("a batch counts a refused stock as skipped, and stops at the plan's usage limit", async () => {
  const { NoDataError } = await import("../src/data/errors.js");
  const { PlanLimitError } = await import("../src/llm.js");
  const { RunStopped } = await import("../src/run.js");
  const { config } = await desk();
  const asked = [];
  const analyze = async ({ ticker, date }) => {
    asked.push(ticker);
    if (ticker === "EXAMPLE-SM.NS") throw new NoDataError("Yahoo has 1 daily candle for EXAMPLE-SM.NS");
    if (ticker === "TCS.NS") throw new RunStopped(new PlanLimitError("claude: You've hit your 5-hour limit · resets 9:50pm (Asia/Calcutta)"), "abc123");
    return { runId: `${ticker}/${date}_170000`, state: { final_rating: "Hold" }, usd: 0.5 };
  };
  const batches = [{ section: "Desk", symbols: ["EXAMPLE-SM.NS", "INFY.NS", "TCS.NS", "RELIANCE.NS"] }, { section: "Control", symbols: ["SBIN.NS"] }];
  const result = await runWatchlist({ config, batches, date: "2026-11-12", analyze });
  assert.deepEqual(asked, ["EXAMPLE-SM.NS", "INFY.NS", "TCS.NS"]);
  assert.deepEqual(result.failed.map(([t]) => t), ["TCS.NS"]);
  assert.deepEqual(result.skipped, [
    ["EXAMPLE-SM.NS", "Yahoo has 1 daily candle for EXAMPLE-SM.NS"],
    ["RELIANCE.NS", "not started: the plan's usage limit is reached"],
    ["SBIN.NS", "not started: the plan's usage limit is reached"],
  ], "the stop holds across sections");
  assert.match(result.stopped, /resets 9:50pm/);
});

test("a stock with under 20 daily candles is refused before any model is asked", async () => {
  const { analyzeOne } = await import("../src/run.js");
  const { NoDataError } = await import("../src/data/errors.js");
  const config = loadConfig({ EPHEMERIS_HOME: await mkdtemp(join(tmpdir(), "ephemeris-short-")) });
  const data = {
    listing: async (symbol) => ({ symbol, exchange: "NSE", name: "Example Industries Limited" }),
    profile: async () => null,
    bars: async () => [{ date: "2026-11-05", open: 30, high: 31, low: 30, close: 30.55, volume: 1000 }],
  };
  await assert.rejects(analyzeOne({ config, ticker: "EXAMPLE-SM.NS", date: "2026-11-06", analysts: ["market"], data }),
    (e) => e instanceof NoDataError && /Yahoo has 1 daily candle for EXAMPLE-SM\.NS up to 2026-11-06; a run needs at least 20 to read its price action$/.test(e.message));
  // Some stocks have no daily history at all, so there are no rows.
  const none = { ...data, bars: async () => { throw new NoDataError("no price rows for EXAMPLE-SM.NS on or before 2026-11-06"); } };
  await assert.rejects(analyzeOne({ config, ticker: "EXAMPLE-SM.NS", date: "2026-11-06", analysts: ["market"], data: none }), /Yahoo has 0 daily candles for EXAMPLE-SM\.NS.*no daily history for this NSE SME stock/);
  // Thirty sessions, eleven of them untraded or locked at one price: refused.
  const days = Array.from({ length: 30 }, (_, i) => new Date(Date.parse("2026-09-21") + i * 864e5).toISOString().slice(0, 10));
  const bar = (date, i) => (i >= 11 ? { date, open: 30, high: 31, low: 29, close: 30.5, volume: 5000 } : { date, open: 30, high: 30, low: 30, close: 30, volume: i % 2 ? 2 : 0 });
  const locked = { ...data, bars: async () => days.map(bar) };
  await assert.rejects(analyzeOne({ config, ticker: "EXAMPLE.BO", date: "2026-11-06", analysts: ["market"], data: locked }),
    (e) => e instanceof NoDataError && /EXAMPLE\.BO did not trade freely in 11 of its last 30 sessions/.test(e.message));
  // A suspended stock has years of history; its prices just stop.
  const { StaleDataError } = await import("../src/data/errors.js");
  const halted = { ...data, bars: async () => { throw new StaleDataError("latest row for EXAMPLE-SM.NS is 2026-10-09, 28 days before 2026-11-06 (stale)"); } };
  await assert.rejects(analyzeOne({ config, ticker: "EXAMPLE-SM.NS", date: "2026-11-06", analysts: ["market"], data: halted }), /latest row for EXAMPLE-SM\.NS is 2026-10-09, 28 days before 2026-11-06 \(stale\)/);
});

// A firm that runs end to end on fakes: five stocks, of which three are not
// listed and one stops at its Trader the first time.
async function firm() {
  const { analyzeOne } = await import("../src/run.js");
  const { fakeData, fakeModel } = await import("./fakes.js");
  const { NoDataError } = await import("../src/data/errors.js");
  const home = await mkdtemp(join(tmpdir(), "ephemeris-firm-"));
  const config = loadConfig({ EPHEMERIS_HOME: home });
  const sessions = Array.from({ length: 30 }, (_, i) => new Date(Date.parse("2026-09-21") + i * 864e5).toISOString().slice(0, 10));
  const data = {
    ...fakeData(),
    listing: async (symbol) => {
      if (!["AAA.NS", "BBB.NS"].includes(symbol)) throw new NoDataError(`${symbol} is not listed on NSE or BSE`);
      return { symbol, exchange: "NSE", name: symbol };
    },
    profile: async () => null,
    bars: async () => sessions.filter((d) => d <= "2026-11-03").map((date) => ({ date, open: 100, high: 101, low: 99, close: 100, volume: 1000 })),
  };
  const asked = [];
  // From the Trader on, every call for the stopped stock fails, as a plan limit does.
  const stop = { at: "BBB.NS", hit: false };
  const limit = (symbol) => (stop.hit && symbol === stop.at ? Promise.reject(new Error("You've hit your usage limit")) : null);
  const counted = (model, symbol) => ({
    ...model,
    invoke: (input) => (asked.push(symbol()), limit(symbol()) ?? model.invoke(input)),
    bindTools: (tools) => {
      const bound = model.bindTools(tools);
      return { invoke: (input) => (asked.push(symbol()), limit(symbol()) ?? bound.invoke(input)) };
    },
    withStructuredOutput: (schema, options) => {
      const structured = model.withStructuredOutput(schema, options);
      return { invoke: (input) => {
        asked.push(symbol());
        if (options.name === "TraderProposal" && symbol() === stop.at) stop.hit = true;
        return limit(symbol()) ?? structured.invoke(input);
      } };
    },
  });
  let current = null;
  const model = counted(fakeModel(), () => current);
  const analyze = (args) => {
    current = args.ticker;
    return analyzeOne({ ...args, data, llms: { quick: model, deep: model } });
  };
  return { config, data, analyze, asked, stop };
}

test("a batch saves each stock that finishes, and the next run continues a stopped one from where it stopped", async () => {
  const { readdir } = await import("node:fs/promises");
  const { config, analyze, asked, stop } = await firm();
  const symbols = ["AAA.NS", "BBB.NS", "CCC.NS", "DDD.NS", "EEE.NS"];
  const first = await runWatchlist({ config, batches: [{ symbols }], date: "2026-11-03", analyze });
  assert.deepEqual(first.ran.map(([id, rating]) => [id.split("/")[0], rating]), [["AAA.NS", "Overweight"]], "the one that finished is saved");
  assert.deepEqual(first.failed.map(([t]) => t), ["BBB.NS"]);
  assert.deepEqual(first.skipped.map(([t]) => t), ["CCC.NS", "DDD.NS", "EEE.NS"], "unlisted, so refused before any model call");
  assert.match(first.failed[0][1], /usage limit; continue this run with --sample [0-9a-f]{6}/);
  assert.deepEqual(await readdir(config.resultsDir), ["AAA.NS"], "a stopped run leaves no run behind");
  const [sample] = (await readdir(join(config.cacheDir, "journal", "BBB.NS", "2026-11-03"))).map((f) => f.replace(".jsonl", ""));
  const firstTry = asked.filter((s) => s === "BBB.NS").length;

  stop.hit = false;
  stop.at = null;
  asked.length = 0;
  const said = [];
  const second = await runWatchlist({ config, batches: [{ symbols }], date: "2026-11-03", analyze, say: (line) => said.push(line) });
  assert.deepEqual(second.skipped.map(([t, why]) => (t === "AAA.NS" ? why : t)), ["already run for this date", "CCC.NS", "DDD.NS", "EEE.NS"]);
  assert.deepEqual(second.ran.map(([id]) => id.split("/")[0]), ["BBB.NS"]);
  assert.ok(said.includes(`BBB.NS: continuing the run that stopped (sample ${sample}); what it finished replays at no cost`));
  const { loadCalls } = await import("../src/calls.js");
  assert.equal((await loadCalls(config.resultsDir)).find((c) => c.symbol === "BBB.NS").sample, sample);
  const secondTry = asked.filter((s) => s === "BBB.NS").length;
  // Only the Trader onwards is asked again (the Trader, three risk analysts and
  // the Portfolio Manager), and the headline scores, which the fake never
  // gives, so the journal keeps no answer to replay.
  assert.ok(secondTry === 6 && secondTry < firstTry, `asked ${secondTry} times on the second try, ${firstTry} on the first`);
});

test("a bare symbol that ran on BSE is skipped, and a run that cannot reach the paper book is still saved", async () => {
  const { writeFile } = await import("node:fs/promises");
  const { config, analyze } = await firm();
  await mkdir(join(config.resultsDir, "EXAMPLE.BO", "2026-11-03_163000"), { recursive: true });
  const bare = await runWatchlist({ config, batches: [{ symbols: ["EXAMPLE"] }], date: "2026-11-03", analyze });
  assert.deepEqual(bare.skipped, [["EXAMPLE", "already run for this date"]]);

  await writeFile(join(config.home, "paper"), "not a folder");
  const said = [];
  const run = await runWatchlist({ config, batches: [{ symbols: ["AAA.NS"] }], date: "2026-11-03", analyze, paper: true, say: (line) => said.push(line) });
  assert.deepEqual(run.ran.map(([id]) => id.split("/")[0]), ["AAA.NS"]);
  assert.match(run.warnings[0][1], /^the run is saved, but placing its paper order failed/);
  assert.ok(!said.some((l) => l.startsWith("Paper order:")), "no paper order is claimed");
});

test("on a weekly cycle a stock runs once its last window has closed, the longest unrun first, a share a day", async () => {
  const config = loadConfig({ EPHEMERIS_HOME: await mkdtemp(join(tmpdir(), "ephemeris-cycle-")) });
  // On 19 November: AAA's 11 November window closes after the close on 19 November, so it is due;
  // BBB's 12 November window is still open; CCC ran today; DDD and EEE ran on 6 and 4 November.
  for (const [symbol, stamp] of [["AAA.NS", "2026-11-11_170000"], ["BBB.NS", "2026-11-12_170000"], ["CCC.NS", "2026-11-19_090000"], ["DDD.NS", "2026-11-06_170000"], ["EEE.NS", "2026-11-04_170000"], ["GGG.NS", "2026-11-20_170000"]]) {
    await mkdir(join(config.resultsDir, symbol, stamp), { recursive: true });
  }
  const asked = [];
  const analyze = async ({ ticker, date }) => {
    asked.push(ticker);
    if (ticker === "FFF.NS") throw new (await import("../src/data/errors.js")).NoDataError("Yahoo has 1 daily candle for FFF.NS");
    return { runId: `${ticker}/${date}_170000`, state: { final_rating: "Hold" }, usd: 0.5 };
  };
  const symbols = ["AAA.NS", "BBB.NS", "CCC.NS", "DDD.NS", "EEE.NS", "FFF.NS", "GGG.NS"];
  // Seven stocks over five sessions is two a day; CCC already ran today, so one more runs.
  const result = await runWatchlist({ config, batches: [{ symbols }], date: "2026-11-19", cycle: 5, analyze });
  assert.deepEqual(asked, ["FFF.NS", "GGG.NS"], "never-run first (a run dated later is never run); a refused stock does not use the share");
  const why = Object.fromEntries(result.notDue);
  assert.match(why["BBB.NS"], /^its last call's 5-session window closes after the close on 2026-11-20/);
  assert.match(why["EEE.NS"], /^at most 2 of 7 run each session/);
  assert.match(why["DDD.NS"], /^at most 2 of 7/);
  assert.match(why["AAA.NS"], /^at most 2 of 7/);
  assert.deepEqual(result.skipped, [["FFF.NS", "Yahoo has 1 daily candle for FFF.NS"], ["CCC.NS", "already run for this date"]]);
  asked.length = 0;
  await runWatchlist({ config, batches: [{ symbols }], date: "2026-11-19", cycle: 1, analyze });
  assert.deepEqual(asked, ["AAA.NS", "BBB.NS", "DDD.NS", "EEE.NS", "FFF.NS", "GGG.NS"], "a cycle of one runs every stock not yet run today");
});

test("a daily run says which stocks stopped and which were blocked, with each reason", async () => {
  const { NoDataError } = await import("../src/data/errors.js");
  const { PlanLimitError } = await import("../src/llm.js");
  const { RunStopped } = await import("../src/run.js");
  const { config } = await desk();
  const limit = "claude: You've hit your 5-hour limit · resets 9:50pm (Asia/Calcutta)";
  const analyze = async ({ ticker }) => {
    if (ticker === "EXAMPLE-SM.NS") throw new NoDataError("too little history");
    if (ticker === "INFY.NS") throw new Error("Yahoo quote for INFY.NS request failed: fetch failed");
    if (ticker === "SBIN.NS") throw new RunStopped(new PlanLimitError(limit), "abc123", ticker);
    return assert.fail(`${ticker} should not be asked`);
  };
  const result = await runWatchlist({ config, batches: [{ symbols: ["EXAMPLE-SM.NS", "not a symbol!", "INFY.NS", "SBIN.NS", "WIPRO.NS"] }], date: "2026-11-12", analyze });
  assert.deepEqual(result.ends, { stopped: [["SBIN.NS", limit]], blocked: [["INFY.NS", "Yahoo quote for INFY.NS request failed: fetch failed"]] });
  assert.equal(result.stopped, limit);
});

test("a run whose setup fails is blocked, and one whose report cannot be written is stopped", async () => {
  const { writeFile } = await import("node:fs/promises");
  const { RunStopped } = await import("../src/run.js");
  const { analyzeOne } = await import("../src/run.js");
  const { config, analyze, data } = await firm();
  const blocked = await runWatchlist({ config: { ...config, llmProvider: "nope" }, batches: [{ symbols: ["AAA.NS"] }], date: "2026-11-03", analyze: (args) => analyzeOne({ ...args, data }) });
  assert.deepEqual([blocked.ends.stopped.length, blocked.ends.blocked.map(([t]) => t)], [0, ["AAA.NS"]]);

  await assert.rejects(analyze({ config, ticker: "BBB.NS", date: "2026-11-03", analysts: ["market"] }), (e) => e instanceof RunStopped && e.symbol === "BBB.NS");
  await writeFile(config.resultsDir, "not a folder");
  await assert.rejects(analyze({ config, ticker: "AAA.NS", date: "2026-11-03", analysts: ["market"] }), (e) => e instanceof RunStopped && e.symbol === "AAA.NS" && /continue this run with --sample/.test(e.message));
});

test("a daily run started without a network waits for it instead of losing every stock", async () => {
  const { UnavailableError } = await import("../src/data/errors.js");
  const { networkWait } = await import("../src/data/http.js");
  const { config } = await desk();
  const answers = [false, false, true, true, false, true];
  let up = false;
  let drop = true;
  const said = [];
  const online = networkWait({ probe: async () => (up = answers.length ? answers.shift() : true), everyMs: 1, say: (line) => said.push(line) });
  const analyze = async ({ ticker, date }) => {
    // The Mac goes back to sleep just as the second stock starts.
    if (ticker === "INFY.NS" && drop) up = drop = false;
    if (!up) throw new UnavailableError(`Yahoo quote for ${ticker} request failed: fetch failed`);
    return { runId: `${ticker}/${date}_170000`, state: { final_rating: "Hold" }, usd: 0 };
  };
  const result = await runWatchlist({ config, batches: [{ symbols: ["RELIANCE.NS", "INFY.NS", "SBIN.NS"] }], date: "2026-11-06", analyze, online });
  assert.deepEqual(result.ran.map(([id]) => id.split("/")[0]), ["RELIANCE.NS", "INFY.NS", "SBIN.NS"]);
  assert.deepEqual(result.ends.blocked, []);
  assert.equal(said.length, 2, "each wait is said once");
});

test("a network that never comes back is given up on once, and each stock is then blocked", async () => {
  const { UnavailableError } = await import("../src/data/errors.js");
  const { networkWait } = await import("../src/data/http.js");
  const { config } = await desk();
  let probes = 0;
  const online = networkWait({ probe: async () => (probes++, false), everyMs: 1, tries: 3 });
  const analyze = async () => { throw new UnavailableError("fetch failed"); };
  const result = await runWatchlist({ config, batches: [{ symbols: ["RELIANCE.NS", "INFY.NS"] }], date: "2026-11-06", analyze, online });
  assert.equal(result.ends.blocked.length, 2);
  assert.equal(probes, 3);
});

const PRICED = { llmProvider: "claude-code", quickModel: "claude-haiku-5-5", deepModel: "claude-sonnet-5-5" };

test("a spending limit is refused before any run when a model has no known price", async () => {
  const { config, asked, analyze } = await desk();
  const batches = [{ config: { ...config, ...PRICED }, symbols: ["INFY.NS"] }, { symbols: ["SBIN.NS"] }];
  await assert.rejects(runWatchlist({ config, batches, date: "2026-11-06", analyze, maxUsd: 5 }),
    /--max-usd cannot be kept: no price is known for deepseek\/deepseek-v4\.1-flash, deepseek\/deepseek-v4-pro.*--max-runs/);
  assert.deepEqual(asked, [], "not even the priced batch starts");
  assert.equal((await runWatchlist({ config, batches, date: "2026-11-06", analyze, maxRuns: 1 })).ran.length, 1, "without the limit they run");
});

test("under a spending limit, a run with no known cost stops the batch, and a stopped run's cost counts", async () => {
  const { RunStopped } = await import("../src/run.js");
  const { config } = await desk();
  const priced = { ...config, ...PRICED };
  const batches = [{ symbols: ["INFY.NS", "RELIANCE.NS", "SBIN.NS"] }];
  const spent = (usd) => async ({ ticker }) => {
    throw new RunStopped(new Error("fetch failed"), "abc123", ticker, usd);
  };
  const counted = await runWatchlist({ config: priced, batches, date: "2026-11-06", analyze: spent(3), maxUsd: 5 });
  assert.equal(counted.usd, 6);
  assert.deepEqual(counted.skipped, [["SBIN.NS", "the $5 limit is reached"]]);
  const said = [];
  const unknown = await runWatchlist({ config: priced, batches, date: "2026-11-06", analyze: spent(null), maxUsd: 5, say: (line) => said.push(line) });
  assert.deepEqual(unknown.failed.map(([t]) => t), ["INFY.NS"]);
  assert.deepEqual(unknown.skipped.map(([t]) => t), ["RELIANCE.NS", "SBIN.NS"]);
  assert.match(unknown.skipped[0][1], /cost is unknown/);
  assert.ok(said.some((line) => /cost is unknown.*no further runs/.test(line)));
  const unpriced = await runWatchlist({ config: priced, batches, date: "2026-11-06", analyze: async ({ ticker, date }) => ({ runId: `${ticker}/${date}_170000`, state: { final_rating: "Hold" }, usd: null }), maxUsd: 5 });
  assert.equal(unpriced.ran.length, 1);
});

test("a run that stops part way carries what it had spent", async () => {
  const { RunStopped } = await import("../src/run.js");
  const { config, analyze, stop } = await firm();
  const error = await analyze({ config, ticker: "BBB.NS", date: "2026-11-03", analysts: ["market"] }).catch((e) => e);
  assert.ok(stop.hit && error instanceof RunStopped);
  assert.equal(error.usd, null, "the fake models report no cost and have no price");
});

test("--again runs today's stocks outside the day's share, and the rest stay held by it", async () => {
  const { config, asked, analyze } = await desk();
  const batches = [{ symbols: ["TCS.NS", "INFY.NS", "SBIN.NS"] }];
  const plain = await runWatchlist({ config, batches, date: "2026-11-06", analyze, cycle: 5 });
  assert.deepEqual(asked, [], "TCS used the day's share of one");
  assert.equal(plain.skipped.length, 1);
  const again = await runWatchlist({ config, batches, date: "2026-11-06", analyze, cycle: 5, again: true });
  assert.deepEqual(asked, ["TCS.NS"]);
  assert.deepEqual(again.notDue.map(([t]) => t), ["INFY.NS", "SBIN.NS"]);
});

test("--provider drops the old provider's models and addresses, and keeps them for the same one", async () => {
  const { configFor } = await import("../src/run.js");
  const env = {
    EPHEMERIS_QUICK_MODEL: "deepseek/deepseek-v4.1-flash", EPHEMERIS_DEEP_MODEL: "deepseek/deepseek-v4-pro",
    EPHEMERIS_QUICK_PROVIDER: "deepseek", EPHEMERIS_DEEP_PROVIDER: "openai",
    EPHEMERIS_LLM_BACKEND_URL: "http://a", EPHEMERIS_QUICK_BACKEND_URL: "http://b", EPHEMERIS_DEEP_BACKEND_URL: "http://c",
    EPHEMERIS_MODEL_KNOWLEDGE_DATE: "2026-09-01",
  };
  const settings = (c) => [c.quickModel, c.deepModel, c.quickProvider, c.deepProvider, c.backendUrl, c.quickBackendUrl, c.deepBackendUrl, c.modelKnowledgeDate];
  assert.deepEqual(settings(configFor({ provider: "claude-code" }, env)), ["claude-haiku-5-5", "claude-sonnet-5-5", null, null, null, null, null, null]);
  assert.deepEqual(settings(configFor({ provider: "claude-code", "deep-model": "claude-opus-5-5" }, env)).slice(0, 2), ["claude-haiku-5-5", "claude-opus-5-5"]);
  // An unset provider is openrouter, so naming it changes nothing.
  assert.deepEqual(settings(configFor({ provider: "openrouter" }, env)), settings(configFor({}, env)));
});
