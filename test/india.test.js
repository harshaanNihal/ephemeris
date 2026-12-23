import test from "node:test";
import assert from "node:assert/strict";
import { NoDataError } from "../src/data/errors.js";
import { resolve } from "../src/run.js";
import {
  barIsFinal, formatCrore, formatINR, isTradingDay, istDate, nextTradingDay, parseSymbol,
  resultsDeadline, sessionState, benchmarkFor,
} from "../src/india.js";
import { asOf, asOfWindow, coverageGap, inWindow } from "../src/pointintime.js";

test("symbols: NSE and BSE forms are accepted and normalised", () => {
  assert.deepEqual(parseSymbol("reliance.ns"), { symbol: "RELIANCE.NS", base: "RELIANCE", exchange: "NSE" });
  assert.equal(parseSymbol("RELIANCE.BO").symbol, "RELIANCE.BO");
  assert.equal(parseSymbol("NSE:TCS").symbol, "TCS.NS");
  assert.equal(parseSymbol("bse:infy").symbol, "INFY.BO");
  assert.equal(parseSymbol("HDFCBANK").symbol, "HDFCBANK.NS");
  assert.equal(parseSymbol("M&M.NS").symbol, "M&M.NS");
  assert.equal(parseSymbol("BAJAJ-AUTO.NS").symbol, "BAJAJ-AUTO.NS");
});

test("symbols: anything that is not an Indian stock is rejected", () => {
  for (const bad of ["AAPL.US", "0700.HK", "^NSEI", "EURUSD=X", "", "NASDAQ:AAPL", "../etc", "500325", "BSE:500325"]) {
    assert.throws(() => parseSymbol(bad), undefined, bad);
  }
  assert.throws(() => parseSymbol("500325.BO"), /scrip codes/);
});

test("calendar: weekends and 2026 NSE holidays are closed", () => {
  assert.equal(isTradingDay("2026-11-03"), true);
  assert.equal(isTradingDay("2026-11-07"), false); // Saturday
  assert.equal(isTradingDay("2026-11-10"), false); // Diwali Balipratipada
  assert.equal(nextTradingDay("2026-11-09"), "2026-11-11");
  assert.equal(nextTradingDay("2026-11-06"), "2026-11-09");
});

test("session: IST hours on a trading day", () => {
  const at = (iso) => new Date(iso);
  assert.equal(istDate(at("2026-11-03T20:00:00Z")), "2026-11-04"); // 01:30 IST next day
  assert.equal(sessionState(at("2026-11-03T03:00:00Z")), "before-open"); // 08:30 IST
  assert.equal(sessionState(at("2026-11-03T03:35:00Z")), "pre-open"); // 09:05 IST
  assert.equal(sessionState(at("2026-11-03T03:50:00Z")), "open"); // 09:20 IST
  assert.equal(sessionState(at("2026-11-03T10:05:00Z")), "after-close"); // 15:35 IST
  assert.equal(sessionState(at("2026-11-07T05:00:00Z")), "closed");
  assert.equal(barIsFinal("2026-11-03", at("2026-11-03T09:00:00Z")), false); // 14:30 IST
  assert.equal(barIsFinal("2026-11-03", at("2026-11-03T10:20:00Z")), true); // 15:50 IST
  assert.equal(barIsFinal("2026-11-02", at("2026-11-03T04:00:00Z")), true);
});

test("INR: Indian digit grouping and crore", () => {
  assert.equal(formatINR(1234567.891), "₹12,34,567.89");
  assert.equal(formatCrore(17621984477184), "₹17,62,198.45 crore");
});

test("LODR deadlines: 45 days for a quarter, 60 for March and annual", () => {
  assert.equal(resultsDeadline("2026-09-30"), "2026-11-14");
  assert.equal(resultsDeadline("2026-03-31"), "2026-05-30");
  assert.equal(resultsDeadline("2025-12-31", true), "2026-03-01");
});

test("benchmarks: Nifty 50 for NSE, Sensex for BSE", () => {
  assert.equal(benchmarkFor("RELIANCE.NS"), "^NSEI");
  assert.equal(benchmarkFor("RELIANCE.BO"), "^BSESN");
});

