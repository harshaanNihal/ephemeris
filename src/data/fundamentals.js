// The Fundamentals Analyst's tools (spec 05, India rules in spec 07).

import { addDays, formatCrore, formatINR, isSME, resultsDeadline, sigFigures } from "../india.js";
import { isHistorical, PROFILE_WITHHELD, withheld } from "../pointintime.js";
import { NoDataError, NotConfiguredError } from "./errors.js";
import { insiderTrades, nseTime, resultDates } from "./nse.js";
import { profile, statementSeries } from "./yahoo.js";

export async function fundamentals({ symbol }, asOfDate) {
  if (isHistorical(asOfDate)) return withheld("Company Fundamentals", symbol, asOfDate, PROFILE_WITHHELD);
  const s = await profile(symbol);
  const d = s.summaryDetail ?? {};
  const k = s.defaultKeyStatistics ?? {};
  const f = s.financialData ?? {};
  const p = s.summaryProfile ?? {};
  const pct = (x) => (x == null ? null : `${(x * 100).toFixed(2)}%`);
  // Yahoo works these out from the -SM symbol's one day of prices, so a 52-week
  // high would be today's high.
  const falseRange = isSME(symbol) ? /^(52 Week|50 Day|200 Day)/ : null;
  const fields = [
    ["Name", s.price?.longName], ["Sector", p.sector], ["Industry", p.industry],
    ["Market Cap", d.marketCap && formatCrore(d.marketCap)], ["PE Ratio (TTM)", d.trailingPE], ["Forward PE", d.forwardPE],
    ["PEG Ratio", k.pegRatio], ["Price to Book", k.priceToBook], ["EPS (TTM)", k.trailingEps && formatINR(k.trailingEps)],
    ["Forward EPS", k.forwardEps && formatINR(k.forwardEps)], ["Dividend Yield", pct(d.dividendYield)], ["Beta", d.beta],
    ["52 Week High", d.fiftyTwoWeekHigh && formatINR(d.fiftyTwoWeekHigh)], ["52 Week Low", d.fiftyTwoWeekLow && formatINR(d.fiftyTwoWeekLow)],
    ["50 Day Average", d.fiftyDayAverage && formatINR(d.fiftyDayAverage)], ["200 Day Average", d.twoHundredDayAverage && formatINR(d.twoHundredDayAverage)],
    ["Revenue (TTM)", f.totalRevenue && formatCrore(f.totalRevenue)], ["Gross Profit", f.grossProfits && formatCrore(f.grossProfits)],
    ["EBITDA", f.ebitda && formatCrore(f.ebitda)], ["Profit Margin", pct(f.profitMargins)], ["Operating Margin", pct(f.operatingMargins)],
    ["Return on Equity", pct(f.returnOnEquity)], ["Return on Assets", pct(f.returnOnAssets)],
    ["Debt to Equity", f.debtToEquity == null ? null : `${f.debtToEquity}% (${(f.debtToEquity / 100).toFixed(2)}x)`],
    ["Current Ratio", f.currentRatio], ["Book Value per Share", k.bookValue && formatINR(k.bookValue)],
    ["Free Cash Flow", f.freeCashflow && formatCrore(f.freeCashflow)],
  ].filter(([l, v]) => v != null && v !== "" && !falseRange?.test(l));
  if (!fields.length) throw new NoDataError(`Yahoo has no profile fields for ${symbol}`);
  return `# Company Fundamentals for ${symbol}\n\n${fields.map(([l, v]) => `${l}: ${v}`).join("\n")}`;
}

const STATEMENTS = {
  balance_sheet: ["Balance Sheet", "balance-sheet"],
  cashflow: ["Cash Flow", "cash-flow"],
  income_statement: ["Income Statement", "financials"],
};
const RAW_FIELDS = /EPS|Shares|Rate|Ratio/i;
const SKIP = new Set(["TYPE", "date", "periodType", "periodEnd"]);

