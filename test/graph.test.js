import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { loadConfig } from "../src/config.js";
import { runAnalysis } from "../src/graph.js";
import { runSettings, writeReport } from "../src/report.js";
import { fakeData, fakeModel } from "./fakes.js";

const instrument = { symbol: "RELIANCE.NS", base: "RELIANCE", exchange: "NSE", name: "Reliance Industries Limited" };
const ALL = ["market", "sentiment", "news", "fundamentals"];

async function run({ rounds = 1, model = fakeModel(), data = fakeData(), analysts = ALL, seed = async () => {} } = {}) {
  const home = await mkdtemp(join(tmpdir(), "ephemeris-"));
  const config = loadConfig({ EPHEMERIS_HOME: home, EPHEMERIS_MAX_DEBATE_ROUNDS: String(rounds), EPHEMERIS_MAX_RISK_ROUNDS: String(rounds) });
  await seed(config);
  const nodes = [];
  const state = await runAnalysis({
    instrument, tradeDate: "2026-11-03", analysts,
    deps: { quick: model, deep: model, data, config, onEvent: (e) => e.type === "node" && nodes.push(e.node) },
  });
  return { state, nodes, config, home, model, data };
}

const PARALLEL = new Set(["Market Analyst", "Sentiment Analyst", "News Analyst", "Fundamentals Analyst", "Memory Log"]);

test("one round runs the original's order: analysts in parallel, then the two debates", async () => {
  const { nodes } = await run();
  assert.deepEqual(new Set(nodes.slice(0, 5)), PARALLEL);
  assert.deepEqual(nodes.slice(5), ["Bull Researcher", "Bear Researcher", "Research Manager", "Trader",
    "Aggressive Analyst", "Conservative Analyst", "Neutral Analyst", "Portfolio Manager"]);
});

test("two rounds double each debate", async () => {
  const { nodes, state } = await run({ rounds: 2 });
  assert.deepEqual(nodes.slice(5), ["Bull Researcher", "Bear Researcher", "Bull Researcher", "Bear Researcher", "Research Manager", "Trader",
    "Aggressive Analyst", "Conservative Analyst", "Neutral Analyst", "Aggressive Analyst", "Conservative Analyst", "Neutral Analyst", "Portfolio Manager"]);
  assert.equal(state.investment_debate_state.count, 4);
  assert.equal(state.risk_debate_state.count, 6);
});

test("the trader keeps a rupee price and drops a percentage stop", async () => {
  const { state } = await run();
  assert.match(state.trader_investment_plan, /\*\*Entry Price\*\*: 1300\.5/);
  assert.match(state.trader_investment_plan, /\*\*Stop Loss\*\*: not provided/);
  assert.match(state.trader_investment_plan, /FINAL TRANSACTION PROPOSAL: \*\*BUY\*\*/);
});

test("a tool's dates are clamped to the run date whatever the model asks for", async () => {
  const { data } = await run();
  const stock = data.seen.find(([name]) => name === "stockData");
  assert.deepEqual(stock.slice(1), ["2026-10-01", "2026-11-03"]);
  assert.ok(data.seen.filter(([name]) => name === "companyNews").every(([, , end]) => end <= "2026-11-03"));
});

test("an analyst out of tool rounds is told to write its report", async () => {
  const always = Array.from({ length: 30 }, () => [{ name: "get_stock_data", args: { start_date: "2026-10-01", end_date: "2026-11-03" } }]);
  const model = fakeModel({ toolPlan: { get_stock_data: always } });
  const { state } = await run({ model, analysts: ["market"] });
  assert.equal(state.market_report, "**Rating**: Hold\n\nlesson text"); // the unbound wrap-up call's reply
  assert.ok(model.calls.some((c) => c.includes("You have used every tool round")));
});

test("an empty debate turn is retried, then marked instead of passed on blank", async () => {
  const model = fakeModel({ empty: (text) => text.includes("As the Aggressive Risk Analyst") });
  const { state } = await run({ model });
  assert.match(state.risk_debate_state.aggressive_history, /Aggressive Analyst: \(The Aggressive Analyst gave no argument this turn\.\)/);
  assert.equal(model.calls.filter((c) => c.includes("As the Aggressive Risk Analyst")).length, 2);
});

test("a missing analyst reaches the debaters as absent, not blank", async () => {
  const model = fakeModel();
  await run({ model, analysts: ["market"] });
  const bull = model.calls.find((c) => c.includes("You are a Bull Analyst"));
  assert.match(bull, /No news report in this run: it is not available, not an empty finding/);
});

test("the run's call is built from the trader's and manager's typed output", async () => {
  const { state, config, home } = await run();
  const dir = join(home, "typed");
  await writeReport(dir, state, runSettings(config, ALL));
  const call = JSON.parse(await readFile(join(dir, "call.json"), "utf8"));
  assert.deepEqual([call.rating, call.beatProbability, call.horizonDays, call.plan],
    ["Overweight", 0.6, 5, { action: "Buy", entry: 1300.5, stop: null, shortStop: null, target: 1400, timeFrame: "3-6 months" }]);
  assert.match(state.final_trade_decision, /\*\*Chance to beat the Nifty 50 over 5 sessions\*\*: 60%/);
});

// n settled out-of-sample calls on separate stocks, all known by the run date.
const seedRecord = (n) => async (config) => {
  const outcomes = [];
  for (let i = 0; i < n; i++) {
    const dir = join(config.resultsDir, `S${i}.NS`, "2026-10-01_163000");
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "call.json"), JSON.stringify({ symbol: `S${i}.NS`, asOf: "2026-10-01", rating: "Buy", beatProbability: 0.7, horizonDays: 5, outOfSample: true }));
    outcomes.push({ runId: `S${i}.NS/2026-10-01_163000`, days: 5, entered: "2026-10-03", resolved: "2026-10-10", raw: 0.01, alpha: i % 2 ? 0.01 : -0.01 });
  }
  await mkdir(dirname(config.outcomesPath), { recursive: true });
  await writeFile(config.outcomesPath, outcomes.map((o) => JSON.stringify(o)).join("\n"));
};
const managerPrompt = (model) => model.calls.find((c) => c.startsWith("PortfolioDecision:"));

test("the Portfolio Manager reads the desk's own record once it has ten independent calls", async () => {
  const ten = await run({ seed: seedRecord(10) });
  assert.match(managerPrompt(ten.model), /Your record as of 2026-11-03, from 10 independent out-of-sample calls scored over 5 sessions:\n- The direction was right 50% of the time/);
  assert.match(managerPrompt(ten.model), /averaged 70%, and 50% of those stocks did\. Their Brier score is 0\.290 against 0\.25 for always saying 50%, so state chances nearer 50%/);
  const nine = await run({ seed: seedRecord(9) });
  assert.doesNotMatch(managerPrompt(nine.model), /Your record/);
});
