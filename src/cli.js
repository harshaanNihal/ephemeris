#!/usr/bin/env node
// ephemeris: the command line. Interactive in a terminal when --ticker is not
// given; flags-only otherwise, so it can run on a schedule.

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { kronosHealth } from "./agents/kronos.js";
import { REVIEW } from "./agents/rating.js";
import { analyzeCell, compareSweeps, evaluateSweep, formatEvaluation, grid, parseVariants, runBacktest, summarize, sweepId } from "./backtest.js";
import { loadConfig } from "./config.js";
import { networkWait } from "./data/http.js";
import { liveData } from "./data/index.js";
import { writePage } from "./exportPage.js";
import { holidaysDue, isTradingDay, todayIST } from "./india.js";
import { chatModel, defaultModel, PROVIDERS } from "./llm.js";
import { dailyNotice, notify, runNotice } from "./notify.js";
import { loadLedger, saveLedger, statement, updateLedger } from "./paper.js";
import { analystKeys, analyzeOne, changesProvider, checkedWatchlist, configFor, models, parseAnalysts, parseDate, parseSample, resolve, runWatchlist } from "./run.js";
import { createApp, quoteSymbols, snapshot } from "./server.js";
import { backupHome, commitHome, restoreHome } from "./backup.js";
import { addTo, loadWatchlist, removeFrom, saveWatchlist, watchlistBatches } from "./watchlist.js";
import { settle as settleAll } from "./settle.js";

// Settings are read when a command runs, so .env only has to load before that.
const envFile = [join(process.cwd(), ".env"), fileURLToPath(new URL("../.env", import.meta.url))].find(existsSync);
if (envFile) process.loadEnvFile(envFile);

const HELP = `ephemeris: TradingAgents for Indian stocks (NSE/BSE). Analysis and paper trading only.

Usage
  ephemeris                                   interactive, in a terminal
  ephemeris --ticker RELIANCE.NS [options]    one analysis, no questions
  ephemeris backtest TCS.NS,INFY.NS --start 2026-09-01 --end 2026-10-15 [--every N]   one run per session (N = 1, as in the paper)
                     [--variants no-sentiment,depth-2,tiers-original] [--samples N]   compare changes to the firm on the same cells;
                                                                         run the base N times to see how stable its ratings are
  ephemeris evaluate --run-id ID [--end DATE]  score a sweep the paper's way again: CR, ARR, Sharpe, MDD, five baselines
  ephemeris settle                            score past decisions whose window has traded
  ephemeris watchlist                         the watchlist's sections
  ephemeris watchlist add SECTION SYMBOLS     add stocks to a section, made if new (quote a name with spaces)
  ephemeris watchlist remove SECTION [SYMBOLS]  take stocks out of a section; with none named, drop the section
  ephemeris watchlist models SECTION [QUICK DEEP]  the models a section's stocks run on; with none, .env's
  ephemeris daily [SYMBOLS | --section NAME] [--paper] [--max-runs N] [--max-usd X] [--again] [--all]
                                              the watchlist as of today, then settle: SYMBOLS, else one section, else
                                              every sectioned stock and open position (with no sections, the desk).
                                              A watchlist stock runs once a week (EPHEMERIS_DAILY_CYCLE, 5 sessions),
                                              when its last call's window has closed, at most a fifth of the list a
                                              day; --all runs all of it, as do SYMBOLS. With Kronos on and no
                                              sidecar answering, one is started for the batch. Each stock is saved as it finishes. One already run today is
                                              skipped and one that stopped part way continues, so it can be run again
                                              after a failure; --again runs it once more beside its first call, outside
                                              the day's share. --max-usd needs models with a known price (claude-code,
                                              or a Claude API model)
  ephemeris paper [--reset]                   fill pending paper orders and show the book
  ephemeris serve [--port 4900]               the GUI, on this machine only (build it first: npm run build)
  ephemeris export --out DIR                  the GUI as a read-only page with today's data, no keys
  ephemeris kronos                            the Kronos forecast sidecar, on this machine only (see docs/kronos.md)
  ephemeris backup [--to DIR]                 the data folder's history, encrypted with EPHEMERIS_BACKUP_PASSPHRASE, to DIR
                                              (default EPHEMERIS_BACKUP_DIR; the daily run backs up there too)
  ephemeris restore --from FILE --into DIR    open a backup into a new folder

Options
  --ticker SYMBOL       RELIANCE.NS, RELIANCE.BO, NSE:RELIANCE, BSE:RELIANCE or RELIANCE
                        (a bare symbol tries NSE, then BSE)
  --date YYYY-MM-DD     analysis date (default: today, IST)
  --analysts LIST       market,sentiment,news,fundamentals,kronos (default: all; kronos only when
                        EPHEMERIS_KRONOS=on)
  --depth N             debate rounds for both debates: 1 shallow, 3 medium, 5 deep
  --provider NAME       ${PROVIDERS.join(", ")}
                        (one other than .env's also leaves behind .env's models and addresses)
  --quick-model ID      model for gathering data, the risk team and scoring
  --deep-model ID       model for the deep-thinking roles
  --tiers SPLIT         paper (default: deep model for the analysts' reports, researchers, trader
                        and managers, as in the TradingAgents paper) or original (managers only)
  --lang LANGUAGE       report language (default English)
  --paper               record the decision as a paper order; the paper book is the portfolio
  --portfolio FILE      JSON book {cash, positions: {SYMBOL: {qty, avgPrice}}} the agents size against
  --nse                 read NSE filings (results dates, announcements, insider trades)
  --sample ID           continue a run that stopped: its finished calls replay from the journal
  --quiet               only print the result

Settings and keys come from .env (see .env.example).`;

