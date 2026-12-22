# 03. Shared state

`AgentState` extends LangGraph's `MessagesState`, so `messages` appends and
every other key is replaced by the last writer (`agents/state.py:45-73`). All
fields are set at the start (`graph/propagation.py:13-65`) except
`investment_plan`, `trader_investment_plan`, `final_trade_decision` and
`final_rating`, which first appear when their agent writes them.

## Top-level fields

| Field | Type | Written by | Read by |
|---|---|---|---|
| `messages` | message list (append) | initial `("human", ticker)`; Trader appends its plan (`trader.py:94`) | analyst subgraphs start from it (each then keeps a private copy) |
| `company_of_interest` | str | initial state | every tool (injected), Sentiment Analyst, Trader prompt, `_log_state` |
| `asset_type` | `"stock"` or `"crypto"` | initial state | News, Bull, Bear (labels), instrument context |
| `instrument_context` | str | initial state, from Yahoo profile | every agent through `get_instrument_context_from_state` (`context.py:172`) |
| `trade_date` | `YYYY-MM-DD` | initial state | every analyst prompt, every dated tool (injected), Memory Log |
| `market_report` | markdown | Market Analyst | Bull, Bear, Trader, Aggressive, Conservative, Neutral, reports |
| `sentiment_report` | markdown | Sentiment Analyst | Bull, Bear, three risk debaters, reports |
| `news_report` | markdown | News Analyst | Bull, Bear, three risk debaters, reports |
| `fundamentals_report` | markdown | Fundamentals Analyst | Bull, Bear, three risk debaters, reports |
| `investment_debate_state` | `InvestDebateState` | Bull, Bear, Research Manager | Bull, Bear, Research Manager, `should_continue_debate`, reports |
| `investment_plan` | markdown | Research Manager | Trader, Portfolio Manager, reports |
| `trader_investment_plan` | markdown | Trader | three risk debaters, Portfolio Manager, reports |
| `risk_debate_state` | `RiskDebateState` | three risk debaters, Portfolio Manager | three risk debaters, Portfolio Manager, `should_continue_risk_analysis`, reports |
| `final_trade_decision` | markdown | Portfolio Manager | memory log, state log, reports, CLI |
| `final_rating` | five-tier rating or `REVIEW` | Portfolio Manager | `run_rating` (`rating.py:106`), memory log, report header |
| `past_context` | str | Memory Log step | Portfolio Manager only |
| `memory_note` | str | Memory Log step | report header (`reporting.py:44-45`) |
| `portfolio_context` | str | initial state, from `--portfolio` | Trader, three risk debaters, Portfolio Manager |

The Research Manager reads none of the four analyst reports directly. It sees
them only as the researchers quoted them in the debate history
(`agents/managers/research_manager.py:17-51`).

## `investment_debate_state`

| Field | Written by | Read by |
|---|---|---|
| `history` | Bull and Bear append `"\n<Speaker> Analyst: <text>"` | Bull, Bear, Research Manager |
| `bull_history` | Bull appends | reports (`2_research/bull.md`) |
| `bear_history` | Bear appends | reports (`2_research/bear.md`) |
| `current_response` | Bull or Bear: its own last argument; Research Manager: the plan | the other researcher (as the argument to answer), the router (`startswith("Bull")`) |
| `count` | Bull and Bear add 1 | the router |

## `risk_debate_state`

| Field | Written by | Read by |
|---|---|---|
| `history` | each debater appends | each debater, Portfolio Manager |
| `aggressive_history`, `conservative_history`, `neutral_history` | the matching debater appends | reports (`4_risk/*.md`) |
| `latest_speaker` | `"Aggressive"`, `"Conservative"`, `"Neutral"`; `"Judge"` from the Portfolio Manager | the router |
| `current_aggressive_response` etc. | the matching debater | the other two debaters |
| `count` | each debater adds 1 | the router |

An empty opponent argument is replaced with an explicit "has not spoken yet,
open with your own case" marker before it reaches a prompt
(`agents/context.py:37-48`). An empty analyst report is replaced with "No
<source> report in this run" (`agents/context.py:190-201`).

## What is persisted

`_log_state` writes a subset to
`<results_dir>/<ticker>/TradingAgentsStrategy_logs/full_states_log_<date>.json`:
`company_of_interest`, `trade_date`, the four reports, the debate state minus
`count`, `trader_investment_plan`, the risk state's histories,
`investment_plan`, `final_trade_decision`, `final_rating` and `run_settings`
(`graph/trading_graph.py:437-475`). The port keeps this shape so the two can
be compared.

The port adds two fields the state log leaves out: `trader_proposal` and
`portfolio_decision`, the Trader's and Portfolio Manager's structured output
(null when the agent fell back to free text). They go to `call.json` beside
`state.json` (`src/calls.js`), so nothing reads a figure back from prose.

## Evidence

- `tradingagents/agents/state.py:1-73`
- `tradingagents/graph/propagation.py:13-65`
- Writer returns: `agents/analysts/*.py` (report keys), `researchers/*.py:55-65`,
  `managers/research_manager.py:61-72`, `trader/trader.py:93-96`,
  `risk_mgmt/*.py:52-66`, `managers/portfolio_manager.py:88-104`,
  `graph/trading_graph.py:308-335`
- Readers: the `state[...]` reads at the top of each node function.

## Unknowns

- How the parent's `messages` list ends up after the analyst subgraphs. Their
  output schema drops `messages` (`graph/setup.py:62-63`), so only the initial
  human message and the Trader's message should remain; not checked against a
  saved checkpoint.
