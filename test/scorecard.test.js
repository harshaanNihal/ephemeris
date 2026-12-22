import test from "node:test";
import assert from "node:assert/strict";
import { callsNeeded, independent, scorecard, wilson } from "../src/scorecard.js";

const near = (a, b, tol = 1e-4) => assert.ok(Math.abs(a - b) < tol, `${a} is not ${b}`);

test("the hit rate's range is the 90% Wilson interval", () => {
  // Reference values from Python's statistics.NormalDist and the Wilson formula.
  const [lo, hi] = wilson(0.5, 10);
  near(lo, 0.26930);
  near(hi, 0.73070);
  const [lo9, hi9] = wilson(0.9, 10);
  near(lo9, 0.65228);
  near(hi9, 0.97737);
  assert.equal(wilson(0.5, 0), null);
});

test("telling 60% from a coin toss takes about 150 independent calls", () => {
  assert.equal(callsNeeded(0.6), 153);
  assert.ok(callsNeeded(0.7) < 40);
});

test("overlapping windows on one stock count once; other stocks count apart", () => {
  const w = (symbol, entered, resolved) => ({ symbol, entered, resolved });
  assert.equal(independent([
    w("TCS.NS", "2026-10-01", "2026-10-08"), w("TCS.NS", "2026-10-01", "2026-10-08"), // two runs, one date
    w("TCS.NS", "2026-10-02", "2026-10-09"), w("TCS.NS", "2026-10-05", "2026-10-12"), // a daily sweep
    w("TCS.NS", "2026-10-09", "2026-10-16"), w("TCS.NS", "2026-10-13", "2026-10-20"),
    w("INFY.NS", "2026-10-01", "2026-10-08"),
  ]), 3);
});

const call = (runId, rating, beatProbability, outOfSample = true) => ({ runId, symbol: runId.split("/")[0], rating, beatProbability, horizonDays: 5, outOfSample });
const outcome = (runId, entered, resolved, alpha, days = 5) => ({ runId, days, entered, resolved, raw: alpha, alpha });

test("the record splits calls by sample and scores direction, edge and calibration", () => {
  const calls = [
    call("A.NS/1", "Buy", 0.7), call("B.NS/1", "Buy", 0.6), call("C.NS/1", "Sell", 0.3),
    call("D.NS/1", "Hold", 0.5), call("E.NS/1", "Sell", 0.2, false), call("F.NS/1", "Buy", 0.9),
  ];
  const outcomes = [
    outcome("A.NS/1", "2026-10-01", "2026-10-08", 0.02), outcome("B.NS/1", "2026-10-01", "2026-10-08", -0.01),
    outcome("C.NS/1", "2026-10-01", "2026-10-08", -0.03), outcome("D.NS/1", "2026-10-01", "2026-10-08", 0.01),
    outcome("E.NS/1", "2026-10-01", "2026-10-08", 0.05), outcome("A.NS/1", "2026-10-01", "2026-11-02", 0.04, 21),
  ];
  const card = scorecard(calls, outcomes, 5);
  assert.equal(card.pending, 1);
  assert.deepEqual([card.out.calls, card.in.calls, card.unknown.calls], [4, 1, 0]);

  const out = card.out;
  assert.deepEqual([out.hit.calls, out.hit.independent], [3, 3]);
  near(out.hit.rate, 2 / 3);
  near(out.edge.mean, (0.02 - 0.01 + 0.03) / 3);
  assert.deepEqual(out.byRating.map((r) => [r.rating, r.n]), [["Buy", 2], ["Hold", 1], ["Sell", 1]]);
  assert.equal(out.byRating.find((r) => r.rating === "Hold").hitRate, null);

  const c = out.calibration;
  assert.equal(c.n, 4);
  near(c.brier, ((0.7 - 1) ** 2 + (0.6 - 0) ** 2 + (0.3 - 0) ** 2 + (0.5 - 1) ** 2) / 4);
  near(c.meanChance, 0.525);
  near(c.beatRate, 0.5);
  assert.deepEqual(c.bins.map((b) => b.n), [0, 1, 1, 2, 0]);
  near(c.spearman, 0.8);

  assert.equal(scorecard(calls, outcomes, 21).out.calls, 1);
});

test("an empty record says so instead of inventing figures", () => {
  const card = scorecard([call("A.NS/1", "Buy", 0.6)], [], 5);
  assert.deepEqual([card.pending, card.out.calls, card.out.hit, card.out.edge, card.out.calibration, card.out.needed], [1, 0, null, null, null, 153]);
});

test("the manager's record counts only outcomes known by the run's date", async () => {
  const { recordNote } = await import("../src/scorecard.js");
  const calls = Array.from({ length: 12 }, (_, i) => call(`S${i}.NS/1`, "Buy", 0.6));
  const outcomes = calls.map((c, i) => outcome(c.runId, "2026-10-01", "2026-10-08", i % 3 ? 0.01 : -0.01));
  assert.match(recordNote(calls, outcomes, { asOf: "2026-10-08", days: 5 }), /^Your record as of 2026-10-08, from 12 independent/);
  assert.equal(recordNote(calls, outcomes, { asOf: "2026-10-07", days: 5 }), "");
});

