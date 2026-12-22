# 05. Data contracts

## How a tool call reaches a vendor

1. The model calls a tool with only the arguments it may choose. The symbol is
   injected from `company_of_interest` and the run date from `trade_date`
   through `InjectedState`, so the model can neither change the instrument nor
   move the date (`agents/tools.py:1-5`).
2. The tool clamps every date to the run date: `as_of(requested, trade_date)`
   returns the requested date only when it parses and is not later, else the
   run date; `as_of_window(start, end, trade_date)` clamps the end, and a window
   wholly after the run date keeps its length and moves back to end there. An
   unreadable start is sent back to the model as an error string
   (`dataflows/date_window.py:78-105`).
3. `route_to_vendor(method, ...)` finds the tool's category, reads the vendor
   chain from `tool_vendors[method]` or `data_vendors[category]`, keeps the
   vendors that implement the method, and tries them in order
   (`dataflows/router.py:160-297`). It never falls back to a vendor the user
   did not list.
4. Vendors raise typed errors: `NoMarketDataError` (empty or stale),
   `VendorUnavailableError` (throttled, failed, unreachable),
   `VendorNotConfiguredError` (missing key) (`dataflows/errors.py:21-58`).
   The router turns them into text the model reads:
   - any vendor unavailable → `DATA_UNAVAILABLE: no configured vendor could
     serve <method> right now (...). ... do not estimate or fabricate values.`
   - every answering vendor had no data → `NO_DATA_AVAILABLE: No usable market
     data for '<symbol>' ...`
   - every vendor raised something untyped → re-raised, except for the
     optional `macro_data` and `prediction_markets` categories, which return
     `DATA_UNAVAILABLE: optional <category> could not be retrieved`.

## Tools

| Tool | Model args | Default vendor | Output | Look-ahead guard |
|---|---|---|---|---|
| `get_stock_data` | `start_date`, `end_date` | yfinance | `# Stock data for X from a to b`, record count, CSV of OHLCV (2 dp) | window clamped; Yahoo `history(end=end+1)`; stale frame (latest row > 10 days before end) rejected |
| `get_indicators` | `indicator` (one or comma list), `curr_date`, `look_back_days=30` | yfinance (stockstats) | `## <ind> values from a to b:` one line per calendar day (`N/A: Not a trading day` on gaps), then the indicator's description | date clamped; computed on `load_ohlcv` rows `<= as_of` |
| `get_verified_market_snapshot` | `curr_date`, `look_back_days=30` | Yahoo only | markdown: requested date, latest row used, OHLCV table, 11 indicators on the latest row, last N closes (N ≤ 30), usage note | date clamped; rows re-filtered `<= as_of`; prices not gap-filled |
| `get_fundamentals` | `curr_date` | yfinance (`sec_edgar` listed but has no implementation) | `# Company Fundamentals for X` + up to 28 `Label: value` lines with units | a past date returns a withheld notice: `Ticker.info` has no vintage |
| `get_balance_sheet`, `get_cashflow`, `get_income_statement` | `freq=quarterly`, `curr_date` | sec_edgar, then yfinance | `# <Title> data for X (<freq>)` + CSV | SEC EDGAR: facts filed on or before the date, at the vintage then current. Yahoo: withheld for a past date (no filing date) |
| `get_news` | `start_date`, `end_date` | yfinance | `## X News, from a to b:` then `### title (source: publisher)`, summary, link | window clamped; articles kept only if `start <= pub < end + 1 day` (UTC); undated kept only when the window reaches today; a feed that cannot reach the window says "unavailable", not "no news" |
| `get_global_news` | `curr_date`, `look_back_days?=7`, `limit?=10` | yfinance search over `global_news_queries` | `## Global Market News, from a to b:` + articles, deduped by title | same window rule; out-of-window articles do not use up the limit |
| `get_insider_transactions` | none | yfinance | `# Insider Transactions data for X` + CSV | withheld for a past date (trade date, not filing date) |
| `get_macro_indicators` | `indicator` (alias or FRED ID), `curr_date`, `look_back_days?=365` | fred | series title, units, frequency, latest value, change, up to 40 rows | `observation_end = as_of`; vintage pinned with `realtime_start = realtime_end = min(as_of, FRED today)` |
| `get_prediction_markets` | `topic`, `limit?=6` | polymarket | most-traded open markets: probability, volume, resolution date, 1-week move | withheld for a past date (live odds only) |

Evidence: `agents/tools.py:18-291`; vendors as listed in
`dataflows/router.py:97-149`.

## Data functions behind the tools

### `load_ohlcv(symbol, as_of_date, fill_gaps=True)` (`vendors/yahoo/ohlcv.py:161`)

- **Source**: `yf.Ticker(canonical).history(start=today-5y, end=today+1,
  auto_adjust=True, actions=False)`.
- **Cache**: one CSV per symbol under `data_cache_dir`, valid only on the day
  it was written; a same-day request for today refetches after 900 s, because
  Yahoo's intraday bar is not a close (`ohlcv.py:146-158`).
