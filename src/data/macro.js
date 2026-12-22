// Macro series for the News Analyst: keyless Indian market series from Yahoo,
// and any FRED series by ID when FRED_API_KEY is set (vintage-pinned to the
// run date, as the original does).

import { addDays, istDate } from "../india.js";
import { NoDataError, NotConfiguredError } from "./errors.js";
import { fetchText } from "./http.js";
import { closes } from "./yahoo.js";

export const MACRO_SERIES = {
  india_vix: ["^INDIAVIX", "India VIX (NSE volatility index)"],
  usd_inr: ["INR=X", "USD/INR exchange rate (rupees per dollar)"],
  brent: ["BZ=F", "Brent crude futures, USD per barrel"],
  nifty_50: ["^NSEI", "Nifty 50 index"],
  nifty_bank: ["^NSEBANK", "Nifty Bank index"],
  sensex: ["^BSESN", "BSE Sensex index"],
  us_10y: ["^TNX", "US 10-year Treasury yield, percent"],
};

function render(title, rows) {
  const first = rows[0];
  const last = rows.at(-1);
  const change = last.value - first.value;
  return [`## ${title}`, "",
    `- Latest: ${last.value.toFixed(2)} on ${last.date}`,
    `- Change since ${first.date}: ${change >= 0 ? "+" : ""}${change.toFixed(2)} (${((change / first.value) * 100).toFixed(2)}%)`, "",
    "| Date | Value |", "|---|---:|", ...rows.slice(-40).map((r) => `| ${r.date} | ${r.value.toFixed(2)} |`)].join("\n");
}

async function fred(series, asOfDate, lookBackDays) {
  const key = process.env.FRED_API_KEY;
  if (!key) throw new NotConfiguredError("FRED_API_KEY is not set");
  // FRED's clock is US Central; a realtime date in its future is refused.
  const pin = [asOfDate, istDate(new Date(Date.now() - 12 * 3600e3))].sort()[0];
  const qs = new URLSearchParams({ series_id: series, api_key: key, file_type: "json", observation_start: addDays(asOfDate, -lookBackDays), observation_end: asOfDate, realtime_start: pin, realtime_end: pin });
  const { text } = await fetchText(`https://api.stlouisfed.org/fred/series/observations?${qs}`);
  const rows = JSON.parse(text).observations.filter((o) => o.value !== ".").map((o) => ({ date: o.date, value: Number(o.value) }));
  if (!rows.length) throw new NoDataError(`FRED has no observations of ${series} up to ${asOfDate}`);
  return render(`FRED ${series} (vintage as of ${pin})`, rows);
}

export async function macro(cacheDir, indicator, asOfDate, lookBackDays = 365) {
  const known = MACRO_SERIES[indicator.toLowerCase()];
  if (!known) {
    if (/^[A-Z0-9]{3,30}$/.test(indicator)) return fred(indicator, asOfDate, lookBackDays);
    throw new Error(`unknown indicator ${indicator}; use one of ${Object.keys(MACRO_SERIES).join(", ")} or a FRED series ID`);
  }
  const rows = (await closes(known[0], addDays(asOfDate, -lookBackDays), asOfDate, cacheDir)).map((b) => ({ date: b.date, value: b.close }));
  if (!rows.length) throw new NoDataError(`no ${known[1]} values up to ${asOfDate}`);
  return render(`${known[1]} (${known[0]})`, rows);
}
