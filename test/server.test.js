import test from "node:test";
import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { loadConfig } from "../src/config.js";
import { equityCurve } from "../src/paper.js";
import { createApp, parseRunRequest, snapshot } from "../src/server.js";

const bars = (rows) => rows.map(([date, open, close]) => ({ date, open, close }));
const data = {
  closes: async (ticker) => (ticker === "^NSEI"
    ? bars([["2026-10-01", 100, 100], ["2026-10-02", 100, 110], ["2026-10-05", 110, 99]])
    : bars([["2026-10-01", 50, 50], ["2026-10-02", 50, 60], ["2026-10-05", 60, 40]])),
};

async function app(analyze, { extra = {}, quoteTtlMs, notify } = {}) {
  const home = await mkdtemp(join(tmpdir(), "ephemeris-gui-"));
  const config = loadConfig({ EPHEMERIS_HOME: home });
  await mkdir(join(config.resultsDir, "KETTLEWK.NS"), { recursive: true });
  await cp(new URL("./fixtures/invented/KETTLEWK.NS-2026-11-03", import.meta.url), join(config.resultsDir, "KETTLEWK.NS", "2026-11-03_160455"), { recursive: true });
  const server = createApp({ config, data: { ...data, ...extra }, guiDir: join(home, "gui"), analyze, quoteTtlMs, notify });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;
  const call = (path, init = {}) => fetch(base + path, init);
  // fetch will not send a forged Host header; a raw request will.
  const rawStatus = (path, headers) => new Promise((resolve, reject) => request({ host: "127.0.0.1", port, path, headers }, (res) => resolve(res.resume().statusCode)).on("error", reject).end());
  return { config, server, base, call, rawStatus };
}

const post = (body, headers = {}) => ({ method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });

test("lists the saved run and serves its state, and no keys reach the browser", async () => {
  const { config: settings, server, call } = await app();
  const runs = await (await call("/api/runs")).json();
  assert.deepEqual(runs.map((r) => [r.id, r.rating, r.number]), [["KETTLEWK.NS/2026-11-03_160455", "Underweight", "DD 001"]]);
  assert.deepEqual([runs[0].action, runs[0].entry, runs[0].stop, runs[0].target, runs[0].score], ["Sell", 428.6, 405, 396, null]);
  const run = await (await call(`/api/runs/${encodeURIComponent(runs[0].id)}`)).json();
  assert.equal(run.state.company_of_interest, "KETTLEWK.NS");
  assert.equal((await call("/api/runs/..%2F..%2Fetc")).status, 404);
  await cp(new URL("./fixtures/invented/KETTLEWK.NS-2026-11-03", import.meta.url), join(settings.home, "2026-11-03_160455"), { recursive: true });
  assert.equal((await call(`/api/runs/${encodeURIComponent("../2026-11-03_160455")}`)).status, 404, "no folder outside results/");
  const config = JSON.stringify(await (await call("/api/config")).json());
  assert.doesNotMatch(config, /API_KEY|\/Users\/|ephemeris-gui-/);
  server.closeAllConnections();
  server.close();
});

test("refuses requests another site could send from the browser", async () => {
  const { server, call, rawStatus } = await app(async () => ({ runId: "x" }));
  assert.equal(await rawStatus("/api/runs", { host: "evil.example" }), 421);
  assert.equal((await call("/api/runs", post({ ticker: "TCS.NS" }, { origin: "https://evil.example" }))).status, 403);
  assert.equal((await call("/api/runs", { method: "POST", headers: { "content-type": "text/plain" }, body: "{}" })).status, 415);
  for (const path of ["/", "/api/config"]) {
    const { headers } = await call(path);
    assert.equal(headers.get("x-frame-options"), "DENY", `${path} cannot be framed`);
    assert.match(headers.get("content-security-policy"), /frame-ancestors 'none'/);
    assert.equal(headers.get("x-content-type-options"), "nosniff");
  }
  server.closeAllConnections();
  server.close();
});

