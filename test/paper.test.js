import test from "node:test";
import assert from "node:assert/strict";
import { fillPending, placeOrder, portfolioContext, updateLedger } from "../src/paper.js";
import { grid, summarize } from "../src/backtest.js";
import { loadConfig, sweepConfig } from "../src/config.js";
import { addDays, todayIST } from "../src/india.js";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const closes = (rows) => ({ closes: async (t, from, to) => (rows[t] ?? []).filter((b) => b.date >= from && b.date <= to) });
const ledger = () => ({ capital: 1_000_000, cash: 1_000_000, positions: {}, orders: [], opened: "2026-10-01" });

test("a Buy fills at the next session's open, in whole shares, after costs", async () => {
  const book = ledger();
  placeOrder(book, { ticker: "TCS.NS", decidedOn: "2026-10-30", rating: "Buy" });
  const data = closes({ "TCS.NS": [{ date: "2026-10-30", open: 3000, close: 3010 }, { date: "2026-11-02", open: 3033, close: 3050 }] });
  const { filled: [fill] } = await fillPending(book, data, { costBps: 12 });
  assert.equal(fill.fillDate, "2026-11-02");
  assert.equal(fill.fillPrice, 3033);
  assert.equal(fill.qty, Math.floor(100_000 / 3033));
  assert.ok(Math.abs(book.cash - (1_000_000 - fill.qty * 3033 * 1.0012)) < 1e-6);
  assert.match(portfolioContext(book, "TCS.NS"), /Current position in TCS\.NS: 32 shares/);
});

test("an order waits while its next session has not traded", async () => {
  const book = ledger();
  placeOrder(book, { ticker: "TCS.NS", decidedOn: "2026-11-02", rating: "Buy" });
  await fillPending(book, closes({ "TCS.NS": [{ date: "2026-11-02", open: 3033, close: 3050 }] }), { costBps: 12 });
  assert.equal(book.orders[0].status, "pending");
});

test("Sell exits a long and never opens a short; Hold places nothing", async () => {
  const book = { ...ledger(), cash: 900_000, positions: { "TCS.NS": { qty: 30, avgPrice: 3000 } } };
  assert.equal(placeOrder(book, { ticker: "TCS.NS", decidedOn: "2026-11-02", rating: "Hold" }), null);
  placeOrder(book, { ticker: "TCS.NS", decidedOn: "2026-11-02", rating: "Sell" });
  placeOrder(book, { ticker: "INFY.NS", decidedOn: "2026-11-02", rating: "Sell" });
  const data = closes({ "TCS.NS": [{ date: "2026-11-03", open: 3100, close: 3100 }], "INFY.NS": [{ date: "2026-11-03", open: 1500, close: 1500 }] });
  await fillPending(book, data, { costBps: 0 });
  assert.equal(book.positions["TCS.NS"], undefined);
  assert.equal(book.positions["INFY.NS"], undefined);
  assert.equal(book.orders.find((o) => o.ticker === "INFY.NS").status, "skipped");
  assert.equal(book.cash, 900_000 + 30 * 3100);
});

test("the backtest grid skips weekends and NSE holidays", () => {
  assert.deepEqual(grid("2026-11-02", "2026-11-12", 1), ["2026-11-02", "2026-11-03", "2026-11-04", "2026-11-05", "2026-11-06", "2026-11-09", "2026-11-11", "2026-11-12"].filter((d) => d <= todayIST()));
  assert.throws(() => grid("2026-11-05", "2026-11-01"), /ends before/);
});

