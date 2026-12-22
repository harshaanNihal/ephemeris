import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AIMessage, HumanMessage, ToolMessage } from "@langchain/core/messages";
import { loadConfig } from "../src/config.js";
import { runAnalysis } from "../src/graph.js";
import { forNode, openJournal } from "../src/journal.js";
import { fakeData, fakeModel } from "./fakes.js";

const instrument = { symbol: "RELIANCE.NS", base: "RELIANCE", exchange: "NSE", name: "Reliance Industries Limited" };
const ALL = ["market", "sentiment", "news", "fundamentals"];

async function setup() {
  const home = await mkdtemp(join(tmpdir(), "ephemeris-journal-"));
  return { home, config: loadConfig({ EPHEMERIS_HOME: home }), path: join(home, "journal.jsonl") };
}

const analyse = async ({ config, path, model, data = fakeData() }) => {
  const journal = await openJournal(path);
  try {
    return await runAnalysis({ instrument, tradeDate: "2026-11-03", analysts: ALL, deps: { quick: model, deep: model, data, config, journal, onEvent: () => {} } });
  } finally {
    await journal.flush();
  }
};

// A model that fails the test if asked anything: every answer must come from the journal.
const silent = () => {
  const fail = async () => assert.fail("the model was called during a replay");
  return { invoke: fail, bindTools: () => ({ invoke: fail }), withStructuredOutput: () => ({ invoke: fail }) };
};

test("a run with the same sample replays every call without asking the model or the data", async () => {
  const env = await setup();
  const first = await analyse({ ...env, model: fakeModel() });
  const data = fakeData();
  const again = await analyse({ ...env, model: silent(), data });
  assert.equal(again.final_trade_decision, first.final_trade_decision);
  assert.equal(again.trader_investment_plan, first.trader_investment_plan);
  assert.deepEqual(data.seen, []);
});

test("a run that stopped part way continues, paying only for the calls it had not finished", async () => {
  const env = await setup();
  const full = fakeModel();
  await analyse({ config: env.config, path: join(env.home, "full.jsonl"), model: full });

  // The provider goes down at the Trader: its structured call and the free-text fallback both fail.
  const failing = fakeModel();
  const structured = failing.withStructuredOutput;
  const down = async () => { throw new Error("provider down"); };
  failing.withStructuredOutput = (schema, options) => (options.name === "TraderProposal" ? { invoke: down } : structured(schema, options));
  const text = failing.invoke;
  failing.invoke = (input, options) => (JSON.stringify(input).includes("You are a trading agent") ? down() : text(input, options));
  await assert.rejects(analyse({ ...env, model: failing }), /provider down/);

  const resumed = fakeModel();
  const state = await analyse({ ...env, model: resumed });
  assert.match(state.trader_investment_plan, /FINAL TRANSACTION PROPOSAL: \*\*BUY\*\*/);
  assert.ok(resumed.calls.length > 0 && resumed.calls.length < full.calls.length, `${resumed.calls.length} of ${full.calls.length}`);
  assert.ok(resumed.calls.every((c) => !c.startsWith("SentimentReport:") && !c.startsWith("ResearchPlan:")), "the analysts and the research manager replayed");
});

test("two tool histories that differ only in a tool call's arguments are different calls", async () => {
  const env = await setup();
  const journal = await openJournal(env.path);
  let asked = 0;
  const model = { invoke: async () => new AIMessage("x"), bindTools: () => ({ invoke: async () => (asked++, new AIMessage("report")) }), withStructuredOutput: () => ({}) };
  const { quick } = forNode({ quick: model, deep: model, data: {}, journal }, "Market Analyst");
  const history = (start) => [
    new HumanMessage("RELIANCE.NS"),
    new AIMessage({ content: "", tool_calls: [{ name: "get_stock_data", args: { start_date: start, end_date: "2026-11-03" }, id: "c1" }] }),
    new ToolMessage({ tool_call_id: "c1", name: "get_stock_data", content: "rows" }),
  ];
  const bound = quick.bindTools([{ name: "get_stock_data", description: "rows" }]);
  await bound.invoke(history("2026-10-01"));
  await bound.invoke(history("2026-10-01"));
  await bound.invoke(history("2026-09-01"));
  assert.equal(asked, 2);
});

