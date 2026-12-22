# The paper's approaches in Ephemeris

Paper: Xiao, Sun, Luo, Wang. *TradingAgents: Multi-Agents LLM Financial Trading
Framework*. arXiv:2412.20138, v7 (3 June 2025). Read from the arXiv HTML on
2026-11-04 and checked again on 2026-11-05, when v7 was still the latest.

The original code departs from its paper in places (README, "Findings that
differ from the paper"). Ephemeris follows the paper wherever the paper is
specific, and keeps the code's behaviour behind a switch where the two differ.
Each row names the paper's section, what Ephemeris does, and the code that
shows it.

## Followed

| Paper (section) | Ephemeris | Evidence |
|---|---|---|
| A firm of specialised roles: four analysts, bull and bear researchers, a trader, a risk team, a fund manager (3) | The same roles as LangGraph nodes | `src/graph.js` `buildGraph` |
| "Four analysts concurrently gather relevant market information" (figure 1) | The analysts run side by side and join before the bull researcher | `src/graph.js` `buildGraph` |
| Fundamentals analyst: statements, earnings, insider transactions (3) | Statements as filed by the analysis date, profile, SEBI PIT insider disclosures | `src/agents/analysts.js` `FUNDAMENTALS`, `src/data/fundamentals.js` |
| News analyst: articles, government announcements, macro indicators (3) | Indian company and market news, NSE announcements, RBI and macro series | `src/agents/analysts.js` `NEWS`, `src/data/news.js`, `src/data/macro.js` |
| Technical analyst selects the indicators for each asset (3) | Chooses up to eight from a menu, now with KDJ | `src/agents/analysts.js` `MARKET`, `src/indicators.js` `INDICATORS` |
| Sentiment scored by auxiliary models (4, 5.2) | The quick model scores every headline and post from -1 to 1; the analyst reads the tally | `src/agents/analysts.js` `scoreSentiment`, `src/agents/schemas.js` `SentimentScores` |
| Structured reports in a global state; natural language only in debates, each stored as a structured entry (4) | Shared graph state; structured outputs for the managers, trader and sentiment; debate histories kept in state | `src/graph.js` `State`, `src/agents/schemas.js` |
| Researchers debate n rounds; a facilitator picks the prevailing view (4) | Bull and bear for n rounds; the Research Manager judges | `src/agents/debate.js`, `src/agents/decision.js` `researchManager` |
| Trader: a decision signal and a report, with timing and size (3, 4) | Action, reasoning, entry, stop and sizing | `src/agents/schemas.js` `TraderProposal` |
| Risk team: risk-seeking, neutral and conservative views for n rounds under a facilitator (4) | Aggressive, neutral and conservative analysts; the Portfolio Manager judges | `src/agents/debate.js` `STANCES` |
| Fund manager approves and executes (4) | The Portfolio Manager's decision; execution is a paper order in Phase 1 | `src/agents/decision.js` `portfolioManager`, `src/paper.js` |
| ReAct: reasoning and acting together (3) | The tool-using analysts reason, call tools, read results and repeat | `src/agents/analysts.js` `toolLoop` |
| Quick models retrieve and summarise; deep models analyse, write reports and decide, including the analysts, researchers and trader (4) | The default `paper` split: quick gathers, scores and runs the risk team; deep writes the analysts' reports and decides | `src/llm.js` `MODEL_TIERS`, `modelFor` |
| Swappable backbones, hosted or local (4) | Twelve providers, quick and deep set separately | `src/llm.js` `chatModel` |
| Data only up to the decision day (5.1) | Point-in-time dates, IST news windows, statements held to their filing deadline, split adjustment as of the run | `src/pointintime.js`, `src/data/fundamentals.js` `servable` |
| A daily cycle: decide, execute, score, next day (5.1) | Backtests run one analysis per session by default; each signal trades at the next open. Independent cells run side by side, and a cell waits for every cell whose lesson it could read, so the cycle's order holds | `src/cli.js` `backtest`, `src/evaluate.js` `simulate`, `src/backtest.js` `runBacktest` |
| Cumulative return, annualized return, Sharpe ratio, maximum drawdown (appendix 8.2) | Computed per sweep and ticker | `src/evaluate.js` `metrics` |
| Baselines: buy and hold, MACD, KDJ and RSI, ZMR, SMA (appendix 8.1) | All five over the same sessions | `src/evaluate.js` `baselines` |
| Explainable decisions in natural language (6) | Every agent's report is saved and shown in the GUI | `src/report.js`, `gui/src/Runs.jsx` `RunDetail` |
| A reflective agent refines strategy (6, 7; named, never described) | Decisions are settled against the benchmark and reflected on, and later runs read the lessons, most recent decision first | `src/memory.js` `settleMemory`, `reflect`, `pastContext` |
| (the same) | Once ten independent out-of-sample calls have settled, the Portfolio Manager also reads the desk's own record as of the run's date: direction right, edge and how its stated chances held up | `src/scorecard.js` `recordNote`, `src/graph.js` `memoryLog` |

## Choices the paper leaves open

The paper gives no parameters for these, so Ephemeris states its own in every
evaluation report (`src/evaluate.js` `PARAMS`):

- A signal made after a close trades at the next session's open, fully
  invested or fully in cash, with the paper book's 12 basis points a side.
- Annualized return uses N years = sessions / 252. The Sharpe ratio uses
  daily returns annualized by the square root of 252, less a risk-free rate of
  5.5% (`EPHEMERIS_RISK_FREE_RATE`). That is about India's 91-day T-bill
  in October 2026 (5.57% at the 7 October auction) and the 5.5% repo rate.
- MACD(12, 26, 9); KDJ(9, 3, 3) with RSI(14) at 30 and 70 and J at 0 and 100;
  ZMR as a 20-session z-score in below -1 and out at 0; SMA(20) against
  SMA(50).
- The paper does not say which model the risk team uses; it stays on the
  quick model.
- The paper's facilitator sets the number of debate rounds ("nn rounds",
  never a number); here the depth setting does, as in the original code.