test("variants are compared cell by cell against the base", async () => {
  const { compare } = await import("../src/scorecard.js");
  const cells = [["A.NS/1", 0.02], ["B.NS/1", -0.01], ["C.NS/1", 0.03], ["D.NS/1", -0.02]];
  const tree = (ratings) => ({
    calls: cells.map(([runId], i) => call(runId, ratings[i], 0.6)),
    outcomes: cells.map(([runId, alpha]) => outcome(runId, "2026-10-01", "2026-10-08", alpha)),
  });
  const base = tree(["Buy", "Buy", "Hold", "Sell"]);
  const variant = tree(["Buy", "Sell", "Buy", "Sell"]);
  const c = compare(base, variant, 5);
  assert.deepEqual([c.cells, c.independent, c.changed], [4, 4, 2]);
  // Base edges +2, -1, 0, +2; variant +2, +1, +3, +2: differences 0, +2, +3, 0.
  near(c.edge.base, 0.0075);
  near(c.edge.variant, 0.02);
  near(c.difference.mean, 0.0125);
  assert.ok(c.difference.range[0] < c.difference.mean && c.difference.range[1] > c.difference.mean);
  near(c.right.base, 2 / 3);
  near(c.right.variant, 1);
  assert.equal(compare(base, { calls: [], outcomes: [] }, 5).cells, 0);
});

test("repeated samples of a cell agree on the rating or only on the side", async () => {
  const { stability } = await import("../src/scorecard.js");
  const sample = (ratings) => ratings.map((rating, i) => ({ runId: `S${i}.NS/1`, rating }));
  const s = stability([sample(["Buy", "Hold", "Sell"]), sample(["Overweight", "Hold", "Sell"]), sample(["Buy", "Hold"])]);
  assert.deepEqual([s.cells, s.samples], [2, 3]);
  near(s.sameRating, 0.5);
  near(s.sameSide, 1);
});

test("the edge is also given after a round trip of charges, beside two rules that need no model", () => {
  const call = (id, rating) => ({ runId: id, symbol: id, asOf: "2026-10-01", rating, outOfSample: true });
  const outcome = (id, alpha, prior) => ({ runId: id, days: 5, entered: "2026-10-02", resolved: "2026-10-09", raw: alpha, alpha, prior });
  const calls = [call("A.NS", "Buy"), call("B.NS", "Sell"), call("C.NS", "Hold")];
  const { out } = scorecard(calls, [outcome("A.NS", 0.02, 0.01), outcome("B.NS", -0.01, 0.03), outcome("C.NS", 0.005, null)], 5, { costBps: 12 });
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-12, `${a} vs ${b}`);
  near(out.edge.mean, 0.015);
  near(out.edge.net, 0.015 - 0.0024);
  near(out.baselines.alwaysLong, 0.015 / 3);
  near(out.baselines.momentum, (0.02 - 0.01) / 2);
  assert.equal(out.baselines.momentumCalls, 2);
});

test("the record scores views, leaves out blind calls and untraded windows, and splits by models", () => {
  const pair = (quick, deep) => ({ provider: "claude-code", quick, deep });
  const calls = [
    { ...call("A.NS/1", "Sell", 0.4), view: "Outperform", models: pair("haiku", "sonnet") },
    { ...call("B.NS/1", "Sell", 0.3), view: "Underperform", models: pair("haiku", "sonnet") },
    { ...call("C.NS/1", "Sell", 0.5), view: "In line", models: pair("haiku", "sonnet") },
    { ...call("D.NS/1", "Buy", 0.6), models: pair("sonnet", "opus") },
    { ...call("E.NS/1", "Sell", 0.3), blind: ["market"], models: pair("sonnet", "opus") },
    { ...call("F.NS/1", "Sell", 0.3), models: pair("sonnet", "opus") },
  ];
  const outcomes = [
    outcome("A.NS/1", "2026-11-02", "2026-11-09", 0.04), outcome("B.NS/1", "2026-11-02", "2026-11-09", 0.02),
    outcome("C.NS/1", "2026-11-02", "2026-11-09", 0.01), outcome("D.NS/1", "2026-11-02", "2026-11-09", 0.03),
    outcome("E.NS/1", "2026-11-02", "2026-11-09", -0.05), { ...outcome("F.NS/1", "2026-11-02", "2026-11-09", -0.06), untraded: true },
  ];
  const card = scorecard(calls, outcomes, 5);
  assert.deepEqual(card.left, { blind: 1, untraded: 1 });
  // A's Sell with an Outperform view was right; B's Underperform was wrong; C's In line takes no side; D has no view, so its Buy counts.
  assert.equal(card.out.calls, 4);
  assert.equal(card.out.hit.calls, 3);
  near(card.out.hit.rate, 2 / 3);
  near(card.out.baselines.alwaysShort, -0.025);
  assert.deepEqual(card.byModels.map((m) => [m.models, m.calls, m.hit.calls]), [["haiku + sonnet", 3, 2], ["sonnet + opus", 1, 1]]);
});
