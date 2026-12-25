// The public demo page: an invented desk, written into a temporary data folder
// in the app's own formats by the app's own functions, then exported the way
// `ephemeris export` writes a real one. No model, no network, no real data.
// Every build is byte for byte the same: the prices come from a seeded
// generator and the clock is set by hand. `npm run demo` writes demo/dist.

import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { renderKronos, summarize, tradingDaysAfter } from "../src/agents/kronos.js";
import { renderPortfolioDecision, renderResearchPlan, renderSentimentReport, renderTraderProposal } from "../src/agents/schemas.js";
import { evaluateSweep } from "../src/backtest.js";
import { callOf, settleLevels, settleOutcomes, writeCall } from "../src/calls.js";
import { loadConfig, sweepConfig } from "../src/config.js";
import { writePage } from "../src/exportPage.js";
import { addDays, benchmarkFor, isTradingDay } from "../src/india.js";
import { rsi } from "../src/indicators.js";
import { settleKronos } from "../src/kronosRecord.js";
import { fetchReturns, storeDecision, updateWithOutcome } from "../src/memory.js";
import { loadLedger, placeOrder, saveLedger, updateLedger } from "../src/paper.js";
import { runSettings, writeReport } from "../src/report.js";
import { analystKeys } from "../src/run.js";
import { snapshot } from "../src/server.js";
import { saveWatchlist } from "../src/watchlist.js";
import * as story from "./story.js";

// The demo's today, a Friday. Everything that reads the clock reads this.
export const AS_OF = "2026-12-18";
const FIRST_BAR = "2025-03-03";

const root = fileURLToPath(new URL("..", import.meta.url));

// The demo's calls, a batch a date: [stock, rating strength, whether the call
// should turn out right over five sessions]. 0 is a Hold. Where the window has
// not traded yet, the last field is the side the call takes.
const BATCHES = [
  ["2026-08-19", [["KETTLEWK", 2, true], ["CHHATRI", 1, false], ["AAMCOLD", 1, true], ["PATANGLOG", 2, true]]],
  ["2026-09-02", [["BANYANCYC", 1, false], ["JUGNULAMP", 2, true], ["MONSOONCO", 2, true], ["DOSAWORKS", 1, false]]],
  ["2026-09-23", [["KETTLEWK", 0, true], ["MONSOONCO", 0, true], ["PATANGLOG", 1, true]]],
  ["2026-10-14", [["CHHATRI", 2, true], ["DOSAWORKS", 1, true], ["BANYANCYC", 2, false]]],
  ["2026-11-04", [["AAMCOLD", 2, false], ["JUGNULAMP", 1, true], ["KETTLEWK", 2, true], ["PATANGLOG", 0, true]]],
  ["2026-11-18", [["MONSOONCO", 2, false], ["DOSAWORKS", 0, false], ["BANYANCYC", 1, true]]],
  ["2026-12-02", [["CHHATRI", 1, false], ["AAMCOLD", 2, true], ["KETTLEWK", 1, false]]],
  ["2026-12-11", [["JUGNULAMP", 1, -1], ["PATANGLOG", 2, 1]]],
  ["2026-12-16", [["MONSOONCO", 1, 1], ["DOSAWORKS", 2, -1]]],
  ["2026-12-18", [["BANYANCYC", 2, 1]]],
];

// Seeded, so two builds draw the same numbers (mulberry32).
function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const seeded = (text) => random([...text].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 2166136261));
const normal = (next) => Math.sqrt(-2 * Math.log(next() || 1e-9)) * Math.cos(2 * Math.PI * next());
const picker = (next) => (list) => list[Math.floor(next() * list.length)];
const tick = (x) => Math.round(x * 20) / 20;
const average = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

function sessions() {
  const days = [];
  for (let d = FIRST_BAR; d <= AS_OF; d = addDays(d, 1)) if (isTradingDay(d)) days.push(d);
  return days;
}

