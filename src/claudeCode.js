// A chat model backed by the Claude Code CLI in print mode, so a run counts
// against the user's Claude subscription instead of an API key. Each call is
// one stateless `claude -p`: safe mode (no CLAUDE.md, skills, plugins, hooks or
// MCP servers), no tools of its own, no saved session. Ephemeris's tools are
// offered through a JSON schema and the agents run them as they do for every
// other provider, so the journal and the point-in-time clamps stay in force.
// It runs the unmodified CLI, which signs in itself, and never reads the login.

import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AIMessage } from "@langchain/core/messages";
import { z } from "zod";
import { PlanLimitError, textOf } from "./llm.js";

// What the CLI needs to find its login; no provider key reaches it, so it
// always falls back to the subscription.
const ENV = ["PATH", "HOME", "USER", "LOGNAME", "LANG", "TMPDIR", "CLAUDE_CONFIG_DIR", "CLAUDE_CODE_OAUTH_TOKEN"];

// LangChain messages or [role, text] pairs as one system prompt and one
// transcript; the CLI sees a single user turn.
export function toPrompt(input) {
  const list = typeof input === "string" ? [["human", input]] : input;
  const system = [];
  const lines = [];
  for (const m of list) {
    const [role, text] = Array.isArray(m) ? [m[0], String(m[1])] : [m.type, textOf(m)];
    if (role === "system") system.push(text);
    else if (role === "tool") lines.push(`[Result of ${m.name ?? "a tool"}]\n${text}`);
    else if (role === "ai") {
      const calls = (m.tool_calls ?? []).map((c) => `${c.name}(${JSON.stringify(c.args)})`);
      lines.push(`[Your earlier reply]\n${[text, calls.length ? `You called: ${calls.join("; ")}` : ""].filter(Boolean).join("\n")}`);
    } else lines.push(text);
  }
  return { system: system.join("\n\n"), prompt: lines.join("\n\n") };
}

// The CLI's validator knows no draft 2020-12 meta-schema, so zod's `$schema` goes.
const jsonSchema = (schema) => {
  const { $schema: _, ...rest } = z.toJSONSchema(schema);
  return rest;
};

// A model that calls a listed tool directly gets "No such tool available" from
// the CLI and, measured on Haiku 5.5, writes its report blind; the guide says
// where a call goes.
function toolGuide(tools) {
  const listed = tools.map((t) => `- ${t.name}: ${t.description}\n  Arguments (JSON Schema): ${JSON.stringify(jsonSchema(t.schema))}`);
  return `\n\nThe tools named above are not tools you can call directly in this session: a direct call fails with "No such tool available". You reach them only through your structured reply. Put each call you want in its tool_calls list, as {"name", "args"}; the calls in one reply run together, and their results come back in the next message. These are the tools:\n${listed.join("\n")}\n\nWhile you still need data, reply with the calls in tool_calls and leave text short. When you have the data you need, leave tool_calls empty and write your answer in text.`;
}

const toolReply = (names) => ({
  type: "object", additionalProperties: false, required: ["tool_calls", "text"],
  properties: {
    tool_calls: { type: "array", items: { type: "object", additionalProperties: false, required: ["name", "args"], properties: { name: { type: "string", enum: names }, args: { type: "object" } } } },
    text: { type: "string" },
  },
});

function execute(bin, args, input, cwd, signal) {
  return new Promise((resolve, reject) => {
    const env = Object.fromEntries(ENV.filter((k) => process.env[k] != null).map((k) => [k, process.env[k]]));
    const child = spawn(bin, args, { cwd, env, stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const abort = () => child.kill("SIGTERM");
    signal?.addEventListener("abort", abort, { once: true });
    // Decoded as a stream, so a character split between chunks (a ₹) arrives whole.
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (error) => reject(error.code === "ENOENT" ? new Error(`the claude CLI was not found as ${bin}; install Claude Code or set EPHEMERIS_CLAUDE_BIN`) : error));
    child.on("close", (code) => {
      signal?.removeEventListener("abort", abort);
      if (signal?.aborted) return reject(signal.reason);
      try {
        resolve(JSON.parse(out));
      } catch {
        reject(new Error(`claude exited with ${code}: ${(err || out).trim().slice(0, 300)}`));
      }
    });
    // A CLI that exits before reading the whole prompt breaks the pipe; its
    // exit code and stderr, reported on close, say why.
    child.stdin.on("error", () => {});
    child.stdin.end(input);
  });
}

export function claudeCodeChat({ model, effort, bin = "claude", timeoutMs = 300_000 }) {
  async function call(input, { signal } = {}, { schema, extraSystem = "" } = {}) {
    const { system, prompt } = toPrompt(input);
    const dir = await mkdtemp(join(tmpdir(), "ephemeris-claude-"));
    try {
      const file = join(dir, "system.md");
      await writeFile(file, `${system}${extraSystem}`.trim() || "You are a careful analyst of Indian equities.");
      const args = ["-p", "--model", model, ...(effort ? ["--effort", effort] : []), "--output-format", "json", "--safe-mode", "--tools", "",
        "--no-session-persistence", "--system-prompt-file", file, ...(schema ? ["--json-schema", JSON.stringify(schema)] : [])];
      const reply = await execute(bin, args, prompt, dir, signal);
      if (reply.is_error) {
        // A call that breaks off has no result: its reasons are in `errors`.
        const text = `claude: ${String(reply.result || [reply.subtype, ...(reply.errors ?? [])].join("; ")).slice(0, 300)}`;
        // "You've hit your 5-hour limit · resets 9:50pm (Asia/Calcutta)"
        throw /hit your .*limit/i.test(text) ? new PlanLimitError(text) : new Error(text);
      }
      const u = reply.usage ?? {};
      const tokensIn = (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
      const usage = { input_tokens: tokensIn, output_tokens: u.output_tokens ?? 0, total_tokens: tokensIn + (u.output_tokens ?? 0) };
      return { reply, usage, usd: reply.total_cost_usd ?? null };
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
  const message = (content, usage, usd, toolCalls = []) => new AIMessage({ content, tool_calls: toolCalls, usage_metadata: usage, response_metadata: { usd } });

  const chat = {
    model, effort, timeoutMs,
    async invoke(input, options) {
      const { reply, usage, usd } = await call(input, options);
      return message(String(reply.result ?? ""), usage, usd);
    },
    bindTools(tools) {
      const schema = toolReply(tools.map((t) => t.name));
      const extraSystem = toolGuide(tools);
      return {
        async invoke(input, options) {
          const { reply, usage, usd } = await call(input, options, { schema, extraSystem });
          const out = reply.structured_output ?? { tool_calls: [], text: String(reply.result ?? "") };
          return message(out.text ?? "", usage, usd, (out.tool_calls ?? []).map((c, i) => ({ id: `call_${i}`, name: c.name, args: c.args ?? {}, type: "tool_call" })));
        },
      };
    },
    // As LangChain's: the parsed value, or with includeRaw the reply beside it.
    withStructuredOutput(schema, { includeRaw = false } = {}) {
      const json = jsonSchema(schema);
      return {
        async invoke(input, options) {
          const { reply, usage, usd } = await call(input, options, { schema: json });
          const raw = message(JSON.stringify(reply.structured_output ?? null), usage, usd);
          const checked = reply.structured_output == null ? { success: false, error: new Error("claude returned no structured output") } : schema.safeParse(reply.structured_output);
          if (includeRaw) return { raw, parsed: checked.success ? checked.data : null, parsingError: checked.success ? undefined : checked.error };
          if (!checked.success) throw checked.error;
          return checked.data;
        },
      };
    },
  };
  return chat;
}
