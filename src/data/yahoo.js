// Yahoo Finance: daily bars with split and bonus events, the listing check,
// the company profile and the statement time series. Only the data layer
// talks to Yahoo.

import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import YahooFinance from "yahoo-finance2";
import { addDays, barIsFinal, isSME, istDate, lastSession, nextTradingDay, plainSymbol, todayIST, YAHOO_EXCHANGES } from "../india.js";
import { NoDataError, StaleDataError, UnavailableError } from "./errors.js";

const yf = new YahooFinance({ suppressNotices: ["yahooSurvey"] });

async function call(what, fn) {
  try {
    return await fn();
  } catch (error) {
    if (/not found|no data/i.test(error.message)) throw new NoDataError(`Yahoo has no ${what}`);
    throw new UnavailableError(`Yahoo ${what} request failed: ${error.message.slice(0, 120)}${error.cause?.code ? ` (${error.cause.code})` : ""}`);
  }
}

// A cached download serves only the IST day it was made on, and a request for
// today refetches after 15 minutes so a closing bar replaces a forming one.
const CACHE_TTL_MS = 15 * 60 * 1000;
const STALE_DAYS = 10;

// The analysts run side by side and ask for the same symbol at once.
const inflight = new Map();

function history(symbol, cacheDir) {
  const key = `${cacheDir}|${symbol}`;
  if (!inflight.has(key)) inflight.set(key, loadHistory(symbol, cacheDir).finally(() => inflight.delete(key)));
  return inflight.get(key);
}

async function loadHistory(symbol, cacheDir) {
  const file = join(cacheDir, `${symbol.replace(/[^A-Z0-9.&^-]/gi, "_")}.json`);
  const now = Date.now();
  const cached = await readFile(file, "utf8").then(JSON.parse, () => null);
  if (cached && cached.day === todayIST() && now - cached.fetchedAt < CACHE_TTL_MS) return cached;
  if (cached && cached.day === todayIST() && cached.complete) return cached;

  const sme = isSME(symbol);
  const chart = await call(`price history for ${symbol}`, () =>
    yf.chart(plainSymbol(symbol), { period1: addDays(todayIST(), -5 * 365), period2: addDays(todayIST(), 1), interval: "1d", events: "split|div" }));
  let bars = chart.quotes
    .filter((q) => q.close != null && q.open != null)
    .map((q) => ({ date: istDate(q.date), open: q.open, high: q.high, low: q.low, close: q.close, volume: q.volume ?? null }));
  // Yahoo's daily chart can carry the latest finished session with no close,
  // or with nothing at all, for hours after it ends (5 November 2026 was still
  // open-only the next morning, and empty for a BSE stock after the next
  // open), and that session would be lost. Its quote has the close.
  // Not for an SME stock: its plain row is all nulls, so a bar made from a
  // previous close alone would have one price and no volume, and read as
  // untraded. Its recent sessions are filled below instead.
  const unfinished = !sme && chart.quotes.findLast((q) => q.close == null && barIsFinal(istDate(q.date)));
  if (unfinished && !bars.some((b) => b.date === istDate(unfinished.date))) {
    const row = { date: istDate(unfinished.date), open: unfinished.open, high: unfinished.high, low: unfinished.low, volume: unfinished.volume };
    const bar = closeFromQuote(row, await yf.quote(symbol).catch(() => null), { previous: !symbol.startsWith("^") });
    if (bar) {
      const later = bars.findIndex((b) => b.date > bar.date);
      bars.splice(later < 0 ? bars.length : later, 0, bar);
    }
  }
  if (!bars.length) throw new NoDataError(`Yahoo has no price rows for ${symbol}`);
  const splits = (chart.events?.splits ?? []).map((s) => ({ date: istDate(s.date), ratio: s.numerator / s.denominator }));
  const dividends = (chart.events?.dividends ?? []).map((d) => ({ date: istDate(d.date), amount: d.amount }));
  // An SME stock's plain history trails by a session or more, and its -SM
  // symbol has the recent ones. A request that fails keeps the plain history,
  // and the record is left incomplete so it is asked again.
  let missed = false;
  if (sme) {
    const lost = () => { missed = true; return null; };
    const recent = (interval) => yf.chart(symbol, { period1: addDays(todayIST(), -2 * STALE_DAYS), period2: addDays(todayIST(), 1), interval }).then((c) => c.quotes, lost);
    const [hourly, daily, quote] = await Promise.all([recent("1h"), recent("1d"), yf.quote(symbol).catch(lost)]);
    bars = stitchRecent(repairSplits(bars, splits), { hourly: hourly ?? [], daily: daily ?? [], quote, splits });
  }
  // Yahoo can be hours late with a finished session; until it has it, the
  // download is asked again.
  const complete = !missed && barIsFinal(todayIST()) && bars.at(-1).date >= lastSession(todayIST());
  const record = { day: todayIST(), fetchedAt: now, complete, bars, splits, dividends };
  await mkdir(cacheDir, { recursive: true });
  // The daily run and the server can refresh one symbol at once, so each
  // writes its own temporary file.
  const temp = `${file}.${process.pid}.${randomUUID()}.tmp`;
  try {
    await writeFile(temp, JSON.stringify(record));
    await rename(temp, file);
  } catch (error) {
    await rm(temp, { force: true });
    throw error;
  }
  return record;
}