test("asOf clamps a date to the run date", () => {
  assert.equal(asOf("2026-11-04", "2026-11-03"), "2026-11-03");
  assert.equal(asOf("2026-10-01", "2026-11-03"), "2026-10-01");
  assert.equal(asOf(undefined, "2026-11-03"), "2026-11-03");
  assert.equal(asOf("not a date", "2026-11-03"), "2026-11-03");
  assert.equal(asOf("2026-11-04", ""), "2026-11-04");
});

test("asOfWindow clamps the end and moves a future window back", () => {
  assert.deepEqual(asOfWindow("2026-10-27", "2026-11-05", "2026-11-03"), ["2026-10-27", "2026-11-03"]);
  assert.deepEqual(asOfWindow("2026-11-10", "2026-11-17", "2026-11-03"), ["2026-10-27", "2026-11-03"]);
  assert.deepEqual(asOfWindow("2026-11-10", "garbage", "2026-11-03"), ["2026-11-03", "2026-11-03"]);
  assert.throws(() => asOfWindow("yesterday", "2026-11-03", "2026-11-03"), /not a date/);
  assert.throws(() => asOfWindow("2026-11-02", "2026-10-27", "2026-11-05"), /after end_date/);
});

test("inWindow reads the window in IST and keeps undated items only near today", () => {
  const ms = (iso) => Date.parse(iso);
  assert.equal(inWindow(ms("2026-11-03T18:00:00Z"), "2026-10-27", "2026-11-03"), true); // 23:30 IST on the 3rd
  assert.equal(inWindow(ms("2026-11-03T19:00:00Z"), "2026-10-27", "2026-11-03"), false); // 00:30 IST on the 4th
  assert.equal(inWindow(ms("2026-10-26T18:29:00Z"), "2026-10-27", "2026-11-03"), false);
  const now = ms("2026-11-04T06:00:00Z");
  assert.equal(inWindow(null, "2026-10-27", "2026-11-03", now), true);
  assert.equal(inWindow(null, "2026-01-01", "2026-01-07", now), false);
});

test("coverageGap says unavailable when a feed cannot reach the window", () => {
  const now = Date.parse("2026-11-04T06:00:00Z");
  const recent = [Date.parse("2026-11-01T00:00:00Z")];
  assert.match(coverageGap(recent, "2026-06-01", "2026-06-07", "Reddit", "discussion", now), /only serves recent items/);
  assert.equal(coverageGap([Date.parse("2026-10-20T00:00:00Z")], "2026-10-27", "2026-11-03", "Reddit", "x", now), null);
  assert.match(coverageGap([], "2026-11-01", "2026-11-05", "Reddit", "x", now), /past today/);
});

test("a bare symbol NSE does not list is looked up on BSE; a named exchange is kept", async () => {
  const listed = { "RELIANCE.NS": "NSE", "RELIANCE.BO": "BSE", "EXAMPLE.BO": "BSE" };
  const asked = [];
  const data = {
    listing: async (symbol) => {
      asked.push(symbol);
      if (symbol === "DOWN.NS") throw new Error("network down");
      if (!listed[symbol]) throw new NoDataError(`${symbol} is not listed on NSE or BSE`);
      return { symbol, exchange: listed[symbol], name: symbol };
    },
  };
  const at = (input) => resolve(input, "2026-10-01", data);

  assert.deepEqual([(await at("example")).symbol, (await at("example")).exchange], ["EXAMPLE.BO", "BSE"]);
  asked.length = 0;
  assert.equal((await at("RELIANCE")).symbol, "RELIANCE.NS");
  assert.deepEqual(asked, ["RELIANCE.NS"]);
  await assert.rejects(at("EXAMPLE.NS"), (e) => e instanceof NoDataError && e.message === "EXAMPLE.NS is not listed on NSE; it trades on BSE as EXAMPLE.BO");
  await assert.rejects(at("NSE:EXAMPLE"), (e) => e.message === "EXAMPLE.NS is not listed on NSE; it trades on BSE as EXAMPLE.BO");
  await assert.rejects(at("NSE:NOSUCHCO"), (e) => e.message === "NOSUCHCO.NS is not listed on NSE");
  await assert.rejects(at("NOSUCHCO.BO"), (e) => e.message === "NOSUCHCO.BO is not listed on NSE or BSE");
  await assert.rejects(at("NOSUCHCO"), (e) => e instanceof NoDataError && e.message === "NOSUCHCO is not listed on NSE or BSE");
  asked.length = 0;
  await assert.rejects(at("DOWN"), /network down/);
  assert.deepEqual(asked, ["DOWN.NS"]);

  // A name or an old symbol comes back with what Yahoo lists under it.
  data.search = async (text) => (/oldkettle/i.test(text) ? [{ symbol: "KETTLEWK.NS", name: "Nilgiri Kettle Works", exchange: "NSE" }] : []);
  await assert.rejects(at("OLDKETTLE"), (e) => e instanceof NoDataError && e.message === "OLDKETTLE is not listed on NSE or BSE. Yahoo lists Nilgiri Kettle Works as KETTLEWK.NS");
  await assert.rejects(at("Oldkettle Works"), /not an NSE or BSE trading symbol\. Yahoo lists Nilgiri Kettle Works as KETTLEWK\.NS/);
  await assert.rejects(at("NOSUCHCO"), (e) => e.message === "NOSUCHCO is not listed on NSE or BSE");
});

