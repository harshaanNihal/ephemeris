# 00. One run, end to end

The command traced:

```
tradingagents --ticker RELIANCE.NS --date 2026-11-03 \
  --analysts market,sentiment,news,fundamentals --save --no-show --html
```

with `TRADINGAGENTS_LLM_PROVIDER`, both model names, both round counts and
`TRADINGAGENTS_OUTPUT_LANGUAGE` set, so no question is asked. This is the run
that was recorded to check the port.

## 1. CLI

1. `cli/main.py:33 analyze` is the Typer callback. It loads `--portfolio` if
   given and calls `run_analysis` with the flags (`cli/main.py:87-89`).
2. `cli/run.py:98 run_analysis` checks for a terminal. With no TTY it lists
   every flag or variable still missing and exits 1
   (`cli/selections.py:55 unattended_gaps`).
3. `cli/selections.py:42 get_user_selections` answers each step from a flag,
   an env var or a prompt, then saves the answers to
   `~/.tradingagents/cli_prefs.json` as next run's defaults. The ticker goes
   through `cli/prompts.py:66 parse_ticker`, which calls
   `dataflows/symbols.py:103 normalize_symbol` (upper-cases `RELIANCE.NS`,
   no rewrite). The date goes through `cli/prompts.py:73 parse_analysis_date`
   (YYYY-MM-DD, not in the future). The asset type is detected from the symbol
   (`cli/prompts.py:118`).
4. `cli/run.py:59 _build_run_config` copies `DEFAULT_CONFIG` and writes the
   selections over it. Round counts from env win over the depth answer.
5. Analysts are put in the fixed order market, social, news, fundamentals
   (`cli/run.py:117-119`, `cli/display.py:448`).
6. `TradingAgentsGraph(...)` is built with `debug=True` and a stats callback
   (`cli/run.py:122-127`).

## 2. Graph construction

`tradingagents/graph/trading_graph.py:54 __init__`:

1. `set_config(config)` makes it the process-wide data config
   (`dataflows/config.py:33`).
2. Two chat models are built, one per tier:
   `create_tier_client(config, "deep")` and `(config, "quick")`
   (`trading_graph.py:79-80`, `llm_clients/factory.py:138`).
3. `TradingMemoryLog(config)` opens the markdown log (`memory/log.py:20`).
4. `ConditionalLogic(max_debate_rounds, max_risk_discuss_rounds)`.
5. A guard: `2 * max_tool_rounds + 2` must be below `max_recur_limit`
   (`trading_graph.py:91-95`).
6. `GraphSetup.setup_graph(selected_analysts, memory_node=self._memory_step)`
   builds the workflow, and it is compiled (`trading_graph.py:112-113`).
   [02-graph.md](02-graph.md) has the shape.

## 3. Initial state

`cli/run.py:218 graph.create_run_state` calls
`trading_graph.py:293 create_run_state`:

1. `resolve_instrument_context` (`trading_graph.py:117`) asks Yahoo's
   `Ticker.info` for name, sector, industry, exchange and quote type
   (`agents/context.py:61-104`). It fails open to `{}`.
2. `build_instrument_context` (`agents/context.py:107`) writes one paragraph
   naming the ticker. For a run dated before today it gives the current name
   only, marked as today's name. For a run dated today it adds sector,
   industry and exchange.
3. `Propagator.create_initial_state` (`graph/propagation.py:13`) fills every
   field. The full list is in [03-state.md](03-state.md).

## 4. Streaming the graph

`cli/run.py:240` iterates `graph.stream_run(...)` (`trading_graph.py:406`),
which streams with `subgraphs=True` and modes `values` and `tasks`, so each
analyst's own steps are visible while it works. The run's config is bound in
a `contextvars` context for every step (`trading_graph.py:421`,
`dataflows/config.py:54`).

## 5. Parallel first step

START fans out to every selected analyst and to the Memory Log step
(`graph/setup.py:160-165`).

- **Market Analyst** (quick tier). A subgraph: `agent → tools → agent ...`
  (`graph/setup.py:53-90`). Its tools are `get_stock_data`, `get_indicators`
  and `get_verified_market_snapshot` (`agents/analysts/market_analyst.py:8-12`).
  Each tool takes `company_of_interest` and `trade_date` from state, so the
  model cannot change the symbol, and every date the model passes is clamped
  to the trade date (`agents/tools.py:34-38`, `dataflows/date_window.py:78-105`).
  The router sends each call to Yahoo (`dataflows/router.py:200`).
  `load_ohlcv` downloads five years once per day into a CSV cache and drops
  rows after the trade date (`vendors/yahoo/ohlcv.py:161-257`). Indicators
  come from `stockstats` over that frame (`vendors/yahoo/market.py:207`).
- **Sentiment Analyst** (quick). No tools. Before the one model call it
  fetches Yahoo news, StockTwits and Reddit for `[trade_date - 7, trade_date]`
  and puts all three in the prompt
  (`agents/analysts/sentiment_analyst.py:57-86`). Output is a
  `SentimentReport` through structured output, with a free-text fallback.