// A finished session's bar completed from Yahoo's quote. When the quote's
// last trade fell in that session, its price is the close. When the next
// session has begun, the quote's previous close is that session's close (for
// stocks only: Yahoo gave the Nifty a previous close two sessions old), and
// the bar knows only its open and close. With no volume either, nothing says
// whether the stock traded, so the bar is `interim`. Null otherwise.
export function closeFromQuote(row, quote, { previous = false } = {}) {
  if (quote?.regularMarketPrice == null || !quote.regularMarketTime) return null;
  const at = istDate(new Date(quote.regularMarketTime));
  if (at !== row.date) {
    const close = quote.regularMarketPreviousClose;
    if (!previous || close == null || nextTradingDay(row.date) !== at) return null;
    const open = row.open ?? close;
    return { date: row.date, open, high: Math.max(row.high ?? -Infinity, open, close), low: Math.min(row.low ?? Infinity, open, close), close, volume: row.volume ?? null, source: "previousClose", ...(row.volume == null && { interim: true }) };
  }
  return {
    date: row.date, open: row.open ?? quote.regularMarketOpen,
    high: quote.regularMarketDayHigh ?? row.high, low: quote.regularMarketDayLow ?? row.low,
    close: quote.regularMarketPrice, volume: quote.regularMarketVolume ?? row.volume ?? null, source: "quote",
  };
}

// Yahoo adjusts an SME stock's plain bars for a split only from about seven
// sessions before it: a 3:1 split in January 2025 divided the bars of the last
// seven sessions and left the one before at its old price, a 65% fall that
// never happened. This finds that step in the three weeks up to each split and
// adjusts every bar before it. No step means Yahoo adjusted them all.
// ponytail: a ratio under 1.5 is left alone, since a day locked at a 20% band
// can move as far as its step; NSE's daily files would settle those.
export function repairSplits(bars, splits) {
  let out = bars;
  for (const { date, ratio } of splits) {
    if (Math.abs(Math.log(ratio)) < Math.log(1.5)) continue;
    const at = out.findIndex((b, i) => i > 0 && b.date >= addDays(date, -21) && b.date <= date
      && Math.abs(Math.log((out[i - 1].close / ratio) / b.open)) < Math.abs(Math.log(out[i - 1].close / b.open)));
    if (at < 0) continue;
    out = out.map((b, i) => i >= at ? b : { ...b, open: b.open / ratio, high: b.high / ratio, low: b.low / ratio, close: b.close / ratio, volume: b.volume && b.volume * ratio });
  }
  return out;
}