const fail = (message, code = 1) => {
  console.error(`ephemeris: ${message}`);
  process.exit(code);
};

function options(args, extra = {}) {
  return parseArgs({
    args, allowPositionals: true, strict: true,
    options: {
      ticker: { type: "string" }, date: { type: "string" }, analysts: { type: "string" }, depth: { type: "string" },
      provider: { type: "string" }, tiers: { type: "string" }, "quick-model": { type: "string" }, "deep-model": { type: "string" }, lang: { type: "string" },
      paper: { type: "boolean" }, portfolio: { type: "string" }, nse: { type: "boolean" }, quiet: { type: "boolean" }, help: { type: "boolean", short: "h" },
      sample: { type: "string" },
      ...extra,
    },
  });
}

const configFrom = (values) => configFor(values);

async function ask(values) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const q = async (label, fallback) => (await rl.question(`${label}${fallback ? ` [${fallback}]` : ""}: `)).trim() || fallback;
  const config = configFrom(values);
  console.log("ephemeris: TradingAgents for Indian stocks. Analysis and paper trading only; no real orders.\n");
  values.ticker = await q("Ticker (e.g. RELIANCE.NS, TCS.BO, NSE:INFY)", "RELIANCE.NS");
  values.date = await q("Analysis date", todayIST());
  values.analysts = await q("Analysts", analystKeys(config).join(","));
  values.depth = await q("Research depth: 1 shallow, 3 medium, 5 deep", String(config.maxDebateRounds));
  values.provider = await q(`LLM provider (${PROVIDERS.join(", ")})`, config.llmProvider);
  // A different provider offers its own models, not the previous provider's.
  const same = values.provider === config.llmProvider;
  values.tiers = await q("Model split: paper (deep model writes the analysts' reports and decides, as in the paper) or original (deep model for the managers only)", config.modelTiers);
  values["quick-model"] = await q("Quick model (gathers data, risk team, scoring)", same ? config.quickModel : defaultModel(values.provider, "quick"));
  values["deep-model"] = await q("Deep model (the writing and deciding roles)", same ? config.deepModel : defaultModel(values.provider, "deep"));
  values.lang = await q("Report language", config.outputLanguage);
  values.paper = /^y/i.test(await q("Record a paper order? (y/n)", "n"));
  rl.close();
  return values;
}

