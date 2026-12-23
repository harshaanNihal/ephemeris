// The GUI's local server (Phase 2): the built React app and a JSON API over the
// same results, memory log and paper book the CLI writes. It listens on this
// machine only; keys stay in .env and never reach the browser.

import { createReadStream } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize, sep } from "node:path";
import { DEFAULT_MODELS, MODEL_TIERS, PROVIDERS } from "./llm.js";
import { kronosHealth } from "./agents/kronos.js";
import { loadKronosLog } from "./kronosRecord.js";
import { ANALYSTS } from "./graph.js";
import { benchmarkFor, sessionState, todayIST } from "./india.js";
import { loadEntries } from "./memory.js";
import { settle } from "./settle.js";
import { equityCurve, lastClose, loadLedger, taxSummary, updateLedger } from "./paper.js";
import { dirs, loadCalls, loadOutcomes, readCall, readState, runDirs, trackOf } from "./calls.js";
import { sweepConfig } from "./config.js";
import { scorecard } from "./scorecard.js";
import { usageLine } from "./report.js";
import { analystKeys, analyzeOne, checkedWatchlist, configFor, models, parseAnalysts, parseDate, parseSample } from "./run.js";
import { loadWatchlist, saveWatchlist, watchlistSymbols } from "./watchlist.js";
import { commitHome } from "./backup.js";

// A symbol as india.js parses it, so `.` and `..` can never name a folder.
const RUN_ID = /^[A-Z0-9][A-Z0-9&-]{0,19}\.(NS|BO)\/\d{4}-\d{2}-\d{2}_\d{6}$/;

// No other page may frame the desk (a framed page can be clicked into
// starting a run), and the page loads only its own scripts and Google Fonts.
const SECURITY = {
  "x-frame-options": "DENY",
  "content-security-policy": "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
};
const readJSON = (path) => readFile(path, "utf8").then(JSON.parse, () => null);

// What the GUI may know about the settings: no keys, no paths.
export function publicConfig(config) {
  return {
    provider: config.llmProvider, quickModel: config.quickModel, deepModel: config.deepModel,
    depth: config.maxDebateRounds, language: config.outputLanguage, nse: config.nse, tiers: config.modelTiers,
    providers: PROVIDERS, defaultModels: DEFAULT_MODELS,
    analysts: analystKeys(config).map((key) => ({ key, name: ANALYSTS[key][0] })),
    kronos: config.kronos ? { model: config.kronosModel, horizon: config.kronosHorizon, samples: config.kronosSamples } : null,
    today: todayIST(),
    holdingDays: config.holdingPeriodDays, capital: config.paperCapital,
  };
}

export async function listRuns(config) {
  const scored = new Map((await loadOutcomes(config.outcomesPath)).filter((o) => o.days === config.holdingPeriodDays).map((o) => [o.runId, o]));
  const runs = (await loadCalls(config.resultsDir)).filter((c) => RUN_ID.test(c.runId)).map((c) => {
    const outcome = scored.get(c.runId);
    return {
      id: c.runId, symbol: c.symbol, date: c.asOf, time: c.runId.slice(-6), rating: c.rating, view: c.view ?? null, savedAt: c.savedAt,
      beatProbability: c.beatProbability, horizonDays: c.horizonDays,
      provider: c.models.provider, quickModel: c.models.quick, deepModel: c.models.deep, analysts: c.analysts,
      ...c.plan, score: outcome ? { raw: outcome.raw, alpha: outcome.alpha, days: outcome.days, resolved: outcome.resolved } : null,
    };
  });
  // Every run is numbered in the order it was saved, like a label's catalog,
  // so a run for an older date never renumbers the ones after it.
  [...runs].sort((a, b) => (a.savedAt < b.savedAt ? -1 : a.savedAt > b.savedAt ? 1 : 0)).forEach((r, i) => { r.number = `DD ${String(i + 1).padStart(3, "0")}`; });
  return runs.map(({ savedAt: _, ...r }) => r).sort((a, b) => (a.date === b.date ? b.time.localeCompare(a.time) : b.date.localeCompare(a.date)));
}