test("a sweep's summary gives its record with its uncertainty and what it does not cover", async () => {
  const home = await mkdtemp(join(tmpdir(), "ephemeris-bt-"));
  const config = sweepConfig(loadConfig({ EPHEMERIS_HOME: home }), "s1");
  const cells = [["2026-10-01", "Buy", 0.02], ["2026-10-08", "Buy", -0.015], ["2026-10-15", "Sell", -0.01], ["2026-10-22", "REVIEW", null]];
  const outcomes = [];
  for (const [date, rating, alpha] of cells) {
    const dir = join(config.resultsDir, "TCS.NS", date);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "call.json"), JSON.stringify({ symbol: "TCS.NS", asOf: date, rating, benchmark: "^NSEI", beatProbability: null, horizonDays: 5, modelsKnowUntil: "2026-09-10", outOfSample: true }));
    if (alpha != null) outcomes.push({ runId: `TCS.NS/${date}`, days: 5, entered: addDays(date, 1), resolved: addDays(date, 6), raw: alpha, alpha });
  }
  await writeFile(config.outcomesPath, outcomes.map((o) => JSON.stringify(o)).join("\n"));
  const text = await summarize(config);
  assert.match(text, /Settled cells: 3 of 4 over 5 sessions; out of sample 3, in sample 0, unknown 0\./);
  assert.match(text, /got the direction right 67% of the time \(90% range \d+% to \d+%, 3 independent\)/);
  assert.match(text, /- Buy: n=2, called the direction 50%, mean alpha \+0\.25%/);
  assert.match(text, /- Sell: n=1, called the direction 100%, mean alpha -1\.00%/);
  assert.match(text, /about \d+ independent calls; this sweep has 3/);
  assert.match(text, /P1 temporal integrity: the models know up to 2026-09-10; 3 of 3 settled cells/);
  assert.match(text, /P4 epistemic calibration: no stated chances to check yet/);
  assert.match(text, /P5 realistic implementation: [^\n]*12 basis points a side/);
});

test("two runs placing orders at once both keep them", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ephemeris-book-"));
  const config = { paperLedgerPath: join(dir, "ledger.json"), paperCapital: 1_000_000, paperCostBps: 12 };
  // Each fill pass waits on prices, so both runs read the book before either saves.
  const slow = { closes: () => new Promise((done) => setTimeout(() => done([]), 30)) };
  await updateLedger(config, slow, (b) => placeOrder(b, { ticker: "TCS.NS", decidedOn: "2026-11-02", rating: "Buy" }));
  await Promise.all(["INFY.NS", "RELIANCE.NS"].map((ticker) =>
    updateLedger(config, slow, (b) => placeOrder(b, { ticker, decidedOn: "2026-11-03", rating: "Buy" }))));
  const { ledger } = await updateLedger(config, slow);
  assert.deepEqual(ledger.orders.map((o) => o.ticker).sort(), ["INFY.NS", "RELIANCE.NS", "TCS.NS"]);
});

test("an order skipped with nothing to trade is saved as skipped, not left pending", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ephemeris-book-"));
  const config = { paperLedgerPath: join(dir, "ledger.json"), paperCapital: 1_000_000, paperCostBps: 12 };
  await updateLedger(config, closes({}), (b) => placeOrder(b, { ticker: "INFY.NS", decidedOn: "2026-11-02", rating: "Sell" }));
  await updateLedger(config, closes({ "INFY.NS": [{ date: "2026-11-03", open: 1500, close: 1500 }] }));
  const saved = JSON.parse(await readFile(config.paperLedgerPath, "utf8"));
  assert.deepEqual(saved.orders.map((o) => [o.status, o.reason]), [["skipped", "already at target"]]);
});

// Prices as quoted each day, with splits and dividends, like data.quoted.
const quotedData = ({ bars = {}, splits = {}, dividends = {} }) => {
  const within = (from, to) => (x) => x.date >= from && x.date <= to;
  return {
    quoted: async (t, from, to) => ({ bars: (bars[t] ?? []).filter(within(from, to)), splits: (splits[t] ?? []).filter(within(from, to)), dividends: (dividends[t] ?? []).filter(within(from, to)) }),
    closes: async (t, from, to) => (bars[t] ?? []).filter(within(from, to)),
  };
};
const day = (date, price, volume = 1e7) => ({ date, open: price, high: price + 1, low: price - 1, close: price, volume });
const flatNifty = ["2026-10-05", "2026-10-06", "2026-10-07", "2026-10-08"].map((d) => day(d, 25000));

