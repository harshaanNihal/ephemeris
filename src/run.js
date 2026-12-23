// One analysis from a request to a saved report: the path the CLI and the GUI
// share, so a run started from either leaves the same files behind.

import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { commitHome } from "./backup.js";
import { loadConfig } from "./config.js";
import { liveData } from "./data/index.js";
import { NoDataError, StaleDataError, UnavailableError } from "./data/errors.js";
import { ANALYSTS, runAnalysis } from "./graph.js";
import { holidaysKnown, isSME, isTradingDay, lastSession, parseSymbol, resolvesOn, todayIST } from "./india.js";
import { journalPath, newSample, openJournal } from "./journal.js";
import { chatModel, MODEL_PRICES, planLimitOf } from "./llm.js";
import { storeDecision } from "./memory.js";
import { fillPending, loadLedger, locked, options, placeOrder, portfolioContext, untraded, updateLedger } from "./paper.js";
import { canonicalDate, isHistorical } from "./pointintime.js";
import { runCost, runSettings, writeReport } from "./report.js";
import { readCall, runDirs } from "./calls.js";
import { parseWatchlist, watchlistSymbols } from "./watchlist.js";

// The settings that only make sense with the provider they were written for.
// The knowledge date is the old models', so it goes with them.
const OF_PROVIDER = ["QUICK_MODEL", "DEEP_MODEL", "QUICK_PROVIDER", "DEEP_PROVIDER", "LLM_BACKEND_URL", "QUICK_BACKEND_URL", "DEEP_BACKEND_URL", "MODEL_KNOWLEDGE_DATE"];

// Whether the options name a provider other than the environment's.
export const changesProvider = (options, env = process.env) => Boolean(options.provider) && options.provider.toLowerCase() !== (env.EPHEMERIS_LLM_PROVIDER || "openrouter").toLowerCase();

// Request options as the CLI flags name them, over the environment's settings.
export function configFor(options = {}, env = process.env) {
  const merged = { ...env };
  if (changesProvider(options, env)) for (const name of OF_PROVIDER) delete merged[`EPHEMERIS_${name}`];
  if (options.depth) merged.EPHEMERIS_MAX_DEBATE_ROUNDS = merged.EPHEMERIS_MAX_RISK_ROUNDS = String(options.depth);
  if (options.provider) merged.EPHEMERIS_LLM_PROVIDER = options.provider;
  if (options["quick-model"]) merged.EPHEMERIS_QUICK_MODEL = options["quick-model"];
  if (options["deep-model"]) merged.EPHEMERIS_DEEP_MODEL = options["deep-model"];
  if (options.lang) merged.EPHEMERIS_OUTPUT_LANGUAGE = options.lang;
  if (options.nse) merged.EPHEMERIS_NSE = "on";
  if (options.tiers) merged.EPHEMERIS_MODEL_TIERS = options.tiers;
  return loadConfig(merged);
}

// The analysts a run may use: Kronos only when EPHEMERIS_KRONOS is on.
export const analystKeys = (config) => Object.keys(ANALYSTS).filter((k) => k !== "kronos" || config.kronos);

export function parseAnalysts(text, config) {
  const allowed = analystKeys(config);
  const keys = (text || allowed.join(",")).split(",").map((s) => s.trim().toLowerCase()).filter(Boolean)
    .map((k) => (k === "social" ? "sentiment" : k));
  if (keys.includes("kronos") && !config.kronos) throw new Error("the Kronos analyst is off; set EPHEMERIS_KRONOS=on in .env and start it with ephemeris kronos");
  const unknown = keys.filter((k) => !ANALYSTS[k]);
  if (unknown.length || !keys.length) throw new Error(`unknown analyst ${unknown.join(", ")}; choose from ${allowed.join(", ")}`);
  return allowed.filter((k) => keys.includes(k));
}

