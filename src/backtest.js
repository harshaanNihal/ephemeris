// A grid of (ticker, date) runs scored against the Indian benchmark (spec 05,
// ported from TradingAgents' backtest). Each sweep has its own memory log, so
// it never floods the live one, and a re-run skips the cells already done.
// This scores decisions; it is not a portfolio simulator.

import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { loadCalls, loadOutcomes } from "./calls.js";
import { sweepConfig } from "./config.js";
import { evaluate } from "./evaluate.js";
import { runAnalysis } from "./graph.js";
import { journalPath, openJournal } from "./journal.js";
import { runSettings, writeReport } from "./report.js";
import { holidaysKnown, isTradingDay, isWeekend, addDays, resolvesOn, todayIST } from "./india.js";
import { canonicalDate } from "./pointintime.js";
import { loadEntries, storeDecision } from "./memory.js";
import { compare, scorecard, stability } from "./scorecard.js";
import { MODEL_TIERS } from "./llm.js";
import { settle } from "./settle.js";

export function grid(start, end, everyDays = 7) {
  if (!canonicalDate(start) || !canonicalDate(end)) throw new Error("grid dates must be YYYY-MM-DD");
  if (end < start) throw new Error(`the grid ends before it starts: ${end} is before ${start}`);
  if (!(everyDays >= 1)) throw new Error("--every must be at least 1");
  const dates = [];
  for (let d = start; d <= end && d <= todayIST(); d = addDays(d, everyDays)) {
    // A closed day would repeat the previous session's analysis.
    if (holidaysKnown(d) ? isTradingDay(d) : !isWeekend(d)) dates.push(d);
  }
  return dates;
}

// Runs the cells not yet in the sweep's log, several at once. A cell can read
// a lesson only once that lesson is resolved by its own date (pastContext's
// as-of rule), so it waits for every unfinished cell that resolves by then,
// and each finished cell is settled before any cell waiting on it starts. So
// every cell reads the lessons it would in a sweep taken one date at a time,
// whatever the stock. With 5-day windows about six dates per stock run at once.
// ponytail: the readiness check scans every unfinished cell, fine for a few hundred cells.
// One cell: the firm on one stock and date, journaled under `sample`, with
// its report saved in the sweep.
export async function analyzeCell({ instrument, date, local, sample, analysts, deps }) {
  const journal = await openJournal(journalPath(local.cacheDir, instrument.symbol, date, sample));
  try {
    const state = await runAnalysis({ instrument, tradeDate: date, analysts, deps: { ...deps, config: local, journal } });
    await writeReport(join(local.resultsDir, instrument.symbol, date), state, runSettings(local, analysts), [], { sample, stages: journal.stages() });
    return state;
  } finally {
    await journal.flush();
  }
}

// `sample` names the cells' journals (src/journal.js): variants of one sweep
// share it, so the stages they have in common replay instead of running again.
export async function runBacktest({ instruments, dates, config, runId, sample = runId, analyze, quick, data, progress = () => {} }) {
  const id = runId || new Date().toISOString().replace(/[-:]/g, "").slice(0, 15);
  if (!/^[A-Za-z0-9_-]+$/.test(id)) throw new Error(`run id ${id} may only use letters, digits, - and _`);
  const local = sweepConfig(config, id);
  const done = new Set((await loadEntries(local.memoryLogPath)).map((e) => `${e.ticker}|${e.date}`));
  const all = dates.flatMap((date) => instruments.map((instrument) => ({ instrument, date })));
  // The earlier of the calendar's date and the one the stock's own bars give:
  // a halt makes the real date later, but a special session such as Diwali's
  // Muhurat trading makes it earlier, and waiting longer is always safe.
  const bars = new Map();
  for (const { symbol } of instruments) {
    bars.set(symbol, await data.closes(symbol, dates[0] ?? todayIST(), todayIST(), config.cacheDir).then((b) => b.filter((x) => x.close > 0), () => []));
  }
  const resolves = (symbol, date) => {
    const traded = bars.get(symbol).filter((b) => b.date > date)[config.holdingPeriodDays]?.date;
    const calendar = resolvesOn(date, config.holdingPeriodDays);
    return traded && traded < calendar ? traded : calendar;
  };
  const cells = all.filter(({ instrument, date }) => !done.has(`${instrument.symbol}|${date}`))
    .map((cell) => ({ ...cell, resolves: resolves(cell.instrument.symbol, cell.date) }));
  const unfinished = new Set(cells);
  const running = new Map();
  const failures = [];
  // A resumed sweep settles the cells it already has before any new one
  // reads its lessons; a cell's own Memory Log pass would give way to another
  // already running and read the log without them.
  let settling = settle({ config: local, data, quick, wait: true }).catch((error) => failures.push(["sweep", "", `not settled: ${error.message}`]));
  await settling;
  let started = 0;
  const ready = (cell) => ![...unfinished].some((other) => other.resolves <= cell.date);
  const run = async (cell) => {
    const { instrument, date } = cell;
    progress(++started, cells.length, instrument.symbol, date);
    try {
      const state = await analyze(instrument, date, local, sample ?? id);
      await storeDecision(local.memoryLogPath, { ticker: instrument.symbol, tradeDate: date, decision: state.final_trade_decision, rating: state.final_rating });
      settling = settling.then(() => settle({ config: local, data, quick, wait: true })).catch((error) => failures.push([instrument.symbol, date, `not settled: ${error.message}`]));
      await settling;
    } catch (error) {
      failures.push([instrument.symbol, date, error.message]);
    }
    unfinished.delete(cell);
  };
  while (unfinished.size) {
    for (const cell of cells) {
      if (running.size >= config.sweepConcurrency) break;
      if (unfinished.has(cell) && !running.has(cell) && ready(cell)) running.set(cell, run(cell).finally(() => running.delete(cell)));
    }
    await Promise.race(running.values());
  }
  const settled = await settle({ config: local, data, quick, wait: true });
  return { id, config: local, logPath: local.memoryLogPath, ran: cells.length - failures.length, skipped: all.length - cells.length, failures, unsettled: settled.failed };
}