test("a split or bonus issue changes the shares held, not the book's value or its equity curve", async () => {
  const { equityCurve, lastClose } = await import("../src/paper.js");
  const book = ledger();
  placeOrder(book, { ticker: "X.NS", decidedOn: "2026-10-01", rating: "Buy" });
  const data = quotedData({
    bars: { "X.NS": [day("2026-10-05", 100), day("2026-10-06", 100), day("2026-10-07", 50), day("2026-10-08", 50)], "^NSEI": flatNifty },
    splits: { "X.NS": [{ date: "2026-10-07", ratio: 2 }] },
  });
  const { acted } = await fillPending(book, data, { costBps: 0, today: "2026-10-08" });
  assert.deepEqual(book.positions["X.NS"], { qty: 2000, avgPrice: 50, opened: "2026-10-05", through: "2026-10-08", lots: [{ date: "2026-10-05", qty: 2000, price: 50 }] });
  assert.deepEqual(acted.map((a) => [a.kind, a.qtyBefore, a.qtyAfter]), [["split", 1000, 2000]]);
  assert.equal(book.cash + 2000 * (await lastClose(data, "X.NS", "2026-10-08")), 1_000_000);
  const curve = await equityCurve(book, data, { today: "2026-10-08" });
  assert.deepEqual(curve.map((p) => p.equity), [1_000_000, 1_000_000, 1_000_000, 1_000_000]);
});

test("a dividend pays the shares held before its ex-date", async () => {
  const book = ledger();
  placeOrder(book, { ticker: "X.NS", decidedOn: "2026-10-01", rating: "Buy" });
  const data = quotedData({ bars: { "X.NS": [day("2026-10-05", 100), day("2026-10-06", 95)] }, dividends: { "X.NS": [{ date: "2026-10-06", amount: 5 }] } });
  await fillPending(book, data, { costBps: 0, today: "2026-10-06" });
  assert.equal(book.cash, 900_000 + 1000 * 5);
  assert.deepEqual(book.actions.map((a) => [a.kind, a.cash]), [["dividend", 5000]]);
  await fillPending(book, data, { costBps: 0, today: "2026-10-06" });
  assert.equal(book.cash, 905_000, "a second pass pays nothing again");
});

test("an order takes at most a tenth of its session's volume, and a session locked at its band does not fill", async () => {
  const book = ledger();
  placeOrder(book, { ticker: "THIN.BO", decidedOn: "2026-10-01", rating: "Buy" });
  const locked = { date: "2026-10-05", open: 120, high: 120, low: 120, close: 120, volume: 900 };
  const data = quotedData({ bars: { "THIN.BO": [locked, day("2026-10-06", 100, 500)] } });
  const { filled: [fill] } = await fillPending(book, data, { costBps: 0, today: "2026-10-06" });
  assert.deepEqual([fill.fillDate, fill.fillPrice, fill.qty, fill.wanted], ["2026-10-06", 100, 50, 1000]);
  assert.match(fill.capped, /10% of the 500 shares/);
});

test("realized gains are taxed at the year's rates: 20% short-term, 12.5% long-term over 1.25 lakh", async () => {
  const { taxSummary } = await import("../src/paper.js");
  const sold = (fillDate, realized, term) => ({ status: "filled", fillDate, realized, term });
  const book = { ...ledger(), orders: [sold("2026-05-04", 100_000, "short"), sold("2026-06-01", 325_000, "long"), sold("2026-03-30", 999_999, "short")] };
  assert.deepEqual(taxSummary(book, "2026-11-06"), { year: "2026-27", shortGains: 100_000, longGains: 325_000, tax: 20_000 + 25_000 });
  const lossy = { ...ledger(), orders: [sold("2026-05-04", -50_000, "short"), sold("2026-06-01", 200_000, "long")] };
  assert.equal(taxSummary(lossy, "2026-11-06").tax, (150_000 - 125_000) * 0.125, "a short-term loss offsets long-term gains");
});

