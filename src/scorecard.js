// The desk's record and how sure it can be of it, for the Calls view, sweep
// summaries and the Portfolio Manager's own record. Pure functions over the
// calls (call.json) and their outcomes (outcomes.jsonl). Intervals are 90%,
// and they use the independent count: calls on one stock whose windows
// overlap share most of their outcome, so they are not separate evidence.

import { DIRECTION, RATINGS, REVIEW, sideOf } from "./agents/rating.js";

const Z = 1.6449; // two-sided 90%
const POWER = 0.8416; // 80%
const COIN = 0.25; // the Brier score of always saying 50%

const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

// A hit rate's range that stays inside 0 to 1 and holds up at small n.
export function wilson(rate, n) {
  if (!(n > 0)) return null;
  const z2 = Z * Z;
  const centre = (rate + z2 / (2 * n)) / (1 + z2 / n);
  const half = (Z * Math.sqrt((rate * (1 - rate)) / n + z2 / (4 * n * n))) / (1 + z2 / n);
  return [Math.max(0, centre - half), Math.min(1, centre + half)];
}

// Independent calls needed to tell a hit rate from a coin toss, at 90%
// confidence with 80% power. 60% takes about 150.
export const callsNeeded = (rate) => Math.ceil(((Z * 0.5 + POWER * Math.sqrt(rate * (1 - rate))) / (rate - 0.5)) ** 2);

// The most windows per stock that do not overlap: two runs on one stock and
// date count once, and so do daily calls a week apart scored over a week.
export function independent(rows) {
  const bySymbol = Map.groupBy(rows, (r) => r.symbol);
  let n = 0;
  for (const list of bySymbol.values()) {
    let free = "";
    for (const r of list.toSorted((a, b) => (a.resolved < b.resolved ? -1 : 1))) {
      if (r.entered > free) {
        n++;
        free = r.resolved;
      }
    }
  }
  return n;
}

const ranks = (xs) => {
  const order = xs.map((x, i) => [x, i]).sort((a, b) => a[0] - b[0]);
  const out = [];
  for (let i = 0; i < order.length;) {
    let j = i;
    while (j + 1 < order.length && order[j + 1][0] === order[i][0]) j++;
    for (let k = i; k <= j; k++) out[order[k][1]] = (i + j) / 2;
    i = j + 1;
  }
  return out;
};

function pearson(xs, ys) {
  const mx = mean(xs);
  const my = mean(ys);
  const cov = xs.reduce((s, x, i) => s + (x - mx) * (ys[i] - my), 0);
  const sx = Math.sqrt(xs.reduce((s, x) => s + (x - mx) ** 2, 0));
  const sy = Math.sqrt(ys.reduce((s, y) => s + (y - my) ** 2, 0));
  return sx && sy ? cov / (sx * sy) : null;
}

// Whether the stated chances of beating the index came true as often as
// stated: Brier score against a coin toss, five reliability bins, and the
// rank correlation of the chance with the alpha that followed.
function calibration(rows) {
  const scored = rows.filter((r) => r.beatProbability != null && r.days === r.horizonDays);
  if (!scored.length) return null;
  const beat = scored.map((r) => (r.alpha > 0 ? 1 : 0));
  const chance = scored.map((r) => r.beatProbability);
  // Each chance in one fifth of 0 to 1; 1 itself goes in the top one.
  const binOf = (p) => Math.min(4, Math.floor(p * 5 + 1e-9));
  const bins = [0, 1, 2, 3, 4].map((b) => {
    const inBin = chance.map((p, i) => i).filter((i) => binOf(chance[i]) === b);
    return { from: b / 5, to: (b + 1) / 5, n: inBin.length, chance: inBin.length ? mean(inBin.map((i) => chance[i])) : null, beat: inBin.length ? mean(inBin.map((i) => beat[i])) : null };
  });
  return {
    n: scored.length, independent: independent(scored),
    brier: mean(chance.map((p, i) => (p - beat[i]) ** 2)), coin: COIN,
    meanChance: mean(chance), beatRate: mean(beat), bins,
    spearman: scored.length > 2 ? pearson(ranks(chance), ranks(scored.map((r) => r.alpha))) : null,
  };
}