// A journal sample: what a stopped run printed, or none for a fresh run.
export function parseSample(text) {
  if (text == null || text === "") return undefined;
  if (!/^[A-Za-z0-9_-]{1,48}$/.test(text)) throw new Error(`not a sample: ${text}; use the one a stopped run printed`);
  return text;
}

export function parseDate(text) {
  const date = canonicalDate(text || todayIST());
  if (!date) throw new Error(`not a date: ${text}; use YYYY-MM-DD`);
  if (date > todayIST()) throw new Error(`${date} is in the future (IST)`);
  return date;
}

// Resolves and checks the symbol: it must be an NSE or BSE equity. A bare
// symbol is looked up on NSE, then on BSE when NSE does not list it. A symbol
// that names NSE stays on NSE, and the error says when BSE has it instead.
// A symbol that cannot be found names what Yahoo lists under that text, so a
// company name or an old symbol (ZOMATO for ETERNAL) leads to the right one. It
// suggests rather than picks: one company can list several share classes.
async function suggesting(error, text, data) {
  const found = await (data.search?.(String(text).trim()) ?? Promise.resolve([])).catch(() => []);
  if (found.length) error.message += `. Yahoo lists ${found.map((f) => `${f.name} as ${f.symbol}`).join(", ")}`;
  return error;
}

export async function resolve(input, date, data = liveData) {
  let parsed;
  try {
    parsed = parseSymbol(input);
  } catch (error) {
    throw await suggesting(error, input, data);
  }
  let { symbol, base, exchange } = parsed;
  const bare = !/[.:]/.test(String(input).trim());
  let listed;
  try {
    listed = await data.listing(symbol);
  } catch (error) {
    if (!(error instanceof NoDataError) || exchange !== "NSE") throw error;
    const onBse = await data.listing(`${base}.BO`).catch((e) => {
      if (e instanceof NoDataError) return null;
      throw e;
    });
    if (!onBse) throw await suggesting(new NoDataError(bare ? `${base} is not listed on NSE or BSE` : `${symbol} is not listed on NSE`), base, data);
    if (!bare) throw new NoDataError(`${symbol} is not listed on NSE; it trades on BSE as ${onBse.symbol}`);
    [symbol, listed] = [onBse.symbol, onBse];
  }
  let sector;
  let industry;
  if (!isHistorical(date)) {
    const profile = await data.profile(symbol).catch(() => null);
    ({ sector, industry } = profile?.summaryProfile ?? {});
  }
  return { symbol, base, exchange: listed.exchange, name: listed.name, sector, industry };
}

// A watchlist as someone sent it, checked: a symbol already on the list is
// kept as it is, and a new one is looked up the way a run looks it up, so
// RELIANCE becomes RELIANCE.NS, EXAMPLE becomes EXAMPLE.BO when only BSE lists it, and ZOMATO fails
// with the symbol to use instead.
export async function checkedWatchlist(input, current, data = liveData) {
  if (!Array.isArray(input?.sections)) throw new Error("a watchlist is { sections: [{ name, symbols }] }");
  const known = new Set(watchlistSymbols(current));
  const sections = [];
  for (const s of input.sections) {
    const symbols = [];
    for (const raw of Array.isArray(s?.symbols) ? s.symbols : []) {
      let symbol = null;
      try {
        symbol = parseSymbol(raw).symbol;
      } catch { /* a name, not a symbol: resolve says what to use */ }
      symbols.push(symbol && known.has(symbol) ? symbol : (await resolve(raw, todayIST(), data)).symbol);
    }
    sections.push({ name: s?.name, symbols, models: s?.models });
  }
  return parseWatchlist({ sections });
}

export const MIN_HISTORY = 20;

