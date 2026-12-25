import test from "node:test";
import assert from "node:assert/strict";
import { chmod, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { tool } from "@langchain/core/tools";
import { z } from "zod";
import { claudeCodeChat } from "../src/claudeCode.js";
import { forNode, openJournal } from "../src/journal.js";
import { PlanLimitError, isTimeout, invokeStructured } from "../src/llm.js";
import { toolLoop } from "../src/agents/analysts.js";
import { runCost } from "../src/report.js";

// A stand-in for the claude CLI: it logs each call beside itself and answers
// as `claude -p --output-format json` does.
const FAKE = `#!/usr/bin/env node
const fs = require("fs"), path = require("path");
const args = process.argv.slice(2);
let stdin = "";
process.stdin.on("data", (d) => (stdin += d)).on("end", () => {
  const system = fs.readFileSync(args[args.indexOf("--system-prompt-file") + 1], "utf8");
  fs.appendFileSync(path.join(path.dirname(process.argv[1]), "calls.jsonl"), JSON.stringify({ args, stdin, system, env: Object.keys(process.env) }) + "\\n");
  if (stdin.includes("SLOW")) return setTimeout(() => {}, 10000);
  const schema = args.includes("--json-schema") ? JSON.parse(args[args.indexOf("--json-schema") + 1]) : null;
  if (schema?.$schema) return console.error("Error: --json-schema is not a valid JSON Schema: no schema with key or ref"), process.exit(1);
  let structured_output;
  if (schema?.properties?.tool_calls) structured_output = stdin.includes("[Result of get_close]") ? { tool_calls: [], text: "the report" } : { tool_calls: [{ name: "get_close", args: { date: "2026-11-05" } }], text: "" };
  else if (schema) structured_output = stdin.includes("BAD") ? { score: "high" } : { score: 0.7 };
  const result = structured_output ? JSON.stringify(structured_output) : "plain reply";
  process.stdout.write(JSON.stringify({ type: "result", subtype: "success", is_error: false, result, structured_output, total_cost_usd: 0.25, usage: { input_tokens: 10, cache_read_input_tokens: 100, cache_creation_input_tokens: 5, output_tokens: 20 } }));
});
`;

async function fakeCli() {
  const dir = await mkdtemp(join(tmpdir(), "ephemeris-claude-test-"));
  const bin = join(dir, "claude");
  await writeFile(bin, FAKE);
  await chmod(bin, 0o755);
  const calls = async () => (await readFile(join(dir, "calls.jsonl"), "utf8")).trim().split("\n").map((l) => JSON.parse(l));
  return { bin, calls };
}

test("each call runs the claude CLI in safe mode on the chosen model, with no provider key in its environment", async () => {
  const { bin, calls } = await fakeCli();
  process.env.ANTHROPIC_API_KEY = "sk-ant-must-not-leak";
  process.env.OPENROUTER_API_KEY = "sk-or-must-not-leak";
  try {
    const chat = claudeCodeChat({ model: "claude-opus-5-5", effort: "high", bin });
    const reply = await chat.invoke([["system", "You are the trader."], ["human", "TCS.NS"]]);
    assert.equal(reply.content, "plain reply");
    assert.deepEqual(reply.usage_metadata, { input_tokens: 115, output_tokens: 20, total_tokens: 135 });
    const [call] = await calls();
    for (const flag of ["-p", "--safe-mode", "--no-session-persistence"]) assert.ok(call.args.includes(flag), `${flag} passed`);
    assert.equal(call.args[call.args.indexOf("--model") + 1], "claude-opus-5-5");
    assert.equal(call.args[call.args.indexOf("--effort") + 1], "high");
    assert.equal(call.args[call.args.indexOf("--tools") + 1], "", "the CLI's own tools are off");
    assert.equal(call.system, "You are the trader.");
    assert.equal(call.stdin, "TCS.NS");
    assert.ok(!call.env.includes("ANTHROPIC_API_KEY") && !call.env.includes("OPENROUTER_API_KEY"), "the subscription is used, not a key");
  } finally {
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.OPENROUTER_API_KEY;
  }
});

test("an analyst's tool loop calls Ephemeris's tool through the schema and then writes its report", async () => {
  const { bin, calls } = await fakeCli();
  const seen = [];
  const getClose = tool(async ({ date }) => (seen.push(date), "close 1,234.50"), { name: "get_close", description: "The close on a date", schema: z.object({ date: z.string() }) });
  const model = claudeCodeChat({ model: "claude-opus-5-5", bin });
  const report = await toolLoop({ model, systemFor: (names) => `Tools: ${names}`, tools: [getClose], opening: "RELIANCE.NS", maxRounds: 3 });
  assert.equal(report, "the report");
  assert.deepEqual(seen, ["2026-11-05"]);
  const [first, second] = await calls();
  assert.match(first.system, /get_close: The close on a date/);
  assert.match(second.stdin, /You called: get_close\({"date":"2026-11-05"}\)/);
  assert.match(second.stdin, /\[Result of get_close\]\nclose 1,234\.50/);
});

test("structured output is checked against the schema, and a reply that fails it falls back to free text", async () => {
  const { bin } = await fakeCli();
  const model = claudeCodeChat({ model: "claude-opus-5-5", bin });
  const Score = z.object({ score: z.number() });
  assert.deepEqual((await invokeStructured(model, Score, "Score", [["human", "rate it"]], (v) => `score ${v.score}`)).value, { score: 0.7 });
  const notes = [];
  const fallback = await invokeStructured(model, Score, "Score", [["human", "BAD"]], String, (m) => notes.push(m));
  assert.equal(fallback.value, null);
  assert.equal(fallback.text, "plain reply");
  assert.match(notes[0], /structured output failed/);
});

test("a call past its deadline stops the CLI and reads as a timeout", async () => {
  const { bin } = await fakeCli();
  const model = claudeCodeChat({ model: "claude-opus-5-5", bin });
  const error = await model.invoke([["human", "SLOW"]], { signal: AbortSignal.timeout(300) }).catch((e) => e);
  assert.ok(isTimeout(error), `timed out, got ${error}`);
});

test("the journal keeps the CLI's own cost for each call, and the run's cost adds them up", async () => {
  const { bin } = await fakeCli();
  const journal = await openJournal(join(await mkdtemp(join(tmpdir(), "ephemeris-journal-")), "s.jsonl"));
  const chat = claudeCodeChat({ model: "claude-opus-5-5", bin });
  const { deep } = forNode({ quick: chat, deep: chat, data: {}, journal }, "Trader");
  await deep.invoke([["human", "one"]]);
  await deep.withStructuredOutput(z.object({ score: z.number() }), { name: "Score" }).invoke([["human", "two"]]);
  const [stage] = journal.stages();
  assert.equal(stage.modelCalls, 2);
  assert.equal(runCost({ stages: journal.stages() }), 0.5);
});

test("a character split across two chunks of the CLI's output arrives whole", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ephemeris-claude-split-"));
  const bin = join(dir, "claude");
  await writeFile(bin, `#!/usr/bin/env node
const out = Buffer.from(JSON.stringify({ is_error: false, result: "\u20b9100" }));
const cut = out.indexOf(0xe2) + 1;
process.stdin.resume().on("end", () => {
  process.stdout.write(out.subarray(0, cut));
  setTimeout(() => process.stdout.write(out.subarray(cut)), 100);
});
`);
  await chmod(bin, 0o755);
  const reply = await claudeCodeChat({ model: "claude-opus-5-5", bin }).invoke([["human", "price?"]]);
  assert.equal(reply.content, "\u20b9100");
});

