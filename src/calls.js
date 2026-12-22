// The results folder and the call each run in it made. A run's folder holds
// its report tree, state.json (the original's state-log shape) and call.json:
// the decision typed, read by the reports, the run list, the GUI and the
// scorecard so that none of them parse the agents' prose.

import { readdir, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { appendLine, readLines } from "./jsonl.js";
import { DIRECTION, runRating, VIEWS } from "./agents/rating.js";
import { toPrice, toProbability, traderLevels } from "./agents/schemas.js";
import { addDays, benchmarkFor, istDate, todayIST } from "./india.js";
import { quotedBars } from "./paper.js";
import { knownUntil } from "./llm.js";
import { fetchReturns } from "./memory.js";

const CALL = "call.json";

// Hidden folders are never runs or stocks: a report is written under one first.
export const dirs = (path) => readdir(path, { withFileTypes: true }).then((d) => d.filter((x) => x.isDirectory() && !x.name.startsWith(".")).map((x) => x.name), () => []);

// Every saved run under resultsDir: a folder per symbol, then one per run.
// Backtest sweeps keep their own tree.
export async function* runDirs(resultsDir) {
  for (const symbol of await dirs(resultsDir)) {
    if (symbol === "backtest") continue;
    for (const stamp of await dirs(join(resultsDir, symbol))) yield { id: `${symbol}/${stamp}`, symbol, stamp, dir: join(resultsDir, symbol, stamp) };
  }
}

const readJSON = (path) => readFile(path, "utf8").then(JSON.parse, () => null);
export const readState = (dir) => readJSON(join(dir, "state.json"));

const field = (text, name) => text?.match(new RegExp(String.raw`\*\*${name}\*\*:[ \t]*([^\n]*)`))?.[1].trim();
const known = (v) => (v && v !== "not provided" ? v : null);

// The trader's and Portfolio Manager's figures from their structured output.
// An agent that fell back to free text, or a run saved before call.json, has
// them read back from the sections the prompt asks for instead.
function planOf(state) {
  const t = state.trader_proposal;
  const d = state.portfolio_decision;
  const trader = state.trader_investment_plan;
  const levels = t ? traderLevels(t) : {
    entry: toPrice(field(trader, "Entry Price")), stop: toPrice(field(trader, "Stop Loss")), shortStop: toPrice(field(trader, "Short Stop")),
  };
  return {
    action: t ? t.action : known(field(trader, "Action")),
    ...levels,
    target: toPrice(d ? d.price_target : field(state.final_trade_decision, "Price Target")),
    timeFrame: known(d ? d.time_horizon : field(state.final_trade_decision, "Time Horizon")),
  };
}

// Whether a call could not have been informed by its models remembering what
// followed. A run on the day itself never could: what follows had not
// happened. A run dated in the past is out of sample only after the last date
// its models know about, and unknown (null) while that date is.
function sample(asOf, savedAt, until) {
  if (asOf >= istDate(new Date(savedAt))) return true;
  return until ? asOf > until : null;
}

// The Portfolio Manager's view, typed or read back from its View line; null
// for a run saved before it was asked.
function viewOf(state) {
  if (state.portfolio_decision) return state.portfolio_decision.view ?? null;
  const said = field(state.final_trade_decision, "View")?.toLowerCase() ?? "";
  return VIEWS.find((v) => said.startsWith(v.toLowerCase())) ?? null;
}

export function callOf(state, settings, savedAt) {
  const s = settings ?? {};
  const until = s.models_know_until !== undefined ? s.models_know_until : knownUntil(s.quick_think_llm, s.deep_think_llm);
  return {
    symbol: state.company_of_interest, asOf: state.trade_date, savedAt,
    rating: runRating(state), view: viewOf(state), benchmark: benchmarkFor(state.company_of_interest),
    // The chance the Portfolio Manager gave of beating the benchmark over
    // horizonDays sessions; null for a run saved before it was asked.
    beatProbability: toProbability(state.portfolio_decision
      ? state.portfolio_decision.beat_probability : field(state.final_trade_decision, "Chance to beat[^*\n]*")),
    horizonDays: s.holding_period_days ?? null,
    plan: planOf(state),
    models: { provider: s.llm_provider ?? null, quick: s.quick_think_llm ?? null, deep: s.deep_think_llm ?? null, tiers: s.model_tiers ?? null },
    analysts: s.analysts ?? [], rounds: { debate: s.max_debate_rounds ?? null, risk: s.max_risk_discuss_rounds ?? null },
    modelsKnowUntil: until, outOfSample: sample(state.trade_date, savedAt, until),
  };
}

export const writeCall = (dir, call) => writeFile(join(dir, CALL), `${JSON.stringify(call, null, 2)}\n`);

// When a run was written: its report header's Generated line, which summary
// refreshes keep; a file's own time changes whenever the file is rewritten.
async function savedAt(dir) {
  const head = await readFile(join(dir, "complete_report.md"), "utf8").then((t) => t.slice(0, 800), () => "");
  const at = Date.parse(head.match(/^- Generated: (\S+)$/m)?.[1] ?? "");
  const ms = Number.isNaN(at) ? ((await stat(join(dir, "state.json")).catch(() => null))?.mtimeMs ?? 0) : at;
  return new Date(ms).toISOString();
}

// A run's call. A run saved before call.json existed gets one written from its
// state.json on the first read, so the folder converges and stays that way.
export async function readCall(dir) {
  const saved = await readJSON(join(dir, CALL));
  if (saved) return saved;
  const state = await readState(dir);
  if (!state) return null;
  const call = callOf(state, state.run_settings, await savedAt(dir));
  await writeCall(dir, call);
  return call;
}

export async function loadCalls(resultsDir) {
  const calls = [];
  for await (const { id, dir } of runDirs(resultsDir)) {
    const call = await readCall(dir);
    if (call) calls.push({ runId: id, ...call });
  }
  return calls;
}

// How each call turned out: one line per run and horizon in outcomes.jsonl,
// added once that many sessions have traded after the first close after the
// call's date. Keyed by run, so two runs for one stock and date are scored
// apart. Runs inside the settle lock, so it is the file's only writer, and
// rerunning it adds nothing.
export const loadOutcomes = readLines;

// Whether a call's price target or its stop traded first, from daily highs
// and lows put back into the units the levels were set in. A bullish call's
// stop sits below entry. A bearish call is stopped only by a short stop above
// entry: its stop_loss guards the shares a trim leaves, not the call. A day
// that touched both reads "both", since daily bars cannot order them. Returns
// null for a call with no level to check, undefined while neither has traded
// within `sessions`. A call with no entry (a Sell on a stock not held) is
// measured from `reference`, the last close on or before its date.
export function levelsOf(call, { bars, splits }, sessions, reference = null) {
  const dir = DIRECTION[call.rating];
  const { target, stop, shortStop } = call.plan ?? {};
  const entry = call.plan?.entry ?? reference;
  if (!dir || entry == null) return null;
  const goal = target != null && (target - entry) * dir > 0 ? target : null;
  const guard = dir > 0 ? (stop != null && stop < entry ? stop : null) : (shortStop != null && shortStop > entry ? shortStop : null);
  if (goal == null && guard == null) return null;
  const window = bars.slice(0, sessions);
  for (const [i, b] of window.entries()) {
    const f = splits.filter((s) => s.date <= b.date).reduce((x, s) => x * s.ratio, 1);
    const reached = goal != null && (dir > 0 ? b.high * f >= goal : b.low * f <= goal);
    const stopped = guard != null && (dir > 0 ? b.low * f <= guard : b.high * f >= guard);
    if (reached || stopped) return { first: reached && stopped ? "both" : reached ? "target" : "stop", date: b.date, sessions: i + 1, target: goal, stop: guard };
  }
  return window.length >= sessions ? { first: "neither", date: window.at(-1).date, sessions, target: goal, stop: guard } : undefined;
}

// Each call's levels, settled once into levels.jsonl, over the longest horizon.
export async function settleLevels({ config, data }) {
  const path = config.levelsPath;
  const done = new Set((await loadOutcomes(path)).map((l) => l.runId));
  const sessions = Math.max(...config.outcomeHorizons);
  const result = { added: [], failed: [] };
  for (const call of await loadCalls(config.resultsDir)) {
    if (done.has(call.runId)) continue;
    let found;
    try {
      const before = await quotedBars(data, call.symbol, addDays(call.asOf, -10), call.asOf, config.cacheDir);
      found = levelsOf(call, await quotedBars(data, call.symbol, addDays(call.asOf, 1), todayIST(), config.cacheDir), sessions, before.bars.at(-1)?.close ?? null);
    } catch (error) {
      result.failed.push([call.symbol, call.asOf, `levels not checked: ${error.message}`]);
      continue;
    }
    if (found === undefined) continue;
    const record = { runId: call.runId, ...(found ?? { first: "none" }) };
    await appendLine(path, record);
    result.added.push(record);
  }
  return result;
}

// How a call has gone session by session, from the first close after its date:
// after each of up to `most` sessions, the stock's move and its lead on the
// index, the same figures settleOutcomes keeps once a window has traded. A
// session the index has no close for yet is left out. Empty until a session
// has traded after the entry.
export async function trackOf(data, call, most, cacheDir) {
  const today = todayIST();
  const stock = (await data.closes(call.symbol, addDays(call.asOf, 1), today, cacheDir)).filter((b) => b.close > 0);
  const bench = new Map((await data.closes(call.benchmark, addDays(call.asOf, -7), today, cacheDir)).filter((b) => b.close > 0).map((b) => [b.date, b.close]));
  const [entry, ...after] = stock;
  if (!entry || !bench.has(entry.date)) return [];
  const path = [];
  for (const [i, b] of after.slice(0, most).entries()) {
    if (!bench.has(b.date)) continue;
    const raw = (b.close - entry.close) / entry.close;
    path.push({ sessions: i + 1, date: b.date, raw, alpha: raw - (bench.get(b.date) - bench.get(entry.date)) / bench.get(entry.date) });
  }
  return path;
}

// The stock's lead or lag on its index over `days` sessions before the
// call's date, for the momentum baseline. The call's own day is left out: a
// run before the close never saw it.
async function priorAlpha(data, symbol, benchmark, asOf, days, cacheDir) {
  const from = addDays(asOf, -Math.ceil(days * 1.6) - 10);
  const stock = (await data.closes(symbol, from, addDays(asOf, -1), cacheDir)).filter((b) => b.close > 0);
  const bench = (await data.closes(benchmark, from, addDays(asOf, -1), cacheDir)).filter((b) => b.close > 0);
  if (stock.length <= days) return null;
  const [a, b] = [stock.at(-1 - days), stock.at(-1)];
  const at = (d) => bench.find((x) => x.date === d)?.close;
  if (!at(a.date) || !at(b.date)) return null;
  return (b.close - a.close) / a.close - (at(b.date) - at(a.date)) / at(a.date);
}

export async function settleOutcomes({ config, data }) {
  const path = config.outcomesPath;
  const done = new Set((await loadOutcomes(path)).map((o) => `${o.runId}|${o.days}`));
  const result = { added: [], failed: [] };
  for (const call of await loadCalls(config.resultsDir)) {
    for (const days of config.outcomeHorizons) {
      if (done.has(`${call.runId}|${days}`)) continue;
      let r;
      try {
        r = await fetchReturns(data, call.symbol, call.asOf, days, config.benchmark || call.benchmark, config.cacheDir);
      } catch (error) {
        result.failed.push([call.symbol, call.asOf, `prices unavailable: ${error.message}`]);
        break;
      }
      // A longer window cannot have traded either.
      if (!r) break;
      const prior = await priorAlpha(data, call.symbol, config.benchmark || call.benchmark, call.asOf, days, config.cacheDir).catch(() => null);
      const outcome = { runId: call.runId, days, entered: r.entered, resolved: r.resolved, raw: r.raw, alpha: r.alpha, prior, ...(r.untraded && { untraded: true }) };
      await appendLine(path, outcome);
      result.added.push(outcome);
    }
  }
  return result;
}