test("an order held at its band fills after a later one, and a dividend between them is paid once on the shares held", async () => {
  const book = { ...ledger(), cash: 990_000, positions: { "HELD.NS": { qty: 100, avgPrice: 100, opened: "2026-09-01", through: "2026-10-02" } } };
  placeOrder(book, { ticker: "LOCK.NS", decidedOn: "2026-10-01", rating: "Buy" });
  placeOrder(book, { ticker: "HELD.NS", decidedOn: "2026-10-02", rating: "Overweight" });
  const band = (date) => ({ date, open: 50, high: 50, low: 50, close: 50, volume: 1e6 });
  const data = quotedData({
    bars: {
      "LOCK.NS": [band("2026-10-02"), band("2026-10-05"), band("2026-10-06"), band("2026-10-07"), day("2026-10-08", 50)],
      "HELD.NS": [day("2026-10-05", 100), day("2026-10-06", 95), day("2026-10-07", 95), day("2026-10-08", 95)],
    },
    dividends: { "HELD.NS": [{ date: "2026-10-06", amount: 5 }] },
  });
  const { filled } = await fillPending(book, data, { costBps: 0, today: "2026-10-08" });
  assert.deepEqual(filled.map((o) => [o.ticker, o.fillDate]), [["HELD.NS", "2026-10-05"], ["LOCK.NS", "2026-10-08"]]);
  const held = book.positions["HELD.NS"].qty;
  assert.equal(held, 600);
  assert.deepEqual(book.actions.map((a) => [a.kind, a.qty, a.cash]), [["dividend", 600, 3000]]);
});

test("a sale's gain is taxed lot by lot, oldest first, and long-term only after more than 12 months", async () => {
  const { taxSummary } = await import("../src/paper.js");
  const book = { ...ledger(), cash: 0, positions: {
    "OLD.NS": { qty: 200, avgPrice: 125, opened: "2025-06-02", through: "2026-11-05", lots: [{ date: "2025-06-02", qty: 100, price: 100 }, { date: "2026-10-01", qty: 100, price: 150 }] },
    "YEAR.NS": { qty: 10, avgPrice: 100, opened: "2025-11-06", through: "2026-11-05" },
  } };
  placeOrder(book, { ticker: "OLD.NS", decidedOn: "2026-11-05", rating: "Sell" });
  placeOrder(book, { ticker: "YEAR.NS", decidedOn: "2026-11-05", rating: "Sell" });
  const data = quotedData({ bars: { "OLD.NS": [day("2026-11-06", 200)], "YEAR.NS": [day("2026-11-06", 120)] } });
  await fillPending(book, data, { costBps: 0, today: "2026-11-06" });
  const gains = (t) => book.orders.find((o) => o.ticker === t).gains;
  assert.deepEqual(gains("OLD.NS"), { short: 5000, long: 10_000 }, "the October lot is short-term, the 2025 one long-term");
  assert.deepEqual(gains("YEAR.NS"), { short: 200, long: 0 }, "exactly a year is not more than 12 months");
  assert.deepEqual(taxSummary(book, "2026-11-06"), { year: "2026-27", shortGains: 5200, longGains: 10_000, tax: 5200 * 0.2 });

  const part = { ...ledger(), cash: 1_000_000, positions: { "OLD.NS": { qty: 200, avgPrice: 125, opened: "2025-06-02", through: "2026-11-05", lots: [{ date: "2025-06-02", qty: 100, price: 100 }, { date: "2026-10-01", qty: 100, price: 150 }] } } };
  placeOrder(part, { ticker: "OLD.NS", decidedOn: "2026-11-05", rating: "Underweight" });
  await fillPending(part, quotedData({ bars: { "OLD.NS": [day("2026-11-06", 200)] } }), { costBps: 0, today: "2026-11-06" });
  assert.deepEqual(part.positions["OLD.NS"].lots, [{ date: "2026-10-01", qty: 100, price: 150 }], "a trim sells the oldest lot");
  assert.equal(part.positions["OLD.NS"].avgPrice, 150);
});

test("a split listed before its session's bar arrives is applied on a later pass, not lost", async () => {
  const held = { qty: 100, avgPrice: 100, opened: "2026-10-01", through: "2026-10-05" };
  const book = { ...ledger(), positions: { "X.NS": { ...held } } };
  const bars = { "X.NS": [day("2026-10-05", 100)] };
  const data = quotedData({ bars, splits: { "X.NS": [{ date: "2026-10-06", ratio: 2 }] } });
  await fillPending(book, data, { costBps: 0, today: "2026-10-07" });
  assert.deepEqual(book.positions["X.NS"], held, "no bar yet: nothing moves");
  bars["X.NS"].push(day("2026-10-06", 50));
  await fillPending(book, data, { costBps: 0, today: "2026-10-07" });
  assert.deepEqual([book.positions["X.NS"].qty, book.positions["X.NS"].through], [200, "2026-10-06"]);
});