// A call is scored on its view, or on its rating's lean before views
// (sideOf): following it is long the stock against the index for a view that
// it beats the index, short for one that it lags.
function record(rows, roundTrip) {
  const directional = rows.filter((r) => sideOf(r));
  const n = independent(directional);
  const hits = directional.map((r) => (r.alpha * sideOf(r) > 0 ? 1 : 0));
  const edges = directional.map((r) => r.alpha * sideOf(r));
  let edge = null;
  if (edges.length) {
    const m = mean(edges);
    const sd = edges.length > 1 ? Math.sqrt(edges.reduce((s, e) => s + (e - m) ** 2, 0) / (edges.length - 1)) : null;
    // `net` pays a round trip of charges on every call it follows.
    edge = { mean: m, net: m - roundTrip, range: sd != null && n > 1 ? [m - (Z * sd) / Math.sqrt(n), m + (Z * sd) / Math.sqrt(n)] : null };
  }
  // What rules that need no model would have made on the same calls: long
  // every stock against the index, short every one (saying lag to everything),
  // and follow its lead or lag over the same number of sessions before the call.
  const lead = rows.filter((r) => r.prior != null);
  const baselines = rows.length ? {
    alwaysLong: mean(rows.map((r) => r.alpha)), alwaysShort: -mean(rows.map((r) => r.alpha)),
    momentum: lead.length ? mean(lead.map((r) => Math.sign(r.prior) * r.alpha)) : null, momentumCalls: lead.length,
  } : null;
  const rate = hits.length ? mean(hits) : null;
  return {
    calls: rows.length, independent: independent(rows),
    hit: rate == null ? null : { rate, calls: hits.length, independent: n, range: wilson(rate, n) },
    edge, baselines,
    byRating: [...RATINGS, REVIEW].map((rating) => {
      const mine = rows.filter((r) => r.rating === rating);
      if (!mine.length) return null;
      const dir = DIRECTION[rating];
      return { rating, n: mine.length, hitRate: dir ? mean(mine.map((r) => (r.alpha * dir > 0 ? 1 : 0))) : null, meanAlpha: mean(mine.map((r) => r.alpha)) };
    }).filter(Boolean),
    calibration: calibration(rows),
    needed: callsNeeded(rate > 0.5 && rate < 1 ? rate : 0.6),
  };
}

const SAMPLES = [["out", true], ["in", false], ["unknown", null]];

const pairOf = (c) => [c.models?.quick, c.models?.deep].filter(Boolean).join(" + ") || "unknown";

// Why the record leaves a call, merged with one of its outcomes, out: an
// analyst wrote its report with no data (call.blind: the tool analysts with no
// call in the run's tool log, written into the 64 calls saved up to 12
// November 2026, 27 of them non-empty; a later run stops instead, in
// toolLoop), or the window's entry or
// exit session is one the stock did not trade in (outcome.untraded), where its
// close was a stale one. Null for a call the record scores.
export const leftOut = (row) => (row.blind?.length ? "blind" : row.untraded ? "untraded" : null);

// The record over `days` sessions, split by whether each call could have been
// informed by its models remembering what followed (call.outOfSample), and,
// out of sample, by the models that made it, less what leftOut leaves out.
export function scorecard(calls, outcomes, days, { costBps = 0 } = {}) {
  const roundTrip = (2 * costBps) / 1e4;
  const scored = new Map(outcomes.filter((o) => o.days === days).map((o) => [o.runId, o]));
  const all = calls.filter((c) => scored.has(c.runId)).map((c) => ({ ...c, ...scored.get(c.runId) }));
  const rows = all.filter((r) => !leftOut(r));
  const count = (why) => all.filter((r) => leftOut(r) === why).length;
  const sample = (c) => c.outOfSample ?? null;
  const out = rows.filter((r) => sample(r) === true);
  return {
    days, pending: calls.length - all.length, left: { blind: count("blind"), untraded: count("untraded") },
    ...Object.fromEntries(SAMPLES.map(([key, value]) => [key, record(rows.filter((r) => sample(r) === value), roundTrip)])),
    byModels: [...Map.groupBy(out, pairOf)].map(([models, mine]) => {
      const r = record(mine, roundTrip);
      return { models, calls: r.calls, independent: r.independent, hit: r.hit, edge: r.edge };
    }).sort((a, b) => b.calls - a.calls),
  };
}

const signed = (x) => `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(1)}%`;
const whole = (x) => `${Math.round(x * 100)}%`;