// Daily bars for both indices and every company. A company moves partly with
// the market and partly on its own, with a drift that changes every month or so.
function market() {
  const days = sessions();
  const next = seeded("index");
  const moves = days.map(() => 0.00025 + 0.0075 * normal(next));
  const series = (start, returns, next, volume) => {
    let close = start;
    return days.map((date, i) => {
      const open = tick(close * (1 + 0.003 * normal(next)));
      close = tick(close * Math.exp(returns[i]));
      const reach = () => 0.002 + 0.008 * next();
      return { date, open, high: tick(Math.max(open, close) * (1 + reach())), low: tick(Math.min(open, close) * (1 - reach())), close, volume: Math.round(volume * (0.5 + next())) };
    });
  };
  const bars = new Map([
    ["^NSEI", series(20_400, moves, seeded("nifty"), 250_000_000)],
    ["^BSESN", series(67_000, moves, seeded("sensex"), 9_000_000)],
  ]);
  for (const c of story.COMPANIES) {
    const own = seeded(c.symbol);
    let drift = 0;
    const returns = days.map((_, i) => {
      if (i % 25 === 0) drift = 0.0012 * normal(own);
      return 0.8 * moves[i] + drift + c.swing * 0.55 * normal(own);
    });
    bars.set(c.symbol, series(c.price, returns, own, 220_000));
  }
  return bars;
}

// The data source the app's functions read: the invented bars.
function source(bars) {
  const between = (symbol, from, to) => (bars.get(symbol) ?? []).filter((b) => b.date >= from && b.date <= to);
  const dividends = (symbol) => story.COMPANIES.filter((c) => c.symbol === symbol && c.dividend).map((c) => ({ date: c.dividend[0], amount: c.dividend[1] }));
  return {
    closes: async (symbol, from, to) => between(symbol, from, to),
    quoted: async (symbol, from, to) => ({ bars: between(symbol, from, to), splits: [], dividends: dividends(symbol).filter((d) => d.date >= from && d.date <= to) }),
    quotes: async (symbols) => symbols.filter((s) => bars.has(s)).map((symbol) => {
      const [before, last] = bars.get(symbol).slice(-2);
      const company = story.COMPANIES.find((c) => c.symbol === symbol);
      return {
        symbol, name: company?.name ?? (symbol === "^BSESN" ? "Sensex" : "Nifty 50"), price: last.close,
        change: last.close - before.close, changePct: last.close / before.close - 1,
        at: `${last.date}T10:00:00.000Z`, delayMinutes: 15,
      };
    }),
  };
}

// The forecast a run's Kronos Analyst would have saved, from invented paths
// through the app's own summary.
function forecast(history, next) {
  const last = history.at(-1);
  const future = tradingDaysAfter(last.date, 5);
  const lean = 0.008 * normal(next);
  const paths = Array.from({ length: 20 }, () => {
    let close = last.close;
    return future.map(() => {
      const open = close;
      close = open * Math.exp(lean / 2 + 0.014 * normal(next));
      return [open, Math.max(open, close) * 1.006, Math.min(open, close) * 0.994, close].map(tick);
    });
  });
  return {
    model: "NeoQuasar/Kronos-small", tokenizer: "NeoQuasar/Kronos-Tokenizer-base", revision: null, context: 512,
    lookback: Math.min(120, history.length), horizon: 5, seed: 0, T: 0.6, top_p: 0.9,
    asOf: last.date, lastClose: last.close, pointInTime: true, shortHistory: false, calendarKnown: true,
    history: history.slice(-60).map(({ date, open, high, low, close }) => ({ date, open, high, low, close })),
    paths: paths.map((p) => p.map((row) => row[3])),
    ...summarize(paths, last.close, future),
  };
}

// The side a call takes so that it comes out as scripted: with or against what
// the stock then did against its index.
async function sideFor(data, symbol, date, wanted, cacheDir) {
  if (typeof wanted === "number") return wanted;
  const r = await fetchReturns(data, symbol, date, 5, benchmarkFor(symbol), cacheDir);
  return (r.alpha >= 0 ? 1 : -1) * (wanted ? 1 : -1);
}

function levels(rating, last, next) {
  const side = story.sideOfRating(rating);
  const entry = tick(last);
  const away = (low, spread, way) => tick(entry * (1 + way * (low + spread * next())));
  if (side > 0) return { entry, stop: away(0.04, 0.03, -1), shortStop: null, target: away(0.06, 0.06, 1) };
  if (side < 0) return { entry, stop: rating === "Underweight" ? away(0.05, 0.03, -1) : null, shortStop: rating === "Sell" ? away(0.04, 0.02, 1) : null, target: away(0.05, 0.05, -1) };
  return { entry, stop: away(0.05, 0.02, -1), shortStop: null, target: away(0.05, 0.03, 1) };
}

// The quarter's results come out by mid-November; the figures move a little
// with them, so a later report does not repeat an earlier one.
function quarter(c, date) {
  const to = date < "2026-11-14" ? "June 2026" : "September 2026";
  const next = seeded(`${c.symbol}|${to}`);
  const moved = (x, by) => x * (1 + by * (next() - 0.5));
  return { to, revenue: Math.round(moved(c.revenue, 0.1)), margin: Number(moved(c.margin, 0.12).toFixed(1)), debt: Number(moved(c.debt, 0.2).toFixed(2)) };
}