test("a late bar still fills a held stock's order at its own session's open", async () => {
  const book = { ...ledger(), positions: { "X.NS": { qty: 100, avgPrice: 100, opened: "2026-10-01", through: "2026-10-05" } } };
  placeOrder(book, { ticker: "X.NS", decidedOn: "2026-10-05", rating: "Sell" });
  const bars = { "X.NS": [day("2026-10-05", 100)] };
  const data = quotedData({ bars });
  await fillPending(book, data, { costBps: 0, today: "2026-10-07" });
  assert.deepEqual([book.orders[0].status, book.positions["X.NS"].through], ["pending", "2026-10-05"]);
  bars["X.NS"].push(day("2026-10-06", 110), day("2026-10-07", 120), day("2026-10-08", 130));
  const { filled: [fill] } = await fillPending(book, data, { costBps: 0, today: "2026-10-08" });
  assert.deepEqual([fill.fillDate, fill.fillPrice, fill.qty], ["2026-10-06", 110, -100]);
});

test("a late order fills when nothing has happened to its stock since", async () => {
  const book = { ...ledger(), positions: { "X.NS": { qty: 100, avgPrice: 100, opened: "2026-10-01", through: "2026-10-07" } } };
  placeOrder(book, { ticker: "X.NS", decidedOn: "2026-10-05", rating: "Sell" });
  const { filled } = await fillPending(book, quotedData({ bars: { "X.NS": [day("2026-10-06", 100), day("2026-10-07", 100)] } }), { costBps: 0, today: "2026-10-07" });
  assert.deepEqual(filled.map((o) => [o.fillDate, o.qty]), [["2026-10-06", -100]]);
});

test("a late order for a stock held through a split and since sold is skipped", async () => {
  const book = ledger();
  const data = quotedData({ bars: { "X.NS": [day("2026-10-05", 100), day("2026-10-06", 100), day("2026-10-07", 50), day("2026-10-08", 50)] }, splits: { "X.NS": [{ date: "2026-10-07", ratio: 2 }] } });
  placeOrder(book, { ticker: "X.NS", decidedOn: "2026-10-04", rating: "Buy" });
  placeOrder(book, { ticker: "X.NS", decidedOn: "2026-10-07", rating: "Sell" });
  await fillPending(book, data, { costBps: 0, today: "2026-10-08" });
  assert.equal(book.positions["X.NS"], undefined);
  placeOrder(book, { ticker: "X.NS", decidedOn: "2026-10-05", rating: "Buy" });
  await fillPending(book, data, { costBps: 0, today: "2026-10-08" });
  assert.deepEqual([book.orders[2].status, book.cash, book.actions.length], ["skipped", 1_000_000, 1]);
});

test("a late order is skipped when its held stock has paid a dividend since, and nothing is replayed", async () => {
  const held = { qty: 100, avgPrice: 100, opened: "2026-10-01", through: "2026-10-07" };
  const book = { ...ledger(), positions: { "X.NS": { ...held } }, actions: [{ ticker: "X.NS", date: "2026-10-07", kind: "dividend", amount: 5, qty: 100, cash: 500 }] };
  placeOrder(book, { ticker: "X.NS", decidedOn: "2026-10-05", rating: "Sell" });
  const data = quotedData({ bars: { "X.NS": [day("2026-10-06", 100), day("2026-10-07", 100)] }, dividends: { "X.NS": [{ date: "2026-10-07", amount: 5 }] } });
  const { filled } = await fillPending(book, data, { costBps: 0, today: "2026-10-07" });
  assert.deepEqual(filled, []);
  assert.equal(book.orders[0].status, "skipped");
  assert.match(book.orders[0].reason, /2026-10-06.*already.*2026-10-07/);
  assert.equal(book.orders[0].fillDate, undefined);
  assert.equal(book.cash, 1_000_000);
  assert.deepEqual(book.positions["X.NS"], held);
});

