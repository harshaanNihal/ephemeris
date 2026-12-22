// NSE's own website APIs: financial-results broadcast times, corporate
// announcements and SEBI PIT insider disclosures. They are unofficial, carry no
// published contract and are governed by NSE's website terms, so they are off
// unless EPHEMERIS_NSE=on. Requests identify this tool; when NSE refuses them the
// callers report the data as unavailable.

import { NotConfiguredError, UnavailableError } from "./errors.js";
import { USER_AGENT } from "./http.js";

const HOST = "https://www.nseindia.com";
let cookie = null;

async function session() {
  const home = await fetch(`${HOST}/`, { headers: { "User-Agent": USER_AGENT, Accept: "text/html" }, signal: AbortSignal.timeout(15000) });
  if (!home.ok) throw new UnavailableError(`NSE answered HTTP ${home.status}`);
  cookie = home.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
}

async function nseJson(enabled, path) {
  if (!enabled) throw new NotConfiguredError("NSE filings are off; set EPHEMERIS_NSE=on to read them");
  try {
    if (!cookie) await session();
    const response = await fetch(`${HOST}/api/${path}`, {
      headers: { "User-Agent": USER_AGENT, Accept: "application/json", Referer: `${HOST}/`, Cookie: cookie },
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw new UnavailableError(`NSE answered HTTP ${response.status}`);
    return await response.json();
  } catch (error) {
    cookie = null;
    throw error instanceof UnavailableError ? error : new UnavailableError(`NSE request failed: ${error.message}`);
  }
}

const MONTHS = { Jan: "01", Feb: "02", Mar: "03", Apr: "04", May: "05", Jun: "06", Jul: "07", Aug: "08", Sep: "09", Oct: "10", Nov: "11", Dec: "12" };

// "16-Jan-2025 20:20:21" (IST) to epoch milliseconds; "30-Sep-2026" to a date.
export function nseTime(text) {
  const m = String(text ?? "").match(/^(\d{2})-([A-Z][a-z]{2})-(\d{4})(?: (\d{2}:\d{2}(?::\d{2})?))?/);
  if (!m) return null;
  const date = `${m[3]}-${MONTHS[m[2]]}-${m[1]}`;
  return { date, ms: Date.parse(`${date}T${m[4] ?? "00:00"}${m[4]?.length === 5 ? ":00" : ""}+05:30`) };
}

const param = (date) => date.split("-").reverse().join("-");

// When each reporting period's results were first broadcast: period end -> date.
export async function resultDates(enabled, base) {
  const rows = await nseJson(enabled, `corporates-financial-results?index=equities&symbol=${encodeURIComponent(base)}&period=Quarterly`);
  const dates = new Map();
  for (const row of rows ?? []) {
    const end = nseTime(row.toDate)?.date;
    const at = nseTime(row.broadCastDate || row.filingDate)?.date;
    if (end && at && (!dates.has(end) || at < dates.get(end))) dates.set(end, at);
  }
  return dates;
}

export async function announcements(enabled, base, from, to) {
  const rows = await nseJson(enabled, `corporate-announcements?index=equities&symbol=${encodeURIComponent(base)}&from_date=${param(from)}&to_date=${param(to)}`);
  return (rows ?? []).map((r) => ({ at: nseTime(r.an_dt), subject: r.desc || "Announcement", text: r.attchmntText || "" }));
}

export async function insiderTrades(enabled, base, from, to) {
  const body = await nseJson(enabled, `corporates-pit?index=equities&symbol=${encodeURIComponent(base)}&from_date=${param(from)}&to_date=${param(to)}`);
  return body?.data ?? [];
}