// The final state of one run, as the graph would have left it.
function stateOf(c, date, rating, bars, { kronos, rounds }) {
  const next = seeded(`${c.symbol}|${date}`);
  const pick = picker(next);
  const history = bars.filter((b) => b.date <= date);
  const last = history.at(-1).close;
  const month = history.slice(-20);
  const side = story.sideOfRating(rating);
  const index = benchmarkFor(c.symbol) === "^BSESN" ? "Sensex" : "Nifty 50";
  const f = {
    rating, index, last, month: last / history.at(-21).close - 1,
    average: average(history.slice(-50).map((b) => b.close)), rsi: rsi(history).at(-1),
    high: Math.max(...month.map((b) => b.high)), low: Math.min(...month.map((b) => b.low)),
    plan: levels(rating, last, next),
    chance: side > 0 ? Math.round(55 + 13 * next()) / 100 : side < 0 ? Math.round(32 + 13 * next()) / 100 : 0.5,
  };
  const items = [...(date < "2026-10-01" ? c.news : c.later)].sort(() => next() - 0.5);
  const turns = (speaker, say) => Array.from({ length: rounds }, (_, i) => `\n${speaker} Analyst: ${say(i + 1)}`).join("");
  const risk = story.risk(c, f, pick);
  const proposal = story.trade(c, f, pick);
  const decided = story.decision(c, f, pick);
  const forecasted = kronos ? forecast(history, next) : null;
  return {
    facts: f,
    state: {
      company_of_interest: c.symbol,
      trade_date: date,
      market_report: story.market(c, f, pick),
      sentiment_report: renderSentimentReport(story.sentiment(c, f, pick)),
      news_report: story.news(c, f, pick, items),
      fundamentals_report: story.fundamentals(c, f, pick, quarter(c, date)),
      ...(forecasted && { kronos_report: renderKronos(forecasted), kronos_forecast: forecasted, kronos_forecasts: [forecasted] }),
      investment_debate_state: { bull_history: turns("Bull", (i) => story.bull(c, f, pick, i)), bear_history: turns("Bear", (i) => story.bear(c, f, pick, i)), history: "", current_response: "" },
      investment_plan: renderResearchPlan(story.plan(c, f, pick)),
      trader_proposal: proposal,
      trader_investment_plan: renderTraderProposal(proposal),
      risk_debate_state: { aggressive_history: `\nAggressive Analyst: ${risk.aggressive}`, conservative_history: `\nConservative Analyst: ${risk.conservative}`, neutral_history: `\nNeutral Analyst: ${risk.neutral}`, history: "" },
      portfolio_decision: decided,
      final_trade_decision: renderPortfolioDecision(decided, { days: 5, index }),
      final_rating: rating,
    },
  };
}

// Where a run's time went, as its journal would have tallied it. No stage is
// priced, so the page states no cost.
function usageOf(sample, analysts, next) {
  const stage = (name, calls, data, tokens) => ({
    stage: name, modelCalls: calls, dataCalls: data, replayed: 0,
    tokensIn: Math.round(tokens * (0.8 + 0.4 * next())), tokensOut: Math.round((tokens / 6) * (0.8 + 0.4 * next())),
    usd: 0, priced: false, ms: Math.round(calls * (25_000 + 35_000 * next())),
  });
  const names = { market: "Market Analyst", sentiment: "Sentiment Analyst", news: "News Analyst", fundamentals: "Fundamentals Analyst" };
  return {
    sample,
    stages: [
      ...analysts.filter((a) => names[a]).map((a) => stage(names[a], 2, 3, 14_000)),
      stage("Bull Researcher", 1, 0, 21_000), stage("Bear Researcher", 1, 0, 23_000), stage("Research Manager", 1, 0, 24_000),
      stage("Trader", 1, 0, 9_000), stage("Aggressive Analyst", 1, 0, 19_000), stage("Conservative Analyst", 1, 0, 20_000),
      stage("Neutral Analyst", 1, 0, 21_000), stage("Portfolio Manager", 1, 0, 26_000),
    ],
  };
}