// What the book should come to is the same history with the event listed on time.
const lateAndOnTime = async (events) => {
  const bars = { "X.NS": [day("2026-10-05", 100), day("2026-10-06", 100), day("2026-10-07", 50), day("2026-10-08", 50), day("2026-10-09", 60)] };
  const run = async (listedFrom) => {
    const book = ledger();
    placeOrder(book, { ticker: "X.NS", decidedOn: "2026-10-04", rating: "Buy" });
    for (const today of ["2026-10-05", "2026-10-06", "2026-10-07", "2026-10-08", "2026-10-09", "2026-10-09"]) {
      const until = Object.fromEntries(Object.entries(bars).map(([t, b]) => [t, b.filter((x) => x.date <= today)]));
      await fillPending(book, quotedData({ bars: until, ...(today >= listedFrom && events) }), { costBps: 0, today });
    }
    return book;
  };
  return [await run("2026-10-09"), await run("2026-10-05")];
};

test("a split or dividend listed after its session's bar is still applied, once", async () => {
  const [late, onTime] = await lateAndOnTime({ splits: { "X.NS": [{ date: "2026-10-07", ratio: 2 }] }, dividends: { "X.NS": [{ date: "2026-10-08", amount: 5 }] } });
  assert.deepEqual([onTime.positions["X.NS"].qty, onTime.cash], [2000, 910_000]);
  assert.deepEqual([late.positions, late.cash, late.actions], [onTime.positions, onTime.cash, onTime.actions]);
});

test("a dividend listed after the stock was sold pays the shares held before its ex-date", async () => {
  const book = { ...ledger(), orders: [
    { ticker: "X.NS", decidedOn: "2026-10-02", status: "filled", fillDate: "2026-10-05", fillPrice: 100, qty: 100, fee: 0 },
    { ticker: "X.NS", decidedOn: "2026-10-07", status: "filled", fillDate: "2026-10-08", fillPrice: 100, qty: -100, fee: 0 }] };
  const data = quotedData({ bars: { "X.NS": [day("2026-10-08", 100)] }, dividends: { "X.NS": [{ date: "2026-10-07", amount: 5 }] } });
  for (const pass of [1, 2]) await fillPending(book, data, { costBps: 0, today: "2026-10-09" });
  assert.deepEqual([book.cash, book.actions.length, book.positions], [1_000_500, 1, {}]);
});

const filled = (fillDate, qty, fillPrice, rest) => ({ ticker: "X.NS", decidedOn: addDays(fillDate, -1), status: "filled", fillDate, fillPrice, qty, fee: 0, ...rest });

test("two splits leave the lots adding up to the shares held", async () => {
  const lots = [{ date: "2026-10-01", qty: 1, price: 100 }, { date: "2026-10-02", qty: 6, price: 100 }];
  const book = { ...ledger(), positions: { "X.NS": { qty: 7, avgPrice: 100, opened: "2026-10-01", through: "2026-10-05", lots } } };
  const data = quotedData({ bars: { "X.NS": [day("2026-10-09", 42)] }, splits: { "X.NS": [{ date: "2026-10-07", ratio: 1.2 }, { date: "2026-10-09", ratio: 2 }] } });
  await fillPending(book, data, { costBps: 0, today: "2026-10-09" });
  const held = book.positions["X.NS"];
  assert.equal(held.qty, 16);
  assert.ok(Math.abs(held.lots.reduce((s, l) => s + l.qty, 0) - 16) < 1e-9);
});

test("a sold stock with no prices does not stop another's order", async () => {
  const book = { ...ledger(), orders: [filled("2026-10-05", 10, 100, { ticker: "GONE.BO" }), filled("2026-10-06", -10, 100, { ticker: "GONE.BO" })] };
  placeOrder(book, { ticker: "X.NS", decidedOn: "2026-10-07", rating: "Buy" });
  const source = quotedData({ bars: { "X.NS": [day("2026-10-08", 100)] } });
  const data = { ...source, quoted: async (t, ...rest) => { if (t === "GONE.BO") throw new Error("no data"); return source.quoted(t, ...rest); } };
  assert.equal((await fillPending(book, data, { costBps: 0, today: "2026-10-08" })).filled.length, 1);
});