test("a request target that is no URL is refused, and the server stays up", async () => {
  const { server, call } = await app();
  const status = await new Promise((resolve, reject) => request({ host: "127.0.0.1", port: server.address().port, path: "//", signal: AbortSignal.timeout(3000) }, (res) => resolve(res.resume().statusCode)).on("error", reject).end());
  assert.equal(status, 400);
  assert.equal((await call("/api/runs")).status, 200);
  server.closeAllConnections();
  server.close();
});

test("runs one analysis at a time and streams its events", async () => {
  let finish;
  const analyze = ({ onEvent }) => new Promise((resolve) => {
    onEvent({ type: "node", node: "Market Analyst" });
    finish = () => resolve({ runId: "TCS.NS/2026-11-03_170000", order: null });
  });
  const { server, call } = await app(analyze);
  const started = await call("/api/runs", post({ ticker: "TCS.NS", date: "2026-11-03" }));
  assert.equal((await started.json()).status, "running");
  assert.equal((await call("/api/runs", post({ ticker: "INFY.NS", date: "2026-11-03" }))).status, 409);
  const stream = await call("/api/job/events");
  const reader = stream.body.getReader();
  finish();
  let text = "";
  while (!text.includes('"done"')) text += new TextDecoder().decode((await reader.read()).value);
  assert.match(text, /"node":"Market Analyst"/);
  assert.equal((await (await call("/api/job")).json()).runId, "TCS.NS/2026-11-03_170000");
  await reader.cancel();
  server.closeAllConnections();
  server.close();
});

test("a run request is checked like the CLI's flags", () => {
  const plain = loadConfig({});
  assert.throws(() => parseRunRequest({}, plain), /ticker is required/);
  assert.throws(() => parseRunRequest({ ticker: "TCS.NS", date: "2999-01-01" }, plain), /future/);
  assert.throws(() => parseRunRequest({ ticker: "TCS.NS", depth: 9 }, plain), /depth/);
  assert.throws(() => parseRunRequest({ ticker: "TCS.NS", provider: "nope" }, plain), /unknown provider/);
  assert.deepEqual(parseRunRequest({ ticker: "TCS.NS", date: "2026-11-03", analysts: ["news", "market"] }, plain).analysts, ["market", "news"]);
});

test("the equity curve replays fills from the opening capital beside the Nifty", async () => {
  const ledger = { capital: 1000, cash: 0, positions: {}, orders: [{ ticker: "X.NS", status: "filled", fillDate: "2026-10-01", fillPrice: 50, qty: 10, fee: 1 }] };
  const curve = await equityCurve(ledger, data, { today: "2026-10-05" });
  assert.deepEqual(curve.map((p) => [p.date, p.equity, p.benchmark]), [
    ["2026-10-01", 999, 1000], ["2026-10-02", 1099, 1100], ["2026-10-05", 899, 990],
  ]);
  assert.deepEqual(await equityCurve({ ...ledger, orders: [] }, data, {}), []);
});

test("the snapshot carries the runs and leaves out keys and paths", async () => {
  const { config, server } = await app();
  const snap = await snapshot(config, data);
  assert.equal(snap.runs.length, 1);
  assert.ok(snap.runDetails["KETTLEWK.NS/2026-11-03_160455"].state.final_trade_decision);
  assert.deepEqual(Object.keys(snap.runDetails["KETTLEWK.NS/2026-11-03_160455"].state.investment_debate_state).sort(), ["bear_history", "bull_history"]);
  assert.doesNotMatch(JSON.stringify(snap), /ephemeris-gui-|API_KEY/);
  server.closeAllConnections();
  server.close();
});