function printer() {
  const started = Date.now();
  return (event) => {
    if (event.type === "start") {
      const { instrument: i } = event;
      console.log(`Analysing ${i.symbol} (${i.name}, ${i.exchange}) as of ${event.date} with ${event.provider}: quick ${event.quickModel}, deep ${event.deepModel}, ${event.tiers} model split`);
    }
    if (event.type === "node") console.log(`  ✓ ${event.node} (${Math.round((Date.now() - started) / 1000)}s)`);
    if (event.type === "tool") console.log(`    · ${event.agent}: ${event.name} ${JSON.stringify(event.args)}`);
    if (event.type === "warn") console.log(`    ! ${event.text}`);
  };
}

async function analyze(args) {
  let { values } = options(args);
  if (values.help) return console.log(HELP);
  if (!values.ticker) {
    if (!process.stdin.isTTY) fail("--ticker is required when no terminal is attached (see ephemeris --help)");
    values = await ask(values);
  }
  const config = configFrom(values);
  const request = {
    config, ticker: values.ticker, date: parseDate(values.date), analysts: parseAnalysts(values.analysts, config),
    sample: parseSample(values.sample), paper: values.paper, portfolioFile: values.portfolio, onEvent: values.quiet ? undefined : printer(), say: console.log,
  };
  const startedAt = Date.now();
  let result;
  try {
    result = await analyzeOne(request);
  } catch (error) {
    await notify(config, runNotice, { error, startedAt });
    throw error;
  }
  const { state, reportPath } = result;
  console.log(`\nRating: ${state.final_rating}${state.final_rating === REVIEW ? " (no rating could be read; check the decision before acting on it)" : ""}`);
  if (state.memory_note) console.log(`Memory log: ${state.memory_note}`);
  if (state.kronos_note) console.log(`Kronos: ${state.kronos_note}`);
  console.log(`Report: ${reportPath}`);
  await notify(config, runNotice, { result, startedAt });
}

async function backtest(args) {
  const { values, positionals } = options(args, {
    start: { type: "string" }, end: { type: "string" }, every: { type: "string" }, "run-id": { type: "string" },
    variants: { type: "string" }, samples: { type: "string" },
  });
  if (values.help || !positionals.length || !values.start || !values.end) return console.log(HELP);
  const config = configFrom(values);
  const analysts = parseAnalysts(values.analysts, config);
  const variants = parseVariants(values.variants, analysts);
  const samples = Number(values.samples ?? 1);
  if (!(Number.isInteger(samples) && samples >= 1 && samples <= 10)) fail("--samples must be a whole number from 1 to 10");
  const id = values["run-id"] || new Date().toISOString().replace(/[-:]/g, "").slice(0, 15);
  const dates = grid(values.start, values.end, Number(values.every ?? 1));
  const instruments = [];
  for (const t of positionals.join(",").split(",").map((s) => s.trim()).filter(Boolean)) instruments.push(await resolve(t, values.start));
  // A sweep runs for hours, several cells at once; each finished agent and
  // each fallback shows which cell is moving.
  const cellEvents = (symbol, date) => {
    const at = Date.now();
    return (e) => {
      if (e.type === "node") console.log(`    ${symbol} ${date} ✓ ${e.node} (${Math.round((Date.now() - at) / 1000)}s)`);
      if (e.type === "warn") console.log(`    ${symbol} ${date} ! ${e.text}`);
    };
  };
  // Each cell journals under its sample, so a sweep run again with the same
  // --run-id replays a cell that stopped part way, and the variants replay
  // the stages they share with the base.
  const cell = (cellAnalysts, d) => (instrument, date, local, sample) =>
    analyzeCell({ instrument, date, local, sample, analysts: cellAnalysts, deps: { ...d, onEvent: cellEvents(instrument.symbol, date) } });
  const sweeps = [];
  // Repeated samples run the base only: they measure how stable its ratings are.
  for (let k = 1; k <= samples; k++) {
    for (const variant of k === 1 ? variants : variants.filter((v) => v.name === "base")) {
      const vconfig = configFrom({ ...values, ...variant.options });
      const d = { ...(await models(vconfig)), data: liveData, config: vconfig };
      const runId = sweepId(id, variant.name, k);
      if (variants.length > 1 || samples > 1) console.log(`\nSweep ${runId}: ${variant.name}${samples > 1 ? `, sample ${k} of ${samples}` : ""}`);
      const result = await runBacktest({
        instruments, dates, config: vconfig, runId, sample: k === 1 ? id : `${id}-s${k}`, quick: d.quick, data: liveData,
        progress: (i, n, t, date) => console.log(`[${i}/${n}] ${t} ${date} starts`), analyze: cell(variant.analysts, d),
      });
      console.log(`\n${await summarize(result.config)}`);
      for (const report of await evaluateSweep({ dir: result.config.resultsDir, to: values.end, data: liveData, config: vconfig })) console.log(`\n${formatEvaluation(report)}`);
      console.log(`\nRan ${result.ran} cells, skipped ${result.skipped}. Log: ${result.logPath}`);
      for (const [t, date, why] of result.failures) console.log(`failed: ${t} ${date}: ${why}`);
      for (const [t, date, why] of result.unsettled) console.log(`unsettled: ${t} ${date}: ${why}`);
      sweeps.push({ variant: variant.name, sample: k, config: result.config });
    }
  }
  if (sweeps.length > 1) console.log(`\n${await compareSweeps(sweeps, config.holdingPeriodDays)}`);
  console.log(`\nContinue or settle this sweep: --run-id ${id}`);
}

