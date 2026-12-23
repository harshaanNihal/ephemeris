import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { INDICATORS } from "../src/indicators.js";

// Bars and indicator values produced by the original's own load_ohlcv and
// stockstats for RELIANCE.NS as of 2026-11-03 (spec 08).
const fixture = JSON.parse(readFileSync(new URL("./fixtures/indicators-RELIANCE.NS-2026-11-03.json", import.meta.url)));
const bars = fixture.bars.map(([date, open, high, low, close, volume]) => ({ date, open, high, low, close, volume }));

function close(actual, expected, name, i) {
  if (expected === null) return assert.ok(Number.isNaN(actual), `${name}[${i}] should be empty`);
  const tolerance = 1e-8 * Math.max(1, Math.abs(expected));
  assert.ok(Math.abs(actual - expected) <= tolerance, `${name}[${i}]: ${actual} vs original ${expected}`);
}

for (const [name, expected] of Object.entries(fixture.indicators)) {
  test(`${name} matches the original's stockstats values`, () => {
    // stockstats returns MFI as a 0-1 fraction; the port reports it on 0-100.
    const scale = name === "mfi" ? 100 : 1;
    const actual = INDICATORS[name][1](bars).slice(-fixture.tail);
    assert.equal(actual.length, expected.length);
    actual.forEach((v, i) => close(v, expected[i] === null ? null : expected[i] * scale, name, i));
  });
}

test("the snapshot's latest-row values match the original's snapshot text", () => {
  for (const name of ["close_50_sma", "close_200_sma", "rsi", "macd", "macds", "atr"]) {
    const row = fixture.snapshot.match(new RegExp(`\\| ${name} \\| (-?[\\d.]+) \\|`));
    assert.ok(row, `snapshot has ${name}`);
    assert.equal(INDICATORS[name][1](bars).at(-1).toFixed(2), row[1]);
  }
});

test("KDJ matches stockstats over the same bars", () => {
  const reference = JSON.parse(readFileSync(new URL("./fixtures/kdj-RELIANCE.NS-2026-11-03.json", import.meta.url)));
  for (const [name, expected] of Object.entries(reference.indicators)) {
    const actual = INDICATORS[name][1](bars).slice(-reference.tail);
    actual.forEach((v, i) => close(v, expected[i], name, i));
  }
});

test("a window with no reported volume has no VWMA, not a price of zero", async () => {
  const { vwma } = await import("../src/indicators.js");
  const bar = { high: 101, low: 99, close: 100, volume: null };
  assert.ok(Number.isNaN(vwma(Array.from({ length: 20 }, () => bar)).at(-1)));
});