test("a late dividend is paid whatever order two fills of one day stand in, and leaves earlier sales alone", async () => {
  const sale = filled("2026-10-07", -100, 120, { decidedOn: "2026-10-06", realized: 1, gains: { short: 1, long: 0 } });
  const book = { ...ledger(), positions: { "X.NS": { qty: 50, avgPrice: 100, opened: "2026-10-08", through: "2026-10-12" } },
    orders: [sale, filled("2026-10-07", 100, 100, { decidedOn: "2026-10-05" }), filled("2026-10-08", 50, 100)] };
  await fillPending(book, quotedData({ bars: { "X.NS": [day("2026-10-12", 100)] }, dividends: { "X.NS": [{ date: "2026-10-10", amount: 5 }] } }), { costBps: 0, today: "2026-10-12" });
  assert.deepEqual([book.cash, book.positions["X.NS"].qty, book.orders[0].realized], [1_000_250, 50, 1]);
});

test("a dividend Yahoo restates to another date and amount is not paid twice", async () => {
  const book = { ...ledger(), positions: { "X.NS": { qty: 100, avgPrice: 100, opened: "2026-10-01", through: "2026-10-12" } }, orders: [filled("2026-10-01", 100, 100)],
    actions: [{ ticker: "X.NS", date: "2026-10-10", kind: "dividend", amount: 5, qty: 100, cash: 500 }] };
  await fillPending(book, quotedData({ bars: { "X.NS": [day("2026-10-12", 100)] }, dividends: { "X.NS": [{ date: "2026-10-11", amount: 5.1 }] } }), { costBps: 0, today: "2026-10-12" });
  assert.deepEqual([book.cash, book.actions.length], [1_000_000, 1]);
});

test("an ex-date Yahoo corrects by a day is not applied twice", async () => {
  const book = { ...ledger(), positions: { "X.NS": { qty: 100, avgPrice: 100, opened: "2026-10-05", through: "2026-10-08" } },
    orders: [{ ticker: "X.NS", decidedOn: "2026-10-02", status: "filled", fillDate: "2026-10-05", fillPrice: 100, qty: 100, fee: 0 }],
    actions: [{ ticker: "X.NS", date: "2026-10-07", kind: "dividend", amount: 5, qty: 100, cash: 500 }] };
  await fillPending(book, quotedData({ bars: { "X.NS": [day("2026-10-08", 100)] }, dividends: { "X.NS": [{ date: "2026-10-06", amount: 5 }] } }), { costBps: 0, today: "2026-10-08" });
  assert.deepEqual([book.cash, book.actions.length], [1_000_000, 1]);
});

test("two orders for one stock due in one pass fill in date order", async () => {
  const book = ledger();
  placeOrder(book, { ticker: "X.NS", decidedOn: "2026-10-06", rating: "Sell" });
  placeOrder(book, { ticker: "X.NS", decidedOn: "2026-10-05", rating: "Buy" });
  const data = quotedData({ bars: { "X.NS": [day("2026-10-06", 100), day("2026-10-07", 100)] } });
  const { filled } = await fillPending(book, data, { costBps: 0, today: "2026-10-07" });
  assert.deepEqual(filled.map((o) => [o.rating, o.fillDate]), [["Buy", "2026-10-06"], ["Sell", "2026-10-07"]]);
});

test("a position with no update date takes its last fill's, so later events still apply", async () => {
  const book = { ...ledger(), positions: { "X.NS": { qty: 100, avgPrice: 100 } }, orders: [{ ticker: "X.NS", status: "filled", fillDate: "2026-10-05" }] };
  const bars = { "X.NS": [day("2026-10-05", 100)] };
  const data = quotedData({ bars, splits: { "X.NS": [{ date: "2026-10-06", ratio: 2 }] } });
  await fillPending(book, data, { costBps: 0, today: "2026-10-05" });
  assert.equal(book.positions["X.NS"].through, "2026-10-05");
  bars["X.NS"].push(day("2026-10-06", 50));
  await fillPending(book, data, { costBps: 0, today: "2026-10-06" });
  assert.equal(book.positions["X.NS"].qty, 200);
});