// The daily run: every stock on the watchlist as of today, then a settle pass.
// The stocks are one section (--section), else the symbols given, else
// EPHEMERIS_WATCHLIST, else every stock in the watchlist's sections and every
// open paper position, else, with no sections yet, the whole desk.
async function daily(args) {
  const { values, positionals } = options(args, { "max-runs": { type: "string" }, "max-usd": { type: "string" }, again: { type: "boolean" }, section: { type: "string" }, all: { type: "boolean" } });
  if (values.help) return console.log(HELP);
  const config = configFrom(values);
  // Named stocks all run; a watchlist runs its share for the day unless --all.
  const cycle = values.all || positionals.length ? 1 : config.dailyCycle;
  const date = parseDate(values.date);
  if (!values.date && !isTradingDay(date)) return console.log(`${date} is not an NSE trading day; nothing to run.`);
  const listed = positionals.join(",") || process.env.EPHEMERIS_WATCHLIST || "";
  const watchlist = await loadWatchlist(config.watchlistPath);
  const held = Object.keys((await loadLedger(config.paperLedgerPath, config.paperCapital)).positions);
  const batches = values.section || (!listed && watchlist.sections.length) ? watchlistBatches(watchlist, { section: values.section ?? null, held })
    : [{ section: null, models: null, symbols: listed ? listed.split(",").map((s) => s.trim()).filter(Boolean) : (await quoteSymbols(config)).filter((s) => !s.startsWith("^")) }];
  if (!batches.some((b) => b.symbols.length)) fail("the watchlist is empty: name symbols, set EPHEMERIS_WATCHLIST, or run one stock first");
  const limit = (name) => (values[name] == null ? Infinity : Number(values[name]));
  const [maxRuns, maxUsd] = [limit("max-runs"), limit("max-usd")];
  if (!(maxRuns >= 1) || !(maxUsd > 0)) fail("--max-runs must be at least 1 and --max-usd above 0");
  // Each stock's timings count from its own start.
  let show;
  const onEvent = values.quiet ? undefined : (event) => (event.type === "start" ? (show = printer()) : show)?.(event);
  // Models named on the command line win over a section's own, which were
  // chosen for .env's provider and so are left out under another.
  const sections = batches.map((b) => {
    const own = changesProvider(values) ? null : b.models;
    return { ...b, config: configFrom({ ...values, "quick-model": values["quick-model"] ?? own?.quick, "deep-model": values["deep-model"] ?? own?.deep }) };
  });
  const sidecar = await sidecarFor(config);
  // One notification at the very end, however the daily run ends.
  let result;
  let failed;
  let step = "daily run";
  const online = networkWait({ say: console.log });
  const reminder = holidaysDue(todayIST());
  if (reminder) console.log(`note: ${reminder}`);
  try {
    result = await runWatchlist({ config, batches: sections, date, paper: values.paper, again: values.again, maxRuns, maxUsd, cycle, online, say: console.log, onEvent })
      .finally(() => sidecar?.kill("SIGTERM"));
    for (const [t, why] of result.skipped) console.log(`skipped: ${t}: ${why}`);
    if (result.notDue.length) console.log(`not due today (each stock runs once every ${cycle} sessions, the longest unrun first; --all runs them now): ${result.notDue.map(([t]) => t).join(", ")}`);
    for (const [id, why] of result.warnings) console.log(`warning: ${id}: ${why}`);
    console.log(`Ran ${result.ran.length}, not due ${result.notDue.length}, skipped ${result.skipped.length}, failed ${result.failed.length}${result.unpriced ? "" : `; about $${result.usd.toFixed(2)} at API prices`}.`);
    if (result.stopped) {
      const again = ["ephemeris daily", ...args, ...(values.date ? [] : ["--date", date])].join(" ");
      console.log(`Stopped at the plan's usage limit (${result.stopped.replace(/^claude: /, "")}). After it resets, run: ${again}\nFinished stocks are skipped and the stopped one continues from its journal. Settling waits for that run.`);
      process.exitCode = 1;
      return;
    }
    step = "settling";
    await online();
    await settle();
    step = "backup";
    if (process.env.EPHEMERIS_BACKUP_DIR) await backup([]);
    if (result.failed.length) process.exitCode = 1;
  } catch (error) {
    failed = [step, error];
    throw error;
  } finally {
    await notify(config, dailyNotice, { result, failed, reminder });
  }
}