// An SME stock's plain daily bars with the recent sessions they lack, from its
// -SM symbol: hourly bars summed by day, the one daily row over its own day,
// and real plain bars over both. Hourly prices can be a little off, so the
// session before the quote's takes the quote's previous close, and hourly
// volume reads low: none at all is null (not reported), since 0 means
// untraded. Every bar added is `interim`: the agents read it, but nothing kept
// for good does (see `closes`). An old history is left old, not revived by a
// fresh tail.
export function stitchRecent(plain, { hourly = [], daily = [], quote = null, splits = [] }) {
  const last = plain.at(-1)?.date;
  if (!last) return plain;
  const whole = (q) => q.open != null && q.close != null;
  const filled = new Map();
  for (const q of hourly.filter(whole)) {
    const date = istDate(q.date);
    const bar = filled.get(date);
    if (!bar) filled.set(date, { date, open: q.open, high: q.high, low: q.low, close: q.close, volume: q.volume ?? 0, source: "hourly", interim: true });
    else Object.assign(bar, { high: Math.max(bar.high, q.high), low: Math.min(bar.low, q.low), close: q.close, volume: bar.volume + (q.volume ?? 0) });
  }
  const close = quote?.regularMarketPreviousClose;
  const at = quote?.regularMarketTime && istDate(new Date(quote.regularMarketTime));
  for (const bar of filled.values()) {
    bar.volume ||= null;
    if (close != null && nextTradingDay(bar.date) === at) Object.assign(bar, { close, high: Math.max(bar.high, close), low: Math.min(bar.low, close) });
  }
  for (const q of daily.filter(whole)) {
    const date = istDate(q.date);
    filled.set(date, { date, open: q.open, high: q.high, low: q.low, close: q.close, volume: q.volume ?? null, interim: true });
  }
  for (const b of plain) filled.delete(b.date);
  // ponytail: plain bars are adjusted for splits and these rows may not be, so
  // a day before a split is left out until the plain series has it. A split
  // Yahoo has not yet listed gets through; only another split source would tell.
  let added = [...filled.values()].filter((b) => !splits.some((s) => s.date > b.date));
  if (added.some((b) => b.date > addDays(last, STALE_DAYS))) added = added.filter((b) => b.date < last);
  return [...plain, ...added].sort((a, b) => (a.date < b.date ? -1 : 1));
}

// Yahoo adjusts every bar for every split up to today. A run dated in the past
// should see prices as they were quoted then, so each split after the run date
// is undone: prices multiplied back by its ratio, volume divided by it.
export function adjustAsOf(bars, splits, asOfDate) {
  const factor = splits.filter((s) => s.date > asOfDate).reduce((f, s) => f * s.ratio, 1);
  return bars
    .filter((b) => b.date <= asOfDate)
    .map((b) => factor === 1 ? b : {
      ...b, open: b.open * factor, high: b.high * factor, low: b.low * factor, close: b.close * factor, volume: b.volume && b.volume / factor,
    });
}

// Daily bars up to and including `asOfDate`, as quoted on that date. Today's bar
// is left out until the session has closed.
export async function barsAsOf(symbol, asOfDate, cacheDir) {
  const { bars, splits } = await history(symbol, cacheDir);
  const usable = adjustAsOf(bars, splits, asOfDate).filter((b) => barIsFinal(b.date));
  const last = usable.at(-1);
  if (!last) throw new NoDataError(`no price rows for ${symbol} on or before ${asOfDate}`);
  const gap = (Date.parse(asOfDate) - Date.parse(last.date)) / 864e5;
  if (gap > STALE_DAYS) throw new StaleDataError(`latest row for ${symbol} is ${last.date}, ${gap} days before ${asOfDate} (stale)`);
  return usable;
}

export async function splitsUpTo(symbol, asOfDate, cacheDir) {
  const { splits } = await history(symbol, cacheDir);
  return splits.filter((s) => s.date <= asOfDate);
}

// The bars that something kept for good may use. A bar made from a previous
// close also holds back the bars after it: leaving out only that session would
// let the next one stand in for it, and shift a window or a fill by a day.
function lasting(bars) {
  const unsure = bars.findIndex((b) => b.interim && b.source === "previousClose");
  return (unsure < 0 ? bars : bars.slice(0, unsure)).filter((b) => !b.interim && barIsFinal(b.date));
}

// Closes in [from, to], all on today's adjustment, for scoring a past decision.
// Outcomes and paper fills are kept for good, so here and in `quoted`
// interim bars wait for the real ones, which come a session or two late.
export async function closes(symbol, from, to, cacheDir) {
  const { bars } = await history(symbol, cacheDir);
  return lasting(bars).filter((b) => b.date >= from && b.date <= to).map(({ date, open, high, low, close, volume }) => ({ date, open, high, low, close, volume }));
}

