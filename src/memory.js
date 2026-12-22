// The memory log (spec 05): each decision appended as made, settled once its
// holding window has traded, with a reflection the next runs read. Same
// markdown format as TradingAgents, so either tool can read the other's log.

import { readFile, rename, writeFile } from "node:fs/promises";
import { addDays, benchmarkFor, todayIST } from "./india.js";
import { invokeText } from "./llm.js";
import { withLock } from "./lock.js";
import { untraded } from "./paper.js";
import { parseRating } from "./agents/rating.js";

const SEPARATOR = "\n\n<!-- ENTRY_END -->\n\n";
const pct = (x) => `${x >= 0 ? "+" : ""}${(x * 100).toFixed(1)}%`;

const read = (path) => readFile(path, "utf8").catch(() => "");

async function replace(path, text) {
  await writeFile(`${path}.tmp`, text);
  await rename(`${path}.tmp`, path);
}

// Every change to the log reads it, edits it and replaces it under the log's
// lock, which a write takes for milliseconds.
const withWriteLock = (path, fn) => withLock(`${path}.lock`, 10_000, fn);

function parse(raw) {
  const lines = raw.trim().split("\n");
  const tag = lines[0]?.trim() ?? "";
  if (!tag.startsWith("[") || !tag.endsWith("]")) return null;
  const f = tag.slice(1, -1).split("|").map((s) => s.trim());
  if (f.length < 4) return null;
  const body = lines.slice(1).join("\n").trim();
  return {
    date: f[0], ticker: f[1], rating: f[2], pending: f[3] === "pending",
    raw: f[3] === "pending" ? null : f[3], alpha: f[4] ?? null, holding: f[5] ?? null,
    resolved: f.slice(6).find((x) => x.startsWith("resolved:"))?.slice(9).trim() ?? null,
    decision: body.match(/DECISION:\n([\s\S]*?)(?=\nREFLECTION:|$)/)?.[1].trim() ?? "",
    reflection: body.match(/REFLECTION:\n([\s\S]*)$/)?.[1].trim() ?? "",
  };
}

export async function loadEntries(path) {
  return (await read(path)).split(SEPARATOR).filter((e) => e.trim()).map(parse).filter(Boolean);
}

// Appends a pending entry; a second decision for the same ticker and date is
// ignored, pending or settled, so it is never counted twice.
export function storeDecision(path, { ticker, tradeDate, decision, rating }) {
  return withWriteLock(path, async () => {
    const text = await read(path);
    if ((await loadEntries(path)).some((e) => e.date === tradeDate && e.ticker === ticker)) return false;
    // A decision quoting the separator would split its own entry in two.
    const body = decision.replaceAll(SEPARATOR.trim(), "<!-- entry end -->");
    await replace(path, `${text}[${tradeDate} | ${ticker} | ${rating || parseRating(decision)} | pending]\n\nDECISION:\n${body}${SEPARATOR}`);
    return true;
  });
}

export function updateWithOutcome(path, { ticker, date, raw, alpha, days, reflection, resolved }) {
  return withWriteLock(path, async () => {
    const blocks = (await read(path)).split(SEPARATOR);
    const i = blocks.findIndex((b) => {
      const tag = b.trim().split("\n")[0]?.trim() ?? "";
      return tag.startsWith(`[${date} | ${ticker} |`) && tag.endsWith("| pending]");
    });
    if (i < 0) return false;
    const lines = blocks[i].trim().split("\n");
    const rating = lines[0].slice(1, -1).split("|")[2].trim();
    const tag = `[${date} | ${ticker} | ${rating} | ${pct(raw)} | ${pct(alpha)} | ${days}d${resolved ? ` | resolved:${resolved}` : ""}]`;
    blocks[i] = `${tag}\n\n${lines.slice(1).join("\n").trimStart()}\n\nREFLECTION:\n${reflection}`;
    await replace(path, blocks.join(SEPARATOR));
    return true;
  });
}

const fullEntry = (e) => [`[${e.date} | ${e.ticker} | ${e.rating} | ${e.raw ?? "n/a"} | ${e.alpha ?? "n/a"} | ${e.holding ?? "n/a"}]`,
  `DECISION:\n${e.decision}`, ...(e.reflection ? [`REFLECTION:\n${e.reflection}`] : [])].join("\n\n");
const lessonOnly = (e) => `[${e.date} | ${e.ticker} | ${e.rating} | ${e.raw ?? "n/a"}]\n` +
  (e.reflection || `${e.decision.slice(0, 300)}${e.decision.length > 300 ? "..." : ""}`);