// The Portfolio Manager's own record as of a run's date, from outcomes known
// by then only, so a past-dated run cannot learn from what had not happened.
// Empty until there are `min` independent out-of-sample calls: fewer would
// teach the manager noise.
export function recordNote(calls, outcomes, { asOf, days, costBps = 0, min = 10 }) {
  const known = outcomes.filter((o) => o.resolved <= asOf);
  const { out } = scorecard(calls, known, days, { costBps });
  if (!out.hit || out.hit.independent < min) return "";
  const lines = [
    `Your record as of ${asOf}, from ${out.hit.independent} independent out-of-sample calls scored over ${days} sessions:`,
    `- The direction was right ${whole(out.hit.rate)} of the time (90% range ${whole(out.hit.range[0])} to ${whole(out.hit.range[1])}); following the calls beat the index by ${signed(out.edge.mean)} a call${out.edge.range ? ` (90% range ${signed(out.edge.range[0])} to ${signed(out.edge.range[1])})` : ""}, ${signed(out.edge.net)} after charges; holding every stock long would have made ${signed(out.baselines.alwaysLong)}.`,
  ];
  const c = out.calibration;
  if (c && c.independent >= min) {
    lines.push(`- Your stated chances of beating the index averaged ${whole(c.meanChance)}, and ${whole(c.beatRate)} of those stocks did. Their Brier score is ${c.brier.toFixed(3)} against ${c.coin} for always saying 50%${c.brier > c.coin ? ", so state chances nearer 50% unless the evidence is strong" : ""}.`);
  }
  return lines.join("\n");
}

// Calls joined with their outcome over `days`, by run.
const scoredRows = ({ calls, outcomes }, days) => {
  const byRun = new Map(outcomes.filter((o) => o.days === days).map((o) => [o.runId, o]));
  return new Map(calls.filter((c) => byRun.has(c.runId)).map((c) => [c.runId, { ...c, ...byRun.get(c.runId) }]));
};
// Following a call against the index; an In line view, or before views a
// Hold or an unread rating, takes no position.
const edgeOf = (r) => sideOf(r) * r.alpha;

// Two versions of the firm on the same cells: each cell's edge under the
// variant less its edge under the base, with a 90% range on the independent
// count. A pair shares the stock, the date and the market, so the difference
// carries far less noise than either record does alone.
export function compare(base, variant, days) {
  const b = scoredRows(base, days);
  const v = scoredRows(variant, days);
  const pairs = [...b.keys()].filter((id) => v.has(id)).map((id) => [b.get(id), v.get(id)]);
  if (!pairs.length) return { cells: 0 };
  const diffs = pairs.map(([x, y]) => edgeOf(y) - edgeOf(x));
  const n = independent(pairs.map(([x]) => x));
  const m = mean(diffs);
  const sd = diffs.length > 1 ? Math.sqrt(diffs.reduce((s, d) => s + (d - m) ** 2, 0) / (diffs.length - 1)) : null;
  const right = (rows) => {
    const directional = rows.filter((r) => sideOf(r));
    return directional.length ? mean(directional.map((r) => (edgeOf(r) > 0 ? 1 : 0))) : null;
  };
  const stated = pairs.filter(([x, y]) => x.beatProbability != null && y.beatProbability != null && x.days === x.horizonDays);
  const brier = (pick) => mean(stated.map((p) => (pick(p).beatProbability - (pick(p).alpha > 0 ? 1 : 0)) ** 2));
  return {
    cells: pairs.length, independent: n, changed: pairs.filter(([x, y]) => x.rating !== y.rating).length,
    edge: { base: mean(pairs.map(([x]) => edgeOf(x))), variant: mean(pairs.map(([, y]) => edgeOf(y))) },
    difference: { mean: m, range: sd != null && n > 1 ? [m - (Z * sd) / Math.sqrt(n), m + (Z * sd) / Math.sqrt(n)] : null },
    right: { base: right(pairs.map(([x]) => x)), variant: right(pairs.map(([, y]) => y)) },
    brier: stated.length ? { base: brier(([x]) => x), variant: brier(([, y]) => y), n: stated.length } : null,
  };
}

// How often repeated samples of one cell agree, over cells every sample ran:
// on the rating, and on the side (bullish, bearish or neither).
export function stability(samples) {
  const ratings = new Map();
  for (const calls of samples) for (const c of calls) ratings.set(c.runId, [...(ratings.get(c.runId) ?? []), c.rating]);
  const full = [...ratings.values()].filter((r) => r.length === samples.length);
  if (!full.length) return { cells: 0 };
  const same = (r, key) => new Set(r.map(key)).size === 1;
  return {
    cells: full.length, samples: samples.length,
    sameRating: mean(full.map((r) => (same(r, (x) => x) ? 1 : 0))),
    sameSide: mean(full.map((r) => (same(r, (x) => DIRECTION[x] ?? 0) ? 1 : 0))),
  };
}