// Bars in [from, to] as quoted on their own dates, with the splits (bonus
// issues included) and dividends between them, for anything that holds
// shares or price levels across a split. Yahoo adjusts bars and dividend
// amounts for every later split; each is undone here.
export async function quoted(symbol, from, to, cacheDir) {
  const { bars, splits, dividends = [] } = await history(symbol, cacheDir);
  const later = (date) => splits.filter((s) => s.date > date).reduce((f, s) => f * s.ratio, 1);
  const within = (x) => x.date >= from && x.date <= to;
  return {
    bars: lasting(bars).filter(within).map((b) => {
      const f = later(b.date);
      return { date: b.date, open: b.open * f, high: b.high * f, low: b.low * f, close: b.close * f, volume: b.volume && b.volume / f };
    }),
    splits: splits.filter(within),
    dividends: dividends.filter(within).map((d) => ({ date: d.date, amount: d.amount * later(d.date) })),
  };
}

// Last price and the day's change, for display only. No agent reads these, so
// they never touch the point-in-time rules. Yahoo delays NSE and BSE quotes by
// the minutes it reports; the day's change is Yahoo's own, as it shows it.
export async function quotes(symbols) {
  if (!symbols.length) return [];
  const rows = await call(`quotes for ${symbols.join(", ")}`, () => yf.quote(symbols));
  return [rows].flat().filter((q) => q?.regularMarketPrice != null).map((q) => ({
    symbol: q.symbol, name: q.shortName || q.symbol, price: q.regularMarketPrice,
    change: q.regularMarketChange ?? null, changePct: q.regularMarketChangePercent == null ? null : q.regularMarketChangePercent / 100,
    at: q.regularMarketTime ? new Date(q.regularMarketTime).toISOString() : null, delayMinutes: q.exchangeDataDelayedBy ?? null,
  }));
}

// The listing behind a symbol: it must be an equity on NSE or BSE, quoted in INR.
export async function listing(symbol) {
  const quote = await call(`quote for ${symbol}`, () => yf.quote(symbol));
  const exchange = YAHOO_EXCHANGES[quote?.exchange];
  if (!quote || !exchange) throw new NoDataError(`${symbol} is not listed on NSE or BSE`);
  if (quote.quoteType !== "EQUITY" || quote.currency !== "INR") {
    throw new NoDataError(`${symbol} is a ${quote.quoteType} in ${quote.currency}, not an Indian stock`);
  }
  // An SME stock's -SM quote has no long name; the plain symbol's quote does.
  const named = isSME(symbol) ? await yf.quote(plainSymbol(symbol)).catch(() => null) : null;
  return { symbol, exchange, name: named?.longName || quote.longName || quote.shortName || symbol };
}

// NSE and BSE equities whose name or symbol matches what someone typed, for
// the suggestion a symbol that is not listed comes back with.
export async function search(text) {
  const found = await call(`search for ${text}`, () => yf.search(text, { quotesCount: 10, newsCount: 0 }));
  return (found.quotes ?? []).filter((q) => YAHOO_EXCHANGES[q.exchange] && q.quoteType === "EQUITY")
    .map((q) => ({ symbol: q.symbol, name: q.longname || q.shortname || q.symbol, exchange: YAHOO_EXCHANGES[q.exchange] }));
}

export const profile = (symbol) =>
  call(`profile for ${symbol}`, () =>
    yf.quoteSummary(symbol, { modules: ["price", "summaryProfile", "summaryDetail", "defaultKeyStatistics", "financialData"] }));

// module: "financials" | "balance-sheet" | "cash-flow"; type: "quarterly" | "annual".
export async function statementSeries(symbol, module, type) {
  const rows = await call(`${module} for ${symbol}`, () =>
    yf.fundamentalsTimeSeries(plainSymbol(symbol), { period1: addDays(todayIST(), -6 * 365), type, module }, { validateResult: false }));
  return rows.map((r) => ({ ...r, periodEnd: istDate(new Date(r.date)) }));
}