test("an empty reply is asked again rather than replayed", async () => {
  const env = await setup();
  let replies = ["", "now with an answer"];
  const model = { invoke: async () => new AIMessage(replies.shift()), bindTools: () => ({}), withStructuredOutput: () => ({}) };
  for (const expected of ["", "now with an answer", "now with an answer"]) {
    const journal = await openJournal(env.path);
    const { quick } = forNode({ quick: model, deep: model, data: {}, journal }, "Bull Researcher");
    assert.equal((await quick.invoke("argue")).content, expected);
    await journal.flush();
  }
  assert.deepEqual(replies, []);
});

test("a tool turn that asked for nothing before any data came back is asked again, not replayed", async () => {
  const env = await setup();
  const replies = [new AIMessage("No such tool available"), new AIMessage("I am done"), new AIMessage({ content: "", tool_calls: [{ name: "get_data", args: {}, id: "1" }] })];
  const model = { invoke: async () => assert.fail("unbound"), bindTools: () => ({ invoke: async () => replies.shift() }), withStructuredOutput: () => ({}) };
  const tools = [{ name: "get_data", description: "data" }];
  const withData = [new HumanMessage("TCS.NS"), new AIMessage({ content: "", tool_calls: [{ name: "get_data", args: {}, id: "1" }] }), new ToolMessage({ tool_call_id: "1", name: "get_data", content: "rows" })];
  const turn = async (input) => {
    const journal = await openJournal(env.path);
    const { quick } = forNode({ quick: model, deep: model, data: {}, journal }, "Market Analyst");
    const reply = await quick.bindTools(tools).invoke(input);
    await journal.flush();
    return reply;
  };
  assert.equal((await turn([new HumanMessage("TCS.NS")])).content, "No such tool available");
  assert.equal((await turn(withData)).content, "I am done");
  assert.equal((await turn(withData)).content, "I am done", "a closing turn after data replays");
  assert.equal((await turn([new HumanMessage("TCS.NS")])).tool_calls.length, 1, "the refusal was asked again");
  assert.deepEqual(replies, []);
});

test("a run's cost is its models' list prices, unknown while any model has none, and replays cost nothing", async () => {
  const { runCost } = await import("../src/report.js");
  const env = await setup();
  const priced = (model) => ({ identity: { model }, invoke: async () => new AIMessage({ content: "ok", usage_metadata: { input_tokens: 1_000_000, output_tokens: 100_000, total_tokens: 1_100_000 } }) });
  const journal = await openJournal(env.path);
  const opus = forNode({ quick: priced("claude-opus-5-5"), deep: priced("claude-opus-5-5"), data: {}, journal }, "Trader");
  await opus.deep.invoke([new HumanMessage("one")]);
  await opus.deep.invoke([new HumanMessage("one")]);
  assert.equal(runCost({ stages: journal.stages() }), 6, "$4 in and $2 out once; the repeat replayed");
  await forNode({ quick: priced("some/unpriced-model"), deep: priced("x"), data: {}, journal }, "Risk").quick.invoke([new HumanMessage("two")]);
  assert.equal(runCost({ stages: journal.stages() }), null);
});

test("a reply keeps what its provider needs on the next turn, live and replayed", async () => {
  const path = join(await mkdtemp(join(tmpdir(), "ephemeris-kwargs-")), "s.jsonl");
  const signed = { __gemini_function_call_thought_signatures__: { call_1: "sig-abc" } };
  const model = { model: "gemini-3.8-flash", invoke: async () => new AIMessage({ content: "", tool_calls: [{ name: "get_close", args: {}, id: "call_1" }], additional_kwargs: signed }) };
  const ask = async () => forNode({ quick: model, deep: model, data: {}, journal: await openJournal(path) }, "Market Analyst");
  const first = await ask();
  assert.deepEqual((await first.quick.invoke("go")).additional_kwargs, signed, "live");
  await first.journal.flush();
  const again = await ask();
  model.invoke = async () => assert.fail("replayed, not asked");
  assert.deepEqual((await again.quick.invoke("go")).additional_kwargs, signed, "replayed");
});

test("a journal that cannot be written lets the run go on and says so when flushed", async () => {
  const { writeFile } = await import("node:fs/promises");
  const dir = await mkdtemp(join(tmpdir(), "ephemeris-readonly-"));
  await writeFile(join(dir, "cache"), "a file where the folder should be");
  const journal = await openJournal(join(dir, "cache", "journal", "s.jsonl"));
  assert.deepEqual(await journal.remember("Trader", "data", { fn: "bars" }, async () => [1]), [1]);
  assert.match((await journal.flush())?.message ?? "", /ENOTDIR|EEXIST/);
});