test("live quotes cover the saved runs, the paper positions and both indices, one fetch per cache window", async () => {
  const asked = [];
  const quotes = async (symbols) => (asked.push(symbols), symbols.map((symbol) => ({ symbol, price: 100 })));
  const { server, call, config } = await app(undefined, { extra: { quotes }, quoteTtlMs: 60_000 });
  await mkdir(dirname(config.paperLedgerPath), { recursive: true });
  await writeFile(config.paperLedgerPath, JSON.stringify({ capital: 1e6, cash: 997600, positions: { "TCS.NS": { qty: 1, avgPrice: 2400 } }, orders: [], opened: "2026-11-01" }));
  const first = await (await call("/api/quotes")).json();
  await call("/api/quotes");
  assert.deepEqual(asked, [["^NSEI", "^BSESN", "KETTLEWK.NS", "TCS.NS"]]);
  assert.deepEqual(first.quotes.map((q) => q.symbol), ["^NSEI", "^BSESN", "KETTLEWK.NS", "TCS.NS"]);
  assert.equal(typeof first.open, "boolean");
  server.close();

  const fresh = await app(undefined, { extra: { quotes }, quoteTtlMs: 0 });
  await fresh.call("/api/quotes");
  await fresh.call("/api/quotes");
  assert.equal(asked.length, 3);
  fresh.server.close();

  // Yahoo failing still says whether NSE is open.
  const down = await app(undefined, { extra: { quotes: async () => { throw new Error("Yahoo is down"); } }, quoteTtlMs: 0 });
  const view = await (await down.call("/api/quotes")).json();
  assert.deepEqual([view.quotes, view.error, typeof view.open], [[], "Yahoo is down", "boolean"]);
  down.server.close();
});

test("the calls view gives each run its outcomes, its reflection and the record they add up to", async () => {
  const { server, call, config } = await app();
  const runId = "KETTLEWK.NS/2026-11-03_160455";
  await mkdir(dirname(config.outcomesPath), { recursive: true });
  await writeFile(config.outcomesPath, `${JSON.stringify({ runId, days: 5, entered: "2026-11-04", resolved: "2026-11-11", raw: -0.013, alpha: -0.059 })}\n`);
  await writeFile(config.memoryLogPath, "[2026-11-03 | KETTLEWK.NS | Underweight | -1.3% | -5.9% | 5d | resolved:2026-11-11]\n\nDECISION:\nx\n\nREFLECTION:\nThe bear case held.\n\n<!-- ENTRY_END -->\n\n");
  const view = await (await call("/api/calls")).json();
  const [row] = view.calls;
  assert.deepEqual([row.runId, row.outcomes[5].alpha, row.outcomes[21], row.reflection], [runId, -0.059, null, "The bear case held."]);
  assert.deepEqual(view.horizons, [5, 21, 63]);
  const week = view.record.find((r) => r.days === 5);
  assert.deepEqual([week.out.calls, week.out.hit.rate, week.pending], [1, 1, 0]);
  server.closeAllConnections();
  server.close();
});

test("a stopped run continues on its own sample, and nothing else can be continued", async () => {
  const seen = [];
  const analyze = async ({ sample }) => {
    seen.push(sample);
    if (seen.length === 1) throw Object.assign(new Error("provider down; continue this run with --sample ab12cd"), { sample: "ab12cd" });
    return { runId: "TCS.NS/2026-11-03_170000", order: null };
  };
  const { server, call } = await app(analyze);
  assert.equal((await call("/api/runs/continue", post({}))).status, 409);
  await call("/api/runs", post({ ticker: "TCS.NS", date: "2026-11-03" }));
  while ((await (await call("/api/job")).json()).status === "running") await new Promise((r) => setTimeout(r, 5));
  assert.equal((await (await call("/api/job")).json()).sample, "ab12cd");
  assert.equal((await (await call("/api/runs/continue", post({}))).json()).status, "running");
  while ((await (await call("/api/job")).json()).status === "running") await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(seen, [undefined, "ab12cd"]);
  assert.equal((await call("/api/runs", post({ ticker: "TCS.NS", sample: "../etc" }))).status, 400);
  server.closeAllConnections();
  server.close();
});

