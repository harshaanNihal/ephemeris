# 04. Agent cards

Every prompt below is summarised; the full text is at the cited lines. All
prompts end with `get_language_instruction()`, which is empty for English and
otherwise asks for the whole answer in that language except the labelled
`**Rating**:` and `FINAL TRANSACTION PROPOSAL:` lines (`agents/context.py:14-34`).

Shared pieces:

- **Analyst system frame** (Market, News, Fundamentals): "You are a helpful AI
  assistant, collaborating with other assistants ... Report what your tools
  support; another agent decides the trade. You have access to the following
  tools: {tool_names}. Today's date is {current_date}; treat it as 'now' for all
  analysis and tool-call date ranges. {instrument_context}" then the
  analyst-specific message (`market_analyst.py:55-70`).
- **Table rule**: each analyst is told to end with a markdown table of key
  points.
- **No tools on decision agents**: Sentiment, Research Manager, Trader and
  Portfolio Manager get `NO_EXTERNAL_TOOLS`: "Use only the evidence provided in
  this prompt. Do not call external tools or search the web; if something is
  missing, say so explicitly." (`agents/structured.py:36-39`).
- **Structured output with fallback**: `with_structured_output(Schema)` at
  build time, `None` if unsupported; at call time a failure or a `None` result
  falls back to one plain call (`agents/structured.py:42-95`).

## Market Analyst

- **Role**: technical analysis of price and volume.
- **Tier**: quick. **Tools**: `get_stock_data`, `get_indicators`,
  `get_verified_market_snapshot`.
- **Inputs**: `trade_date`, `instrument_context`, `messages`.
- **Prompt**: pick up to 8 complementary indicators from a fixed list
  (close_50_sma, close_200_sma, close_10_ema, macd, macds, macdh, rsi, boll,
  boll_ub, boll_lb, atr, vwma), call `get_stock_data` first, then
  `get_indicators` by exact name. Call the snapshot before writing and treat it
  as the source of truth for any exact number; flag conflicts; claim no
  support/resistance bounce or percentage move a tool did not show. Write a
  detailed report and end with a table (`market_analyst.py:21-52`).
- **Output**: `market_report` (markdown); `""` while still calling tools.

## Sentiment Analyst

- **Role**: retail and media mood over the past week.
- **Tier**: quick. **Tools**: none; it pre-fetches.
- **Inputs**: `company_of_interest`, `trade_date`, `instrument_context`,
  `messages`; fetched: Yahoo news, StockTwits (30 messages), Reddit
  (r/wallstreetbets, r/stocks, r/investing), each trimmed to
  `[trade_date - 7 days, trade_date]` (`sentiment_analyst.py:57-76`).
- **Prompt**: the three blocks between `<start_of_news>`/`<end_of_news>` style
  markers, then eight rules: read the StockTwits bull/bear ratio with sample
  size, look for cross-source divergence, judge Reddit posts by body, separate
  event from opinion, find recurring themes, be honest about data limits, name
  catalysts and risks, past sentiment is not predictive
  (`sentiment_analyst.py:130-199`).
- **Output**: `SentimentReport {overall_band: Bullish | Mildly Bullish |
  Neutral | Mixed | Mildly Bearish | Bearish, overall_score: 0..10,
  confidence: low | medium | high, narrative}` rendered as
  `**Overall Sentiment:** **<band>** (Score: x.x/10)` + confidence + narrative
  (`schemas.py:296-379`). Written to `sentiment_report`.

## News Analyst

- **Role**: company and macro news over the past week.
- **Tier**: quick. **Tools**: `get_news`, `get_global_news`,
  `get_macro_indicators` (FRED), `get_prediction_markets` (Polymarket).
- **Inputs**: `trade_date`, `asset_type`, `instrument_context`, `messages`.
- **Prompt**: write a comprehensive report of the state of the world relevant
  to trading and macro, naming each tool and example FRED aliases and
  Polymarket topics; end with a table (`news_analyst.py:28-32`).
- **Output**: `news_report`.

## Fundamentals Analyst

- **Role**: company profile, statements, insider activity.
- **Tier**: quick. **Tools**: `get_fundamentals`, `get_balance_sheet`,
  `get_cashflow`, `get_income_statement`, `get_insider_transactions`.
- **Inputs**: `trade_date`, `instrument_context`, `messages`.
- **Prompt**: comprehensive report of the company's fundamentals, as much
  detail as possible, actionable insight, end with a table
  (`fundamentals_analyst.py:28-33`).
- **Output**: `fundamentals_report`.

## Bull Researcher

- **Role**: argues for investing.
- **Tier**: quick. **Tools**: none.
- **Inputs**: four reports (or absent markers), `instrument_context`,
  `asset_type`, debate `history`, the Bear's last argument (or the opening
  marker).
- **Prompt**: growth potential, competitive advantages, positive indicators,
  counter the bear with data, conversational debate style
  (`bull_researcher.py:31-49`).
- **Output**: one argument, stored as `"Bull Analyst: <text>"` in `history`,
  `bull_history`, `current_response`; `count + 1`.

## Bear Researcher

- Mirror of the Bull: risks and challenges, competitive weaknesses, negative
  indicators, counter the bull (`bear_researcher.py:31-51`). Stored as
  `"Bear Analyst: <text>"`.

## Research Manager

- **Role**: judge of the research debate; writes the plan for the trader.
- **Tier**: deep. **Tools**: none.
- **Inputs**: `instrument_context`, debate `history` only.
- **Prompt**: five-tier scale with definitions; conflict alone is not a reason
  to Hold; commit to the stronger side, sized by how decisively it wins; Hold
  only when still balanced or too thin; weigh independent of speaking order.
  Sections: Recommendation, Rationale, Strategic Actions
  (`research_manager.py:23-51`).
