# 02. The graph

## Top-level nodes

| Node | Tier | Built by |
|---|---|---|
| Market Analyst | quick | `_analyst_graph(spec, create_market_analyst(quick))` |
| Sentiment Analyst | quick | `_analyst_graph(spec, create_sentiment_analyst(quick))` |
| News Analyst | quick | `_analyst_graph(spec, create_news_analyst(quick))` |
| Fundamentals Analyst | quick | `_analyst_graph(spec, create_fundamentals_analyst(quick))` |
| Memory Log | none (Reflector uses quick) | `TradingAgentsGraph._memory_step` |
| Bull Researcher | quick | `create_bull_researcher(quick)` |
| Bear Researcher | quick | `create_bear_researcher(quick)` |
| Research Manager | deep | `create_research_manager(deep)` |
| Trader | quick | `create_trader(quick)` |
| Aggressive Analyst | quick | `create_aggressive_debator(quick)` |
| Conservative Analyst | quick | `create_conservative_debator(quick)` |
| Neutral Analyst | quick | `create_neutral_debator(quick)` |
| Portfolio Manager | deep | `create_portfolio_manager(deep)` |

Only the selected analysts are added. At least one is required
(`graph/analyst_execution.py:49-62`).

## Edges

```
START ──> each selected analyst ─┐
START ──> Memory Log ────────────┴──(join: all done)──> Bull Researcher

Bull Researcher ──should_continue_debate──> Bear Researcher | Bull Researcher | Research Manager
Bear Researcher ──should_continue_debate──> Bear Researcher | Bull Researcher | Research Manager
Research Manager ──> Trader ──> Aggressive Analyst

Aggressive / Conservative / Neutral ──should_continue_risk_analysis──>
    Aggressive | Conservative | Neutral | Portfolio Manager

Portfolio Manager ──> END
```

The join is one edge from a list of sources (`graph/setup.py:166`), so the Bull
Researcher runs once, after every analyst and the Memory Log have finished.

Each router's path map lists every node it could return, on every edge it
drives, so a label drift cannot hit a missing route (`graph/setup.py:31-45`).

## Conditional routes

`should_continue_debate(state)` (`graph/conditional_logic.py:12-21`):

1. `investment_debate_state.count >= 2 * max_debate_rounds` → Research Manager.
2. else `current_response` starts with `"Bull"` → Bear Researcher.
3. else → Bull Researcher.

`should_continue_risk_analysis(state)` (`graph/conditional_logic.py:23-33`):

1. `risk_debate_state.count >= 3 * max_risk_discuss_rounds` → Portfolio Manager.
2. else `latest_speaker` starts with `"Aggressive"` → Conservative Analyst.
3. else starts with `"Conservative"` → Neutral Analyst.
4. else → Aggressive Analyst.

Speaker order is fixed: Bull opens the research debate; Aggressive opens the
risk debate, then Conservative, then Neutral. Each speaker adds 1 to its
debate's `count` (`researchers/bull_researcher.py:62`,
`risk_mgmt/aggressive_debator.py:63`).

## Loop limits

| Loop | Limit | Default | Where |
|---|---|---|---|
| Research debate | `count >= 2 * max_debate_rounds` (one Bull and one Bear turn per round) | 1 round | `conditional_logic.py:16` |
| Risk debate | `count >= 3 * max_risk_discuss_rounds` (one turn each per round) | 1 round | `conditional_logic.py:26` |
| Analyst tool rounds | `rounds >= max_tool_rounds` sends the analyst to `wrap_up` | 20 | `setup.py:73-77` |
| Graph steps | LangGraph `recursion_limit` | 100 | `propagation.py:74` |
| Guard | `2 * max_tool_rounds + 2 < max_recur_limit`, checked at startup | | `trading_graph.py:91-95` |

The CLI's research depth answer sets both round counts to 1 (Shallow),
3 (Medium) or 5 (Deep) (`cli/prompts.py:182-186`).

## Analyst subgraph

Each analyst is a compiled graph of its own on a private message list. Its
output schema is one key, its report, so analysts running side by side write
disjoint keys and never see each other's tool calls (`graph/setup.py:53-90`).

```
START ──> agent ──(last message has tool_calls?)──> tools ──(rounds >= max?)──> wrap_up ──> END
             ^                     │ no                │ no
             │                     v                   │
             │                    END                  │
             └─────────────────────────────────────────┘
```

- `agent` is the analyst node. It binds its tools and returns its report as
  `""` while it is still calling tools (`agents/analysts/turn.py:13-27`).
- `tools` is LangGraph's `ToolNode` over the same tuple the prompt lists.
- `wrap_up` appends the `WRAP_UP` human message and calls the analyst once more
  with tools unbound and the tool history rewritten as plain text, so a model
  that keeps calling tools cannot run the graph out
  (`agents/analysts/turn.py:7-42`, `graph/setup.py:79-83`).
- The Sentiment Analyst has no tools, so its subgraph is `START → agent → END`
  (`graph/setup.py:66-68`).

## Evidence

- `tradingagents/graph/setup.py:31-187`
- `tradingagents/graph/conditional_logic.py:1-33`
- `tradingagents/graph/analyst_execution.py:20-62`
- `tradingagents/graph/propagation.py:67-80`
- `tradingagents/graph/trading_graph.py:88-113`
- `cli/prompts.py:179-205`

## Unknowns

- Whether the join waits for the Memory Log when settlement is slow. The edge
  form says it does; no run with a long settlement was observed.
- The behavior when `recursion_limit` is reached mid-debate. The startup guard
  only accounts for analyst tool rounds; debate rounds above 5 with tool-heavy
  analysts were not tried.