export async function readRun(config, id) {
  if (!RUN_ID.test(id)) return null;
  const dir = join(config.resultsDir, ...id.split("/"));
  const [state, call] = await Promise.all([readState(dir), readCall(dir)]);
  if (!state || !call) return null;
  const tools = await readFile(join(dir, "tool_calls.log"), "utf8").then((t) => t.trim().split("\n"), () => []);
  const usage = await readJSON(join(dir, "usage.json"));
  return { id, state, plan: call.plan, call, tools, cost: usage && usageLine(usage), stages: usage?.stages ?? null };
}

// Fills whatever pending orders have traded since, then values the book: the
// same convergent step as `ephemeris paper`, so reading it twice is harmless.
export async function paperView(config, data) {
  const { ledger } = await updateLedger(config, data);
  const curve = await equityCurve(ledger, data, { cacheDir: config.cacheDir });
  const last = curve.at(-1);
  const positions = [];
  for (const [ticker, p] of Object.entries(ledger.positions)) {
    const close = (await lastClose(data, ticker, todayIST(), config.cacheDir)) ?? p.avgPrice;
    positions.push({ ticker, qty: p.qty, avgPrice: p.avgPrice, close, value: p.qty * close, pnl: (close - p.avgPrice) / p.avgPrice });
  }
  const equity = ledger.cash + positions.reduce((s, p) => s + p.value, 0);
  return { capital: ledger.capital, cash: ledger.cash, opened: ledger.opened, equity, benchmark: last?.benchmark ?? null, positions, orders: ledger.orders, actions: ledger.actions ?? [], tax: taxSummary(ledger), curve };
}

const readTree = (config) => Promise.all([loadCalls(config.resultsDir), loadOutcomes(config.outcomesPath)]);
const recordOf = (config, [calls, outcomes]) => config.outcomeHorizons.map((days) => scorecard(calls, outcomes, days, { costBps: config.paperCostBps }));

// Every call, newest first, with its outcome over each horizon once traded,
// how it has gone so far, and the memory log's reflection on it; and the
// record they add up to. Prices that cannot be read leave a call's track null.
export async function callsView(config, data) {
  const [tree, entries, levels] = await Promise.all([readTree(config), loadEntries(config.memoryLogPath), loadOutcomes(config.levelsPath)]);
  const [calls, outcomes] = tree;
  const levelsOf = new Map(levels.map((l) => [l.runId, l]));
  const outcome = new Map(outcomes.map((o) => [`${o.runId}|${o.days}`, { raw: o.raw, alpha: o.alpha, resolved: o.resolved, ...(o.untraded && { untraded: true }) }]));
  const reflection = new Map(entries.map((e) => [`${e.ticker}|${e.date}`, e.reflection || null]));
  const rows = calls.map((c) => ({
    runId: c.runId, symbol: c.symbol, asOf: c.asOf, savedAt: c.savedAt, rating: c.rating, view: c.view ?? null, blind: c.blind ?? [],
    beatProbability: c.beatProbability ?? null, horizonDays: c.horizonDays ?? null, outOfSample: c.outOfSample ?? null,
    outcomes: Object.fromEntries(config.outcomeHorizons.map((d) => [d, outcome.get(`${c.runId}|${d}`) ?? null])),
    reflection: reflection.get(`${c.symbol}|${c.asOf}`) ?? null,
    levels: levelsOf.get(c.runId) ?? null,
    track: null,
  })).sort((a, b) => (a.asOf === b.asOf ? (a.savedAt < b.savedAt ? 1 : -1) : a.asOf < b.asOf ? 1 : -1));
  const most = Math.max(...config.outcomeHorizons);
  await Promise.all(rows.map(async (row) => {
    const benchmark = config.benchmark || benchmarkFor(row.symbol);
    row.track = await trackOf(data, { symbol: row.symbol, asOf: row.asOf, benchmark }, most, config.cacheDir).catch(() => null);
  }));
  return {
    calls: rows, record: recordOf(config, tree), horizons: config.outcomeHorizons, holdingDays: config.holdingPeriodDays,
    kronos: (await loadKronosLog(config.kronosLogPath)).reverse(),
  };
}

