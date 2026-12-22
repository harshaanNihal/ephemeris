// The Market Analyst's three data tools (spec 05): price rows, one indicator
// over a window, and the verified snapshot that is the source of truth for
// exact numbers.

import { addDays, formatNumber, sigFigures } from "../india.js";
import { INDICATORS, SNAPSHOT_INDICATORS } from "../indicators.js";
import { barsAsOf, splitsUpTo } from "./yahoo.js";

// Volume summed from hourly bars (an SME stock's recent sessions) is short of
// the day's, so the rows that carry it are named.
function hourlyNote(rows) {
  const dates = rows.filter((b) => b.source === "hourly").map((b) => b.date);
  return dates.length ? [`Volume on ${dates.join(", ")} comes from hourly bars and usually reads low`] : [];
}

export async function stockData({ symbol, cacheDir }, start, end) {
  const rows = (await barsAsOf(symbol, end, cacheDir)).filter((b) => b.date >= start);
  const splits = (await splitsUpTo(symbol, end, cacheDir)).filter((s) => s.date >= start);
  const notes = splits.map((s) => `# Split or bonus on ${s.date}: ratio ${s.ratio}:1; earlier rows are adjusted for it`);
  return [
    `# Stock data for ${symbol} from ${start} to ${end} (INR, adjusted only for splits and bonuses up to ${end})`,
    `# Total records: ${rows.length}`, ...notes, ...hourlyNote(rows).map((n) => `# ${n}`), "",
    "Date,Open,High,Low,Close,Volume",
    ...rows.map((b) => [b.date, sigFigures(b.open), sigFigures(b.high), sigFigures(b.low), sigFigures(b.close), b.volume == null ? "n/a" : Math.round(b.volume)].join(",")),
  ].join("\n");
}

export async function indicatorWindow({ symbol, cacheDir }, indicator, asOfDate, lookBackDays = 30) {
  const entry = INDICATORS[indicator];
  if (!entry) throw new Error(`Indicator ${indicator} is not supported. Choose from: ${Object.keys(INDICATORS).join(", ")}`);
  const bars = await barsAsOf(symbol, asOfDate, cacheDir);
  const values = entry[1](bars);
  const byDate = new Map(bars.map((b, i) => [b.date, values[i]]));
  const from = addDays(asOfDate, -lookBackDays);
  const lines = [];
  for (let d = asOfDate; d >= from; d = addDays(d, -1)) {
    const v = byDate.get(d);
    lines.push(`${d}: ${v === undefined ? "N/A: Not a trading day (weekend or holiday)" : Number.isNaN(v) ? "N/A" : v}`);
  }
  return `## ${indicator} values from ${from} to ${asOfDate}:\n\n${lines.join("\n")}\n\n${entry[0]}`;
}

export async function snapshot({ symbol, cacheDir }, asOfDate, lookBackDays = 30) {
  const bars = await barsAsOf(symbol, asOfDate, cacheDir);
  const last = bars.at(-1);
  const recent = bars.slice(-Math.max(1, Math.min(30, lookBackDays)));
  return [
    `## Verified market data snapshot for ${symbol}`, "",
    `- Requested analysis date: ${asOfDate}`,
    `- Latest trading row used: ${last.date}`,
    "- Rows after the requested analysis date are excluded before verification.",
    "- Prices are in INR, adjusted only for splits and bonuses on or before the analysis date.", "",
    "### Latest verified OHLCV row", "", "| Field | Value |", "|---|---:|",
    ...["open", "high", "low", "close"].map((k) => `| ${k[0].toUpperCase() + k.slice(1)} | ${sigFigures(last[k])} |`),
    `| Volume | ${formatNumber(last.volume)} |`, "", ...hourlyNote([last]).flatMap((n) => [n, ""]),
    "### Verified technical indicators (latest row)", "", "| Indicator | Value |", "|---|---:|",
    ...SNAPSHOT_INDICATORS.map((name) => `| ${name} | ${sigFigures(INDICATORS[name][1](bars).at(-1))} |`), "",
    `### Recent verified closes (last ${recent.length} rows)`, "", "| Date | Close |", "|---|---:|",
    ...recent.map((b) => `| ${b.date} | ${sigFigures(b.close)} |`), "",
    "Use this snapshot as the source of truth for exact OHLCV, price-level, and indicator-value claims. " +
      "If another tool output conflicts with it, flag the discrepancy rather than inventing a reconciled number. " +
      "Do not claim historical validation, support/resistance bounces, or exact percentage moves unless directly " +
      "supported by tool output with concrete dates and prices.",
  ].join("\n");
}
