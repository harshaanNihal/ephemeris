// The analysts' tools (spec 05), built for one run. The symbol and the run date
// are closed over, so a model can neither change the instrument nor read past
// the date: every date it passes is clamped to the run date.

import { tool } from "@langchain/core/tools";
import { z } from "zod";
import { asOf, asOfWindow } from "./pointintime.js";
import { guarded } from "./data/errors.js";

const date = (what) => z.string().describe(`${what} in YYYY-MM-DD format`);
const optionalInt = (what) => z.number().int().nullable().optional().describe(what);

export function makeTools(data, run, config) {
  const { tradeDate } = run;
  const make = (name, description, schema, fn) => tool(guarded(name, fn), { name, description, schema });
  const windowed = (fn) => ({ start_date, end_date }) => {
    const [start, end] = asOfWindow(start_date, end_date, tradeDate);
    return fn(start, end);
  };

  const market = [
    make("get_stock_data", "Daily OHLCV price rows for the instrument under analysis, in rupees, adjusted only for splits and bonuses up to the end date. Call this first.",
      z.object({ start_date: date("Start date"), end_date: date("End date") }),
      windowed((start, end) => data.stockData(run, start, end))),
    make("get_indicators", "One technical indicator for the instrument over a window, one value per calendar day. Call once per indicator, using its exact name.",
      z.object({ indicator: z.string().describe("Indicator name, e.g. rsi or macd"), curr_date: date("The current trading date"), look_back_days: optionalInt("How many days to look back, default 30") }),
      async ({ indicator, curr_date, look_back_days }) => {
        const names = indicator.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
        const parts = await Promise.all(names.map((n) => guarded("get_indicators", () => data.indicatorWindow(run, n, asOf(curr_date, tradeDate), look_back_days ?? 30))()));
        return parts.join("\n\n");
      }),
    make("get_verified_market_snapshot", "Deterministic snapshot: the latest OHLCV row on or before curr_date, common indicators and recent closes. Call it before making any exact price or indicator claim, and treat it as the source of truth.",
      z.object({ curr_date: date("The current trading date"), look_back_days: optionalInt("Recent rows to include, at most 30") }),
      ({ curr_date, look_back_days }) => data.snapshot(run, asOf(curr_date, tradeDate), look_back_days ?? 30)),
  ];

  const news = [
    make("get_news", "News about the company under analysis in a window: Indian media through Google News India, and NSE corporate announcements when enabled.",
      z.object({ start_date: date("Start date"), end_date: date("End date") }),
      windowed((start, end) => data.companyNews(run, start, end, config.newsArticleLimit))),
    make("get_global_news", "Indian market and macro news: RBI policy, Nifty and Sensex, inflation, FII/DII flows, the rupee, crude, the budget, and the US Fed.",
      z.object({ curr_date: date("Current date"), look_back_days: optionalInt("Days to look back; omit for the default"), limit: optionalInt("Max articles; omit for the default") }),
      ({ curr_date, look_back_days, limit }) =>
        data.globalNews(asOf(curr_date, tradeDate), look_back_days ?? config.globalNewsLookbackDays, limit ?? config.globalNewsLimit, config.globalNewsQueries)),
    make("get_macro_indicators", "A macro or market series up to the date: india_vix, usd_inr, brent, nifty_50, nifty_bank, sensex, us_10y, or a FRED series ID when FRED is configured.",
      z.object({ indicator: z.string().describe("Series alias or FRED series ID"), curr_date: date("Current date"), look_back_days: optionalInt("Window in days; omit for one year") }),
      ({ indicator, curr_date, look_back_days }) => data.macro(run, indicator, asOf(curr_date, tradeDate), look_back_days ?? 365)),
  ];

  const statementTool = (name, kind, what) => make(name, `The company's ${what}, only for periods that were public by the date.`,
    z.object({ freq: z.enum(["quarterly", "annual"]).nullable().optional().describe("Reporting frequency, default quarterly"), curr_date: date("Current date").nullable().optional() }),
    ({ freq, curr_date }) => data.statement(run, kind, freq ?? "quarterly", asOf(curr_date, tradeDate)));

  const fundamentals = [
    make("get_fundamentals", "Company profile and valuation: market cap, P/E, P/B, margins, returns, leverage. Present-day only, so withheld for a past date.",
      z.object({ curr_date: date("Current date") }),
      ({ curr_date }) => data.fundamentals(run, asOf(curr_date, tradeDate))),
    statementTool("get_balance_sheet", "balance_sheet", "balance sheet (Indian companies publish it half-yearly)"),
    statementTool("get_cashflow", "cashflow", "cash flow statement"),
    statementTool("get_income_statement", "income_statement", "income statement"),
    make("get_insider_transactions", "Insider trading disclosures under SEBI PIT Regulations for the last 90 days, from NSE.",
      z.object({}), () => data.insider(run, tradeDate)),
  ];

  return { market, news, fundamentals };
}
