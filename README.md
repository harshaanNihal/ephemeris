<h1 align="center">Ephemeris</h1>

<p align="center">A team of AI agents studies one Indian stock and rates it. Paper trading only.</p>

<p align="center">
  <img alt="Needs Node.js 22.12 or later" src="https://img.shields.io/badge/node-22.12+-1b6b5a"> <img alt="Apache-2.0 licence" src="https://img.shields.io/badge/license-Apache--2.0-blue"> <img alt="NSE and BSE stocks only" src="https://img.shields.io/badge/stocks-NSE%20and%20BSE-4b5563"> <img alt="Places no real orders" src="https://img.shields.io/badge/orders-paper%20only-8a6d1d">
</p>

<p align="center"><a href="https://harshaannihal.github.io/ephemeris/">Live demo</a> • <a href="#quick-start">Quick start</a> • <a href="#how-it-works">How it works</a> • <a href="#screenshots">Screenshots</a> • <a href="#what-stays-and-what-leaves">Privacy</a> • <a href="#limits">Limits</a> • <a href="docs/guide.md">Guide</a> • <a href="#disclaimer">Disclaimer</a></p>

<p align="center">
  <img src="docs/images/demo.gif" width="820" alt="The demo goes from the Desk, with a Buy call on an invented company, to that run's report, down to the Trader's section, then to the Calls view and its track record.">
  <br>
  <sub>Recorded on the demo. Every company, price and rating in it is invented.</sub>
</p>