// The tool calls a run's log holds, under the agents' own tool names, in the
// minutes before the run was saved. The app stamps them in UTC.
function toolLog(date, analysts) {
  const window = (days) => ({ start_date: addDays(date, -days), end_date: date });
  const lines = {
    market: [["get_stock_data", window(30)], ["get_verified_market_snapshot", { curr_date: date }]],
    sentiment: [["score_sentiment", { model: "auxiliary" }]],
    news: [["get_news", window(7)]],
    fundamentals: [["get_fundamentals", { curr_date: date }]],
  };
  return analysts.flatMap((a) => (lines[a] ?? []).map(([name, args]) => [a, name, args]))
    .map(([agent, name, args], i) => `${new Date(Date.now() - (720 - 37 * i) * 1000).toISOString().slice(11, 19)} [${agent}] ${name}(${JSON.stringify(args)})`);
}

// Writes the invented desk into `config`'s folder. `at` moves the clock.
async function writeDesk(config, data, bars, at) {
  const company = (name) => story.COMPANIES.find((c) => c.symbol === `${name}.NS`);
  const orders = [];
  const notes = [];
  let n = 0;
  for (const [date, batch] of BATCHES) {
    for (const [slot, [name, strength, wanted]] of batch.entries()) {
      const c = company(name);
      // Read with the demo's own today, so what followed the call is there.
      at(`${AS_OF}T19:00:00+05:30`);
      const side = strength ? await sideFor(data, c.symbol, date, wanted, config.cacheDir) : 0;
      const rating = side === 0 ? "Hold" : side > 0 ? (strength === 2 ? "Buy" : "Overweight") : strength === 2 ? "Sell" : "Underweight";
      // Two runs in three ask Kronos, and the latest always does.
      const kronos = n % 3 !== 1 || date === AS_OF;
      const analysts = analystKeys(config).filter((a) => a !== "kronos" || kronos);
      const rounds = n % 7 === 3 ? 2 : 1;
      const { state, facts } = stateOf(c, date, rating, bars.get(c.symbol), { kronos, rounds });
      const time = `17${String(5 + slot * 16).padStart(2, "0")}${String(10 + n).padStart(2, "0")}`;
      at(`${date}T${time.slice(0, 2)}:${time.slice(2, 4)}:${time.slice(4)}+05:30`);
      const settings = { ...runSettings(config, analysts), max_debate_rounds: rounds, max_risk_discuss_rounds: 1 };
      const sample = seeded(`sample|${n}`)().toString(16).slice(2, 8).padEnd(6, "0");
      const dir = join(config.resultsDir, c.symbol, `${date}_${time}`);
      await mkdir(join(config.resultsDir, c.symbol), { recursive: true });
      await writeReport(dir, state, settings, toolLog(date, analysts), usageOf(sample, analysts, seeded(`usage|${n}`)));
      orders.push({ ticker: c.symbol, decidedOn: date, rating });
      notes.push({ c, date, facts, state });
      n++;
    }
  }
  return { orders, notes };
}

// A backtest sweep over November: two stocks, every other session.
async function writeSweep(config, data, bars, at) {
  const sweep = sweepConfig(config, "demo-november");
  const next = seeded("sweep");
  const days = sessions().filter((d) => d >= "2026-11-02" && d <= "2026-11-30").filter((_, i) => i % 2 === 0);
  for (const symbol of ["KETTLEWK.NS", "MONSOONCO.NS"]) {
    for (const date of days) {
      at(`${AS_OF}T19:00:00+05:30`);
      const side = await sideFor(data, symbol, date, next() < 0.55, config.cacheDir);
      const rating = next() < 0.15 ? "Hold" : side > 0 ? (next() < 0.5 ? "Buy" : "Overweight") : next() < 0.5 ? "Sell" : "Underweight";
      const last = bars.get(symbol).filter((b) => b.date <= date).at(-1).close;
      at(`${date}T18:00:00+05:30`);
      const way = story.sideOfRating(rating);
      const p = levels(rating, last, next);
      const state = {
        company_of_interest: symbol, trade_date: date, final_rating: rating,
        trader_proposal: { action: way > 0 ? "Buy" : way < 0 ? "Sell" : "Hold", entry_price: p.entry, stop_loss: p.stop, short_stop: p.shortStop },
        portfolio_decision: { rating, view: way > 0 ? "Outperform" : way < 0 ? "Underperform" : "In line", price_target: p.target, beat_probability: 0.5 + way * 0.1 },
      };
      const dir = join(sweep.resultsDir, symbol, `${date}_180000`);
      await mkdir(dir, { recursive: true });
      await writeCall(dir, callOf(state, runSettings(config, ["market", "news"]), new Date().toISOString()));
      await storeDecision(sweep.memoryLogPath, { ticker: symbol, tradeDate: date, decision: `**Rating**: ${rating}`, rating });
    }
  }
  at(`${AS_OF}T19:00:00+05:30`);
  await settleOutcomes({ config: sweep, data });
  await settleLevels({ config: sweep, data });
  await evaluateSweep({ dir: sweep.resultsDir, to: AS_OF, data, config: sweep });
}

