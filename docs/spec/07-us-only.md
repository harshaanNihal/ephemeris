# 07. US-only parts and their Indian replacements

Status words: **replace** (an Indian source takes its place), **remap** (same
source, Indian symbols or settings), **keep** (works for India as is),
**drop** (not ported).

## Part by part

| Part | Where | Why it is US-tied | Port | Indian replacement |
|---|---|---|---|---|
| SEC EDGAR statements as filed | `vendors/sec_edgar.py`, `fundamental_data: sec_edgar,yfinance` | US filers only | **replace** | Yahoo statements for `.NS`/`.BO`, served for a past date only when the period's SEBI LODR deadline has passed (results within 45 days of a quarter end, 60 days for the annual audited results). Phase 2: NSE/BSE financial-results filings, which carry a broadcast timestamp |
| Yahoo insider trades (Form 4 timing) | `vendors/yahoo/fundamentals.py:148`, `date_window.py:134-150` | Form 4 rules; Yahoo has no Indian insider data | **replace** | NSE insider-trading disclosures under SEBI PIT Regulations (`nseindia.com/api/corporates-pit`), dated by the exchange broadcast, so they are point-in-time |
| StockTwits cashtag stream | `vendors/stocktwits.py:30-71` | US cashtags | **remap** | `api.stocktwits.com/api/2/streams/symbol/<SYMBOL>.NSE.json`. StockTwits lists Indian shares as `<SYMBOL>.NSE` and has no BSE stream, so a `.BO` ticker uses its NSE symbol when one exists |
| Reddit r/wallstreetbets, r/stocks, r/investing | `vendors/reddit.py:79` | US communities | **remap** | r/IndianStockMarket, r/IndiaInvestments, r/DalalStreetTalks, r/IndianStreetBets, searched for `SYMBOL OR "Company Name"` |
| Yahoo company news | `vendors/yahoo/news.py:87` | Yahoo tags almost no article with an Indian listing (`news.py:114-116`) | **replace** | Google News RSS, India edition (`hl=en-IN&gl=IN`), queried with `after:`/`before:` so a past window gets that window's articles, each with its `pubDate`. Plus NSE corporate announcements (official, timestamped) |
| Global news queries (Fed, S&P 500, ECB, BoE, BoJ) | `default_config.py:146-152` | US and Europe framing | **replace** | Google News India: RBI policy, Nifty and Sensex, India CPI and WPI, FII and DII flows, rupee and crude, Union Budget and fiscal deficit, and one global query for the Fed and US yields, which move foreign flows |
| FRED macro series | `vendors/fred.py`, `get_macro_indicators` | US series (FEDFUNDS, CPIAUCSL, DGS10, VIXCLS) | **replace** | Keyless market series from Yahoo: India VIX (`^INDIAVIX`), USD/INR (`INR=X`), Brent (`BZ=F`), Nifty 50, Nifty Bank, Sensex, US 10-year (`^TNX`). Optional, with a free `FRED_API_KEY`: FRED's India series (CPI, central bank rate, industrial production), still vintage-pinned |
| Polymarket event odds | `vendors/polymarket.py` | US events; live only | **drop** | none worth porting; Indian events are rarely listed and history is withheld anyway |
| SPY benchmark | `default_config.py:182-204` | US default | **keep** (already mapped) | `.NS → ^NSEI` (Nifty 50), `.BO → ^BSESN` (Sensex). Other suffixes dropped |
| TypeSafe Jev post screen | `agents/post_screen.py` | not US-tied, but a paid extra | **drop** for Phase 1 | none; the analyst reads unscreened posts and says so |
| Alpha Vantage vendor | `vendors/alpha_vantage/*` | US-centric coverage | **drop** | none |
| Symbol aliases (metals, forex, crypto, HK, Shanghai) | `dataflows/symbols.py:51-144` | not Indian stocks | **replace** | an India-only parser: `RELIANCE.NS`, `RELIANCE.BO`, `NSE:RELIANCE`, `BSE:500325`; a bare symbol is read as NSE, then BSE when NSE does not list it; anything that does not resolve to an NSE or BSE equity is rejected |
| Crypto asset type | `cli/prompts.py:118`, `AgentState.asset_type` | out of scope | **drop** | stocks only |
| "Today" from the host clock | `date_window.py:34-41` | host time zone | **replace** | today in IST (`Asia/Kolkata`), and NSE session state: 09:00-09:08 pre-open, 09:15-15:30 continuous, weekends and exchange holidays closed |
| `$`, `€`, `£`, `¥` price cleanup | `schemas.py:54` | currency symbols | **replace** | `₹`, `Rs.`, `INR`; reports format money as INR with Indian digit grouping (lakh, crore) |
| "Sell" as a tradeable short | `schemas.py:76-87` (Trader action) | in the US a short is routine | **replace** | Indian cash equity allows no overnight short for a retail account. Sell and Underweight mean exit or trim a long; paper trading never opens a short. The Trader's `stop_loss` is the stop on the shares held after the trade, below entry; a Sell's trim leaves some. An intraday or F&O short the Trader also proposes has its own `short_stop`, above entry, shown in the report but never paper traded. A stop on the wrong side of entry is dropped, since it is the other kind in the wrong field |
| Splits via `auto_adjust=True` | `vendors/yahoo/ohlcv.py:212-217` | not US-tied, but not point-in-time | **replace** | raw Yahoo chart prices re-adjusted only for splits and bonuses on or before the run date (Yahoo records an Indian bonus issue as a split); not adjusted for dividends |

