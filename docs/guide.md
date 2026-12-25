# Ephemeris guide

The detailed reference. Start with the [README](../README.md) to install and run the app.

Commands below that begin with `ephemeris` need `npm link` once, in the project folder, to put
it on your `PATH`. Without that, type `npm start --` in place of `ephemeris`.

## Contents

- [About the port](#about-the-port)
- [Following the paper](#following-the-paper)
- [The firm](#the-firm)
- [On a Claude subscription](#on-a-claude-subscription)
- [Use](#use)
- [Kronos](#kronos)
- [Symbols, journals, reports and history](#symbols-journals-reports-and-history)
- [The watchlist](#the-watchlist)
- [The daily run](#the-daily-run)
- [Notifications](#notifications)
- [The GUI](#the-gui)
- [Data sources](#data-sources)
- [Tests and verification](#tests-and-verification)

## About the port

The port was built from a spec reverse engineered from TradingAgents 0.6.0,
in [`spec/`](spec/README.md), and checked against real runs of the
original recorded with [REA](https://github.com/morluto/rea) (Reverse Engineer
Anything).

## Following the paper

Where the TradingAgents paper and its code differ, Ephemeris takes the
paper's approach and keeps the code's behind a switch:

- **Quick and deep models.** Quick models fetch data and score sentiment.
  Deep models write the analysts' reports and do the researchers', trader's
  and managers' thinking. `--tiers original` gives the deep model to the
  managers only, as the code does.
- **An auxiliary sentiment model** scores every headline and post before the
  sentiment analyst reads them.
- **Backtests trade every session** and are scored by cumulative return,
  annualized return, Sharpe ratio and maximum drawdown, against buy and hold,
  MACD, KDJ and RSI, ZMR and SMA. Cells run three at a time
  (`EPHEMERIS_SWEEP_CONCURRENCY`); a cell waits only for the cells whose
  lessons it could read, so each reads what a sweep taken one date at a time
  would give it.

A sweep can also run variants of the firm on the same cells:
`no-<analyst>` leaves an analyst out, `depth-<n>` sets the debate rounds and
`tiers-<split>` the model split. Each variant is a sweep of its own beside
the base (`<id>-no-sentiment`), and replays from the base's journal every
stage it shares, so leaving out the sentiment analyst costs only the debate
and the decisions again. The summary gives each variant's edge against the
base's, cell by cell, with a 90% range. `--samples N` runs the base N times
and says how often every sample gave the same rating.

[`spec/10-paper.md`](spec/10-paper.md) lists every approach in the
paper and where Ephemeris does it, or why it cannot.

## The firm

1. **Analysts, in parallel**: market (price and indicators), sentiment
   (Indian media, StockTwits, Indian subreddits), news (company news, NSE
   announcements, Indian macro) and fundamentals (profile, statements, insider
   disclosures). Each hands over one report. An optional fifth, **Kronos**,
   adds a forecast of the next five sessions' candles from a local candlestick
   model (off by default; see [Kronos](#kronos)).
2. **Bull and Bear researchers** debate for N rounds; the **Research Manager**
   picks the stronger case.
3. The **Trader** turns the plan into a proposal with entry and stop in rupees.
   The stop protects the shares held after the trade, so on a Sell it covers
   what the trim leaves. A short the trader also proposes gets its own short
   stop.
4. The **Aggressive, Conservative and Neutral** risk analysts debate for N rounds.
5. The **Portfolio Manager** makes the call.

Reports pass through shared state; free-form argument happens only in the
two debates. As in the paper, the deep model writes the analysts' reports,
argues both research sides, drafts the trade and makes both managers' calls;
the quick model gathers data, scores sentiment, runs the risk team and writes
the lessons.
`--tiers original` gives the deep model to the two managers only, as the
original code does. Each decision goes into a memory log, is scored against
the Nifty 50 (NSE) or Sensex (BSE) over the five trading days after the next
session's close, and the lesson is fed to later runs. The window starts at
the next close, not the decision day's, because a run reads news published
after that day's close. Every run is also scored on its own, over 5, 21 and
63 sessions, in `~/.ephemeris/memory/outcomes.jsonl`, so two runs on one
day each keep their score and a call can be judged over a month and a
quarter as well as a week.

## On a Claude subscription

With `EPHEMERIS_LLM_PROVIDER=claude-code`, the quick roles run on Claude Haiku
5.5 and the deep ones on Claude Sonnet 5.5, through the Claude Code CLI, signed in with your own Claude plan. No API key is
needed and no credits are spent; the runs count against the plan's usage
limits. Install Claude Code, run `claude` once and `/login`, then:

```sh
echo EPHEMERIS_LLM_PROVIDER=claude-code >> .env
```

Each model call is one `claude -p` in safe mode: no CLAUDE.md, skills, plugins,
hooks or MCP servers, no tools of its own and no saved session, so a call
carries only Ephemeris's prompt. Ephemeris's own tools are offered through a
JSON schema and run as for every other provider. The CLI gets no provider key
from `.env`, so it always uses the subscription. Ephemeris does not read the
saved login: it runs the unmodified CLI, which signs in itself. Anthropic's
[terms for Claude Code](https://code.claude.com/docs/en/legal-and-compliance)
do not let another program collect or pass on a Claude login or token, and they
describe a subscription sign-in as meant for ordinary, individual use of Claude
Code. Read them before you run batches on a plan. A `CLAUDE_CODE_OAUTH_TOKEN`
set in your environment is passed to the CLI as it is. Both tiers run at medium effort; set
`EPHEMERIS_QUICK_EFFORT` or `EPHEMERIS_DEEP_EFFORT` (low, medium, high, xhigh,
max) to change one. The CLI offers Ephemeris's tools only through the reply
schema, so a model that calls one directly is told it has no such tool; an
analyst whose model asks for no data in two turns stops the run rather than
write a report from nothing. The cost line in each report is the CLI's own estimate at API prices.

## Use

```sh
ephemeris                                            # interactive
ephemeris --ticker RELIANCE.NS --date 2026-11-03     # no questions; for cron
ephemeris --ticker NSE:TCS --depth 3 --paper         # medium depth, record a paper order
ephemeris --ticker TCS.NS --sample 3fa9c1            # continue a stopped run

# daily, as in the paper, 3 cells at once
ephemeris backtest TCS.NS,INFY.NS --start 2026-09-01 --end 2026-10-15
# does a change matter?
ephemeris backtest TCS.NS --start 2026-09-01 --end 2026-10-15 --variants no-sentiment,depth-2
# how stable is each rating?
ephemeris backtest TCS.NS --start 2026-10-01 --end 2026-10-15 --samples 3

ephemeris evaluate --run-id <ID>     # re-score a sweep: CR, ARR, Sharpe, MDD, baselines
ephemeris settle                     # score decisions whose window has traded
ephemeris paper                      # fill pending paper orders, show the book
ephemeris --help
```

## Kronos

The Kronos analyst forecasts the next five trading days from the last 120
daily candles with [Kronos-small](https://github.com/shiyu-coder/Kronos)
(or Kronos-base, the largest released, with `EPHEMERIS_KRONOS_MODEL=base`), run
on your computer's CPU. Twenty sampled paths give a direction, a median move and a
10th to 90th percentile range. The forecast is shown and
scored, but the agents who make the call do not read it. It needs Python, kept to its own sidecar. The commands below use
[uv](https://docs.astral.sh/uv/) and Python 3.13.
The commands put the clone in `~/workspace/Kronos`; for another folder, set
`EPHEMERIS_KRONOS_DIR`. It has been run on macOS only:

```sh
git clone https://github.com/shiyu-coder/Kronos ~/workspace/Kronos
git -C ~/workspace/Kronos checkout 67b630e
uv venv --python 3.13 ~/workspace/Kronos/.venv
uv pip install --python ~/workspace/Kronos/.venv/bin/python -r kronos/requirements.txt
echo EPHEMERIS_KRONOS=on >> .env
ephemeris kronos        # leave it running; the first start downloads about 120 MB
```

A forecast takes about five seconds on a Mac CPU. If the sidecar isn't running, runs go on
without Kronos and say so in the report. Kronos was trained on market data up
to June 2024, so a forecast dated before July 2024 is marked as not
point-in-time. More in [kronos.md](kronos.md).

## Symbols, journals, reports and history

Symbols: `RELIANCE.NS`, `RELIANCE.BO`, `NSE:RELIANCE`, `BSE:RELIANCE`, or a bare
`RELIANCE`, looked up on NSE and then on BSE if NSE does not list it.
A symbol that names NSE stays on NSE. Anything Yahoo does not report as an NSE or BSE
equity in INR is refused.

Every model and data call a run makes is recorded as it finishes, in
`~/.ephemeris/cache/journal/<SYMBOL>/<DATE>/<sample>.jsonl`. A run that
stops part way prints its sample; `--sample` continues it, replaying what
it finished, and the Desk offers the same as "Continue this run". Each new
run gets a new sample, so it asks the models afresh. The report header says
what the run cost: model calls, tokens in and out, and where the minutes
went.

Each run writes to `~/.ephemeris/results/<SYMBOL>/<DATE>_<TIME>/`:
`complete_report.md`, one file per agent in `1_analysts` to `5_portfolio`,
`state.json` (the original's state-log shape) and `tool_calls.log`. The
report opens with a summary table: the rating and what it means in plain
words, the trader's action, entry, stop and short stop, the manager's target,
the time frame and the score. `ephemeris settle` fills in the score once the
holding window has traded, and adds the table to reports saved before it
existed.

To keep a history of `~/.ephemeris`, make it a git repository:

```sh
cd ~/.ephemeris && git init && printf 'cache/\n*.tmp\n' > .gitignore
git config commit.gpgsign false   # commits are made without a terminal
```

Ephemeris then commits the folder after each run and each settle. It never
adds a remote or pushes, so the ratings stay on the machine.

That history still lives on one disk. `ephemeris backup --to DIR` writes it,
whole, to `DIR/ephemeris-<date>.bundle.enc`, encrypted with AES-256-GCM under a
key derived from `EPHEMERIS_BACKUP_PASSPHRASE`, so a synced folder such as
iCloud Drive holds only noise. With `EPHEMERIS_BACKUP_DIR` set, the daily run
backs up there after it settles. `ephemeris restore --from FILE --into DIR`
opens a backup into a new folder; a wrong passphrase or a changed file is
refused. Keep the passphrase somewhere other than this computer.

## The watchlist

Group stocks into named sections, such as Banks or Small caps, in the order
you keep them. The sidebar shows **All** or one section at a time, each a tab,
with its stocks' prices. A section's tab has a box to add a stock and a × to
remove one; **Settings** makes, renames and orders sections. From the command line:

```sh
ephemeris watchlist                                  # the sections
ephemeris watchlist add Banks HDFCBANK,ICICIBANK     # a new section, or more stocks for one
ephemeris watchlist add "Large caps" RELIANCE,TCS.NS
ephemeris watchlist remove Banks HDFCBANK.NS         # take a stock out
ephemeris watchlist remove Banks                     # drop the section
ephemeris daily --section Banks --paper              # run one section
```

A section can run on its own models instead of `.env`'s: set them in
Settings, or with `ephemeris watchlist models "Large caps"
claude-sonnet-5-5 claude-opus-5-5` (quick, then deep; with none, `.env`'s
again). `daily` runs each section's stocks on its models, and models named
on the command line win over a section's. A `--provider` other than `.env`'s
leaves every section's models out, along with `.env`'s own models and addresses.

A new stock is looked up before it is saved, so a bare symbol listed only on
BSE is saved with `.BO`, and for a name Yahoo knows by another symbol the error
says which one to use. A stock can sit in more than one section. The sections live in
`~/.ephemeris/watchlist.json`, and the read-only page shows them too.

## The daily run

`ephemeris daily` runs the watchlist as of today, one stock after another,
then settles. The stocks are the symbols you name, or one section
(`--section`), else `EPHEMERIS_WATCHLIST` (comma-separated), else every stock
in your sections and each open paper position, or, before you make any
sections, every stock on the desk.

A watchlist is covered once a week, not every day. A stock is due once the
five-session window of its last call has closed, so each call on a stock is
scored on a window of its own; the longest unrun go first, never-run stocks
before them, and at most a fifth of each section, rounded up, runs a day, which
spreads a section that falls due at once over the next sessions. For a long
section a day's batch spends about a fifth of what running everything would; a
section of five stocks or fewer runs one a day. `EPHEMERIS_DAILY_CYCLE` sets the number of
sessions (1 runs everything daily), `--all` runs the whole list now, and
symbols named on the command line always all run. A stock refused before any
model is asked is listed as skipped and does not use the day's share: too
little history, stale prices, or a stock that did not trade freely (no volume,
or locked at one price all day) in more than a third of its last 60 sessions,
since its close stands still while the index moves. If the Claude plan's usage limit stops a run,
the batch stops there, and the command prints when the limit resets and what
to run then.

Each stock is saved the moment its run
finishes, whatever happens to the others: if one of five finishes, that one
is kept. A stock already run today is skipped, and one whose run stopped part
way (a plan limit, a network failure) continues where it stopped, so the
model calls it finished are not asked or paid for again. After a failure the
same command finishes the rest. With `EPHEMERIS_KRONOS` on and no sidecar
answering, the command starts one for the batch and stops it afterwards, so a
scheduled run keeps its Kronos forecast. A run's report is written whole or not at
all, and if the memory log or the paper book cannot be updated afterwards the
run is still kept and the command prints a warning. With no `--date`, on a day NSE is closed
it runs nothing.

```sh
ephemeris daily --paper                         # today's share, with paper orders
ephemeris daily --paper --all                   # all of it
ephemeris daily TCS.NS,INFY.NS --max-runs 2     # these two only
ephemeris daily --paper --max-usd 20            # no new runs past about $20 (API prices)
```

`--max-usd` needs a price for every model the batch uses: the claude-code
provider reports its own cost, and the Claude API models are listed in
`src/llm.js`. With any other model, such as the default OpenRouter pair, the
command refuses before it starts; limit that batch with `--max-runs`.

To run it after every close on a Mac, save this as
`~/Library/LaunchAgents/in.ephemeris.daily.plist`, replace `YOUR_HOME`
with your home folder and `/path/to/ephemeris` with the clone, and load
it with `launchctl load ~/Library/LaunchAgents/in.ephemeris.daily.plist`. It
starts at 16:30 by the Mac's clock, Monday to Friday; a Mac asleep at 16:30
runs it when it wakes, and waits for the network before each stock. `PATH`
must reach `node` and, for the claude-code provider, `claude`. If you also
edit the code, point the job at a `git worktree` kept on `main`, so a
half-finished branch never becomes the day's run.

On Linux, cron can run the same command at 16:30 by the machine's clock (not
tried by the project). `cron`'s `PATH` is short, so give `node` in full. With the
claude-code provider, also set `EPHEMERIS_CLAUDE_BIN` in `.env` to the full path of `claude`:

```text
30 16 * * 1-5 cd /path/to/ephemeris && /usr/bin/node src/cli.js daily --paper --quiet
```

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN"
  "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>in.ephemeris.daily</string>
  <key>ProgramArguments</key><array>
    <string>/opt/homebrew/bin/node</string><string>/path/to/ephemeris/src/cli.js</string>
    <string>daily</string><string>--paper</string><string>--quiet</string>
  </array>
  <key>WorkingDirectory</key><string>/path/to/ephemeris</string>
  <key>EnvironmentVariables</key><dict>
    <key>PATH</key><string>YOUR_HOME/.local/bin:/opt/homebrew/bin:/usr/bin:/bin</string>
  </dict>
  <key>StartCalendarInterval</key><array>
    <dict><key>Weekday</key><integer>1</integer>
      <key>Hour</key><integer>16</integer><key>Minute</key><integer>30</integer></dict>
    <dict><key>Weekday</key><integer>2</integer>
      <key>Hour</key><integer>16</integer><key>Minute</key><integer>30</integer></dict>
    <dict><key>Weekday</key><integer>3</integer>
      <key>Hour</key><integer>16</integer><key>Minute</key><integer>30</integer></dict>
    <dict><key>Weekday</key><integer>4</integer>
      <key>Hour</key><integer>16</integer><key>Minute</key><integer>30</integer></dict>
    <dict><key>Weekday</key><integer>5</integer>
      <key>Hour</key><integer>16</integer><key>Minute</key><integer>30</integer></dict>
  </array>
  <key>StandardOutPath</key><string>YOUR_HOME/.ephemeris/daily.log</string>
  <key>StandardErrorPath</key><string>YOUR_HOME/.ephemeris/daily.log</string>
</dict></plist>
```

## Notifications

On a Mac, a notification says when a run from the GUI or the command line
finishes, with its rating, or stops, with the reason. The daily run sends one
at the very end, after settling and backup, with the ratings that are not
Hold, a count of the Holds, and the reason when a run stopped, was blocked or a
later step failed. A batch stopped at the plan's usage limit sends it at once,
without settling or backing up. Refused stocks, and a
single run that is refused or blocked, send nothing, and neither do backtests
or a run you end by hand. Clicking one opens the GUI: a finished run at its
report, a stopped run at the Desk, the daily run at the Runs view. When the
GUI is not answering, a finished run opens its report file.

Install the notifier with `brew install terminal-notifier` and allow its
notifications when macOS asks. `EPHEMERIS_NOTIFY=off` silences them.

## The GUI

```sh
npm run up                 # everything at once: http://127.0.0.1:4900/, this machine only
npm run dev                # the same, plus Vite on http://localhost:5173/
```

`npm run up` builds the GUI, starts the server and, when `EPHEMERIS_KRONOS` is
on and no sidecar is answering yet, the Kronos sidecar. Ctrl-C stops them
all, and so does any one of them stopping. The same by hand:

```sh
npm run build              # once, and after pulling GUI changes
ephemeris serve           # http://127.0.0.1:4900/, this machine only
```

The GUI reads and writes the same files as the CLI. A sidebar on every view
holds the watchlist, the form to start a run, and the paper book. The
watchlist shows one list at a time: **All** (every stock the desk prices) or
one of your sections, each a tab. On a section's tab a box finds stocks by
symbol or company name as you type and adds the one you pick; a row's × takes
it out. It has five views:

- **Desk**: the latest decision beside its Kronos forecast, the run drawn as a
  metro route of the firm (analysts fan in, bull and bear split and rejoin,
  then the Trader, the three risk views and the Portfolio Manager), and every
  call at a glance: rating, action, entry, stop, short stop, target, time
  frame and score against the index. Between them, predicted against
  observed: over a week, a month or a quarter, whether each call is going the
  way it said. Calls come in batches, one per date, each with a bar counting
  where its calls stand and when it settles; opened, a batch has a bar per
  call from the index to the stock's lead or lag on it, green the way the
  call said and red against it, pale while its window trades and solid once
  settled.
- **Runs**: every saved report. Each station on the route opens that agent's
  part of the report, and a table says where the run went: model calls,
  tokens and minutes per stage.
- **Paper book**: positions, orders, and equity against the same capital held in
  the Nifty 50.
- **Calls**: the track record. Out-of-sample calls only, with 90% ranges,
  each scored on the Portfolio Manager's view against the index (Outperform,
  In line, Underperform), which it states apart from the rating, since a Sell
  can just mean stay out: how often the direction was right, the edge from following the calls,
  whether the stated chances came true as often as stated, the edge over a
  week, a month and a quarter, and how many independent calls it would take
  to tell the hit rate from a coin toss, beside rules that need no model
  (long every stock, short every one, follow its lead) and split by the
  models that made the calls. A call whose analyst wrote with no data, and a
  window that starts or ends on a session the stock did not trade, are left
  out. Then every call with its outcome
  over each horizon and its reflection, the Kronos record, and backtest
  sweeps with the same record beside the paper's metrics.
- **Settings**: the watchlist's organizer. Sections on the left, to make,
  rename, reorder and delete; the open section's stocks on the right, to add,
  reorder, move to another section and remove. Every change saves as it is
  made. Below it, how runs are set up, read from `.env`. The read-only page
  has no Settings.

One run goes at a time. The server listens on your computer only and refuses
requests made for another host name or posted from another site. The page is
never sent your keys or your folder settings.

`ephemeris export --out DIR` writes a read-only copy of the GUI with today's
data and no keys. `index.html` works on any web server, and `page.html` is the
form a claude.ai artifact takes. The copy carries a notice that sharing
ratings with others needs SEBI Research Analyst registration.

## Data sources

| Data | Source | Cost | Point-in-time |
|---|---|---|---|
| Daily prices, splits, bonuses | Yahoo Finance | free, unofficial | yes: re-adjusted only for splits and bonuses up to the run date |
| Indicators, snapshot | computed locally | free | yes |
| Profile and valuation | Yahoo | free | no: withheld for a past date |
| Statements | Yahoo | free | served once public: NSE broadcast date with `--nse`, else the SEBI LODR deadline |
| Company and macro news | Google News India RSS | free | yes, by publish time in IST |
| NSE announcements, insider trades (SEBI PIT) | NSE website, `--nse` | free, unofficial; NSE currently times out for a non-browser client, so these read as unavailable | yes, by broadcast date |
| Social | Reddit (Indian subreddits), StockTwits `.NSE` | free; both have answered HTTP 403 since November 2026, so they read as unavailable | no: recent items only |
| Macro series | Yahoo (India VIX, USD/INR, Brent, Nifty, Sensex, US 10y); FRED with a key | free | yes |

For an NSE SME stock (`EXAMPLE-SM.NS`), Yahoo keeps the daily prices, splits and
statements under the plain symbol (`EXAMPLE.NS`), so they come from there. Recent
sessions it lacks may be filled from hourly bars, whose volume usually reads
low; outcomes and paper fills wait for the real daily bar, a session or two
later. Its statements can be years old, and are marked when they are. An SME
stock Yahoo has no daily history for is refused.

Details, and where point-in-time is not possible, in
[`spec/07-us-only.md`](spec/07-us-only.md). What would be needed
before real orders: [`going-live.md`](going-live.md).

## Tests and verification

```sh
npm test
```

The indicators are checked against the values the original's own
`stockstats` path produced from the same price rows, and the tests check the
graph's node order. While the port was built, its state-log keys and report
tree were also checked against a recorded run of the original, and REA's
process capture compared the two CLIs running the same command shape. Those
recordings are not part of the public copy.
