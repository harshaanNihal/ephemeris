import test from "node:test";
import assert from "node:assert/strict";
import { adjustAsOf, repairSplits, stitchRecent } from "../src/data/yahoo.js";

// Yahoo's own record of RELIANCE's 1:1 bonus (fetched 2026-11-04): a 2:1 split
// on 2024-10-28, with every earlier bar already halved. Closes are Yahoo's.
const splits = [{ date: "2024-10-28", ratio: 2 }];
const bars = [
  { date: "2024-10-01", open: 1480.65, high: 1487.95, low: 1462.82, close: 1464.82, volume: 16431642 },
  { date: "2024-10-25", open: 1343.5, high: 1344.42, low: 1322.32, close: 1327.85, volume: 18597496 },
  { date: "2024-10-28", open: 1337, high: 1341.42, low: 1310.78, close: 1334.35, volume: 10824350 },
];

test("a run dated before a bonus sees prices as quoted then", () => {
  const seen = adjustAsOf(bars, splits, "2024-10-25");
  assert.deepEqual(seen.map((b) => b.close), [2929.64, 2655.7]);
  assert.deepEqual(seen.map((b) => b.volume), [8215821, 9298748]);
});

test("a run dated on or after the bonus sees the adjusted series", () => {
  assert.deepEqual(adjustAsOf(bars, splits, "2024-10-28").map((b) => b.close), [1464.82, 1327.85, 1334.35]);
  assert.deepEqual(adjustAsOf(bars, splits, "2026-11-03"), bars);
});

import { servable } from "../src/data/fundamentals.js";

test("a quarter past its run date but before its LODR deadline is named, not silently dropped", () => {
  const rows = [{ periodEnd: "2026-09-30" }, { periodEnd: "2026-06-30" }];
  const { rows: shown, held } = servable(rows, "2026-11-03");
  assert.deepEqual(shown.map((r) => r.periodEnd), ["2026-06-30"]);
  assert.match(held, /ended 2026-09-30 \(due by 2026-11-14\).*not a sign of missing or late results/);
  assert.equal(servable(rows, "2026-11-20").held, "");
  assert.deepEqual(servable(rows, "2026-11-03", new Map([["2026-09-30", "2026-10-30"]])).rows.length, 2);
});

import { sigFigures } from "../src/india.js";

test("a penny stock's indicators keep their sign and digits", () => {
  assert.equal(sigFigures(-0.0041546), "-0.0041546");
  assert.equal(sigFigures(1.26), "1.26");
  assert.equal(sigFigures(2175.3), "2175.30");
  assert.equal(sigFigures(0), "0.00");
  assert.equal(sigFigures(Number.NaN), "N/A");
});

import { oldFigures } from "../src/data/fundamentals.js";

// An SME stock on 22 December 2026, mid-session: the plain symbol had no close
// for the 21st. NSE's own file for that day: O21.30 H22.70 L21.00 C22.35 V17850.
test("an SME stock's missing sessions come from its -SM rows", () => {
  const plain = [{ date: "2026-12-18", open: 21.5, high: 22.2, low: 21.3, close: 21.65, volume: 22500 }];
  const q = (at, open, high, low, close, volume) => ({ date: new Date(at), open, high, low, close, volume });
  const hourly = [q("2026-12-21T06:45Z", 21.3, 22.05, 21, 22, 900), q("2026-12-21T09:45Z", 22.25, 22.3, 22.25, 22.3, 8100), q("2026-12-22T03:45Z", 22.5, 22.5, 21.45, 21.45, 0)];
  const daily = [q("2026-12-22T07:41Z", 22.5, 22.5, 21.25, 21.25, 8400)];
  const quote = { regularMarketTime: new Date("2026-12-22T07:41Z"), regularMarketPreviousClose: 22.35 };
  const [, gap, today] = stitchRecent(plain, { hourly, daily, quote });
  assert.deepEqual(gap, { date: "2026-12-21", open: 21.3, high: 22.35, low: 21, close: 22.35, volume: 9000, source: "hourly", interim: true });
  assert.deepEqual([today.volume, today.interim], [8400, true], "kept out of outcomes and fills until the plain bar comes");
  const real = { ...gap, close: 22.4, source: undefined };
  const [, kept, unreported] = stitchRecent([...plain, real], { hourly, quote });
  assert.equal(kept.close, 22.4, "a real plain bar wins");
  assert.equal(unreported.volume, null, "no hourly volume is not an untraded day");
  const split = [{ date: "2026-12-22", ratio: 2 }];
  assert.deepEqual(stitchRecent(plain, { hourly, quote, splits: split }).map((b) => b.date), ["2026-12-18", "2026-12-22"]);
  const old = [{ ...plain[0], date: "2026-11-02" }];
  assert.deepEqual(stitchRecent(old, { hourly, daily, quote }), old, "an old history is not revived");
  assert.deepEqual(stitchRecent([], { hourly, daily, quote }), []);
  assert.deepEqual(adjustAsOf([{ ...gap, volume: null }], [{ date: "2027-01-05", ratio: 2 }], "2026-12-21")[0].volume, null);
});

// Yahoo's own rows for an SME stock around its 3:1 split in January 2025.
test("a split Yahoo adjusted for only days before it is carried back", () => {
  const bar = (date, open, close, volume) => ({ date, open, high: open, low: close, close, volume });
  const rows = [bar("2025-01-06", 1701, 1700.9, 12100), bar("2025-01-07", 1700, 1771, 8450), bar("2025-01-08", 609.33, 615.77, 31950), bar("2025-01-17", 520, 537.15, 7350)];
  const split = [{ date: "2025-01-17", ratio: 3 }];
  const fixed = repairSplits(rows, split);
  assert.deepEqual(fixed.map((b) => Math.round(b.close)), [567, 590, 616, 537]);
  assert.equal(fixed[1].volume, 25350);
  assert.deepEqual(repairSplits(fixed, split), fixed, "bars already adjusted are left alone");
});

test("an SME stock's statements from years ago are marked old", () => {
  assert.match(oldFigures("EXAMPLE-SM.NS", "2025-03-31", "2026-12-22"), /old, not current/);
  assert.equal(oldFigures("EXAMPLE-SM.NS", "2026-03-31", "2026-12-22"), "");
  assert.equal(oldFigures("INFY.NS", "2025-03-31", "2026-12-22"), "");
});
