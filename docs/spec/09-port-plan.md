# 09. Port plan

What the JavaScript port keeps, changes and leaves out, decided from sections
00 to 08. The app is built from this file and the sections it points to.

## Kept as specified

- The graph in [02-graph.md](02-graph.md): four analysts and the Memory Log in
  parallel, the join, Bull-first research debate, Research Manager, Trader,
  Aggressive-Conservative-Neutral risk debate, Portfolio Manager. Same routers,
  same limits (`2 × rounds`, `3 × rounds`), same depth choices (1, 3, 5).
- The tiers: deep for the two managers, quick for everyone else and for the
  Reflector.
- The state fields in [03-state.md](03-state.md), minus `asset_type` (stocks
  only) and `messages` (see below).
- The output schemas and their rendered markdown, the rating parser and
  `REVIEW` ([04-agents.md](04-agents.md)).
- The point-in-time rules: injected symbol and date, `as_of` and `as_of_window`
  clamps, the half-open news window, unavailable-not-absent placeholders,
  withheld present-day profiles ([05-data-contracts.md](05-data-contracts.md)).
- The memory log's markdown format, settlement after `holding_period_days`
  trading days against a benchmark, the reflection prompt, and the
  point-in-time filter on lessons.
- The backtest: a run-local memory log, resumable by run ID, scored by rating
  with hit rate and mean alpha.
- The state log and the report tree's markdown layout.

## Changed

| Original | Port | Why |
|---|---|---|
| Analyst = LangGraph subgraph with `ToolNode` | Analyst = one graph node running a bounded tool loop in plain code | same behavior (private history, only the report leaves, `max_tool_rounds` then wrap-up) with one layer less |
| Tools take state through `InjectedState` | Tools are built per call from the run's ticker and date | the model still cannot change either |
| Vendor chains per category, router with fallbacks | one source per tool; errors become the same sentinels | every Indian tool has one free source |
| Yahoo `auto_adjust=True` prices | raw Yahoo bars re-adjusted only for splits and bonuses up to the run date | point-in-time prices |
| Host-clock "today" | IST, with NSE session state; a run dated today during market hours uses the previous close | no partial candle in an analysis |
| US data sources | Indian ones in [07-us-only.md](07-us-only.md) | scope |
| Empty model reply accepted | retried once, then marked in the text; every model call has a timeout | seen in the reference run |
| MFI as a 0-1 fraction | MFI on 0-100, as its description says | the original's description and value disagree |
| Rich live TUI | plain progress lines | Phase 1 is CLI only |
| Markdown and HTML report | markdown only | fewer moving parts |
| SQLite checkpoints | not ported | a run takes about ten minutes; re-running is the resume |
| Portfolio JSON only | portfolio JSON, or the paper ledger | Phase 1 adds paper trading |

## Added for India

- Symbol parser and validator: `.NS`, `.BO`, `NSE:`, `BSE:`, bare symbols read
  as NSE, then BSE when NSE does not list them; six-digit BSE codes; rejects anything Yahoo does not report as an
  NSE or BSE equity.
- Trading calendar: IST clock, session hours, 2026 NSE holidays, past trading
  days from Nifty 50 bars.
- SEBI LODR results deadlines as the availability rule for statements. A period that has ended but whose deadline has not passed is named in the tool output as "may already be public, not served", so an agent does not read its absence as missing results.
- INR formatting with lakh and crore grouping.
- Paper trading: orders fill at the next session's open, whole shares, a cost
  per side, no short positions; the ledger can be the run's portfolio context.

## Data shapes

```
Bar        = { date: "YYYY-MM-DD", open, high, low, close, volume }
Split      = { date: "YYYY-MM-DD", ratio }            // 2 for a 1:1 bonus
Instrument = { symbol: "RELIANCE.NS", exchange: "NSE" | "BSE", base: "RELIANCE",
               name, sector?, industry?, currency: "INR" }
RunState   = the fields in 03-state.md
MemoryEntry= { date, ticker, rating, pending, raw?, alpha?, holding?, resolved?,
               decision, reflection }
PaperOrder = { id, ticker, decidedOn, rating, status: "pending" | "filled" | "skipped",
               targetWeight, qty?, fillDate?, fillPrice?, cost? }
PaperBook  = { cash, positions: { [symbol]: { qty, avgPrice } }, orders: PaperOrder[] }
```

## Checked with REA

The port's CLI is run under REA's process capture with the same scenario shape
as the original's (same working directory, environment keys, terminal and
observation path), compared with `compare_process_captures`, and the claims
that should hold (exit, a written report tree) are checked with
`verify_reconstruction`. Claims that cannot hold for an LLM pipeline, such as
identical terminal text, are not claimed.

## Left out of Phase 1

Checkpoints, HTML reports, TypeSafe screening, Polymarket, Alpha Vantage,
crypto, other markets, real orders.
