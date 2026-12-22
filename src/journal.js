// Every model and data call of one run, recorded as it finishes: one JSON line
// per call in cache/journal/<symbol>/<date>/<sample>.jsonl, keyed by a hash of
// exactly what was asked. A run given the same sample replays what is already
// there and pays only for the rest, so a failed run continues where it
// stopped, and variants of the firm that share a sample replay the stages
// they have in common. Each new run gets a new sample, so it asks afresh.

import { createHash, randomBytes } from "node:crypto";
import { join } from "node:path";
import { appendLine, readLines } from "./jsonl.js";
import { AIMessage } from "@langchain/core/messages";
import { priceOf } from "./llm.js";

export const newSample = () => randomBytes(3).toString("hex");
export const journalPath = (cacheDir, symbol, date, sample) => join(cacheDir, "journal", symbol, date, `${sample}.jsonl`);

// What a message says, without the metadata a provider adds to each reply:
// a replayed reply must key the next call exactly as the live one did.
function said(m) {
  if (typeof m === "string" || Array.isArray(m) || !m?.type) return m;
  return { type: m.type, content: m.content, tool_calls: m.tool_calls?.map(({ name, args, id }) => ({ name, args, id })), tool_call_id: m.tool_call_id, name: m.name };
}
const keyOf = (request) => createHash("sha256").update(JSON.stringify(request)).digest("hex");

export async function openJournal(path) {
  const entries = new Map();
  for (const entry of await readLines(path)) entries.set(entry.key, entry);
  // A write that fails (a full or read-only disk) only stops journaling; the
  // run goes on, and flush answers with what went wrong.
  let writes = Promise.resolve();
  let lost = null;
  const stages = new Map();
  const tally = (stage, kind, entry, replayed) => {
    const s = stages.get(stage) ?? { stage, modelCalls: 0, dataCalls: 0, replayed: 0, tokensIn: 0, tokensOut: 0, usd: 0, priced: true, ms: 0 };
    s[kind === "data" ? "dataCalls" : "modelCalls"]++;
    if (replayed) s.replayed++;
    else {
      s.tokensIn += entry.tokensIn ?? 0;
      s.tokensOut += entry.tokensOut ?? 0;
      if (kind === "model" && entry.usd == null) s.priced = false;
      else if (kind === "model") s.usd += entry.usd;
      s.ms += entry.ms;
    }
    stages.set(stage, s);
  };
  return {
    path,
    // `keep(value)` says whether a result is worth replaying: an empty reply or
    // a timeout is asked again on the next try, not frozen.
    async remember(stage, kind, request, call, { keep = () => true, usage = () => ({}) } = {}) {
      const key = keyOf({ kind, ...request });
      const hit = entries.get(key);
      if (hit) {
        tally(stage, kind, hit, true);
        return hit.value;
      }
      const started = Date.now();
      const result = await call();
      const entry = { key, kind, stage, ms: Date.now() - started, ...usage(result), value: result };
      if (keep(result)) {
        entries.set(key, entry);
        writes = writes.then(() => appendLine(path, entry)).catch((error) => {
          lost ??= error;
        });
      }
      tally(stage, kind, entry, false);
      return result;
    },
    stages: () => [...stages.values()],
    flush: () => writes.then(() => lost),
  };
}

const identity = (model) => model.identity ?? { model: model.model ?? model.modelName ?? null };
// A provider's own cost when it reports one, else the list price of a model with one.
const tokens = (message, model) => {
  const tokensIn = message?.usage_metadata?.input_tokens ?? 0;
  const tokensOut = message?.usage_metadata?.output_tokens ?? 0;
  return { tokensIn, tokensOut, usd: message?.usd ?? message?.response_metadata?.usd ?? priceOf(model, tokensIn, tokensOut) };
};
// additional_kwargs carries what a provider needs back on the next turn, such
// as Gemini's signatures for its function calls.
const toAI = (stored) => (stored ? new AIMessage({ content: stored.content, tool_calls: stored.tool_calls ?? [], additional_kwargs: stored.additional_kwargs ?? {} }) : stored);
const storedAI = (m) => ({ content: m.content, tool_calls: m.tool_calls ?? [], additional_kwargs: m.additional_kwargs ?? {}, usage_metadata: m.usage_metadata, usd: m.response_metadata?.usd ?? null });
const answered = (m) => Boolean(m && ((typeof m.content === "string" ? m.content.trim() : m.content?.length) || m.tool_calls?.length));
// A tool turn that called no tool before any tool result came back is a
// refusal to gather, not an answer: a run stopped for it asks again when it
// continues instead of replaying the refusal.
const gathers = (m, input) => answered(m) && (m.tool_calls?.length > 0 || (Array.isArray(input) && input.some((x) => x.type === "tool")));

// A chat model whose calls go through the journal, under `stage`. It answers
// exactly as the model does, so the agents never know it is there.
function journaledModel(model, journal, stage) {
  const id = identity(model);
  const wrap = (target, extra, keep = answered) => ({
    async invoke(input, options) {
      const value = await journal.remember(stage, "model", { model: id, ...extra, input: typeof input === "string" ? input : input.map(said) },
        async () => storedAI(await target.invoke(input, options)), { keep: (m) => keep(m, input), usage: (m) => tokens(m, id.model) });
      return toAI(value);
    },
  });
  return {
    ...wrap(model, {}),
    identity: id, structuredMethod: model.structuredMethod, timeoutMs: model.timeoutMs,
    bindTools(tools) {
      return wrap(model.bindTools(tools), { tools: tools.map((t) => [t.name, t.description]) }, gathers);
    },
    withStructuredOutput(schema, options) {
      const structured = model.withStructuredOutput(schema, { ...options, includeRaw: true });
      return {
        async invoke(input, callOptions) {
          return journal.remember(stage, "model", { model: id, structured: options.name, input: typeof input === "string" ? input : input.map(said) },
            async () => {
              const { raw, parsed, parsingError } = await structured.invoke(input, callOptions);
              if (parsed == null && parsingError) throw parsingError;
              return { parsed: parsed ?? null, ...tokens(raw, id.model) };
            }, { keep: (r) => r.parsed != null, usage: (r) => ({ tokensIn: r.tokensIn, tokensOut: r.tokensOut, usd: r.usd }) }).then((r) => r.parsed);
        },
      };
    },
  };
}

// The data functions whose answers reach the agents; settling and symbol
// lookups stay live.
const CONTENT = ["stockData", "indicatorWindow", "snapshot", "bars", "companyNews", "globalNews", "macro", "fundamentals", "statement", "insider", "stocktwits", "reddit"];

function journaledData(data, journal, stage) {
  const out = { ...data };
  for (const fn of CONTENT) {
    if (typeof data[fn] === "function") out[fn] = (...args) => journal.remember(stage, "data", { fn, args }, () => data[fn](...args));
  }
  return out;
}

// The deps one graph node runs with: its models and data journaled under its
// name. Without a journal they are the deps as given.
export function forNode(deps, stage) {
  const { journal } = deps;
  if (!journal) return deps;
  return { ...deps, stage, quick: journaledModel(deps.quick, journal, stage), deep: journaledModel(deps.deep, journal, stage), data: journaledData(deps.data, journal, stage) };
}