// Lessons for the Portfolio Manager. A past run reads only outcomes already
// known on its date, so it cannot learn from what had not yet happened.
export async function pastContext(path, ticker, { asOf = null, nSame = 5, nCross = 3 } = {}) {
  let entries = (await loadEntries(path)).filter((e) => !e.pending);
  if (asOf) entries = entries.filter((e) => e.resolved && e.resolved <= asOf);
  const same = [];
  const cross = [];
  // Most recent by decision date, then by ticker: a past-dated run is written
  // after later ones, and sweep cells finish in any order, so the order they
  // were written in must not decide which lessons a run reads.
  const order = (a, b) => (a.date !== b.date ? (a.date < b.date ? 1 : -1) : a.ticker < b.ticker ? -1 : a.ticker > b.ticker ? 1 : 0);
  for (const e of entries.sort(order)) {
    if (e.ticker === ticker && same.length < nSame) same.push(e);
    else if (e.ticker !== ticker && cross.length < nCross) cross.push(e);
  }
  const parts = [];
  if (same.length) parts.push(`Past analyses of ${ticker} (most recent first):`, ...same.map(fullEntry));
  if (cross.length) parts.push("Recent cross-ticker lessons:", ...cross.map(lessonOnly));
  return parts.join("\n\n");
}

// Raw and alpha return over `days` trading days from the first close after the
// run date, or null while that window has not fully traded. A run reads news
// published after its date's close, so entering at that close would score it
// on what it already knew. Closes are read through today, so a window across a
// long halt still settles. The exit date is when the outcome became known, the
// cutoff later runs filter lessons on.
export async function fetchReturns(data, ticker, tradeDate, days, benchmark, cacheDir) {
  const today = todayIST();
  const stock = (await data.closes(ticker, addDays(tradeDate, 1), today, cacheDir)).filter((b) => b.close > 0);
  const bench = (await data.closes(benchmark, addDays(tradeDate, -7), today, cacheDir)).filter((b) => b.close > 0);
  if (stock.length <= days) return null;
  const entry = stock[0];
  const exit = stock[days];
  if (!bench.length || bench.at(-1).date < exit.date) return null;
  // The index on the same two sessions. An older close would set the stock's
  // move against a different stretch of the market, and the result is kept
  // for good, so a session the index lacks (Yahoo late with its close) waits.
  const at = (d) => bench.find((b) => b.date === d)?.close;
  const missing = [entry.date, exit.date].find((d) => at(d) == null);
  if (missing) throw new Error(`${benchmark} has no close for ${missing} yet`);
  const raw = (exit.close - entry.close) / entry.close;
  const benchReturn = (at(exit.date) - at(entry.date)) / at(entry.date);
  // A window that starts or ends on a session the stock did not trade in did
  // not measure the stock; the scorecard leaves it out.
  const stale = [entry, exit].some(untraded);
  return { raw, alpha: raw - benchReturn, days, entered: entry.date, resolved: exit.date, ...(stale && { untraded: true }) };
}

export function reflect(quick, { decision, raw, alpha, benchmark, days }) {
  return invokeText(quick, [
    ["system", "You are a trading analyst reviewing your own past decision now that the outcome is known.\n" +
      `The outcome covers ${days} trading days from the first close after the analysis date, which may be shorter than the horizon the decision was written for.\n` +
      "Write exactly 2-4 sentences of plain prose (no bullets, no headers, no markdown).\n\nCover in order:\n" +
      `1. What the ${days}-day alpha shows about the directional call (cite the figure), and say so plainly if the window is too short to judge the thesis.\n` +
      "2. Which part of the investment thesis this window supports or undercuts.\n3. One concrete lesson to apply to the next similar analysis.\n\n" +
      "Be specific and terse. Your output will be stored verbatim in a memory log and re-read by future analysts, so every word must earn its place."],
    ["human", `Raw return over ${days} trading days: ${pct(raw)}\nAlpha vs ${benchmark}: ${pct(alpha)}\n\nFinal Decision:\n${decision}`],
  ]);
}

// Settles every pending call whose holding window has traded: the outcome
// and a reflection go into the log. The caller holds the settle lock (settle.js).
export async function settleMemory({ path, quick, data, config }) {
  const result = { settled: [], failed: [] };
  for (const e of (await loadEntries(path)).filter((x) => x.pending)) {
    const benchmark = config.benchmark || benchmarkFor(e.ticker);
    let outcome;
    try {
      outcome = await fetchReturns(data, e.ticker, e.date, config.holdingPeriodDays, benchmark, config.cacheDir);
    } catch (error) {
      result.failed.push([e.ticker, e.date, `prices unavailable: ${error.message}`]);
      continue;
    }
    if (!outcome) continue;
    const reflection = await reflect(quick, { decision: e.decision, benchmark, ...outcome }).catch((error) => {
      result.failed.push([e.ticker, e.date, `reflection failed: ${error.message}`]);
      return null;
    });
    if (reflection === "") result.failed.push([e.ticker, e.date, "the model returned an empty reflection"]);
    if (reflection && (await updateWithOutcome(path, { ticker: e.ticker, date: e.date, reflection, ...outcome }))) {
      result.settled.push([e.ticker, e.date]);
    }
  }
  return result;
}