test("the watchlist's sections are saved with every new symbol looked up, and their stocks get prices", async () => {
  const { NoDataError } = await import("../src/data/errors.js");
  const listed = { "HDFCBANK.NS": "NSE", "EXAMPLE.BO": "BSE" };
  const asked = [];
  const extra = {
    listing: async (symbol) => {
      if (!listed[symbol]) throw new NoDataError(`${symbol} is not listed on NSE or BSE`);
      return { symbol, exchange: listed[symbol], name: symbol };
    },
    profile: async () => null,
    search: async (text) => (/oldkettle/i.test(text) ? [{ symbol: "KETTLEWK.NS", name: "Nilgiri Kettle Works", exchange: "NSE" }] : []),
    quotes: async (symbols) => (asked.push(symbols), []),
  };
  const { server, call } = await app(undefined, { extra, quoteTtlMs: 0 });
  assert.deepEqual(await (await call("/api/watchlist")).json(), { sections: [] });
  const saved = await call("/api/watchlist", post({ sections: [{ name: "Banks", symbols: ["hdfcbank"] }, { name: "Small caps", symbols: ["EXAMPLE"] }] }));
  assert.deepEqual(await saved.json(), { sections: [{ name: "Banks", symbols: ["HDFCBANK.NS"] }, { name: "Small caps", symbols: ["EXAMPLE.BO"] }] });
  assert.deepEqual((await (await call("/api/watchlist")).json()).sections.map((s) => s.name), ["Banks", "Small caps"]);
  const tuned = await call("/api/watchlist", post({ sections: [{ name: "Banks", symbols: ["HDFCBANK.NS"], models: { quick: "claude-sonnet-5-5", deep: "claude-opus-5-5" } }, { name: "Small caps", symbols: ["EXAMPLE.BO"] }] }));
  assert.deepEqual((await tuned.json()).sections[0].models, { quick: "claude-sonnet-5-5", deep: "claude-opus-5-5" }, "a section keeps its models");
  const wrong = await call("/api/watchlist", post({ sections: [{ name: "Tech", symbols: ["OLDKETTLE"] }] }));
  assert.equal(wrong.status, 400);
  assert.match((await wrong.json()).error, /Yahoo lists Nilgiri Kettle Works as KETTLEWK\.NS/);
  assert.equal((await call("/api/watchlist", post({ sections: [{ name: "A", symbols: [] }, { name: "a", symbols: [] }] }))).status, 400);
  await call("/api/quotes");
  assert.ok(asked.at(-1).includes("HDFCBANK.NS") && asked.at(-1).includes("EXAMPLE.BO"), "sectioned stocks get prices");
  assert.deepEqual(await (await call("/api/search?q=oldkettle")).json(), [{ symbol: "KETTLEWK.NS", name: "Nilgiri Kettle Works", exchange: "NSE" }]);
  assert.equal((await call("/api/search?q=")).status, 400);
  server.closeAllConnections();
  server.close();
});

test("notify hears a finished run and a stopped one, and one that fails harms nothing", async () => {
  const stopped = Object.assign(new Error("stopped"), { sample: "abc123" });
  const analyze = async ({ ticker }) => {
    if (ticker === "INFY.NS") throw stopped;
    return { runId: "TCS.NS/2026-11-03_170000", order: null };
  };
  const heard = [];
  let told;
  const notify = (ending) => {
    heard.push(ending);
    told();
    if (heard.length === 1) throw new Error("threw");
    return Promise.reject(new Error("rejected"));
  };
  const { server, call } = await app(analyze, { notify });
  for (const [ticker, status] of [["TCS.NS", "done"], ["INFY.NS", "failed"]]) {
    const next = new Promise((resolve) => { told = resolve; });
    await call("/api/runs", post({ ticker, date: "2026-11-03" }));
    await next;
    assert.equal((await (await call("/api/job")).json()).status, status);
  }
  const [done, failed] = heard;
  assert.equal(done.result.runId, "TCS.NS/2026-11-03_170000");
  assert.equal(failed.error, stopped);
  assert.deepEqual([done.request.ticker, typeof done.startedAt, done.port], ["TCS.NS", "number", server.address().port]);
  server.closeAllConnections();
  server.close();
});
