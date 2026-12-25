# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

React + Vite (chosen for this project), built once with `npm run build`. The Node CLI serves the build locally with `ephemeris serve`, and `ephemeris export` writes the same build with a read-only data snapshot for a static web page or a claude.ai artifact.

## Users

The user: a developer who invests in Indian stocks and runs Ephemeris on their own computer, usually after the market closes. A read-only snapshot shows the desk without letting anyone start runs.

## Product Purpose

Ephemeris runs a TradingAgents-style firm of LLM agents on one NSE or BSE stock as of one date and rates it Buy, Overweight, Hold, Underweight or Sell. The GUI covers six jobs, all chosen for the user:

1. Start a run and watch it: pick a ticker and date, then see each agent finish live. A run takes 13 to 18 minutes on the default model split (measured on 4 November 2026; shorter with the original split) and spends LLM credits.
2. Read the reports and debates: the analyst reports, the bull and bear debate, the Research Manager's plan, the trader's plan, the risk debate and the Portfolio Manager's decision.
3. Track the paper book: positions, fills, cash and equity against the Nifty 50.
4. Score past calls: the track record (added 6 November 2026), out of sample only and with its uncertainty: direction right and the edge over the index with 90% ranges, how stated chances held up, the edge over a week, a month and a quarter, and how many independent calls it would take to tell the record from a coin toss; every call with its outcomes and reflection; and backtest sweeps.
5. Check the Kronos forecast (added 5 November 2026): a candlestick model's forecast of the next five trading days, as a median path with a 10th to 90th percentile band, shown beside the desk's decision on the Desk and in each run.
6. Watch prices (added 5 November 2026): the Nifty 50, the Sensex and the last price of every stock on the desk, live while NSE is open.

Success: the user reaches a decision's reasoning faster than reading the markdown report tree, and can tell how past calls did.

## Positioning

The only India-only port of TradingAgents, built from a spec reverse engineered from the original and checked against recorded runs of it with REA. Point-in-time rules keep data from after the analysis date out of every run.

## Operating Context

- Runs start from the GUI or the CLI (interactive, flags-only, or cron), and both write the same result folders under `~/.ephemeris/results`.
- Dates and market hours are IST; NSE holidays close the market; prices are in INR with Indian digit grouping (₹12,34,567).
- The original TradingAgents is often open beside it for comparison.

## Capabilities and Constraints

- Phase 1 is analysis and paper trading only. Nothing in the GUI may suggest that a real order was placed or can be placed.
- A rating that cannot be read comes back as REVIEW and must be shown as unrated, not as a call.
- Paper orders fill at the next session's open in whole shares; Indian retail cash accounts cannot short overnight, so Sell and Underweight trim or exit a long.
- The local server binds to this machine only. LLM keys stay in `.env` and never reach the browser or the snapshot.
- Some data cannot be point-in-time (company profile, social posts, statement restatements); reports say so and the GUI must not hide it.
- Backtests and settlement run from the CLI or the GUI; backtest sweeps are long (one run per cell).
- Kronos is an optional fifth analyst, run by a local Python sidecar the user starts with `ephemeris kronos`. Its forecast is shown beside the call and scored; the debates do not read it. When the sidecar is off or down, runs go on without it and say so. A forecast dated before July 2024 falls inside Kronos's training data and must be shown as not point-in-time.
- Live prices come from Yahoo, delayed 15 minutes, and are for display only: no agent reads them. They refresh every 30 seconds only while NSE is open and the tab is showing; the time of each quote is always shown. An exported page carries the prices at export.

## Brand Commitments

- Name: Ephemeris, after the astronomer's table of where each body will be on each day, published in advance and checked against the sky, as the desk states its calls in advance and checks them. The CLI is `ephemeris`.
- Credits TradingAgents by Tauric Research (Apache-2.0) for everything ported.
- Every surface that shows a rating says it is analysis only, not investment advice.
- The look is the Indian broker-app standard, after Zerodha Kite (chosen 5 November 2026, reaffirmed on 6 November over a full observatory redesign, whose round charts hid detail; charts stay linear and lose no information): calm, white, dense, a watchlist on the left. It borrows the approach, never Zerodha's name, logo or exact colours, and no control may look like it places an order.

## Evidence on Hand

- `npm run demo` builds a desk of invented companies with every view filled: runs, settled and waiting calls, a paper book, a backtest sweep and Kronos forecasts.
- `test/fixtures/` holds price rows that check the indicators and one invented saved run.
- Empty states must say how to create what is missing; never fabricate sample positions, returns or forecasts.

## Product Principles

1. The reasoning is the product. The agents' reports must be comfortable to read at length.
2. Honest about uncertainty: unrated, pending, held-back and not-point-in-time are shown plainly.
3. Analysis only, everywhere. No control or copy implies a real trade.
4. Indian by default: IST, NSE calendar, INR with lakh and crore grouping.
5. Signals inform, the firm decides. Kronos and live prices sit beside the agents' reasoning and never stand in for it.
6. Sharing ratings is regulated. The shared snapshot carries a notice that it is not research and that sharing ratings needs SEBI Research Analyst registration.
