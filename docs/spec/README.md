# TradingAgents, reverse engineered

This folder is the spec the port is built from. It describes what the original
TradingAgents does, with evidence, and what the India-only port changes.

## Source

- Upstream: <https://github.com/TauricResearch/TradingAgents>, Apache-2.0.
- Pinned at commit `1394a3f` (release 0.6.0, "Merge pull request #1478").
- Paper: Xiao, Sun, Luo, Wang. *TradingAgents: Multi-Agents LLM Financial Trading
  Framework*. arXiv:2412.20138, v7 (3 Jun 2025).
- Method: REA, Reverse Engineer Anything (<https://github.com/morluto/rea>,
  <https://rea.tools>).

Every path in these files is an upstream path at that commit, written
`path:line` (and the function where it helps). Line numbers were read with
`cat -n` on the pinned checkout.

## Method

REA's workflow is: ask about one feature, inspect the program, explain it, then
rebuild and check the rebuild against the original. Its findings carry their
evidence, and what could not be confirmed is reported as an unknown instead of
being guessed.

REA (rea-agents 6.7.0, MCP and CLI) was used where it adds evidence the source
cannot. Its own guidance is to read a complete source repository with ordinary
tools, so the static findings come from reading the Python at the pinned commit:

1. **Evidence for every finding.** Each section ends with an Evidence list of
   upstream `path:line` citations.
2. **Unknowns named.** Each section ends with an Unknowns list. The open ones
   are also recorded in REA's residual-unknown ledger (`record_unknown`), each
   with the authority and probe that would settle it.
3. **Trace end to end.** [00-trace.md](00-trace.md) follows one CLI run from
   the command line to the saved report.
4. **Verify against the original.** REA's process capture recorded a real run
   of the original CLI on `RELIANCE.NS` (terminal, process tree, exit, and a
   hashed snapshot of every file written), and the port's run of the same
   command shape is captured and compared against it with
   `compare_process_captures` and `verify_reconstruction`. The recorded runs
   and the Evidence bundle are not part of the public copy.

## Sections

| File | What it covers |
|---|---|
| [00-trace.md](00-trace.md) | One full run, CLI to final decision |
| [01-architecture.md](01-architecture.md) | Modules, what each owns, how they connect |
| [02-graph.md](02-graph.md) | Nodes, edges, conditional routes, loop limits |
| [03-state.md](03-state.md) | Every state field, its writer and its readers |
| [04-agents.md](04-agents.md) | One card per agent: role, prompt, tools, inputs, output, tier |
| [05-data-contracts.md](05-data-contracts.md) | Every data function and how it avoids look-ahead |
| [06-config.md](06-config.md) | Every option and its default |
| [07-us-only.md](07-us-only.md) | US-tied parts, with an Indian replacement or "drop" |
| [09-port-plan.md](09-port-plan.md) | What the JS port keeps, changes and adds |
| [10-paper.md](10-paper.md) | Each approach in the paper, and what Ephemeris does for it |

## Findings that differ from the paper

- The paper gives the researchers and the trader the deep model. The code gives
  the deep model only to the Research Manager and the Portfolio Manager. Every
  analyst, both researchers, the trader and the three risk debaters use the
  quick model (`tradingagents/graph/setup.py:126-140`,
  `tradingagents/default_config.py:101-103`).
- The paper's analysts include insider sentiment and auxiliary sentiment models.
  The code's sentiment analyst reads Yahoo headlines, StockTwits and Reddit, and
  optionally screens posts with TypeSafe's Jev
  (`tradingagents/agents/analysts/sentiment_analyst.py:57-76`).
- The paper scores with cumulative return, annualized return, Sharpe and max
  drawdown over a simulated portfolio. The code's backtest refuses to simulate a
  portfolio and scores each decision by direction hit rate and mean alpha
  against a regional benchmark (`tradingagents/backtest.py:1-15`, `:184-214`).
- The paper's Fund Manager approves or rejects. The code's Portfolio Manager
  issues a five-tier rating (Buy, Overweight, Hold, Underweight, Sell), and the
  run returns `REVIEW` when no rating can be read
  (`tradingagents/agents/rating.py:1-30`).

Ephemeris follows the paper on the first and third of these: by default the
deep model writes the analysts' reports and does the researchers' and the
trader's thinking, and backtest sweeps are also scored with the paper's four
metrics and five baselines. [10-paper.md](10-paper.md) goes through the
paper approach by approach.