- A call is scored over the holding window from the first close after its
  date, as TradingAgents does since 0.7.0 (#1518): a run reads news published
  after its date's close, so the decision day's close would score it on what
  it already knew. The paper book and the evaluation trade at the next open,
  which is look-ahead free for the same reason.

## Added beyond the paper

- **A chance to beat the index.** The paper's fund manager gives a decision
  and nothing to check it against. The Portfolio Manager here also states,
  from 0 to 1, the chance the stock beats the Nifty 50 or Sensex over the
  window the call is scored on (`beat_probability` in
  `src/agents/schemas.js` `portfolioDecision`). Each run's `call.json`
  keeps it, so the desk's stated chances can be checked against what
  happened.

- **A view apart from the rating.** The rating scale is the original's,
  and its Sell means "exit position or avoid entry": what the account
  should do, not a forecast. Scored as a forecast that the stock would lag,
  52 of the first 62 calls were bearish. Since 12 November 2026 the
  Portfolio Manager also states a view, Outperform, In line or
  Underperform against the index over the scored window (`view` in
  `portfolioDecision`), and the chance agrees with the view. The scorecard
  scores the view (`sideOf` in `src/agents/rating.js`), a call saved
  before views on its rating, and the paper book still acts on the rating.
  It leaves out a call whose analyst made no tool call (`call.blind`, read
  from the tool logs of the runs saved up to 12 November 2026; a later run
  stops instead) and a window whose entry or exit session the
  stock did not trade in, and splits the out-of-sample record by the pair
  of models that made the calls.

- **Each part's worth.** The paper credits the whole firm and never tests a
  firm with a part taken out. `ephemeris backtest --variants` runs changes
  to the firm on the same cells and compares each cell's edge with the
  base's (`src/scorecard.js` `compare`); `--samples` measures how stable a
  rating is across repeated runs (`stability`).

## Not followed, and why

- **Short positions.** The paper's figures show shorts. An Indian retail cash
  account cannot hold an overnight short, so Underweight and Sell mean out of
  the stock, in the paper book and in the evaluation alike.
- **X/Twitter.** Its API is paid; the sentiment analyst reads Indian
  subreddits, StockTwits and Indian news instead (07-us-only.md).
- **Insider sentiment.** The paper's sentiment analyst reads insider
  sentiment. India's free source is NSE's PIT disclosures, which NSE refuses
  to a client that names itself (07-us-only.md), so insider data reaches the
  fundamentals analyst only when NSE answers.
- **Sixty indicators.** The paper's technical analyst has about 60. Dalal
  Desk has 16: the original code's 13, each checked against stockstats, and
  the three KDJ lines. More can be added the same way, one tested indicator
  at a time.
- **The paper's own tickers and period.** AAPL, GOOGL and AMZN from January
  to March 2024 are US stocks; Ephemeris is India-only, so a sweep's tickers
  and window are the user's.

## Reading the paper's results

Table 1 reports cumulative returns of 23 to 27% and Sharpe ratios of 5.6 to
8.2 for AAPL, GOOGL and AMZN over January to March 2024. Read them as a
demonstration, not a measured edge:

- One sampling of three stocks over about 60 sessions. The authors say the
  window was short because each prediction takes "11 LLM calls & 20+ tool
  calls", and that the Sharpe ratio "exceeds our expected empirical range".
- No transaction costs are stated. Ephemeris charges 12 basis points a side.
- The printed annualized returns do not follow the paper's own formula
  (eq. 2): 26.62% over a quarter compounds to far more than 30.5% a year.
  Ephemeris applies eq. 2 with N = sessions / 252, so its ARR over a short
  sweep is not comparable with Table 1's.
- TradingAgents has the lowest drawdown on none of the three stocks; section
  6.1.3 concedes the rule baselines control risk better.
- A run's journal (`src/journal.js`) keeps every tool result it read, so a
  replayed run sees exactly the data the original saw, even where the
  source, such as Google News or Reddit, has changed since.
- The paper's "no look-ahead" covers the data, not the model. A decision
  dated before a model's training cutoff is not out of sample: the model may
  remember what followed. Each call records the last date its models can know
  about (`src/llm.js` `MODEL_KNOWLEDGE`) and whether it is out of sample
  (`src/calls.js` `callOf`); a run on its own date always is. How much a
  model remembers stays an open question.
- A sweep's summary (`src/backtest.js` `summarize`) gives its hit rate and
  edge with 90% ranges, counts overlapping windows on one stock once, says
  how many independent calls it would take to tell the hit rate from a coin
  toss, and sets the sweep against The Alpha Illusion's minimum evidence
  (arXiv:2605.16895, section 4, P1 to P6), naming what it does not cover.

## Switching back to the original code's behaviour

- `EPHEMERIS_MODEL_TIERS=original` (or `--tiers original`) gives the deep
  model to the two managers only: cheaper and faster, as the code ships.
- `ephemeris backtest ... --every 7` samples weekly instead of daily. The
  per-call scoring (direction hit rate and mean alpha) still runs beside the
  paper's metrics.