Ephemeris is a program you run on your own computer. You give it a stock listed on NSE or BSE
(India's two main exchanges) and a date. Several LLM (large language model) agents each take a
role: analysts read prices, news and company figures, two researchers argue for and against,
and a portfolio manager rates the stock Buy, Overweight (hold more of it), Hold, Underweight
(hold less) or Sell. It saves the full reports, and later scores each rating against a market
index, the Nifty 50 or the Sensex. It can record paper orders (pretend trades, with no money).
**It never places a real order.**

The [live demo](https://harshaannihal.github.io/ephemeris/) is a read-only copy of the screens
with invented data. It cannot run an analysis.

An ephemeris is the astronomer's table of where each body will be on each day, published first
and then checked against the sky. This program states its calls first and checks them the same
way.

It is a JavaScript port of [TradingAgents](https://github.com/TauricResearch/TradingAgents),
changed to work only with Indian stocks.

## Use it when, and when not to

Use it when you want:

- to read how a team of agents argues about an Indian stock, report by report;
- to keep score of those ratings over 5, 21 and 63 trading sessions, with the uncertainty shown;
- to study or change a multi-agent pipeline that runs on your own machine.

Do not use it when you need:

- investment advice, or a signal to trade on. Nothing here shows that the ratings make money
  or predict prices well;
- real orders or a broker connection. There is none;
- stocks outside NSE and BSE. They are refused;
- a hosted service. There is no sign-up and no server but yours.

## Quick start

You need Git, [Node.js](https://nodejs.org) 22.12 or later, and one way to reach a model: an API key
or a Claude subscription. The commands below are the same on macOS and Linux.

```sh
git clone https://github.com/harshaanNihal/ephemeris
cd ephemeris
npm install
cp .env.example .env
```

Then choose **one** of these two routes.

Route 1, an API key. Open `.env` in an editor and fill in your key. OpenRouter is the default provider,
so `OPENROUTER_API_KEY` is enough for it. For another provider, set its name too, for example:

```sh
EPHEMERIS_LLM_PROVIDER=anthropic
ANTHROPIC_API_KEY=your-key
```

Route 2, a Claude subscription. Install [Claude Code](https://claude.com/claude-code), run `claude`
once and type `/login`. Then:

```sh
echo EPHEMERIS_LLM_PROVIDER=claude-code >> .env
```

This route runs your own Claude Code on your own machine and is meant for personal use, so read
[Anthropic's terms for Claude Code](https://code.claude.com/docs/en/legal-and-compliance).

Then start the app:

```sh
npm run up
```

Open <http://127.0.0.1:4900>. It answers only on your computer. Press Ctrl-C to stop it.

For your first run, type a ticker such as `RELIANCE.NS` under **New run** and press **Start
run**. Or use a second terminal in the same folder:

```sh
npm start -- --ticker RELIANCE.NS
```

> [!NOTE]
> A run takes about 13 to 18 minutes on the default model split, and took about 12 on a Claude
> subscription (both measured in early November 2026, the second before that route's models
> changed). It costs something each time. A subscription counts it against your plan's usage
> limits. An API key spends credits.

## How it works

The agents run as a graph, in this order (`src/graph.js`):

```mermaid
flowchart TD
  input(["One stock, one date"]) --> together
  subgraph together ["Run side by side"]
    market["Market Analyst"]
    sentiment["Sentiment Analyst"]
    news["News Analyst"]
    fundamentals["Fundamentals Analyst"]
    kronos["Kronos Analyst, off by default, scored only"]
    memory["Memory Log: lessons from past calls"]
    market ~~~ fundamentals
    sentiment ~~~ kronos
    news ~~~ memory
  end
  together --> bull["Bull Researcher"]
  bull --> bear["Bear Researcher"]
  bear -->|"more rounds"| bull
  bear -->|"rounds done"| manager["Research Manager"]
  manager --> trader["Trader"]
  trader --> aggressive["Aggressive risk analyst"]
  aggressive --> conservative["Conservative risk analyst"]
  conservative --> neutral["Neutral risk analyst"]
  neutral -->|"more rounds"| aggressive
  neutral -->|"rounds done"| portfolio["Portfolio Manager: the rating"]
```

- Each analyst writes one report. The market analyst reads price and indicators, the
  sentiment analyst news and social posts, the news analyst company and macro news, and the
  fundamentals analyst the company's figures. The optional Kronos analyst adds a forecast from
  a local price model, which is shown and scored but not read by the agents after it.
- Two researchers argue the bull (for) and bear (against) cases. The Research Manager picks.
- The Trader proposes an entry and a stop (the price at which to get out) in rupees.
- The risk team debates the proposal, and the Portfolio Manager makes the call.
- Afterwards each call is scored against the Nifty 50 (NSE stocks) or the Sensex (BSE stocks),
  and the lesson is fed to later runs.

A "quick" model gathers the data, scores sentiment, runs the risk debate and writes the lessons,
and a "deep" model does the rest. [The guide](docs/guide.md#the-firm) has the detail.

## Screenshots

All from the demo, with invented data.

<p align="center">
  <img src="docs/images/run.png" width="760" alt="The Runs view: a list of 29 saved runs and an opened Buy report with its plan, a price forecast chart and the route map of agents."><br>
  <sub>An opened run. Each station on the route map jumps to that agent's report.</sub>
</p>

<p align="center">
  <img src="docs/images/calls.png" width="820" alt="The Calls view: the track record says it is not yet told apart from a coin toss, with 20 of about 153 independent calls needed."><br>
  <sub>Calls: the track record, with its uncertainty.</sub>
</p>

<p align="center">
  <img src="docs/images/paper.png" width="820" alt="The paper book: equity 0.19 per cent up since opening against the Nifty 50 up 6.55 per cent, with four positions."><br>
  <sub>Paper book: pretend money against the same money in the Nifty 50.</sub>
</p>

<details>
<summary>The Desk, light and dark</summary>

<p align="center">
  <img src="docs/images/desk.png" width="820" alt="The Desk in the light theme: the latest call, its price forecast, the route map and the watchlist.">
</p>

<p align="center">
  <img src="docs/images/dark.png" width="820" alt="The same Desk in the dark theme.">
</p>

</details>

## What stays and what leaves

These stay on your computer:

- reports, ratings, the memory of past calls, the paper book, your watchlist and a cache of each
  run's model and data calls, all in `~/.ephemeris`;
- your keys, in `.env`. The page in your browser is never sent them.

These leave your computer:

| To | What |
|---|---|
| Your model provider | Each prompt: the stock's prices, news, figures and social posts, the agents' reports and lessons from past calls. With `--paper` or `--portfolio`, also your cash and positions |
| Yahoo Finance | Symbols and search text, including price refreshes while the page is open |
| Google News | The company name and a few fixed market queries |
| Reddit, StockTwits | The symbol, and for Reddit the company name |
| FRED, only with `FRED_API_KEY` | The series asked for and your key |
| NSE website, only with `--nse` or `EPHEMERIS_NSE=on` | The symbol |
| Hugging Face, only with Kronos | A download of the model weights on the first start |
| Google Fonts | Your browser loads the page's font from it |

With the `ollama` provider on its default address, the prompts stay on your computer. The data
sources are still asked.

## Commands

`npm start --` runs the command line. After `npm link`, you can type `ephemeris` instead.

| Command | What it does |
|---|---|
| `npm run up` | Builds the screens and serves them on port 4900 |
| `npm start` | Asks what to analyse, in a terminal |
| `npm start -- --ticker TCS.NS --paper` | One run, recording a paper order |
| `npm start -- backtest TCS.NS --start 2026-09-01 --end 2026-09-05` | Runs past sessions |
| `npm start -- daily` | Runs today's share of your watchlist, then scores past calls |
| `npm start -- settle` | Scores calls whose window has traded |
| `npm start -- paper` | Fills pending paper orders and shows the book |
| `npm start -- --help` | Every command and option |

A backtest replays past trading sessions. It makes one full run per session and stock, so it
takes and costs that many runs.

## Configuration

Settings come from `.env`. [`.env.example`](.env.example) lists them all.

| Variable | Use |
|---|---|
| `EPHEMERIS_LLM_PROVIDER` | `openrouter` (default), `claude-code`, `anthropic`, `openai`, `google`, `ollama` and others |
| `EPHEMERIS_QUICK_MODEL`, `EPHEMERIS_DEEP_MODEL` | Which models to use. Some providers have no default, so name both |
| `EPHEMERIS_HOME` | Where your data lives (default `~/.ephemeris`) |
| `EPHEMERIS_KRONOS` | `on` adds the Kronos analyst. It needs [its own setup](docs/guide.md#kronos) |
| `EPHEMERIS_NSE` | `on` reads NSE filings |
| `FRED_API_KEY` | Adds FRED economic series |
| `EPHEMERIS_DAILY_CYCLE` | How many sessions the daily run takes to cover a watchlist (5) |
| `EPHEMERIS_PAPER_CAPITAL` | Pretend money for the paper book (1000000 rupees) |

## Limits

- It covers Indian stocks only: NSE and BSE shares priced in rupees.
- Prices and company figures come from Yahoo Finance, which is free and unofficial.
- News comes from Google News (India), searched by company name and a few market queries, so
  a small company may have no headlines.
- Economic series come from Yahoo Finance. More come from FRED (the US Federal Reserve's data
  service) if you set a key.
- Reddit and StockTwits have answered "forbidden" (HTTP 403) since November 2026, so sentiment
  rests on news headlines.
- Company filings from the NSE website are off by default. The website has been timing out for
  this tool, so with `--nse` they read as unavailable.
- The NSE holiday list in `src/india.js` covers 2026 only. Add each new year's dates, or a
  holiday reads as a trading day.
- Some data has no history, and a model may remember what happened after a date it was trained
  on. Treat backtests as indicative.
- Desktop notifications and the `launchd` schedule work on macOS only. The app was developed on
  macOS. The tests are set to run on Linux in CI. Windows has not been tried.

More in [the guide](docs/guide.md#data-sources).

## Project layout

```text
.
├── src/
│   ├── agents/          the analysts, debaters, managers and their output shapes
│   ├── data/            price, news, filing, social and macro sources
│   ├── cli.js           the command line
│   ├── server.js        the local web server and its API
│   ├── graph.js         the order the agents run in
│   ├── run.js           one analysis from request to saved report; the daily run
│   ├── llm.js           providers, default models and the quick/deep split
│   ├── claudeCode.js    the Claude subscription provider
│   ├── config.js        the settings and their defaults
│   ├── tools.js         the analysts' tools, clamped to the run date
│   ├── pointintime.js   what a past date may see
│   ├── journal.js       records calls so a stopped run can continue
│   ├── calls.js         saved runs and their outcomes
│   ├── report.js        report files
│   ├── memory.js        the memory log
│   ├── settle.js        scores finished windows
│   ├── scorecard.js     the track record and its uncertainty
│   ├── backtest.js      sweeps over past dates
│   ├── evaluate.js      scores a sweep the paper's way
│   ├── paper.js         the paper book
│   ├── india.js         symbols, holidays and Indian time
│   ├── indicators.js    technical indicators
│   ├── watchlist.js     watchlist sections
│   ├── backup.js        history and encrypted backups of the data folder
│   ├── notify.js        macOS notifications
│   ├── exportPage.js    the read-only page
│   ├── kronosRecord.js  scores Kronos forecasts
│   ├── jsonl.js         one-JSON-value-per-line files
│   └── lock.js          locks between processes
├── gui/                 the screens (React, built with Vite)
├── demo/                builds the demo page from invented companies
├── kronos/              the Python sidecar for the Kronos model
├── scripts/             starts the app
├── test/                tests; test/fixtures holds price rows and an invented run
├── docs/                the guide, the spec and notes
├── LICENSE
└── NOTICE
```

The tree leaves out `package.json` and its lock file, `vite.config.js`, `.env.example`,
`.gitignore`, `.github/` and the product notes `PRODUCT.md`, `DESIGN.md` and `GLOSSARY.md`.

## Development

```sh
npm test         # the test suite; no API key needed
npm run dev      # the app plus Vite's dev server on http://localhost:5173
npm run build    # builds the screens into gui/dist
npm run demo     # builds the demo page into demo/dist
```

## Guide and references

- [The guide](docs/guide.md): the agents, the watchlist, the daily run, backtests, backups.
- [The spec](docs/spec/README.md) the port was built from.
- [Kronos notes](docs/kronos.md).
- [What would be needed before real orders](docs/going-live.md).

## Credits

- [TradingAgents](https://github.com/TauricResearch/TradingAgents) by Tauric Research
  (Apache-2.0). The agent roles, graph, prompts, schemas, rating parser, point-in-time rules,
  memory log and backtest scoring come from it, rewritten in JavaScript and changed for India.
  Paper: Xiao, Sun, Luo, Wang, *TradingAgents: Multi-Agents LLM Financial Trading Framework*,
  [arXiv:2412.20138](https://arxiv.org/abs/2412.20138).
- [REA](https://github.com/morluto/rea) (Reverse Engineer Anything). The port's spec was
  reverse engineered from TradingAgents 0.6.0 and checked against recorded runs of it with REA.
- [Kronos](https://github.com/shiyu-coder/Kronos) by Yu Shi and colleagues (MIT), and its
  released weights, run locally. Paper: Shi et al., *Kronos: A Foundation Model for the
  Language of Financial Markets*, [arXiv:2508.02739](https://arxiv.org/abs/2508.02739).

## Licence

Apache-2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).

## Disclaimer

> [!WARNING]
> Ephemeris is a research and learning tool. Its output is written by language models, can be
> wrong, and is **not investment advice**. It places no real orders. Showing its ratings to other
> people needs SEBI (India's securities regulator) Research Analyst registration. This is not
> legal advice. Yahoo Finance data is for personal use. The project is not
> affiliated with NSE, BSE, SEBI, Yahoo, Anthropic or Tauric Research.
