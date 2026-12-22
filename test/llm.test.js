import test from "node:test";
import assert from "node:assert/strict";
import { AIMessage } from "@langchain/core/messages";
import { loadConfig } from "../src/config.js";
import { invokeText } from "../src/llm.js";
import { toolLoop } from "../src/agents/analysts.js";

// A model whose first `stalls` calls never answer until their deadline aborts them.
function stalling(stalls, reply = "late but here") {
  let calls = 0;
  const wait = (_input, options) => new Promise((resolve, reject) => {
    calls += 1;
    if (calls > stalls) return resolve(new AIMessage(reply));
    // A deadline's timer does not keep Node alive on its own; a real request's socket does.
    const socket = setTimeout(() => {}, 5000);
    options.signal.addEventListener("abort", () => {
      clearTimeout(socket);
      reject(options.signal.reason);
    });
  });
  return { timeoutMs: 20, invoke: wait, bindTools: () => ({ invoke: wait }), calls: () => calls };
}

test("a reply that misses its deadline is retried once, then given up as empty", async () => {
  const once = stalling(1);
  assert.equal(await invokeText(once, "hi"), "late but here");
  const twice = stalling(2);
  assert.equal(await invokeText(twice, "hi"), "");
  assert.equal(twice.calls(), 2);
});

test("an analyst turn that times out is retried instead of failing the run", async () => {
  const model = stalling(1, "the report");
  const report = await toolLoop({ model, systemFor: () => "system", tools: [], opening: "RELIANCE.NS", maxRounds: 3 });
  assert.equal(report, "the report");
});

test("an analyst whose model asks for no data is asked once more, then the run stops instead of writing blind", async () => {
  const seen = [];
  const replies = (list) => ({ timeoutMs: 1000, bindTools: () => ({ invoke: async (messages) => (seen.push(messages.at(-1).content), list.shift()) }) });
  const writer = { timeoutMs: 1000, invoke: async () => new AIMessage("the deep report") };
  const tools = [{ name: "get_data", invoke: async () => "closing prices" }];
  const call = new AIMessage({ content: "", tool_calls: [{ name: "get_data", args: {}, id: "1" }] });
  const late = replies([new AIMessage("No such tool available"), call, new AIMessage("")]);
  assert.equal(await toolLoop({ model: late, writer, tools, systemFor: () => "system", opening: "TCS.NS", maxRounds: 5 }), "the deep report");
  assert.match(seen[1], /not requested any data yet/);
  const never = replies([new AIMessage("No such tool available"), new AIMessage("still none")]);
  await assert.rejects(toolLoop({ model: never, writer, tools, systemFor: () => "system", opening: "TCS.NS", maxRounds: 5, name: "market" }), /the market analyst's model requested no data in two turns/);
});

test("models default to the chosen provider's own pair", () => {
  assert.deepEqual([loadConfig({ EPHEMERIS_LLM_PROVIDER: "anthropic" }).quickModel, loadConfig({ EPHEMERIS_LLM_PROVIDER: "anthropic" }).deepModel], ["claude-sonnet-5-5", "claude-opus-5-5"]);
  assert.deepEqual([loadConfig({ EPHEMERIS_LLM_PROVIDER: "claude-code" }).quickModel, loadConfig({ EPHEMERIS_LLM_PROVIDER: "claude-code" }).deepModel], ["claude-haiku-5-5", "claude-sonnet-5-5"]);
  assert.equal(loadConfig({}).quickModel, "deepseek/deepseek-v4.1-flash");
  assert.equal(loadConfig({ EPHEMERIS_LLM_PROVIDER: "groq" }).quickModel, null);
  assert.equal(loadConfig({ EPHEMERIS_LLM_PROVIDER: "openai", EPHEMERIS_DEEP_MODEL: "custom" }).deepModel, "custom");
  assert.throws(() => loadConfig({ EPHEMERIS_LLM_TIMEOUT_MS: "soon" }), /EPHEMERIS_LLM_TIMEOUT_MS/);
});

test("on the paper's split, the quick model gathers and the deep model writes the analyst's report", async () => {
  const { modelFor } = await import("../src/llm.js");
  let turn = 0;
  const gather = {
    timeoutMs: 1000,
    bindTools: () => ({ invoke: async () => (turn++ === 0 ? new AIMessage({ content: "", tool_calls: [{ name: "get_data", args: {}, id: "1" }] }) : new AIMessage("a quick draft")) }),
  };
  let read;
  const writer = { timeoutMs: 1000, invoke: async (messages) => ((read = messages.map((m) => m.content).join("\n")), new AIMessage("the deep report")) };
  const tools = [{ name: "get_data", invoke: async () => "closing prices" }];
  const report = await toolLoop({ model: gather, writer, tools, systemFor: () => "system", opening: "TCS.NS", maxRounds: 5 });
  assert.equal(report, "the deep report");
  assert.match(read, /\[get_data returned\]\nclosing prices/);

  const deps = (env) => ({ quick: "quick", deep: "deep", config: loadConfig(env) });
  assert.deepEqual(["gather", "analyst", "researcher", "trader", "risk", "manager", "scorer"].map((r) => modelFor(deps({}), r)), ["quick", "deep", "deep", "deep", "quick", "deep", "quick"]);
  assert.deepEqual(["analyst", "researcher", "trader", "manager"].map((r) => modelFor(deps({ EPHEMERIS_MODEL_TIERS: "original" }), r)), ["quick", "quick", "quick", "deep"]);
  assert.throws(() => loadConfig({ EPHEMERIS_MODEL_TIERS: "both" }), /EPHEMERIS_MODEL_TIERS/);
});

test("the auxiliary sentiment scores are tallied per source", async () => {
  const { renderSentimentScores } = await import("../src/agents/schemas.js");
  const table = renderSentimentScores({ items: [
    { source: "news", item: "Results beat", score: 0.8 }, { source: "news", item: "Promoter sells", score: -0.6 },
    { source: "reddit", item: "Holding", score: 0.1 },
  ] });
  assert.match(table, /\| news \| 2 \| \+0\.10 \| 1 \| 1 \| 0 \|/);
  assert.match(table, /\| reddit \| 1 \| \+0\.10 \| 0 \| 0 \| 1 \|/);
  assert.match(table, /\| stocktwits \| 0 \|/);
  assert.match(table, /Most bearish:\n- \(news, -0\.60\) Promoter sells/);
});

test("with nothing from any sentiment source, neither model is asked", async () => {
  const { sentimentAnalyst } = await import("../src/agents/analysts.js");
  const ask = { invoke: async () => assert.fail("a model was asked"), withStructuredOutput: () => ({ invoke: async () => assert.fail("a model was asked") }) };
  const data = {
    companyNews: async () => "No news found for EXAMPLE-SM.NS (Example Industries) between 2026-11-05 and 2026-11-12",
    stocktwits: async () => "<stocktwits unavailable: api.stocktwits.com answered HTTP 403>",
    reddit: async () => { throw new Error("www.reddit.com answered HTTP 403"); },
  };
  const state = { trade_date: "2026-11-12", company_of_interest: "EXAMPLE-SM.NS", run: { base: "EXAMPLE-SM" }, instrument_context: "" };
  const out = await sentimentAnalyst({ data, config: loadConfig({}), onEvent: () => {}, quick: ask, deep: ask })(state);
  assert.match(out.sentiment_report, /^\*\*Overall Sentiment:\*\* not measured/);
  assert.match(out.sentiment_report, /Reddit: <unavailable: www\.reddit\.com answered HTTP 403>/);
});
