// Any chat model provider, per tier (spec 06): OpenAI-compatible providers
// through ChatOpenAI with their base URL, Anthropic and Google natively.

const OPENAI_COMPATIBLE = {
  openai: [undefined, "OPENAI_API_KEY"],
  openrouter: ["https://openrouter.ai/api/v1", "OPENROUTER_API_KEY"],
  deepseek: ["https://api.deepseek.com", "DEEPSEEK_API_KEY"],
  xai: ["https://api.x.ai/v1", "XAI_API_KEY"],
  groq: ["https://api.groq.com/openai/v1", "GROQ_API_KEY"],
  mistral: ["https://api.mistral.ai/v1", "MISTRAL_API_KEY"],
  nvidia: ["https://integrate.api.nvidia.com/v1", "NVIDIA_API_KEY"],
  kimi: ["https://api.moonshot.ai/v1", "MOONSHOT_API_KEY"],
  ollama: ["http://localhost:11434/v1", "OLLAMA_API_KEY"],
  "openai-compatible": [undefined, "OPENAI_COMPATIBLE_API_KEY"],
};
export const PROVIDERS = [...Object.keys(OPENAI_COMPATIBLE), "anthropic", "google", "claude-code"];
const KEYLESS = new Set(["ollama", "openai-compatible"]);

// [quick, deep] per provider: the first entries of TradingAgents' own model
// catalog (llm_clients/model_catalog.py MODEL_OPTIONS), and for OpenRouter the
// DeepSeek pair the user runs. A provider missing here needs both models named.
export const DEFAULT_MODELS = {
  openrouter: ["deepseek/deepseek-v4.1-flash", "deepseek/deepseek-v4-pro"],
  openai: ["gpt-6-luna", "gpt-6-sol"],
  anthropic: ["claude-sonnet-5-5", "claude-opus-5-5"],
  // The user's Claude subscription through the Claude Code CLI: Haiku gathers, Sonnet thinks.
  "claude-code": ["claude-haiku-5-5", "claude-sonnet-5-5"],
  google: ["gemini-3.8-flash", "gemini-3.8-flash"],
  deepseek: ["deepseek-flash", "deepseek-v4-pro"],
  xai: ["grok-4.6", "grok-4.6"],
  mistral: ["mistral-small-2603", "mistral-medium-2604"],
  kimi: ["kimi-k2.6", "kimi-k3"],
  ollama: ["qwen3:latest", "glm-4.7-flash:latest"],
};

// The last date each model can know about. OpenRouter states a training
// cutoff for some models; for the rest the day it listed the model is a safe
// bound, since a model knows nothing after its release. Checked against
// openrouter.ai/api/v1/models on 6 November 2026, where neither DeepSeek model
// states a cutoff. A model missing here leaves its calls' sample status
// unknown unless EPHEMERIS_MODEL_KNOWLEDGE_DATE gives one.
export const MODEL_KNOWLEDGE = {
  "deepseek/deepseek-v4.1-flash": "2026-09-10",
  "deepseek/deepseek-v4-pro": "2026-04-24",
  // Claude Opus 5.5 and Fable 5.2 state a knowledge cutoff of June 2026.
  "claude-opus-5-5": "2026-06-30",
  "claude-fable-5-2": "2026-06-30",
  // Neither states one here; both were on Anthropic's price list in October 2026.
  "claude-sonnet-5-5": "2026-10-31",
  "claude-haiku-5-5": "2026-10-31",
};

// US dollars per million tokens in and out, for the cost line of providers
// that do not report a cost themselves (Anthropic's list prices, October 2026).
export const MODEL_PRICES = {
  "claude-opus-5-5": [4, 20],
  "claude-sonnet-5-5": [2, 10],
  "claude-haiku-5-5": [0.1, 0.5],
};
export const priceOf = (model, tokensIn, tokensOut) => {
  const p = MODEL_PRICES[model];
  return p ? (tokensIn * p[0] + tokensOut * p[1]) / 1e6 : null;
};

// The later of a run's two models' dates; null while either is unknown.
export function knownUntil(quick, deep, override = null) {
  if (override) return override;
  const dates = [MODEL_KNOWLEDGE[quick], MODEL_KNOWLEDGE[deep]];
  return dates.every(Boolean) ? dates.sort().at(-1) : null;
}

// The subscription's usage limit is reached: every call fails the same way
// until it resets, so a batch stops instead of failing each stock in turn.
export class PlanLimitError extends Error {}
export const planLimitOf = (error) => (error instanceof PlanLimitError ? error : error?.cause ? planLimitOf(error.cause) : null);

export const defaultModel = (provider, tier) => DEFAULT_MODELS[provider]?.[tier === "quick" ? 0 : 1] ?? null;

// Which tier each role thinks with. "paper" follows the TradingAgents paper
// (arXiv:2412.20138, section 4): quick models fetch data, summarize and score,
// deep models analyse, write reports and decide, so the analysts' reports,
// both researchers, the trader and the two managers run on the deep model.
// The paper names no model for the risk team, which stays quick. "original"
// is the code's choice: the deep model for the two managers only.
export const MODEL_TIERS = {
  paper: { gather: "quick", analyst: "deep", researcher: "deep", trader: "deep", risk: "quick", manager: "deep", scorer: "quick", reflection: "quick" },
  original: { gather: "quick", analyst: "quick", researcher: "quick", trader: "quick", risk: "quick", manager: "deep", scorer: "quick", reflection: "quick" },
};