- **Output**: a frame of Date, Open, High, Low, Close, Volume, dates normalised
  to the bar's local calendar day.
- **Look-ahead**: rows after `as_of_date` dropped (`ohlcv.py:230`); a closeless
  last bar is dropped; stale frames rejected.
- **Not point-in-time**: `auto_adjust=True` means every price is adjusted for
  every split and dividend up to today, including those after `as_of_date`.

### Indicators (`vendors/yahoo/market.py:68-235`, `stockstats`)

Computed on the full frame up to `as_of_date`, with `stockstats` 0.6.x
semantics. The port must match these:

| Name | Definition |
|---|---|
| `close_N_sma` | rolling mean, window N, `min_periods=1` |
| `close_N_ema` | `ewm(span=N, adjust=True, min_periods=1)` |
| `macd`, `macds`, `macdh` | EMA12 − EMA26; EMA9 of macd; macd − macds |
| `rsi` (14) | first diff 0; up/down split; SMMA = `ewm(alpha=1/14, adjust=True)`; `100·up/(up+down)`, 50 when both are 0; first value 50 |
| `boll`, `boll_ub`, `boll_lb` (20) | SMA20 ± 2 × rolling std (`ddof=1`, `min_periods=1`, so NaN on the first row) |
| `atr` (14) | true range with the first bar's previous close = its own close; SMMA14 |
| `vwma` (14) | rolling Σ(typical price × volume) / Σ volume, `min_periods=1`; 0 when volume sums to 0 |
| `mfi` (14) | typical-price money flow split by the sign of the typical-price change; `pos / (pos + neg)`; first 14 values forced to 0.5. **A 0-1 fraction**, while the description says ">80 overbought" |

Evidence: `.venv/.../stockstats.py:515-531` (rsi), `:589` (smma), `:640-650`
(tr), `:821` (atr), `:1042` (sma), `:1123` (ema), `:1207-1225` (boll),
`:1227-1245` (macd), `:1397` (mov_std), `:1412-1425` (vwma), `:1457-1480`
(mfi), `:45-90` (default windows).

### `get_YFin_data_online` (`vendors/yahoo/market.py:18-65`)

`Ticker.history(start, end + 1 day)` with yfinance's default adjustment.
Rounded to 2 dp. Rejects a stale frame.

### `get_closes(symbol, start, end)` (`vendors/yahoo/market.py:268`)

Daily closes in `[start, end)`. Used only by settlement, after the fact.

### News (`vendors/yahoo/news.py:87-201`)

Quote feed `Ticker.get_news(count=news_article_limit)`; when empty, Yahoo
search filtered to articles tagged with the symbol. A comment says Yahoo tags
no article with most non-US listings (`news.py:114-116`), so for an `.NS`
ticker this path usually reports news unavailable.

### Instrument identity (`agents/context.py:61-104`)

`Ticker.info` fields `longName`/`shortName`, `sector`, `industry`,
`exchange`, `quoteType`. Present-day only, so a past run gets the name alone.

### Social (`vendors/stocktwits.py:74`, `vendors/reddit.py:248`)

- StockTwits: `api.stocktwits.com/api/2/streams/symbol/<SYM>.json`, latest 30
  messages, each with a user Bullish/Bearish tag. Trimmed to the window.
- Reddit: one combined RSS search over the subreddits, `sort=new&t=week`, up
  to 100 entries, 5 per subreddit shown, 240-character body excerpts.
- Neither is archived: a past window they cannot reach is reported as
  unavailable through `coverage_gap` (`date_window.py:44-68`).

### Settlement prices (`memory/settlement.py:52-98`)

`fetch_returns(ticker, trade_date, holding_days=5, benchmark)`: stock closes
from the trade date, benchmark closes from a week earlier. Needs more than
`holding_days` stock bars, else the decision stays pending. Entry is the first
bar on or after the trade date, exit the `holding_days`-th bar after it; the
benchmark is valued `asof` both. Returns raw return, alpha (raw − benchmark),
holding days and the exit date as `resolution_date`.

### Memory log lessons (`memory/log.py:93-130`)

`get_past_context(ticker, n_same=5, n_cross=3, as_of)`: resolved entries only;
for a past run only those resolved on or before the run date. Same-ticker
entries in full, cross-ticker entries as reflection only.

## Evidence

Inline above. Also `dataflows/date_window.py:1-170`, `dataflows/router.py:1-297`,
`dataflows/vendors/fred.py:24-233`, `dataflows/vendors/polymarket.py:70-92`,
`dataflows/vendors/sec_edgar.py:1-257`.

## Unknowns

- How much of the five-year Yahoo frame for an `.NS` symbol has gaps or
  zero-volume days. The port reports what it sees; not audited.
- Whether Yahoo's quote feed returns any news for `RELIANCE.NS` today. The
  reference run's news section answers this for one date.
- `auto_adjust=True` versus the `close` field the port reads: Yahoo's chart
  `close` is split-adjusted but not dividend-adjusted. The size of the
  difference over five years for RELIANCE was not measured before the port.