// Why a stock's prices cannot test a call, or null when they can; refused
// before any model is asked, so it costs nothing. Too short a history leaves
// the market analyst and Kronos nothing to read; Yahoo has no daily history at
// all for some NSE SME stocks. A stock that did not trade freely in more
// than a third of its last 60 sessions (no volume, or locked at its band)
// has a close that stands still while the index moves, so a call on it scores
// the index, and a paper order could not fill. On 12 November 2026
// that was four watchlist stocks, stuck in 60, 36, 29 and 24 of 60 sessions.
function untestable(rows, symbol, date) {
  if (rows.length < MIN_HISTORY) {
    return `Yahoo has ${rows.length} daily candle${rows.length === 1 ? "" : "s"} for ${symbol} up to ${date}; a run needs at least ${MIN_HISTORY} to read its price action${!rows.length && isSME(symbol) ? " (Yahoo has no daily history for this NSE SME stock)" : ""}`;
  }
  const recent = rows.slice(-60);
  const stuck = recent.filter((b) => untraded(b) || locked(b)).length;
  return stuck > recent.length / 3 ? `${symbol} did not trade freely in ${stuck} of its last ${recent.length} sessions (no volume, or one price all day at its band), so its prices cannot test a call` : null;
}

export async function models(config) {
  return { quick: await chatModel(config, "quick"), deep: await chatModel(config, "deep") };
}

// A run that stopped part way, with the sample that continues it.
export class RunStopped extends Error {
  // `usd` is what its finished calls cost, null when that is not known.
  constructor(cause, sample, symbol, usd = null) {
    super(`${cause.message}; continue this run with --sample ${sample}, and the calls it finished cost nothing`, { cause });
    this.sample = sample;
    this.symbol = symbol;
    this.usd = usd;
  }
}

