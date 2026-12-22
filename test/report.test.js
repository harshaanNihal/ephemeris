import test from "node:test";
import assert from "node:assert/strict";
import { cp, mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { renderPortfolioDecision, renderTraderProposal } from "../src/agents/schemas.js";
import { refreshSummaries, writeReport } from "../src/report.js";

const state = (trader, decision) => ({
  company_of_interest: "TCS.NS", trade_date: "2026-11-04",
  trader_investment_plan: renderTraderProposal(trader), final_trade_decision: renderPortfolioDecision(decision, { days: 5, index: "Nifty 50" }),
  investment_debate_state: {}, risk_debate_state: {},
});
const decision = { rating: "Overweight", executive_summary: "Build in stages.", investment_thesis: "Deal wins.", price_target: "₹2,625", time_horizon: "6-12 months", beat_probability: 0.62 };

test("the complete report opens with a plain summary table", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ephemeris-report-"));
  const settings = { version: "ephemeris 0.1.0", deep_think_provider: "x", deep_think_llm: "d", quick_think_provider: "x", quick_think_llm: "q", model_tiers: "paper", analysts: ["market"], max_debate_rounds: 1, max_risk_discuss_rounds: 1, holding_period_days: 5 };
  const text = await readFile(await writeReport(dir, state({ action: "Buy", reasoning: "r", entry_price: 2436, stop_loss: 2360 }, decision), settings), "utf8");
  assert.match(text, /## Summary\n\n\| Rating \| In plain words \| Action \| Entry \| Stop \| Short stop \| Target \| Time frame \| Chance to beat the index \| Score \|\n\|[-|]+\n\| Overweight \| own more than usual \| Buy \| ₹2,436\.00 \| ₹2,360\.00 \| not given \| ₹2,625\.00 \| 6-12 months \| 62% over 5 sessions \| not yet \|/);
  assert.match(text, /compares the stock with the Nifty 50/);
});

test("brings older reports up to date with a summary and a settled score, and reruns change nothing", async () => {
  const results = await mkdtemp(join(tmpdir(), "ephemeris-refresh-"));
  const run = join(results, "KETTLEWK.NS", "2026-11-03_160455");
  await cp(new URL("./fixtures/invented/KETTLEWK.NS-2026-11-03", import.meta.url), run, { recursive: true });
  const before = await readFile(join(run, "complete_report.md"), "utf8");
  assert.doesNotMatch(before, /^## Summary$/m);

  const settled = [{ runId: "KETTLEWK.NS/2026-11-03_160455", days: 5, entered: "2026-11-04", resolved: "2026-11-10", raw: -0.013, alpha: -0.059 }];
  assert.equal((await refreshSummaries(results, settled, 5)).length, 1);
  const after = await readFile(join(run, "complete_report.md"), "utf8");
  assert.match(after, /\| Underweight \| own less than usual \| Sell \| ₹428\.60 \| ₹405\.00 \| not given \| ₹396\.00 \| 1-3 months [^|]*\| not given \| Right: fell 1\.3%, 5\.9% behind the Nifty 50 \|/);
  assert.match(after, /over 5 trading days from the first close after the analysis date, settled 2026-11-10/);
  assert.equal(after.replace(/## Summary[\s\S]*?\n(?=## )/, ""), before);
  assert.deepEqual(await refreshSummaries(results, settled, 5), []);

  await refreshSummaries(results, [], 5);
  assert.equal((await readFile(join(run, "complete_report.md"), "utf8")).match(/^## Summary$/gm).length, 1);
});

test("a report that fails part way leaves no run behind, and one written again replaces it", async () => {
  const { readdir } = await import("node:fs/promises");
  const { loadCalls } = await import("../src/calls.js");
  const results = await mkdtemp(join(tmpdir(), "ephemeris-partial-"));
  const dir = join(results, "TCS.NS", "2026-11-04_160000");
  const settings = { version: "ephemeris 0.1.0", deep_think_provider: "x", deep_think_llm: "d", quick_think_provider: "x", quick_think_llm: "q", model_tiers: "paper", analysts: ["market"], max_debate_rounds: 1, max_risk_discuss_rounds: 1, holding_period_days: 5 };
  const ok = state({ action: "Buy", reasoning: "r", entry_price: 2436, stop_loss: 2360 }, decision);
  // usage.json is the last file written; a value JSON cannot hold stops it there.
  await assert.rejects(writeReport(dir, ok, settings, [], { sample: "abc123", stages: [{ stage: "Trader", usd: 0, priced: true, ms: 1n }] }), /BigInt/);
  assert.deepEqual(await readdir(join(results, "TCS.NS")), [".2026-11-04_160000.partial"], "only the hidden draft is left");
  assert.deepEqual(await loadCalls(results), [], "and it is not read as a run");
  await writeReport(dir, ok, settings);
  await writeReport(dir, ok, settings);
  assert.deepEqual(await readdir(join(results, "TCS.NS")), ["2026-11-04_160000"]);
  assert.equal((await loadCalls(results)).length, 1);
});