// A scheduled daily run has no Kronos sidecar of its own. When Kronos is on
// and none answers, one is started for the batch, waited for while it loads
// its models, and stopped after; if it never answers, the runs go on without
// Kronos, as they would with it off.
async function sidecarFor(config) {
  if (!config.kronos || (await kronosHealth(config))) return null;
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), "kronos"], { stdio: "ignore" });
  for (let waited = 0; waited < 180_000; waited += 2000) {
    if (await kronosHealth(config)) {
      console.log(`Started the Kronos sidecar for this batch at ${config.kronosUrl}; it stops when the batch ends.`);
      return child;
    }
    if (child.exitCode != null) break;
    await sleep(2000);
  }
  child.kill("SIGTERM");
  console.log(`warning: the Kronos sidecar did not start at ${config.kronosUrl}; these runs have no Kronos forecast`);
  return null;
}

// The data folder's history, encrypted, to a folder off this disk.
async function backup(args) {
  const { values } = parseArgs({ args, options: { to: { type: "string" } } });
  const dir = values.to || process.env.EPHEMERIS_BACKUP_DIR;
  if (!dir) fail("usage: ephemeris backup --to DIR, or set EPHEMERIS_BACKUP_DIR");
  const file = await backupHome(loadConfig().home, dir, process.env.EPHEMERIS_BACKUP_PASSPHRASE, todayIST());
  console.log(`Encrypted backup written to ${file}. Restore it with: ephemeris restore --from ${file} --into <empty folder>`);
}

async function restore(args) {
  const { values } = parseArgs({ args, options: { from: { type: "string" }, into: { type: "string" } } });
  if (!values.from || !values.into) fail("usage: ephemeris restore --from FILE --into EMPTY_DIR");
  if (existsSync(values.into)) fail(`${values.into} already exists; restore into a new folder and move it into place yourself`);
  await restoreHome(values.from, values.into, process.env.EPHEMERIS_BACKUP_PASSPHRASE);
  console.log(`Restored into ${values.into}. Point EPHEMERIS_HOME at it, or move it to ~/.ephemeris.`);
}