export async function backtestsView(config) {
  const sweeps = [];
  for (const id of await dirs(join(config.resultsDir, "backtest"))) {
    const sweep = sweepConfig(config, id);
    sweeps.push({ id, record: recordOf(sweep, await readTree(sweep)), evaluation: await readJSON(join(sweep.resultsDir, "evaluation.json")) ?? [] });
  }
  return sweeps.sort((a, b) => b.id.localeCompare(a.id));
}

// One run at a time: idle, running, then done or failed until the next start.
function jobRunner(start, ended) {
  let job = null;
  const listeners = new Set();
  const emit = (event) => {
    job.events.push(event);
    for (const send of listeners) send(event);
  };
  return {
    get current() {
      return job && { id: job.id, status: job.status, request: job.request, events: job.events, runId: job.runId, error: job.error, sample: job.sample ?? null, startedAt: job.startedAt };
    },
    start(request) {
      if (job?.status === "running") return null;
      job = { id: Date.now().toString(36), status: "running", request, events: [], startedAt: Date.now() };
      const { startedAt } = job;
      const at = () => Date.now() - startedAt;
      start(request, (event) => emit({ ...event, at: at() })).then(
        (result) => {
          const { runId, order } = result;
          Object.assign(job, { status: "done", runId });
          emit({ type: "done", runId, order, at: at() });
          ended({ result, request, startedAt });
        },
        (error) => {
          Object.assign(job, { status: "failed", error: error.message, sample: error.sample ?? null });
          emit({ type: "failed", error: error.message, sample: error.sample ?? null, at: at() });
          ended({ error, request, startedAt });
        },
      );
      return this.current;
    },
    // A run that stopped starts again on its own sample, so what it finished replays.
    resume() {
      return job?.status === "failed" && job.sample ? this.start({ ...job.request, sample: job.sample }) : null;
    },
    subscribe(send) {
      listeners.add(send);
      return () => listeners.delete(send);
    },
  };
}

// A request from a run form: the same checks the CLI applies to its flags.
export function parseRunRequest(body, config) {
  const ticker = String(body?.ticker ?? "").trim();
  if (!ticker) throw new Error("a ticker is required, e.g. RELIANCE.NS");
  const depth = body.depth == null ? undefined : Number(body.depth);
  if (depth != null && !(Number.isInteger(depth) && depth >= 1 && depth <= 5)) throw new Error("depth must be 1 to 5 debate rounds");
  if (body.provider && !PROVIDERS.includes(body.provider)) throw new Error(`unknown provider ${body.provider}`);
  if (body.tiers && !Object.keys(MODEL_TIERS).includes(body.tiers)) throw new Error(`unknown model split ${body.tiers}`);
  return {
    ticker, date: parseDate(body.date), analysts: parseAnalysts(Array.isArray(body.analysts) ? body.analysts.join(",") : body.analysts, config),
    paper: body.paper === true, sample: parseSample(body.sample),
    options: { depth, provider: body.provider || undefined, "quick-model": body.quickModel || undefined, "deep-model": body.deepModel || undefined, lang: body.language || undefined, tiers: body.tiers || undefined },
  };
}