// Splits a statement's periods into those public by the run date and a note
// naming any that ended before it but are not yet past their deadline: those
// may well be public already, and saying so stops an agent reading the gap as
// missing results.
export function servable(rows, asOfDate, broadcast = new Map(), annual = false) {
  const publicBy = (r) => broadcast.get(r.periodEnd) ?? resultsDeadline(r.periodEnd, annual);
  const pending = rows.filter((r) => r.periodEnd <= asOfDate && publicBy(r) > asOfDate).map((r) => `${r.periodEnd} (due by ${publicBy(r)})`);
  const held = pending.length
    ? `# Not served: the period(s) ended ${pending.join(", ")}. Their results may already have been published by ${asOfDate}, ` +
      "but no filing date is available here, so they are held back. Their absence is not a sign of missing or late results.\n"
    : "";
  return { rows: rows.filter((r) => publicBy(r) <= asOfDate), held };
}

// Yahoo's statements for an SME stock can stop years back; a warning then,
// so an agent does not read them as current. 548 days is 18 months.
export function oldFigures(symbol, newest, asOfDate) {
  return isSME(symbol) && newest < addDays(asOfDate, -548)
    ? `# WARNING: these figures are old, not current: the newest period here ended ${newest}, more than 18 months before ${asOfDate}\n`
    : "";
}

// A period's figures are served once they were public: the NSE broadcast date
// when NSE access is on, else the SEBI LODR deadline, which no filing is later than.
export async function statement({ symbol, base, nse }, kind, freq = "quarterly", asOfDate) {
  const [title, module] = STATEMENTS[kind];
  const type = freq === "annual" ? "annual" : "quarterly";
  let rows = await statementSeries(symbol, module, type);
  let note = "";
  if (!rows.length && type === "quarterly") {
    rows = await statementSeries(symbol, module, "annual");
    note = `# Yahoo has no quarterly ${title.toLowerCase()} for ${symbol} (Indian companies file the balance sheet and cash flow half-yearly); annual figures shown\n`;
  }
  let rule = "every period Yahoo holds";
  let held = "";
  if (isHistorical(asOfDate)) {
    const broadcast = await resultDates(nse, base).catch(() => new Map());
    rule = broadcast.size ? "periods broadcast on NSE by this date" : "periods whose SEBI LODR results deadline (45 days, 60 for March and annual) has passed";
    ({ rows, held } = servable(rows, asOfDate, broadcast, type === "annual"));
  }
  rows = rows.sort((a, b) => (a.periodEnd < b.periodEnd ? 1 : -1)).slice(0, 8);
  if (!rows.length) {
    if (held) return `# ${title} data for ${symbol} (${freq}), as of ${asOfDate}: ${rule}\n${held}`;
    throw new NoDataError(`no ${title.toLowerCase()} periods for ${symbol} were public by ${asOfDate}`);
  }
  const fields = [...new Set(rows.flatMap(Object.keys))].filter((key) => !SKIP.has(key));
  const cell = (key, v) => (v == null ? "" : RAW_FIELDS.test(key) ? String(v) : sigFigures(v / 1e7));
  return [
    `# ${title} data for ${symbol} (${freq}), as of ${asOfDate}: ${rule}`,
    `${oldFigures(symbol, rows[0].periodEnd, asOfDate)}${held}${note}# Values in ₹ crore except per-share figures, share counts and rates`,
    ["field", ...rows.map((r) => r.periodEnd)].join(","),
    ...fields.map((key) => [key, ...rows.map((r) => cell(key, r[key]))].join(",")),
  ].join("\n");
}

// SEBI PIT disclosures from NSE, kept only once disclosed by the run date. The
// response's field names were not inspected (spec 07 unknowns), so a row whose
// disclosure date cannot be read is dropped from a past run.
export async function insider({ base, nse, symbol }, asOfDate) {
  if (!nse) throw new NotConfiguredError("insider disclosures come from NSE; set EPHEMERIS_NSE=on to read them");
  const from = addDays(asOfDate, -90);
  const rows = (await insiderTrades(nse, base, from, asOfDate)).filter((r) => {
    const at = nseTime(r.date || r.intimDt);
    return at ? at.date <= asOfDate : !isHistorical(asOfDate);
  });
  if (!rows.length) return `No insider-trading disclosures on NSE for ${symbol} between ${from} and ${asOfDate}`;
  const keys = Object.keys(rows[0]).filter((key) => typeof rows[0][key] !== "object").slice(0, 12);
  return [`# Insider disclosures (SEBI PIT) for ${symbol}, ${from} to ${asOfDate}`, keys.join(","),
    ...rows.slice(0, 40).map((r) => keys.map((key) => String(r[key] ?? "").replace(/,/g, ";")).join(","))].join("\n");
}