// The desk as the export reads it: written, scored, and its paper book filled.
async function desk(home, at) {
  // Only these settings: nothing from .env or the shell reaches the page.
  const config = loadConfig({ EPHEMERIS_HOME: home, EPHEMERIS_LLM_PROVIDER: "claude-code", EPHEMERIS_KRONOS: "on" });
  const bars = market();
  const data = source(bars);
  at(`${AS_OF}T19:00:00+05:30`);
  const { orders, notes } = await writeDesk(config, data, bars, at);
  await saveWatchlist(config.watchlistPath, { sections: story.SECTIONS.map(([name, symbols]) => ({ name, symbols })) });

  at(`${BATCHES[0][0]}T17:00:00+05:30`);
  const ledger = await loadLedger(config.paperLedgerPath, config.paperCapital);
  for (const order of orders) if (order.rating !== "Hold") placeOrder(ledger, order);
  await saveLedger(config.paperLedgerPath, ledger);

  at(`${AS_OF}T19:00:00+05:30`);
  await updateLedger(config, data);
  await settleOutcomes({ config, data });
  await settleLevels({ config, data });
  await settleKronos({ config, data });
  for (const { c, date, facts, state } of notes) {
    const outcome = await fetchReturns(data, c.symbol, date, config.holdingPeriodDays, benchmarkFor(c.symbol), config.cacheDir);
    await storeDecision(config.memoryLogPath, { ticker: c.symbol, tradeDate: date, decision: state.final_trade_decision, rating: facts.rating });
    if (!outcome) continue;
    const reflection = story.reflection(c, facts, picker(seeded(`reflect|${c.symbol}|${date}`)), outcome);
    await updateWithOutcome(config.memoryLogPath, { ticker: c.symbol, date, reflection, ...outcome });
  }
  await writeSweep(config, data, bars, at);
  return { config, data };
}

const HEAD = [
  '<meta name="ephemeris-demo" content="">',
  '<meta name="description" content="A read-only demo of Ephemeris with invented companies, prices and ratings. The real app runs on your own computer.">',
  // No favicon file, so the browser does not ask the host for one.
  '<link rel="icon" href="data:,">',
].join("\n    ");

// The demo is published, so the build fails if a file holds a path on a Mac or
// a key from this shell.
async function checkLeaks(out) {
  const keys = Object.entries(process.env).filter(([name, value]) => name.endsWith("_API_KEY") && value);
  const leaks = [["a path on a Mac", ["", "Users", ""].join("/")], ...keys.map(([name, value]) => [`the value of ${name}`, value])];
  for (const file of await readdir(out, { recursive: true, withFileTypes: true })) {
    if (!file.isFile()) continue;
    const text = await readFile(join(file.parentPath, file.name), "utf8");
    for (const [what, leak] of leaks) if (text.includes(leak)) throw new Error(`${file.name} holds ${what}`);
  }
}

// Writes the demo into `out` from the built GUI in `gui`, replacing what was there.
export async function buildDemo({ gui = join(root, "gui", "dist"), out = join(root, "demo", "dist") } = {}) {
  const Real = globalThis.Date;
  let now = 0;
  const at = (iso) => { now = Real.parse(iso); };
  globalThis.Date = class extends Real {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
  };
  const home = await mkdtemp(join(tmpdir(), "ephemeris-demo-"));
  try {
    const { config, data } = await desk(home, at);
    at(`${AS_OF}T19:00:00+05:30`);
    await rm(out, { recursive: true, force: true });
    const html = await writePage(gui, out, () => snapshot(config, data));
    const titled = html.replace(/<title>[^<]*<\/title>/, "<title>Ephemeris demo: invented data</title>").replace("<head>", `<head>\n    ${HEAD}`);
    await writeFile(join(out, "index.html"), titled);
    await checkLeaks(out);
    return out;
  } finally {
    globalThis.Date = Real;
    await rm(home, { recursive: true, force: true });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (!existsSync(join(root, "gui", "dist", "index.html"))) throw new Error("the GUI is not built; run npm run demo");
  const out = await buildDemo();
  console.log(`Demo page written to ${out}: static files for any web server, in a sub-path too.`);
}
