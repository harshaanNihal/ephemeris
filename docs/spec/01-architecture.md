# 01. Architecture map

## Modules

| Module | Owns | Talks to |
|---|---|---|
| `cli/main.py` | Typer app: the analyze callback and the `backtest` command | `cli/run.py`, `backtest.py`, `portfolio.py` |
| `cli/run.py` | One interactive or flag-driven run: config assembly, live view, report offer | `cli/selections.py`, `cli/display.py`, `graph/trading_graph.py` |
| `cli/selections.py`, `cli/prompts.py`, `cli/prefs.py` | The eight setup questions, flag parsing, remembered answers | `dataflows/symbols.py`, `llm_clients/model_catalog.py` |
| `cli/display.py`, `cli/stats_handler.py` | Rich live layout, message buffer, token and call counts | none (UI only) |
| `tradingagents/default_config.py` | `DEFAULT_CONFIG` and `TRADINGAGENTS_*` env overrides | read by everything |
| `tradingagents/graph/trading_graph.py` | `TradingAgentsGraph`: builds models and graph, runs it, records the decision, owns checkpoints and settlement entry points | `graph/setup.py`, `memory/*`, `llm_clients`, `reporting.py` |
| `tradingagents/graph/setup.py` | Graph shape: nodes, edges, analyst subgraphs | `agents/*`, `graph/conditional_logic.py` |
| `tradingagents/graph/conditional_logic.py` | The two debate routers | state only |
| `tradingagents/graph/propagation.py` | Initial state and invoke args (`recursion_limit`) | `agents/state.py` |
| `tradingagents/graph/analyst_execution.py` | Analyst key → node name, report key, tool tuple | analyst modules |
| `tradingagents/graph/checkpointer.py` | Per-ticker SQLite checkpoints, thread IDs | `langgraph.checkpoint.sqlite` |
| `tradingagents/agents/analysts/*` | Four analyst nodes and the shared tool-turn helper | `agents/tools.py`, `agents/context.py` |
| `tradingagents/agents/researchers/*` | Bull and Bear nodes | `agents/context.py` |
| `tradingagents/agents/managers/*` | Research Manager, Portfolio Manager | `agents/schemas.py`, `agents/structured.py` |
| `tradingagents/agents/trader/trader.py` | Trader node | same |
| `tradingagents/agents/risk_mgmt/*` | Aggressive, Conservative, Neutral nodes | `agents/context.py` |
| `tradingagents/agents/state.py` | `AgentState`, `InvestDebateState`, `RiskDebateState` | LangGraph `MessagesState` |
| `tradingagents/agents/schemas.py` | Pydantic output schemas and their markdown renderers | none |
| `tradingagents/agents/structured.py` | Structured output with a free-text fallback | LangChain chat models |
| `tradingagents/agents/rating.py` | Five-tier scale, `REVIEW`, the rating parser | none |
| `tradingagents/agents/context.py` | Instrument identity, language line, absent-report and opening markers, portfolio block | `vendors/yahoo/fundamentals.py` |
| `tradingagents/agents/tools.py` | The twelve LangChain tools the analysts call | `dataflows/router.py`, `dataflows/date_window.py` |
| `tradingagents/agents/post_screen.py` | Optional Jev post screening for StockTwits and Reddit | TypeSafe HTTP API |
| `tradingagents/dataflows/router.py` | Tool → category → configured vendor chain, error sentinels | every vendor |
| `tradingagents/dataflows/date_window.py` | Point-in-time rules: clamp, window, withhold, coverage gap | none |
| `tradingagents/dataflows/symbols.py` | Broker symbol → Yahoo symbol, path-safe tickers | none |
| `tradingagents/dataflows/config.py` | Process config and per-run config through `contextvars` | `default_config.py` |
| `tradingagents/dataflows/errors.py` | `VendorError` family the router reacts to | none |
| `tradingagents/dataflows/files.py`, `net.py` | Atomic file replace, cross-process lock, HTTP with key scrubbing | stdlib, `requests` |
| `tradingagents/dataflows/vendors/yahoo/*` | Prices, indicators, snapshot, profile, statements, insider trades, news | `yfinance`, `stockstats` |
| `tradingagents/dataflows/vendors/alpha_vantage/*` | Alternate vendor for the same tools | Alpha Vantage HTTP API |
| `tradingagents/dataflows/vendors/sec_edgar.py` | US statements as filed | SEC EDGAR |
| `tradingagents/dataflows/vendors/fred.py` | Macro series with vintage pinning | FRED |
| `tradingagents/dataflows/vendors/polymarket.py` | Live event odds | Polymarket Gamma |
| `tradingagents/dataflows/vendors/stocktwits.py`, `reddit.py` | Social posts | StockTwits, Reddit RSS |
| `tradingagents/llm_clients/*` | Provider factory, per-tier clients, model catalog, API key env names | LangChain provider packages |
| `tradingagents/memory/log.py` | Append-only markdown decision log, past-context reader | `dataflows/files.py` |
| `tradingagents/memory/settlement.py` | Scores a decision after its holding window, picks the benchmark | `vendors/yahoo/market.py:get_closes` |
| `tradingagents/memory/reflection.py` | One quick-model call turning an outcome into a lesson | quick LLM |
| `tradingagents/backtest.py` | Grid of (ticker, date) runs into a run-local memory log, then a summary | `graph/trading_graph.py`, `memory/log.py` |
| `tradingagents/portfolio.py` | Caller's holdings and cash, rendered for the decision agents | none |
| `tradingagents/reporting.py`, `report_html.py` | Report tree on disk, one-page HTML | none |

## How they connect

```
cli/main ──> cli/run ──> TradingAgentsGraph ──> GraphSetup ──> agent nodes
                │               │                                  │
                │               ├─ llm_clients (quick, deep)       ├─ agents/tools ──> dataflows/router ──> vendors/*
                │               ├─ memory/log, settlement, reflection
                │               └─ reporting ──> files on disk
                └─ backtest ──> TradingAgentsGraph (one per sweep, run-local memory log)
```

Rules the code holds to:

- Only `dataflows/` imports vendor libraries. `tests/test_layering.py` fails
  the build if `yfinance` is imported anywhere else.
- Every dated tool reads `trade_date` from state, never from the model
  (`agents/tools.py:1-5`).
- A vendor failure becomes a sentinel string the model reads
  (`DATA_UNAVAILABLE`, `NO_DATA_AVAILABLE`), not an exception that ends the
  run, except for a core category whose every vendor raised something untyped
  (`dataflows/router.py:261-297`).
- The decision agents get prose, not raw data. Structured output is used only
  so their sections and ratings are stable (`agents/schemas.py:1-17`).

## Evidence

- File list: `git ls-files` at `1394a3f`.
- `tests/test_layering.py:1-40`
- `tradingagents/agents/tools.py:1-5`, `dataflows/router.py:176-297`
- Imports at the top of each module listed above.

## Unknowns

- `cli/announcements.py` and `cli/static/welcome.txt` were not read; they look
  like UI text only.
- `report_html.py` was not read line by line. The port writes markdown only.
- `llm_clients/capabilities.py` and `validators.py` were skimmed by name; the
  per-provider quirks they hold (reasoning effort, thinking level) are not
  carried into the port.