test("a claude CLI that exits before reading a long prompt fails that call, not the process", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ephemeris-claude-early-"));
  const bin = join(dir, "claude");
  await writeFile(bin, "#!/bin/sh\necho 'error: unknown option --safe-mode' >&2\nexit 2\n");
  await chmod(bin, 0o755);
  const chat = claudeCodeChat({ model: "claude-opus-5-5", bin });
  await assert.rejects(chat.invoke([["human", "x".repeat(4 * 1024 * 1024)]]), /claude exited with 2: error: unknown option --safe-mode/);
});

test("a claude call that breaks off reports the CLI's own reasons, and a plan limit among them stops the run", async () => {
  const failing = async (errors) => {
    const bin = join(await mkdtemp(join(tmpdir(), "ephemeris-claude-errors-")), "claude");
    await writeFile(bin, `#!/bin/sh\ncat >/dev/null\necho '${JSON.stringify({ is_error: true, subtype: "error_during_execution", errors })}'\nexit 1\n`);
    await chmod(bin, 0o755);
    return claudeCodeChat({ model: "claude-opus-5-5", bin }).invoke([["human", "price?"]]);
  };
  await assert.rejects(failing(["socket hang up"]), { message: "claude: error_during_execution; socket hang up" });
  await assert.rejects(failing(undefined), { message: "claude: error_during_execution" });
  await assert.rejects(failing(["You have hit your 5-hour limit"]), PlanLimitError);
});