- **News Analyst** (quick). Tools `get_news`, `get_global_news`,
  `get_macro_indicators` (FRED) and `get_prediction_markets` (Polymarket)
  (`agents/analysts/news_analyst.py:13-18`).
- **Fundamentals Analyst** (quick). Tools `get_fundamentals`,
  `get_balance_sheet`, `get_cashflow`, `get_income_statement`,
  `get_insider_transactions` (`agents/analysts/fundamentals_analyst.py:14-20`).
  For a past date the Yahoo profile, Yahoo statements and Yahoo insider trades
  are withheld (`dataflows/date_window.py:108-170`); SEC EDGAR serves US
  statements as filed (`vendors/sec_edgar.py:153`).
- **Memory Log** (no model of its own, but calls the Reflector). Settles every
  pending decision whose holding window has traded, then reads lessons for the
  Portfolio Manager (`trading_graph.py:308-335`).

Each analyst subgraph returns only its report key, so the parallel branches
never write the same key (`graph/setup.py:62-63`).

## 6. Research debate

The join edge `add_edge(first_steps, "Bull Researcher")` waits for every
branch (`graph/setup.py:166`). Bull speaks first. `should_continue_debate`
routes Bull → Bear → Bull ... until `count >= 2 * max_debate_rounds`, then to
the Research Manager (`graph/conditional_logic.py:12-21`). With one round:
Bull, Bear, Research Manager.

The Research Manager (deep) reads only the debate history and the instrument
context and returns a `ResearchPlan` (`agents/managers/research_manager.py:14-73`).

## 7. Trader

The Trader (quick) reads the research plan, the market report and the
portfolio context and returns a `TraderProposal` with Buy, Hold or Sell
(`agents/trader/trader.py:20-96`).

## 8. Risk debate

Aggressive → Conservative → Neutral → Aggressive ... until
`count >= 3 * max_risk_discuss_rounds` (`graph/conditional_logic.py:23-33`).
With one round: three turns, then the Portfolio Manager.

## 9. Portfolio Manager

The Portfolio Manager (deep) reads the research plan, the trader's proposal,
the risk debate history, the lessons from the Memory Log and the portfolio
context, and returns a `PortfolioDecision` whose `rating` is the run's
`final_rating` (`agents/managers/portfolio_manager.py:23-104`).

## 10. After the graph

1. `record_decision` (`trading_graph.py:358`, called at `cli/run.py:352`)
   writes `full_states_log_<date>.json` under
   `results_dir/<ticker>/TradingAgentsStrategy_logs/` (`trading_graph.py:437-475`)
   and appends a pending entry to the memory log (`memory/log.py:32`).
2. A finished run's checkpoint is cleared (`cli/run.py:353`).
3. A missing rating prints a REVIEW warning (`cli/run.py:379`).
4. `_offer_reports` (`cli/run.py:425`) calls `save_reports` →
   `reporting.py:92 write_report_tree`: one markdown file per agent in five
   folders, `complete_report.md`, and `complete_report.html`.
5. The CLI also writes `message_tool.log` and per-section files under
   `results_dir/<ticker>/<date>/` as the run streams (`cli/run.py:134-182`).

## Model calls in one run

With one round each and no tool loops beyond what the model chooses:

| Step | Calls |
|---|---|
| Market, News, Fundamentals analysts | 1 per tool round, plus 1 for the report |
| Sentiment analyst | 1 (2 if structured output fails) |
| Bull, Bear | 1 each per round |
| Research Manager | 1 (2 on fallback) |
| Trader | 1 (2 on fallback) |
| Aggressive, Conservative, Neutral | 1 each per round |
| Portfolio Manager | 1 (2 on fallback) |
| Memory Log | 1 reflection per decision it settles |

## Evidence

- `cli/main.py:33-100`, `cli/run.py:59-127`, `:218-387`, `:425-466`
- `cli/selections.py:42-68`, `cli/prompts.py:66-81`, `:102-123`
- `tradingagents/graph/trading_graph.py:54-475`
- `tradingagents/graph/setup.py:53-187`, `graph/conditional_logic.py:12-33`
- `tradingagents/agents/tools.py:18-291`, `dataflows/router.py:200-297`
- `tradingagents/reporting.py:50-120`

## Unknowns

- Whether LangGraph's Python runtime runs the parallel analyst branches on
  threads at the same time, or interleaves them. The code is written for
  concurrency (`dataflows/files.py:14-49` locks and atomic writes), but the
  scheduling was not observed.
- What a tool exception does inside an analyst subgraph. `ToolNode` is built
  without `handle_tool_errors` (`graph/setup.py:85`), and the default of the
  installed `langgraph` version was not checked. The router raises for core
  categories when every vendor errors (`dataflows/router.py:288-295`).
- How long one run takes and what it costs. That depends on the provider and
  the number of tool rounds each model chooses; the reference run records one
  sample.