const pct = (x, digits = 1) => `${x >= 0 ? "+" : ""}${(x * 100).toFixed(digits)}%`;
const share = (x) => `${Math.round(x * 100)}%`;
const range = (r, show = pct) => (r ? `90% range ${show(r[0])} to ${show(r[1])}` : "no range yet");

// A sweep's record as text, with what it does and does not show, set against
// the minimum evidence The Alpha Illusion (arXiv:2605.16895, section 4) asks
// of a claim about LLM trading agents.
export async function summarize(config, { costBps = config.paperCostBps } = {}) {
  const calls = await loadCalls(config.resultsDir);
  const card = scorecard(calls, await loadOutcomes(config.outcomesPath), config.holdingPeriodDays, { costBps });
  const { out } = card;
  const settled = out.calls + card.in.calls + card.unknown.calls;
  const index = calls.some((c) => c.benchmark === "^BSESN") ? "the Nifty 50 or Sensex" : "the Nifty 50";
  const lines = [`Settled cells: ${settled} of ${calls.length} over ${card.days} sessions; out of sample ${out.calls}, in sample ${card.in.calls}, unknown ${card.unknown.calls}.`];
  if (out.hit) {
    lines.push(`Out of sample, the calls got the direction right ${share(out.hit.rate)} of the time (${range(out.hit.range, share)}, ${out.hit.independent} independent).`,
      `Following them beat ${index} by ${pct(out.edge.mean, 2)} a call (${range(out.edge.range)}), ${pct(out.edge.net, 2)} after ${costBps} basis points of charges each way.`,
      `Without a model: holding every stock long made ${pct(out.baselines.alwaysLong, 2)} a call${out.baselines.momentum == null ? "" : `, and following each stock's lead or lag before the call ${pct(out.baselines.momentum, 2)}`}.`);
  }
  for (const { rating, n, hitRate, meanAlpha } of out.byRating) {
    lines.push(`- ${rating}: n=${n}, ${hitRate == null ? "no direction claimed" : `called the direction ${Math.round(100 * hitRate)}%`}, mean alpha ${pct(meanAlpha, 2)}`);
  }
  lines.push(`Telling a ${out.hit && out.hit.rate > 0.5 && out.hit.rate < 1 ? `${Math.round(out.hit.rate * 100)}%` : "60%"} hit rate from a coin toss takes about ${out.needed} independent calls; this sweep has ${out.hit?.independent ?? 0}.`);
  const c = out.calibration;
  const until = [...new Set(calls.map((x) => x.modelsKnowUntil ?? "unknown"))].join(", ");
  lines.push("", "Against The Alpha Illusion's minimum evidence (arXiv:2605.16895, section 4):",
    `- P1 temporal integrity: the models know up to ${until || "unknown"}; ${out.calls} of ${settled} settled cells are dated after that. Lessons come only from outcomes known by each cell's date.`,
    "- P2 dynamic universe: not covered. The tickers are chosen by hand; delistings and index changes are not handled.",
    "- P3 counterfactual robustness: not covered.",
    `- P4 epistemic calibration: ${c ? `Brier score ${c.brier.toFixed(3)} against ${c.coin} for a coin toss over ${c.n} stated chances; they averaged ${Math.round(c.meanChance * 100)}% and ${Math.round(c.beatRate * 100)}% beat the index.` : "no stated chances to check yet."}`,
    `- P5 realistic implementation: the evaluation trades at the next session's open with ${costBps} basis points a side; spread, slippage, impact and token cost are not counted.`,
    "- P6 multi-agent disaggregation: compare variants of the firm on the same cells with --variants (for example no-sentiment, depth-2); repeated samples (--samples) show how stable each rating is.",
    "", "One model sampling per cell, and social feeds are not archived, so these figures are indicative rather than repeatable.");
  return lines.join("\n");
}

// The paper's scoring of a sweep (src/evaluate.js): one report per ticker,
// saved beside the sweep's memory log as evaluation.json.
// A named change to the firm, run on the same cells as the base sweep:
// no-<analyst> leaves an analyst out, depth-<n> sets both debates' rounds,
// tiers-<split> picks the model split. The base always runs.
export function parseVariants(text, analysts) {
  const names = [...new Set(["base", ...String(text ?? "").split(",").map((s) => s.trim()).filter(Boolean)])];
  return names.map((name) => {
    if (name === "base") return { name, analysts, options: {} };
    const drop = name.match(/^no-(\w+)$/)?.[1];
    if (drop) {
      if (!analysts.includes(drop)) throw new Error(`variant ${name}: the base sweep has no ${drop} analyst`);
      return { name, analysts: analysts.filter((a) => a !== drop), options: {} };
    }
    const depth = name.match(/^depth-([1-5])$/)?.[1];
    if (depth) return { name, analysts, options: { depth } };
    const tiers = name.match(/^tiers-(\w+)$/)?.[1];
    if (tiers && MODEL_TIERS[tiers]) return { name, analysts, options: { tiers } };
    throw new Error(`unknown variant ${name}; use no-<analyst>, depth-<1 to 5> or tiers-<${Object.keys(MODEL_TIERS).join("|")}>`);
  });
}

// Each variant and each repeated sample is an ordinary sweep beside the base.
export const sweepId = (base, variant, sample) => [base, variant === "base" ? null : variant, sample > 1 ? `s${sample}` : null].filter(Boolean).join("-");

const tree = async (config) => ({ calls: await loadCalls(config.resultsDir), outcomes: await loadOutcomes(config.outcomesPath) });

// The variants against the base, cell by cell, and how often repeated samples
// agree. `sweeps` is [{ variant, sample, config }] as the CLI ran them.
export async function compareSweeps(sweeps, days) {
  const lines = [];
  const base = sweeps.find((s) => s.variant === "base" && s.sample === 1);
  const others = sweeps.filter((s) => s.variant !== "base" && s.sample === 1);
  if (others.length) {
    const baseTree = await tree(base.config);
    lines.push(`Variants against base, cell by cell over ${days} sessions (edge: following each call against the index; a Hold takes no position):`,
      "", "| Variant | Cells | Ratings changed | Edge a call | Base | Difference | 90% range | Direction right | Base |", "|---|---:|---:|---:|---:|---:|---:|---:|---:|");
    for (const s of others) {
      const c = compare(baseTree, await tree(s.config), days);
      if (!c.cells) {
        lines.push(`| ${s.variant} | 0 | | | | | | | |`);
        continue;
      }
      lines.push(`| ${s.variant} | ${c.cells} (${c.independent} independent) | ${c.changed} | ${pct(c.edge.variant, 2)} | ${pct(c.edge.base, 2)} | ${pct(c.difference.mean, 2)} | ${c.difference.range ? `${pct(c.difference.range[0], 2)} to ${pct(c.difference.range[1], 2)}` : "too few"} | ${c.right.variant == null ? "–" : share(c.right.variant)} | ${c.right.base == null ? "–" : share(c.right.base)} |`);
    }
    lines.push("", "A range that crosses zero has not shown that the change matters.");
  }
  const repeats = sweeps.filter((s) => s.variant === "base");
  if (repeats.length > 1) {
    const s = stability(await Promise.all(repeats.map(async (r) => (await tree(r.config)).calls)));
    if (s.cells) lines.push("", `Over ${s.samples} samples of ${s.cells} cells, every sample gave the same rating in ${share(s.sameRating)} of cells and the same side in ${share(s.sameSide)}.`);
  }
  return lines.join("\n");
}

export async function evaluateSweep({ dir, to, data, config }) {
  const entries = await loadEntries(join(dir, "trading_memory.md"));
  const reports = [];
  for (const ticker of [...new Set(entries.map((e) => e.ticker))]) {
    const report = await evaluate({
      ticker, decisions: entries.filter((e) => e.ticker === ticker), to, data, cacheDir: config.cacheDir,
      capital: config.paperCapital, costBps: config.paperCostBps, riskFree: config.riskFreeRate,
    });
    if (report) reports.push(report);
  }
  await writeFile(join(dir, "evaluation.json"), `${JSON.stringify(reports, null, 2)}\n`);
  return reports;
}

export function formatEvaluation(report) {
  const pct = (x) => `${(x * 100).toFixed(2)}%`;
  return [
    `${report.ticker}, ${report.from} to ${report.to}: ${report.decisions} decisions, costs ${report.costBps} bps a side, risk-free rate ${pct(report.riskFree)}`,
    "", "| Strategy | CR | ARR | Sharpe | MDD | Trades |", "|---|---:|---:|---:|---:|---:|",
    ...report.results.map((r) => `| ${r.name} | ${pct(r.cr)} | ${pct(r.arr)} | ${r.sharpe == null ? "n/a" : r.sharpe.toFixed(2)} | ${pct(r.mdd)} | ${r.trades} |`),
    "", ...Object.values(report.params).map((p) => `- ${p}`),
  ].join("\n");
}