// The watchlist's sections: shown, or a section's stocks added or removed.
async function watchlist(args) {
  const config = loadConfig();
  const [verb, section, symbols = ""] = args;
  const list = await loadWatchlist(config.watchlistPath);
  const names = symbols.split(",").map((s) => s.trim()).filter(Boolean);
  if (verb === "models") {
    if (!section) fail("usage: ephemeris watchlist models SECTION [QUICK DEEP]; with no models the section uses .env's");
    const [quick, deep] = args.slice(2);
    if (!list.sections.some((s) => s.name.toLowerCase() === section.trim().toLowerCase())) fail(`there is no section named "${section}"`);
    const next = { sections: list.sections.map((s) => (s.name.toLowerCase() === section.trim().toLowerCase() ? { ...s, models: quick ? { quick, deep: deep ?? quick } : null } : s)) };
    const saved = await saveWatchlist(config.watchlistPath, next);
    await commitHome(config.home, `watchlist: models for ${section}`);
    return printWatchlist(saved);
  }
  if (verb === "add" || verb === "remove") {
    if (!section || (verb === "add" && !names.length)) fail(`usage: ephemeris watchlist ${verb} SECTION ${verb === "add" ? "SYMBOLS" : "[SYMBOLS]"}`);
    const next = verb === "add" ? addTo(list, section, []) : removeFrom(list, section, names);
    if (verb === "add") next.sections.find((s) => s.name.toLowerCase() === section.trim().toLowerCase()).symbols.push(...names);
    const saved = await saveWatchlist(config.watchlistPath, await checkedWatchlist(next, list, liveData));
    await commitHome(config.home, `watchlist: ${verb} ${section}`);
    return printWatchlist(saved);
  }
  if (verb) fail("usage: ephemeris watchlist [add SECTION SYMBOLS | remove SECTION [SYMBOLS] | models SECTION [QUICK DEEP]]");
  printWatchlist(list);
}

function printWatchlist(list) {
  if (!list.sections.length) return console.log("No sections yet. Make one with: ephemeris watchlist add Banks HDFCBANK.NS,ICICIBANK.NS");
  for (const s of list.sections) console.log(`${s.name} (${s.symbols.length})${s.models ? ` on quick ${s.models.quick ?? ".env's"}, deep ${s.models.deep ?? ".env's"}` : ""}: ${s.symbols.join(", ") || "empty"}`);
}

async function settle() {
  const config = loadConfig();
  const done = await settleAll({ config, data: liveData, quick: await chatModel(config, "quick") });
  if (done.skipped) return console.log("Another settlement pass is running on this log.");
  console.log(`Settled ${done.settled.length} decision(s), scored ${done.scored.length} call outcome(s) and ${done.kronos?.length ?? 0} Kronos forecast(s).`);
  for (const [t, date, why] of done.failed) console.log(`unsettled: ${t} ${date}: ${why}`);
}

async function paper(args) {
  const { values } = parseArgs({ args, options: { reset: { type: "boolean" } } });
  const config = loadConfig();
  if (values.reset) {
    const old = await loadLedger(config.paperLedgerPath, config.paperCapital);
    await saveLedger(`${config.paperLedgerPath}.${Date.now()}.bak`, old);
    await saveLedger(config.paperLedgerPath, { capital: config.paperCapital, cash: config.paperCapital, positions: {}, orders: [], actions: [], opened: todayIST() });
    return console.log(`Paper account reset to ${config.paperCapital}; the old book is kept beside it as a .bak file.`);
  }
  const { ledger, filled, acted } = await updateLedger(config, liveData);
  for (const o of filled) console.log(`filled: ${o.qty > 0 ? "bought" : "sold"} ${Math.abs(o.qty)} ${o.ticker} at ${o.fillPrice.toFixed(2)} on ${o.fillDate} (${o.rating})${o.capped ? `, capped at ${o.capped}` : ""}`);
  for (const a of acted) console.log(a.kind === "split" ? `split: ${a.ticker} ${a.ratio}-for-1 on ${a.date}, ${a.qtyBefore} shares became ${a.qtyAfter}` : `dividend: ${a.ticker} paid ${a.cash.toFixed(2)} on ${a.date}`);
  console.log(await statement(ledger, liveData, { cacheDir: config.cacheDir }));
}

const GUI = fileURLToPath(new URL("../gui/dist", import.meta.url));

function built() {
  if (!existsSync(join(GUI, "index.html"))) fail("the GUI is not built yet; run npm run build");
}

