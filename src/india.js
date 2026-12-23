// What makes this India-only: the symbols it accepts, the IST clock, the NSE
// session and holiday calendar, INR formatting and SEBI's results deadlines.

export const TZ = "Asia/Kolkata";

const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });
const hm = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

export const istDate = (at = new Date()) => ymd.format(at);
export const todayIST = () => istDate();

export function istMinutes(at = new Date()) {
  const [h, m] = hm.format(at).split(":").map(Number);
  return h * 60 + m;
}

// NSE/BSE equity trading holidays that fall on weekdays: for 2026, NSE circular
// NSE/CMTR/71775 (12 Dec 2025) plus NSE/CMTR/72260 (12 Jan 2026); for 2027,
// NSE/CMTR/78111 (22 Dec 2026). Past years are read from the Nifty 50's own bars instead (see trading days in data/market.js).
export const NSE_HOLIDAYS = new Set([
  "2026-01-15", "2026-01-26", "2026-03-03", "2026-03-26", "2026-03-31", "2026-04-03",
  "2026-04-14", "2026-05-01", "2026-05-28", "2026-06-26", "2026-09-14", "2026-10-02",
  "2026-10-20", "2026-11-10", "2026-11-24", "2026-12-25",
  "2027-01-26", "2027-03-10", "2027-03-22", "2027-03-26", "2027-04-14", "2027-04-15",
  "2027-04-19", "2027-05-17", "2027-06-16", "2027-10-29",
]);

// Whether the list above covers a date's year. A year it does not cover reads
// every weekday as a session, so the daily run says when one is due.
export const holidaysKnown = (date) => [...NSE_HOLIDAYS].some((h) => h.slice(0, 4) === date.slice(0, 4));

// The reminder to add a year's holidays, or null: this year's when missing,
// and next year's from 15 December, by when NSE has usually published them.
export function holidaysDue(date) {
  const next = String(Number(date.slice(0, 4)) + 1);
  const year = !holidaysKnown(date) ? date.slice(0, 4) : date.slice(5) >= "12-15" && !holidaysKnown(next) ? next : null;
  return year && `add NSE's ${year} holidays to src/india.js`;
}

export function addDays(date, days) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export const isWeekend = (date) => [0, 6].includes(new Date(`${date}T00:00:00Z`).getUTCDay());
export const isTradingDay = (date) => !isWeekend(date) && !NSE_HOLIDAYS.has(date);

export function nextTradingDay(date) {
  let d = addDays(date, 1);
  while (!isTradingDay(d)) d = addDays(d, 1);
  return d;
}

// The last NSE session on or before `date` whose daily bar has closed by `at`.
export function lastSession(date, at = new Date()) {
  let d = date;
  while (!isTradingDay(d) || !barIsFinal(d, at)) d = addDays(d, -1);
  return d;
}

// The session a call dated `date` resolves on: `days` sessions after the
// first one after it (memory.js fetchReturns), by the NSE calendar.
export function resolvesOn(date, days) {
  let d = date;
  for (let i = 0; i <= days; i++) d = nextTradingDay(d);
  return d;
}

// NSE cash market, IST: pre-open order entry 09:00-09:08, matching until 09:15,
// continuous trading 09:15-15:30. A daily bar is treated as final from 15:45.
export const SESSION = { preOpen: 9 * 60, open: 9 * 60 + 15, close: 15 * 60 + 30, barFinal: 15 * 60 + 45 };

export function sessionState(at = new Date()) {
  if (!isTradingDay(istDate(at))) return "closed";
  const m = istMinutes(at);
  if (m < SESSION.preOpen) return "before-open";
  if (m < SESSION.open) return "pre-open";
  if (m < SESSION.close) return "open";
  return "after-close";
}

// Has the daily bar for `date` closed? Only today's bar can still be forming.
export function barIsFinal(date, at = new Date()) {
  const today = istDate(at);
  return date < today || (date === today && istMinutes(at) >= SESSION.barFinal);
}

const BASE = /^[A-Z0-9][A-Z0-9&-]{0,19}$/;

// Accepts RELIANCE.NS, RELIANCE.BO, NSE:RELIANCE, BSE:RELIANCE and a bare symbol
// (read as NSE here; run.js resolve falls back to BSE when NSE does not list it).
// Yahoo has no data under six-digit BSE scrip codes, so those are
// refused with the symbol form to use instead.
export function parseSymbol(input) {
  const raw = String(input ?? "").trim().toUpperCase();
  let base = raw;
  let exchange = "NSE";
  const prefixed = raw.match(/^(NSE|BSE):(.+)$/);
  const suffixed = raw.match(/^(.+)\.(NS|BO)$/);
  if (prefixed) [, exchange, base] = prefixed;
  else if (suffixed) {
    base = suffixed[1];
    exchange = suffixed[2] === "NS" ? "NSE" : "BSE";
  } else if (raw.includes(".") || raw.includes(":")) {
    throw new Error(`${input}: only NSE (.NS) and BSE (.BO) stocks are supported`);
  }
  if (/^\d{6}$/.test(base)) {
    throw new Error(`${input}: BSE scrip codes are not supported; use the trading symbol, e.g. RELIANCE.BO`);
  }
  if (!BASE.test(base)) throw new Error(`${input}: not an NSE or BSE trading symbol`);
  return { symbol: `${base}.${exchange === "NSE" ? "NS" : "BO"}`, base, exchange };
}

// Yahoo files an NSE SME stock as EXAMPLE-SM.NS but keeps its daily history,
// splits and statements under EXAMPLE.NS. Any other symbol is returned as it is.
export const plainSymbol = (symbol) => symbol.replace(/-SM(?=\.NS$)/, "");
export const isSME = (symbol) => plainSymbol(symbol) !== symbol;

// Yahoo's exchange codes for the two Indian exchanges.
export const YAHOO_EXCHANGES = { NSI: "NSE", BSE: "BSE" };

const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 });
const grouped = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });

export const formatINR = (n) => (n == null || Number.isNaN(n) ? "n/a" : inr.format(n));
export const formatCrore = (n) => (n == null || Number.isNaN(n) ? "n/a" : `₹${grouped.format(n / 1e7)} crore`);
export const formatNumber = (n) => (n == null || Number.isNaN(n) ? "n/a" : grouped.format(n));
// Six significant digits and at least two decimals, so a penny stock's MACD of
// -0.0042 does not print as -0.00 (TradingAgents 0.7.1, #1567).
export function sigFigures(n) {
  if (n == null || !Number.isFinite(n)) return "N/A";
  const decimals = n === 0 ? 2 : Math.max(2, 5 - Math.floor(Math.log10(Math.abs(n))));
  const [whole, fraction] = n.toFixed(decimals).split(".");
  return `${whole}.${fraction.replace(/0+$/, "").padEnd(2, "0")}`;
}

// SEBI LODR Regulation 33: quarterly results within 45 days of the quarter end;
// the fourth quarter goes out with the audited annual results, within 60 days.
// Used as the latest date a period's figures can have become public.
export function resultsDeadline(periodEnd, annual = false) {
  const marchQuarter = periodEnd.slice(5, 7) === "03";
  return addDays(periodEnd, annual || marchQuarter ? 60 : 45);
}

// The index a decision is scored against: Nifty 50 for NSE, Sensex for BSE.
export const benchmarkFor = (symbol) => (symbol.endsWith(".BO") ? "^BSESN" : "^NSEI");
export const indexName = (symbol) => (symbol.endsWith(".BO") ? "Sensex" : "Nifty 50");