- **Output**: `ResearchPlan {recommendation: 5-tier, rationale,
  strategic_actions}` rendered as three bold-labelled lines
  (`schemas.py:95-138`). Written to `investment_plan` and to
  `investment_debate_state.current_response`.

## Trader

- **Role**: turns the plan into a transaction proposal.
- **Tier**: quick. **Tools**: none.
- **Inputs**: `company_of_interest`, `instrument_context`, `investment_plan`,
  `market_report` (only when non-empty), `portfolio_context`.
- **Prompt**: system: recommend buy, sell or hold; ground entry, stop-loss and
  sizing in the market report's price structure; state entry and stop as
  absolute prices in the quote currency, never a percentage or range. User:
  the plan, then Action (Buy / Hold / Sell; Overweight is a Buy and
  Underweight a Sell; conflict alone is not a Hold), Reasoning, Entry Price,
  Stop Loss, Position Sizing (`trader.py:46-83`).
- **Output**: `TraderProposal {action: Buy | Hold | Sell, reasoning,
  entry_price?, stop_loss?, position_sizing?}`. Prices that are placeholders,
  percentages, ranges or hedges are dropped to null; `$1,234.50` becomes
  1234.5 (`schemas.py:33-58`). Rendered with every field named (missing ones
  as "not provided") and a final `FINAL TRANSACTION PROPOSAL: **BUY**` line
  (`schemas.py:191-213`). Written to `trader_investment_plan` and appended to
  `messages`. Ephemeris adds `short_stop?` for an intraday or F&O short and
  keeps each stop on its side of entry; see the "Sell as a tradeable short" row
  in [07](07-us-only.md).

## Aggressive Analyst

- **Role**: champions high-reward options in the risk debate.
- **Tier**: quick. **Tools**: none.
- **Inputs**: `trader_investment_plan`, four reports, `instrument_context`,
  `portfolio_context`, risk `history`, last Conservative and Neutral arguments.
- **Prompt**: focus on upside, rebut the conservative and neutral points with
  data, speak conversationally without special formatting
  (`aggressive_debator.py:32-46`).
- **Output**: `"Aggressive Analyst: <text>"` into `history`,
  `aggressive_history`, `current_aggressive_response`;
  `latest_speaker = "Aggressive"`; `count + 1`.

## Conservative Analyst

- Protect assets, minimise volatility, counter both others
  (`conservative_debator.py:32-46`). `latest_speaker = "Conservative"`.

## Neutral Analyst

- Balanced view, challenge both extremes, argue for a moderate strategy
  (`neutral_debator.py:32-46`). `latest_speaker = "Neutral"`.

## Portfolio Manager

- **Role**: final decision.
- **Tier**: deep. **Tools**: none.
- **Inputs**: `instrument_context`, `portfolio_context`, `investment_plan`,
  `trader_investment_plan`, `past_context` (as "Lessons from prior decisions
  and outcomes", only when non-empty), risk `history`.
- **Prompt**: five-tier scale (Buy: strong conviction to enter or add;
  Overweight: gradually increase; Hold: maintain; Underweight: reduce, take
  partial profits; Sell: exit or avoid); ground every conclusion in the
  analysts' evidence; the same "conflict is not Hold" rule; sections Rating,
  Executive Summary, Investment Thesis (`portfolio_manager.py:42-76`).
- **Output**: `PortfolioDecision {rating: 5-tier, executive_summary,
  investment_thesis, price_target?, time_horizon?}` rendered with all five
  labels (`schemas.py:221-288`). The port adds `beat_probability`, the chance
  the stock beats its index over the holding period (10-paper.md, "Added
  beyond the paper"). `final_rating` is the typed rating. On the
  free-text fallback the rating is parsed from the text, and `REVIEW` when it
  cannot be read (`rating.py:55-103`).

## Reflector

- **Role**: turns a settled decision into a lesson.
- **Tier**: quick. **Tools**: none.
- **Inputs**: the stored decision text, raw return, alpha, benchmark name,
  holding days.
- **Prompt**: 2-4 sentences of plain prose: what the N-day alpha says about the
  call (and whether the window is too short), which part of the thesis it
  supports or undercuts, one concrete lesson (`memory/reflection.py:13-34`).
- **Output**: text stored under `REFLECTION:` in the memory log.

## Rating parser

`extract_rating` (`rating.py:55-93`) reads a decision's own rating line, in
the shapes `**Rating**: X`, `- **Rating**: X`, `Final Rating - X`,
`## Our rating: X`, with fullwidth punctuation normalised by NFKC. A line
presenting the scale ("Rating Scale: ...") is skipped. Someone else's rating
("Consensus rating: Buy") does not count. When several own lines disagree, or
there is no label at all, the result is `None`, which every caller turns into
`REVIEW`. A rating word in prose ("not a Sell") is never read.

## Evidence

- `tradingagents/agents/analysts/*.py`, `researchers/*.py`, `managers/*.py`,
  `trader/trader.py`, `risk_mgmt/*.py` (line ranges above)
- `tradingagents/agents/schemas.py:1-379`, `agents/structured.py:1-95`,
  `agents/context.py:14-218`, `agents/rating.py:1-117`
- `tradingagents/memory/reflection.py:1-63`
- Tiers: `tradingagents/graph/setup.py:126-140`

## Unknowns

- Which providers actually reach the structured path and which always fall
  back. The reference run's stderr shows what happened for DeepSeek through
  OpenRouter.
- The token size of a typical prompt. The risk debaters receive all four
  reports plus the whole debate each turn, so it grows with rounds; not
  measured.