async function serve(args) {
  const { values } = parseArgs({ args, options: { port: { type: "string" } } });
  const port = Number(values.port ?? 4900);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) fail("--port must be a number from 1024 to 65535");
  built();
  const config = loadConfig();
  const server = createApp({ config, data: liveData, guiDir: GUI, notify: (ending) => notify(config, runNotice, ending) });
  server.on("error", (error) => fail(error.code === "EADDRINUSE" ? `port ${port} is in use; pick another with --port` : error.message));
  server.listen(port, "127.0.0.1", () => console.log(`Ephemeris is at http://127.0.0.1:${port}/ on this machine only. Ctrl-C stops it.`));
}

// The built GUI plus a snapshot of the data, marked read-only for the page.
async function exportPage(args) {
  const { values } = parseArgs({ args, options: { out: { type: "string" } } });
  if (!values.out) fail("usage: ephemeris export --out DIR");
  built();
  const html = await writePage(GUI, values.out, () => snapshot(loadConfig(), liveData));
  // claude.ai wraps a published page in its own document, so it takes the
  // head's tags and the body without the document around them.
  const inner = (tag) => html.match(new RegExp(`<${tag}>([\\s\\S]*)</${tag}>`))[1];
  await writeFile(join(values.out, "page.html"), `${inner("head").replace(/\s*<meta (charset|name="viewport")[^>]*>/g, "").trim()}\n${inner("body").trim()}\n`);
  console.log(`Read-only page written to ${values.out} (index.html for any web server, page.html for a claude.ai artifact). It holds ratings: sharing them with others needs SEBI Research Analyst registration.`);
}

// The Kronos sidecar in the foreground, from the Kronos clone's virtualenv.
function kronos() {
  const config = loadConfig();
  const python = join(config.kronosDir, ".venv", "bin", "python");
  if (!existsSync(python)) fail(`no Kronos virtualenv at ${python}; see docs/kronos.md to set it up`);
  // The sidecar runs third-party Python, so it gets no key from .env: only
  // what it needs to find its weights and serve.
  const pass = Object.fromEntries(["PATH", "HOME", "USER", "LANG", "TMPDIR", "HF_HOME", "HF_HUB_OFFLINE"].filter((k) => process.env[k] != null).map((k) => [k, process.env[k]]));
  const child = spawn(python, ["-I", fileURLToPath(new URL("../kronos/server.py", import.meta.url))], {
    stdio: "inherit",
    env: { ...pass, EPHEMERIS_KRONOS_DIR: config.kronosDir, EPHEMERIS_KRONOS_MODEL: config.kronosModel, EPHEMERIS_KRONOS_URL: config.kronosUrl },
  });
  // Whatever stops this process stops the sidecar: left alone it would keep its port.
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => child.kill(signal));
  child.on("exit", (code) => process.exit(code ?? 0));
}

const [first, ...rest] = process.argv.slice(2);
async function evaluateCommand(args) {
  const { values } = parseArgs({ args, options: { "run-id": { type: "string" }, end: { type: "string" } } });
  const id = values["run-id"];
  if (!id || !/^[A-Za-z0-9_-]+$/.test(id)) fail("usage: ephemeris evaluate --run-id ID [--end YYYY-MM-DD]");
  const config = loadConfig();
  const dir = join(config.resultsDir, "backtest", id);
  if (!existsSync(join(dir, "trading_memory.md"))) fail(`no backtest sweep ${id} in ${join(config.resultsDir, "backtest")}`);
  const reports = await evaluateSweep({ dir, to: parseDate(values.end), data: liveData, config });
  if (!reports.length) return console.log("The sweep has no decisions yet.");
  for (const report of reports) console.log(`${formatEvaluation(report)}\n`);
}

const commands = { backtest, evaluate: evaluateCommand, settle, daily, watchlist, paper, serve, export: exportPage, kronos, backup, restore, help: () => console.log(HELP) };
try {
  await (commands[first] ? commands[first](rest) : analyze(process.argv.slice(2)));
} catch (error) {
  fail(error.message, 2);
}