// Runs one analysis and saves it. `onEvent` hears the run's progress, `say`
// the lines a person should read (the note about a closed day, the order).
// `sample` continues an earlier run from its journal (src/journal.js).
// `llms` stands in for the configured models, for tests.
export async function analyzeOne({ config, ticker, date, analysts, sample = newSample(), paper = false, portfolioFile, onEvent = () => {}, say = () => {}, data = liveData, llms = null }) {
  const instrument = await resolve(ticker, date, data);
  if (!holidaysKnown(date)) say(`note: src/india.js has no NSE holidays for ${date.slice(0, 4)}, so a holiday reads as a session; add NSE's list`);
  else if (!isTradingDay(date)) say(`note: ${date} is not an NSE trading day; data is as of the previous session`);
  // A session the price source has not closed yet would leave every analyst a day behind.
  // No rows at all is the shortest history of all; any other failure stops the
  // run here too, with its own reason (prices that stopped weeks ago say so),
  // since a run that cannot read prices is not worth a model call.
  const rows = await data.bars?.({ symbol: instrument.symbol, cacheDir: config.cacheDir }, date).catch((error) => {
    if (error instanceof NoDataError && !(error instanceof StaleDataError)) return [];
    throw error;
  });
  const refused = rows && untestable(rows, instrument.symbol, date);
  if (refused) throw new NoDataError(refused);
  const expected = lastSession(date);
  if (rows?.length && rows.at(-1).date < expected) {
    const text = `the latest price row for ${instrument.symbol} is ${rows.at(-1).date}, but NSE traded on ${expected}; the analysts see prices from before that session`;
    say(`note: ${text}`);
    onEvent({ type: "warn", text });
  }

  // The book as it stands now, for the agents to size against; the order is
  // placed against the book as it stands when the run ends.
  const ledger = paper ? await loadLedger(config.paperLedgerPath, config.paperCapital) : null;
  if (ledger) await fillPending(ledger, data, options(config));
  const book = portfolioFile ? JSON.parse(await readFile(portfolioFile, "utf8")) : ledger;
  const portfolio = book ? portfolioContext({ cash: book.cash ?? 0, positions: book.positions ?? {} }, instrument.symbol) : "";

  const toolLog = [];
  const stamp = () => new Date().toISOString().slice(11, 19);
  const listen = (event) => {
    if (event.type === "tool") toolLog.push(`${stamp()} [${event.agent}] ${event.name}(${JSON.stringify(event.args)})`);
    onEvent(event);
  };
  onEvent({ type: "start", instrument, date, sample, provider: config.llmProvider, quickModel: config.quickModel, deepModel: config.deepModel, tiers: config.modelTiers });
  // Set up before the try: a missing key blocks a run, it does not stop one.
  const deps = llms ?? (await models(config));
  const journal = await openJournal(journalPath(config.cacheDir, instrument.symbol, date, sample));
  let state;
  try {
    state = await runAnalysis({ instrument, tradeDate: date, analysts, portfolioContext: portfolio, deps: { ...deps, data, config, journal, onEvent: listen } });
  } catch (error) {
    throw new RunStopped(error, sample, instrument.symbol, runCost({ stages: journal.stages() }));
  } finally {
    const lost = await journal.flush();
    if (lost) say(`warning: this run's journal could not be saved (${lost.message}); if it stops, it cannot be continued`);
  }

  const time = new Date().toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata", hourCycle: "h23" }).replace(/:/g, "");
  const dir = join(config.resultsDir, instrument.symbol, `${date}_${time}`);
  // The journal is on disk by now, so a report that cannot be written stops
  // the run and its sample continues it.
  const reportPath = await writeReport(dir, state, runSettings(config, analysts), toolLog, { sample, stages: journal.stages() }).catch((error) => {
    throw new RunStopped(error, sample, instrument.symbol, runCost({ stages: journal.stages() }));
  });
  // The run is saved. What follows records it elsewhere, and a failure there
  // is reported beside the run instead of costing it.
  const warnings = [];
  const recorded = async (what, fn) => {
    try {
      return { value: await fn() };
    } catch (error) {
      const text = `the run is saved, but ${what} failed: ${error.message}`;
      warnings.push(text);
      say(`warning: ${text}`);
      onEvent({ type: "warn", text });
      return null;
    }
  };
  await recorded("adding it to the memory log", () => storeDecision(config.memoryLogPath, { ticker: instrument.symbol, tradeDate: date, decision: state.final_trade_decision, rating: state.final_rating }));
  const placed = paper ? await recorded("placing its paper order", async () => (await updateLedger(config, data, (b) => placeOrder(b, { ticker: instrument.symbol, decidedOn: date, rating: state.final_rating }))).result) : null;
  const order = placed?.value ?? null;
  const why = ["Buy", "Overweight", "Underweight", "Sell"].includes(state.final_rating) ? `the first ${date} call on ${instrument.symbol} already placed it` : "none for this rating";
  if (placed) say(order ? `Paper order: ${order.rating} ${instrument.symbol}, fills at the next session's open` : `Paper order: ${why}`);
  await commitHome(config.home, `run: ${instrument.symbol} ${date}`);
  return { state, instrument, reportPath, runId: `${instrument.symbol}/${date}_${time}`, order, sample, usd: runCost({ stages: journal.stages() }), warnings };
}

// The newest journal of a live run on `date` that stopped before it was
// saved: one with no saved run of the same sample. A sweep's cells journal
// under the sweep's id, never a six-letter sample, so they are left alone.
async function stoppedSample(config, listings, date, saved) {
  let newest = null;
  for (const symbol of listings) {
    const dir = join(config.cacheDir, "journal", symbol, date);
    for (const name of await readdir(dir).catch(() => [])) {
      const sample = name.match(/^([0-9a-f]{6})\.jsonl$/)?.[1];
      if (!sample || saved.get(symbol)?.has(sample)) continue;
      const at = await stat(join(dir, name)).then((s) => s.mtimeMs, () => 0);
      if (!newest || at > newest.at) newest = { sample, at };
    }
  }
  return newest?.sample ?? null;
}

// A bare symbol is looked up on NSE, then BSE (resolve), so it may have run under either.
function listingOf(ticker) {
  const { symbol, base } = parseSymbol(ticker);
  return { ticker, symbol, listings: /[.:]/.test(String(ticker).trim()) ? [symbol] : [`${base}.NS`, `${base}.BO`] };
}