// The stocks worth a live price: each with a saved run, each open paper
// position, and the two indices.
export async function quoteSymbols(config) {
  const ledger = await loadLedger(config.paperLedgerPath, config.paperCapital);
  const symbols = [];
  for await (const { id, symbol } of runDirs(config.resultsDir)) if (RUN_ID.test(id)) symbols.push(symbol);
  const listed = watchlistSymbols(await loadWatchlist(config.watchlistPath));
  return [...new Set(["^NSEI", "^BSESN", ...listed, ...symbols, ...Object.keys(ledger.positions)])];
}

// Whether NSE is open comes from the server's own session clock and holiday
// list, so it holds even when Yahoo does not answer.
export async function quotesView(config, data) {
  const view = { fetchedAt: new Date().toISOString(), open: sessionState() === "open" };
  try {
    return { ...view, quotes: await data.quotes(await quoteSymbols(config)) };
  } catch (error) {
    return { ...view, quotes: [], error: error.message };
  }
}

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".png": "image/png", ".ico": "image/x-icon" };

export function createApp({ config, data, guiDir, analyze = analyzeOne, quoteTtlMs = 15_000, notify = () => {} }) {
  // `notify` hears how each run ended, after the job says so; whatever it does, the job stands.
  const ended = (ending) => Promise.resolve().then(() => notify({ ...ending, port: server.address()?.port })).catch(() => {});
  const jobs = jobRunner((request, onEvent) => analyze({ config: configFor(request.options), ...request, onEvent, data }), ended);
  // Every open tab polls; one Yahoo request per 15 seconds serves them all.
  let quotes = null;
  const cachedQuotes = () => {
    if (!quotes || Date.now() - quotes.at >= quoteTtlMs) {
      const value = quotesView(config, data);
      quotes = { at: Date.now(), value };
      value.catch(() => { if (quotes?.value === value) quotes = null; });
    }
    return quotes.value;
  };

  const send = (res, status, body) => {
    // Spelled out before the head goes, so a body that cannot be still gets an error status.
    const text = JSON.stringify(body);
    res.writeHead(status, { ...SECURITY, "content-type": "application/json", "cache-control": "no-store" });
    res.end(text);
  };
  const body = async (req) => {
    let text = "";
    req.setEncoding("utf8"); // a character split between chunks arrives whole
    for await (const chunk of req) if ((text += chunk).length > 64_000) throw new Error("request too large");
    return JSON.parse(text || "{}");
  };

  const routes = {
    "GET /api/config": async () => ({ ...publicConfig(config), kronosUp: config.kronos && Boolean(await kronosHealth(config)) }),
    "GET /api/runs": () => listRuns(config),
    "GET /api/paper": () => paperView(config, data),
    "GET /api/calls": () => callsView(config, data),
    "GET /api/backtests": () => backtestsView(config),
    "GET /api/job": () => jobs.current,
    "GET /api/quotes": () => cachedQuotes(),
    "GET /api/watchlist": () => loadWatchlist(config.watchlistPath),
    // NSE and BSE equities matching what is typed in an add box, by symbol or name.
    "GET /api/search": async (req) => {
      const q = (new URL(req.url, "http://local").searchParams.get("q") ?? "").trim();
      if (!q || q.length > 60) throw new Error("search for 1 to 60 characters");
      return (await data.search(q)).slice(0, 8);
    },
    // The whole watchlist, replaced; its new symbols are looked up first.
    "POST /api/watchlist": async (req) => {
      const list = await checkedWatchlist(await body(req), await loadWatchlist(config.watchlistPath), data);
      const saved = await saveWatchlist(config.watchlistPath, list);
      quotes = null;
      await commitHome(config.home, "watchlist: update sections");
      return saved;
    },
    "POST /api/runs": async (req, res) => {
      const job = jobs.start(parseRunRequest(await body(req), config));
      return job ?? send(res, 409, { error: "a run is already in progress; wait for it to finish" });
    },
    "POST /api/runs/continue": (req, res) => jobs.resume() ?? send(res, 409, { error: "there is no stopped run to continue" }),
    "POST /api/calls/settle": async () => {
      const done = await settle({ config, data, quick: (await models(config)).quick });
      return { skipped: !!done.skipped, settled: done.settled?.length ?? 0, scored: done.scored?.length ?? 0, kronos: done.kronos?.length ?? 0, failed: done.failed ?? [] };
    },
  };

  async function serveFile(res, path) {
    const file = normalize(join(guiDir, path));
    if (!file.startsWith(guiDir + sep)) return false;
    const info = await stat(file).catch(() => null);
    if (!info?.isFile()) return false;
    res.writeHead(200, { ...SECURITY, "content-type": TYPES[extname(file)] ?? "application/octet-stream", "cache-control": path.startsWith("/assets/") ? "max-age=31536000, immutable" : "no-cache" });
    // A rebuild can take the file away after the stat.
    createReadStream(file).on("error", () => res.destroy()).pipe(res);
    return true;
  }

  const server = createServer(async (req, res) => {
    // Nothing may throw out of here: a rejection no one handles ends the
    // process, and any run in it.
    try {
      const { port } = server.address();
      const hosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
      // Another site in the browser cannot reach this server: a rebound DNS name
      // fails the Host check, and a cross-site POST fails the Origin check.
      if (!hosts.has(req.headers.host)) return send(res, 421, { error: "unknown host" });
      if (req.method !== "GET" && req.headers.origin && !hosts.has(req.headers.origin.replace(/^https?:\/\//, ""))) return send(res, 403, { error: "cross-site request" });
      if (req.method !== "GET" && !req.headers["content-type"]?.startsWith("application/json")) return send(res, 415, { error: "send JSON" });
      const url = new URL(req.url, "http://local");
      if (url.pathname === "/api/job/events") {
        res.writeHead(200, { ...SECURITY, "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" });
        const write = (event) => res.write(`data: ${JSON.stringify(event)}\n\n`);
        for (const event of jobs.current?.events ?? []) write(event);
        req.on("close", jobs.subscribe(write));
        return;
      }
      const run = url.pathname.match(/^\/api\/runs\/(.+)$/);
      if (run && req.method === "GET") {
        const found = await readRun(config, decodeURIComponent(run[1]));
        return found ? send(res, 200, found) : send(res, 404, { error: "no such run" });
      }
      const route = routes[`${req.method} ${url.pathname}`];
      if (route) {
        const result = await route(req, res);
        if (!res.headersSent) send(res, 200, result);
        return;
      }
      if (url.pathname.startsWith("/api/")) return send(res, 404, { error: "no such endpoint" });
      if (req.method === "GET" && ((await serveFile(res, url.pathname)) || (await serveFile(res, "/index.html")))) return;
      send(res, 404, { error: "the GUI is not built; run npm run build" });
    } catch (error) {
      if (res.headersSent) res.destroy();
      else send(res, 400, { error: error.message });
    }
  });
  return server;
}

// A run's detail without what no view shows: the debates' joined text, which
// repeats each speaker's own.
function shown(run) {
  const { investment_debate_state: debate, risk_debate_state: risk, ...state } = run.state;
  const own = ({ history: _, current_response: __, ...turns } = {}) => turns;
  return { ...run, state: { ...state, investment_debate_state: own(debate), risk_debate_state: own(risk) } };
}

// Everything the GUI shows, frozen for a read-only page: no keys, no paths.
export async function snapshot(config, data) {
  const runs = [];
  for (const r of await listRuns(config)) runs.push(await readRun(config, r.id));
  return {
    exportedAt: new Date().toISOString(),
    config: publicConfig(config),
    runs: await listRuns(config), runDetails: Object.fromEntries(runs.map((r) => [r.id, shown(r)])),
    paper: await paperView(config, data), calls: await callsView(config, data), backtests: await backtestsView(config),
    watchlist: await loadWatchlist(config.watchlistPath),
    // Prices as they stood at export; the page says so.
    quotes: await quotesView(config, data).catch(() => null),
  };
}
