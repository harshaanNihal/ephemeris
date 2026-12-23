import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import YahooFinance from "yahoo-finance2";
import { closeFromQuote, closes, repairSplits } from "../src/data/yahoo.js";
import { companyNews } from "../src/data/news.js";

const dir = () => mkdtemp(join(tmpdir(), "ephemeris-yahoo-"));
const row = (date, volume) => ({ date: new Date(`${date}T03:45Z`), open: 100, high: 101, low: 99, close: 100, volume });
const chart = (t, rows) => t.mock.method(YahooFinance.prototype, "chart", async () => ({ quotes: rows }));
const at = (t, iso) => t.mock.timers.enable({ apis: ["Date"], now: Date.parse(iso) });

test("a volume Yahoo does not report stays null, not an untraded day", async (t) => {
  at(t, "2026-12-22T16:00+05:30");
  chart(t, [row("2026-12-21", null), row("2026-12-22", 0)]);
  assert.deepEqual((await closes("TCS.NS", "2026-12-21", "2026-12-22", await dir())).map((b) => b.volume), [null, 0]);
  const time = new Date("2026-12-22T15:30+05:30");
  const open = { date: "2026-12-22", open: 100, high: 101, low: 99 };
  assert.equal(closeFromQuote(open, { regularMarketPrice: 100, regularMarketTime: time }).volume, null);
  assert.equal(closeFromQuote({ ...open, date: "2026-12-21" }, { regularMarketPrice: 100, regularMarketPreviousClose: 100, regularMarketTime: time }, { previous: true }).volume, null);
  const bar = (date, price) => ({ date, open: price, high: price, low: price, close: price, volume: null });
  assert.equal(repairSplits([bar("2026-12-18", 300), bar("2026-12-21", 100)], [{ date: "2026-12-21", ratio: 3 }])[0].volume, null);
});

test("a session known only by the next one's previous close holds back outcomes and fills until its own row comes", async (t) => {
  at(t, "2026-12-23T16:00+05:30");
  const blank = { date: new Date("2026-12-22T03:45Z"), open: null, high: null, low: null, close: null, volume: null };
  const rows = [row("2026-12-21", 5), blank, row("2026-12-23", 5)];
  chart(t, rows);
  t.mock.method(YahooFinance.prototype, "quote", async () => ({ regularMarketPrice: 100, regularMarketPreviousClose: 100, regularMarketTime: new Date("2026-12-23T15:30+05:30") }));
  const dates = async () => (await closes("TCS.NS", "2026-12-21", "2026-12-23", await dir())).map((b) => b.date);
  assert.deepEqual(await dates(), ["2026-12-21"], "the 23rd does not stand in for the 22nd");
  rows[1] = row("2026-12-22", 0);
  assert.deepEqual(await dates(), ["2026-12-21", "2026-12-22", "2026-12-23"]);
});

test("a download without the last finished session is asked again after the cache's 15 minutes", async (t) => {
  at(t, "2026-12-22T16:00+05:30");
  const asked = chart(t, [row("2026-12-21", 1)]);
  const cache = await dir();
  await closes("TCS.NS", "2026-12-21", "2026-12-22", cache);
  t.mock.timers.tick(16 * 60 * 1000);
  await closes("TCS.NS", "2026-12-21", "2026-12-22", cache);
  assert.equal(asked.mock.callCount(), 2);
});

test("on a weekend after a holiday, the session before them completes the download", async (t) => {
  at(t, "2026-12-26T16:00+05:30"); // Saturday; the 25th is a holiday
  const asked = chart(t, [row("2026-12-24", 1)]);
  const cache = await dir();
  await closes("TCS.NS", "2026-12-24", "2026-12-26", cache);
  t.mock.timers.tick(16 * 60 * 1000);
  await closes("TCS.NS", "2026-12-24", "2026-12-26", cache);
  assert.equal(asked.mock.callCount(), 1);
});

test("two processes refreshing one symbol at once both succeed", async (t) => {
  chart(t, [row("2026-12-21", 1)]);
  const cache = await dir();
  // A second spelling of the folder gets past the in-process sharing, as a second process would.
  await Promise.all(Array.from({ length: 8 }, (_, i) => closes("TCS.NS", "2026-12-01", "2026-12-21", `${cache}${"/".repeat(i)}`)));
  assert.deepEqual(await readdir(cache), ["TCS.NS.json"]);
});

test("a news search that finds nothing says so, and one that fails throws", async (t) => {
  const run = { symbol: "TCS.NS", base: "TCS", name: "Tata Consultancy Services Limited" };
  t.mock.method(globalThis, "fetch", async () => new Response("<rss><channel></channel></rss>"));
  assert.equal(await companyNews(run, "2026-10-01", "2026-10-08"), "No news found for TCS.NS (Tata Consultancy Services) between 2026-10-01 and 2026-10-08");
  t.mock.method(globalThis, "fetch", async () => new Response("", { status: 503 }));
  await assert.rejects(companyNews(run, "2026-10-01", "2026-10-08"), /HTTP 503/);
  t.mock.method(globalThis, "fetch", async () => new Response("<html>Before you continue</html>"));
  await assert.rejects(companyNews(run, "2026-10-01", "2026-10-08"), /other than a news feed/);
});