// The order one batch runs in on `date`, how many of it may run, and when a
// stock's last window closes, on a cycle of `cycle` sessions (runWatchlist).
// `latest` maps each listing to the date it last ran, on or before `date`.
function rotation(symbols, latest, date, cycle) {
  const entries = symbols.map((ticker) => {
    try {
      return listingOf(ticker);
    } catch (error) {
      return { ticker, listings: [], error };
    }
  });
  if (cycle === 1) return { order: entries, share: Infinity, closes: () => null };
  const last = (e) => e.listings.map((s) => latest.get(s) ?? "").sort().at(-1) ?? "";
  const share = Math.ceil(entries.length / cycle);
  return {
    order: entries.toSorted((a, b) => last(a).localeCompare(last(b))),
    share: share - entries.filter((e) => last(e) === date).length,
    capped: `at most ${share} of ${entries.length} run each session, the longest unrun first`,
    closes: (e) => {
      const closes = last(e) && last(e) !== date ? resolvesOn(last(e), cycle) : null;
      return closes && closes > date ? closes : null;
    },
  };
}

const NOT_STARTED = "not started: the plan's usage limit is reached";

// The models whose calls would come back with no cost: claude-code reports its
// own, and MODEL_PRICES has the rest that are known.
const unpriced = (config) => ["quick", "deep"]
  .filter((tier) => (config[`${tier}Provider`] || config.llmProvider) !== "claude-code" && !MODEL_PRICES[config[`${tier}Model`]])
  .map((tier) => config[`${tier}Model`] ?? `the unnamed ${tier} model`);