// The model one role uses, from the deps every agent receives.
export const modelFor = (deps, role) => deps[MODEL_TIERS[deps.config.modelTiers ?? "paper"][role]];

export async function chatModel(config, tier) {
  const provider = (config[`${tier}Provider`] || config.llmProvider).toLowerCase();
  const model = config[`${tier}Model`] || defaultModel(provider, tier);
  if (!model) throw new Error(`no default ${tier} model for ${provider}; set EPHEMERIS_${tier.toUpperCase()}_MODEL`);
  const baseURL = config[`${tier}BackendUrl`] || (provider === config.llmProvider ? config.backendUrl : undefined);
  const common = {
    model,
    ...(config.temperature != null && { temperature: config.temperature }),
    ...(config.maxRetries != null && { maxRetries: config.maxRetries }),
  };
  let chat;
  if (provider === "claude-code") {
    const { claudeCodeChat } = await import("./claudeCode.js");
    chat = claudeCodeChat({ model, effort: config[`${tier}Effort`], bin: config.claudeBin });
  } else if (provider === "anthropic") {
    const { ChatAnthropic } = await import("@langchain/anthropic");
    chat = new ChatAnthropic({ ...common, apiKey: process.env.ANTHROPIC_API_KEY, ...(config.maxTokens && { maxTokens: config.maxTokens }) });
    // LangChain's default forces a tool choice, which current Claude models refuse.
    chat.structuredMethod = "jsonSchema";
  } else if (provider === "google") {
    const { ChatGoogleGenerativeAI } = await import("@langchain/google-genai");
    chat = new ChatGoogleGenerativeAI({ ...common, apiKey: process.env.GOOGLE_API_KEY, ...(config.maxTokens && { maxOutputTokens: config.maxTokens }) });
  } else {
    const spec = OPENAI_COMPATIBLE[provider];
    if (!spec) throw new Error(`unknown LLM provider ${provider}; choose one of ${PROVIDERS.join(", ")}`);
    const url = baseURL || spec[0];
    if (provider === "openai-compatible" && !url) throw new Error("the openai-compatible provider needs EPHEMERIS_LLM_BACKEND_URL");
    const apiKey = process.env[spec[1]] || (KEYLESS.has(provider) ? "not-needed" : undefined);
    if (!apiKey) throw new Error(`${spec[1]} is not set; add it to .env`);
    const { ChatOpenAI } = await import("@langchain/openai");
    chat = new ChatOpenAI({ ...common, apiKey, configuration: url ? { baseURL: url } : undefined, ...(config.maxTokens && { maxTokens: config.maxTokens }) });
    // Models behind OpenAI-compatible endpoints support tool calling more widely
    // than JSON-schema output, so structured output is asked for that way.
    if (provider !== "openai") chat.structuredMethod = "functionCalling";
  }
  chat.timeoutMs = config.llmTimeoutMs;
  // What the run journal keys a call on, beside the messages (src/journal.js).
  chat.identity = { provider, model, temperature: config.temperature ?? null, maxTokens: config.maxTokens ?? null, baseURL: baseURL || OPENAI_COMPATIBLE[provider]?.[0] || null, ...(chat.effort && { effort: chat.effort }) };
  return chat;
}

// Every call carries a deadline: a reply that never comes is treated like an
// empty one instead of holding the run for many minutes (spec 08).
export const callOptions = (model) => ({ signal: AbortSignal.timeout(model.timeoutMs ?? 300_000) });
export const isTimeout = (error) => error?.name === "TimeoutError" || error?.name === "AbortError";

// Message text whether the provider returns a string or content parts.
export function textOf(message) {
  const { content } = message ?? {};
  if (typeof content === "string") return content;
  return (content ?? []).map((part) => (typeof part === "string" ? part : part.type === "text" ? part.text : "")).join("");
}

// One call, retried once when the reply is empty or late: the original accepted
// an empty debate turn and the next speaker argued against nothing (spec 08).
export async function invokeText(model, input) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const text = textOf(await model.invoke(input, callOptions(model))).trim();
      if (text) return text;
    } catch (error) {
      if (!isTimeout(error)) throw error;
    }
  }
  return "";
}

// Structured output when the provider gives it, one free-text call otherwise
// (spec 04).
export async function invokeStructured(model, schema, name, input, render, log = () => {}) {
  try {
    const method = model.structuredMethod;
    const structured = model.withStructuredOutput(schema, { name, ...(method && { method }) });
    const result = await structured.invoke(input, callOptions(model));
    if (result) return { text: render(result), value: result };
    log(`${name}: structured output returned nothing; retrying as free text`);
  } catch (error) {
    if (error instanceof PlanLimitError) throw error;
    log(`${name}: structured output ${isTimeout(error) ? "timed out" : `failed (${error.message.slice(0, 160)})`}; retrying as free text`);
  }
  return { text: await invokeText(model, input), value: null };
}