## Data sources chosen for Phase 1

| Data | Source | Cost | Point-in-time |
|---|---|---|---|
| Daily OHLCV, splits and bonuses | Yahoo Finance chart API (`yahoo-finance2`), `.NS`/`.BO` | free, unofficial, personal use | yes for prices; adjustment re-done as of the run date |
| Indicators and snapshot | computed locally from those bars | free | yes |
| Company profile and valuation | Yahoo `quoteSummary` | free, unofficial | **no**: present-day only, withheld for a past date |
| Income statement, balance sheet, cash flow | Yahoo fundamentals time series | free, unofficial | partly: a period is served only after its LODR deadline; later restatements still leak |
| Insider trades | NSE PIT disclosures | free, unofficial, needs a browser-like session, may be blocked | yes, by broadcast date |
| Corporate announcements | NSE announcements API | same as above | yes, by broadcast time |
| Company news | Google News RSS (India) | free, unofficial | yes, by `pubDate`; ranking is today's |
| Macro and market news | Google News RSS (India) | free | same |
| Macro series | Yahoo index, FX and commodity series; FRED India series with a key | free | Yahoo series yes; FRED via vintage pin |
| Social | StockTwits `.NSE`, Reddit RSS | free, rate-limited | **no**: recent items only; a past window is reported unavailable |
| Benchmarks | `^NSEI`, `^BSESN` from Yahoo | free | yes |
| Trading calendar | NSE trading days read from `^NSEI` bars for the past; the published 2026 holiday list for future days | free | yes |

Paid options for later, not used: an NSE data licence or a vendor that holds
one (real-time and official end-of-day), broker APIs (Zerodha Kite Connect,
Upstox, Dhan, Angel One SmartAPI) for candles and later order routing, and
fundamentals databases that record filing dates and restatements (CMIE
Prowess, ACE Equity, Capitaline). Their current prices were not checked.

## Where point-in-time is not possible

- **Company profile**: no historical vintage on any free source. Withheld.
- **Restated statements**: Yahoo serves the latest figures. A deadline-based
  cutoff stops early disclosure, not later revision.
- **Social posts**: no free archive. A historical run says so.
- **The model itself**: an LLM trained after the run date may already know
  what happened. No data rule fixes this. Backtests on dates before the
  model's training cutoff are optimistic by an unknown amount.
- **Survivorship**: a backtest over today's listed names misses companies that
  were delisted or merged.

## Evidence

- Upstream paths in the table.
- StockTwits `.NSE` symbols, Google News India and the Indian subreddits: the
  user's own `trading-check` skill, `TradingAgents/.claude/skills/trading-check/fetch.py:49-127`,
  which already reads them for `.NS`/`.BO`.
- 2026 NSE/BSE equity holidays: NSE circulars NSE/CMTR/71775 (12 Dec 2025) and
  NSE/CMTR/72260 (12 Jan 2026), as listed at
  <https://www.multibagg.ai/feeds/nse-bse-holiday-calendar-cmum7opyi00010agmbmglas5z>.
- SEBI LODR Regulation 33 (results timelines); SEBI PIT Regulations 2015
  (insider disclosures); T+1 rolling settlement in Indian equities since
  January 2023.

## Unknowns

- How long NSE's JSON endpoints keep working for a script. They have no
  published contract. Observed on 2026-11-04: the financial-results endpoint
  answered a request sent with a browser User-Agent and timed out for one sent
  with a tool's own User-Agent. The port sends its own, so expect "unavailable".
- Whether StockTwits returns any messages for most `.NSE` symbols outside the
  large caps.
- Whether Google News' `before:` operator returns complete results for windows
  more than a year old. It returns some; completeness was not measured.
- The 2026 holiday list was taken from a secondary source quoting the NSE
  circulars, not from the circular PDF itself. A special session (Muhurat
  trading, 8 November 2026) is not in the list.
- Whether Yahoo reports every Indian bonus issue as a split. Checked for
  RELIANCE's 1:1 bonus of October 2024 only: Yahoo's chart API returns a 2:1
  split on 2024-10-28 and adjusts every earlier bar, prices halved and volume
  doubled
  (`test/market.test.js` uses that event).