// Every stock on a watchlist as of one date, one after another: the daily run.
// `batches` are its sections, each `{ section, config, symbols }`; a batch
// with no config of its own runs on `config`, which also says where results
// live. Each run is saved the moment it finishes, whatever happens to the
// rest. A stock already run for that date is skipped, and one whose run
// stopped part way continues it, so what it finished is not asked or paid for
// again: the command can be started again after a failure and finishes the
// rest. It stops starting runs once `maxRuns` have run or their cost reaches
// `maxUsd`, and at the plan's usage limit. A limit of `maxUsd` needs every
// cost: it is refused while a model has no known price, and no more runs start
// once one comes back without a cost. With `again`, a stock already run
// that date runs once more beside its first call, outside the day's share; the
// first keeps its place in the memory log and the paper book.
// With a `cycle` of N, each stock runs once every N sessions instead of
// every day: a stock is due once the N-session window of its latest call has
// closed, so its calls never share an outcome, and a stock refused before any
// model call (an SME stock, an illiquid one) does not make the others run
// sooner. The longest unrun go first, never-run ones before them, and at most
// ceil(length / N) of a batch run that date, counting runs already saved for
// it, which spreads a list that all falls due at once over the following
// sessions. A stock held back by the cycle is listed in `notDue`.
// `online` waits for the network before each stock (networkWait). A stock
// blocked because a source was unreachable is tried once more after that wait:
// no model was asked, so it costs nothing, and the Mac may have slept again.
export async function runWatchlist({ config, batches, date, paper = false, again = false, maxRuns = Infinity, maxUsd = Infinity, cycle = 1, analyze = analyzeOne, online = async () => {}, say = () => {}, onEvent }) {
  if (maxUsd < Infinity) {
    const unknown = [...new Set(batches.flatMap((b) => unpriced(b.config ?? config)))];
    if (unknown.length) throw new Error(`--max-usd cannot be kept: no price is known for ${unknown.join(", ")}; use --max-runs to limit the batch instead`);
  }
  const saved = new Map();
  const latest = new Map();
  for await (const { symbol, stamp, dir } of runDirs(config.resultsDir)) {
    const day = stamp.slice(0, 10);
    if (day <= date && !(latest.get(symbol) >= day)) latest.set(symbol, day);
    if (day !== date) continue;
    const call = await readCall(dir).catch(() => null);
    saved.set(symbol, (saved.get(symbol) ?? new Set()).add(call?.sample ?? null));
  }
  // `ends` sorts the failures into runs that stopped and runs that were
  // blocked, for the daily run's notification; `stopped` is the plan limit.
  const result = { ran: [], skipped: [], notDue: [], failed: [], ends: { stopped: [], blocked: [] }, warnings: [], usd: 0, unpriced: false, stopped: null };
  const spent = (symbol, usd) => {
    if (usd != null) result.usd += usd;
    else {
      result.unpriced = true;
      if (maxUsd < Infinity) say(`${symbol}: its cost is unknown, so the $${maxUsd} limit cannot be kept; no further runs start`);
    }
  };
  for (const batch of batches) {
    const used = batch.config ?? config;
    say(`Daily run${batch.section ? ` of ${batch.section}` : ""} as of ${date} with ${used.llmProvider}, quick ${used.quickModel}, deep ${used.deepModel}: ${batch.symbols.join(", ")}`);
    const { order, share, capped, closes } = rotation(batch.symbols, latest, date, cycle);
    let ranHere = 0;
    for (const entry of order) {
      const { ticker, listings, error } = entry;
      if (result.stopped) {
        result.skipped.push([ticker, NOT_STARTED]);
        continue;
      }
      if (error) {
        result.failed.push([ticker, error.message]);
        continue;
      }
      const symbol = listings.find((s) => saved.has(s)) ?? entry.symbol;
      if (saved.has(symbol) && !again) {
        result.skipped.push([ticker, "already run for this date"]);
        continue;
      }
      const waits = closes(entry);
      if (waits) {
        result.notDue.push([ticker, `its last call's ${cycle}-session window closes after the close on ${waits}`]);
        continue;
      }
      const blind = result.unpriced && maxUsd < Infinity;
      if (blind || result.usd >= maxUsd || result.ran.length >= maxRuns) {
        result.skipped.push([ticker, blind ? `a run's cost is unknown, so the $${maxUsd} limit cannot be kept` : result.usd >= maxUsd ? `the $${maxUsd} limit is reached` : `the ${maxRuns}-run limit is reached`]);
        continue;
      }
      // Run again today: its place in the day's share is already counted.
      const rerun = saved.has(symbol);
      if (!rerun && ranHere >= share) {
        result.notDue.push([ticker, capped]);
        continue;
      }
      const sample = await stoppedSample(config, listings, date, saved);
      say(sample ? `${symbol}: continuing the run that stopped (sample ${sample}); what it finished replays at no cost` : `${symbol}: starting`);
      try {
        const start = async () => {
          await online();
          return analyze({ config: used, ticker, date, analysts: analystKeys(used), paper, onEvent, say, ...(sample && { sample }) });
        };
        const run = await start().catch((error) => {
          if (error instanceof UnavailableError) return start();
          throw error;
        });
        if (!rerun) ranHere++;
        result.ran.push([run.runId, run.state.final_rating]);
        for (const w of run.warnings ?? []) result.warnings.push([run.runId, w]);
        say(`${symbol}: ${run.state.final_rating}${run.usd == null ? "" : `, about $${run.usd.toFixed(2)} at API prices`}`);
        spent(symbol, run.usd);
      } catch (error) {
        // Refused before any model was asked (too little history, stale
        // prices): nothing failed, and nothing was spent.
        if (error instanceof NoDataError) {
          result.skipped.push([ticker, error.message]);
          say(`${symbol}: skipped: ${error.message}`);
          continue;
        }
        result.failed.push([ticker, error.message]);
        if (error instanceof RunStopped) result.ends.stopped.push([ticker, error.cause.message]);
        else result.ends.blocked.push([ticker, error.message]);
        say(`${symbol}: failed: ${error.message}`);
        // A blocked run asked no model; a stopped one spent what it recorded.
        if (error instanceof RunStopped) spent(symbol, error.usd);
        result.stopped = planLimitOf(error)?.message ?? null;
      }
    }
  }
  return result;
}