test("the last finished session is the latest trading day whose bar has closed", async () => {
  const { lastSession } = await import("../src/india.js");
  const at = (iso) => new Date(iso);
  assert.equal(lastSession("2026-11-06", at("2026-11-06T00:24:00Z")), "2026-11-05", "before Friday's open: Thursday");
  assert.equal(lastSession("2026-11-06", at("2026-11-06T10:30:00Z")), "2026-11-06", "after Friday's close: Friday");
  assert.equal(lastSession("2026-11-10", at("2026-11-11T00:00:00Z")), "2026-11-09", "10 November is a holiday");
});

test("a finished session Yahoo's chart left without a close is completed from its quote, and only from that session's", async () => {
  const { closeFromQuote } = await import("../src/data/yahoo.js");
  const row = { date: "2026-11-05", open: 1324, high: null, low: null, volume: null };
  const quote = { regularMarketPrice: 1313.4, regularMarketTime: new Date("2026-11-05T09:58:33Z"), regularMarketDayHigh: 1330, regularMarketDayLow: 1305, regularMarketVolume: 9_000_000 };
  assert.deepEqual(closeFromQuote(row, quote), { date: "2026-11-05", open: 1324, high: 1330, low: 1305, close: 1313.4, volume: 9_000_000, source: "quote" });
  assert.equal(closeFromQuote(row, { ...quote, regularMarketTime: new Date("2026-11-06T04:00:00Z") }), null, "a quote from the next session is not this one's close");
  assert.equal(closeFromQuote(row, null), null);
  // After the next open the quote has moved on, and a stock's previous close is the missing session's close.
  const empty = { date: "2026-11-05", open: null, high: null, low: null, volume: null };
  const nextDay = { regularMarketPrice: 13.14, regularMarketTime: new Date("2026-11-06T03:59:01Z"), regularMarketPreviousClose: 13.7 };
  assert.deepEqual(closeFromQuote(empty, nextDay, { previous: true }), { date: "2026-11-05", open: 13.7, high: 13.7, low: 13.7, close: 13.7, volume: null, source: "previousClose", interim: true });
  assert.equal(closeFromQuote(empty, nextDay), null, "an index does not take a previous close");
  assert.equal(closeFromQuote(empty, { ...nextDay, regularMarketTime: new Date("2026-11-09T04:00:00Z") }, { previous: true }), null, "two sessions on, the previous close is another day's");
});

test("a year with no NSE holiday list is asked for, and next year's not before 15 December", async () => {
  const { holidaysDue } = await import("../src/india.js");
  assert.equal(holidaysDue("2026-07-01"), null);
  assert.equal(holidaysDue("2027-12-14"), null);
  assert.match(holidaysDue("2027-12-15"), /2028/);
  assert.match(holidaysDue("2025-12-14"), /2025/);
});
