import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig } from "../src/config.js";
import { runAnalysis } from "../src/graph.js";
import { openJournal } from "../src/journal.js";
import { chatModel } from "../src/llm.js";
import { fakeData } from "./fakes.js";

// A local OpenAI-compatible endpoint, so the journal is checked through the
// real LangChain client: tool binding, structured output and token usage.
const ANSWERS = {
  ResearchPlan: { recommendation: "Hold", rationale: "Balanced.", strategic_actions: "Wait." },
  TraderProposal: { action: "Hold", reasoning: "Plan says Hold.", entry_price: 1300, stop_loss: 1250 },
  PortfolioDecision: { rating: "Hold", view: "In line", executive_summary: "Keep it.", investment_thesis: "Mixed evidence.", beat_probability: 0.5 },
  SentimentReport: { overall_band: "Neutral", overall_score: 5, confidence: "low", narrative: "Quiet." },
  SentimentScores: { items: [] },
};

function provider() {
  const asked = [];
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    const request = JSON.parse(body);
    asked.push(request);
    const forced = request.tool_choice?.function?.name;
    // An analyst asks for data once, then writes.
    const gather = !forced && request.tools?.length && !request.messages.some((m) => m.role === "tool") ? request.tools[0].function.name : null;
    const call = (name, args) => ({ role: "assistant", content: null, tool_calls: [{ id: `call_${asked.length}`, type: "function", function: { name, arguments: JSON.stringify(args) } }] });
    const message = forced ? call(forced, ANSWERS[forced]) : gather ? call(gather, {}) : { role: "assistant", content: "A written section." };
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ id: `r${asked.length}`, object: "chat.completion", created: 0, model: request.model, choices: [{ index: 0, message, finish_reason: message.tool_calls ? "tool_calls" : "stop" }], usage: { prompt_tokens: 100, completion_tokens: 10, total_tokens: 110 } }));
  });
  return { server, asked };
}

test("through the real OpenAI client, a run is journaled with its tokens and replays with the provider gone", async () => {
  const { server, asked } = provider();
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const home = await mkdtemp(join(tmpdir(), "ephemeris-openai-"));
  const config = loadConfig({
    EPHEMERIS_HOME: home, EPHEMERIS_LLM_PROVIDER: "openai-compatible", EPHEMERIS_LLM_BACKEND_URL: `http://127.0.0.1:${server.address().port}/v1`,
    EPHEMERIS_QUICK_MODEL: "quick-model", EPHEMERIS_DEEP_MODEL: "deep-model", EPHEMERIS_LLM_MAX_RETRIES: "0",
  });
  const instrument = { symbol: "RELIANCE.NS", base: "RELIANCE", exchange: "NSE", name: "Reliance Industries Limited" };
  const path = join(home, "journal.jsonl");
  const analyse = async () => {
    const journal = await openJournal(path);
    const models = { quick: await chatModel(config, "quick"), deep: await chatModel(config, "deep") };
    const state = await runAnalysis({ instrument, tradeDate: "2026-11-03", analysts: ["market", "sentiment"], deps: { ...models, data: fakeData(), config, journal, onEvent: () => {} } });
    await journal.flush();
    return { state, stages: journal.stages() };
  };

  const live = await analyse();
  assert.equal(live.state.final_rating, "Hold");
  assert.equal(live.state.portfolio_decision.beat_probability, 0.5);
  const calls = asked.length;
  const tokens = live.stages.reduce((s, x) => s + x.tokensIn, 0);
  assert.equal(tokens, 100 * live.stages.reduce((s, x) => s + x.modelCalls, 0));

  server.close();
  const replay = await analyse();
  assert.equal(asked.length, calls);
  assert.equal(replay.state.final_trade_decision, live.state.final_trade_decision);
  assert.ok(replay.stages.every((s) => s.replayed === s.modelCalls + s.dataCalls));
});
