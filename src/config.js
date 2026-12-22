// Every option and its default (spec 06, ported). EPHEMERIS_* environment
// variables override them; a value that does not parse fails at startup.

import { homedir } from "node:os";
import { join } from "node:path";
import { defaultModel, MODEL_TIERS } from "./llm.js";

const EFFORTS = ["low", "medium", "high", "xhigh", "max"];

const GLOBAL_NEWS_QUERIES = [
  "RBI monetary policy repo rate",
  "Nifty Sensex stock market outlook",
  "India inflation CPI WPI",
  "FII DII flows Indian equities",
  "rupee dollar crude oil India",
  "India GDP fiscal deficit budget",
  "US Federal Reserve rates global markets",
];

function number(env, name, fallback, { integer = false, min = -Infinity } = {}) {
  const raw = env[name];
  if (raw == null || raw === "") return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || (integer && !Number.isInteger(n)) || n < min) throw new Error(`${name} must be ${integer ? "an integer" : "a number"}${min > -Infinity ? ` >= ${min}` : ""}, got ${raw}`);
  return n;
}

function oneOf(env, name, allowed, fallback) {
  const raw = (env[name] ?? "").trim().toLowerCase();
  if (!raw) return fallback;
  if (!allowed.includes(raw)) throw new Error(`${name} must be one of ${allowed.join(", ")}, got ${env[name]}`);
  return raw;
}

function date(env, name) {
  const raw = (env[name] ?? "").trim();
  if (!raw) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw) || Number.isNaN(Date.parse(raw))) throw new Error(`${name} must be a date as YYYY-MM-DD, got ${raw}`);
  return raw;
}

function kronosModels(raw) {
  const names = String(raw ?? "").toLowerCase().split(",").map((s) => s.trim()).filter(Boolean);
  if (names.some((n) => !["small", "base", "mini"].includes(n))) throw new Error(`EPHEMERIS_KRONOS_MODEL must be small, base or mini, or several joined by commas, got ${raw}`);
  return names.length ? names.join(",") : "small";
}

function flag(env, name, fallback = false) {
  const raw = (env[name] ?? "").trim().toLowerCase();
  if (!raw) return fallback;
  if (["0", "off", "false", "no"].includes(raw)) return false;
  if (["1", "on", "true", "yes"].includes(raw)) return true;
  throw new Error(`${name} must be on or off, got ${env[name]}`);
}

// A backtest sweep keeps its own runs, memory log and records under
// results/backtest/<id>, so it never floods the live ones.
export function sweepConfig(config, id) {
  const dir = join(config.resultsDir, "backtest", id);
  return {
    ...config, resultsDir: dir, memoryLogPath: join(dir, "trading_memory.md"),
    kronosLogPath: join(dir, "kronos_log.jsonl"), outcomesPath: join(dir, "outcomes.jsonl"), levelsPath: join(dir, "levels.jsonl"),
  };
}

export function loadConfig(env = process.env) {
  const home = env.EPHEMERIS_HOME || join(homedir(), ".ephemeris");
  const config = {
    home,
    resultsDir: env.EPHEMERIS_RESULTS_DIR || join(home, "results"),
    cacheDir: env.EPHEMERIS_CACHE_DIR || join(home, "cache"),
    memoryLogPath: env.EPHEMERIS_MEMORY_LOG_PATH || join(home, "memory", "trading_memory.md"),
    kronosLogPath: env.EPHEMERIS_KRONOS_LOG_PATH || join(home, "memory", "kronos_log.jsonl"),
    outcomesPath: env.EPHEMERIS_OUTCOMES_PATH || join(home, "memory", "outcomes.jsonl"),
    levelsPath: join(home, "memory", "levels.jsonl"),
    paperLedgerPath: env.EPHEMERIS_PAPER_LEDGER_PATH || join(home, "paper", "ledger.json"),
    watchlistPath: join(home, "watchlist.json"),

    llmProvider: (env.EPHEMERIS_LLM_PROVIDER || "openrouter").toLowerCase(),
    quickProvider: env.EPHEMERIS_QUICK_PROVIDER?.toLowerCase() || null,
    deepProvider: env.EPHEMERIS_DEEP_PROVIDER?.toLowerCase() || null,
    backendUrl: env.EPHEMERIS_LLM_BACKEND_URL || null,
    quickBackendUrl: env.EPHEMERIS_QUICK_BACKEND_URL || null,
    deepBackendUrl: env.EPHEMERIS_DEEP_BACKEND_URL || null,
    temperature: number(env, "EPHEMERIS_TEMPERATURE", null, { min: 0 }),
    maxRetries: number(env, "EPHEMERIS_LLM_MAX_RETRIES", null, { integer: true, min: 0 }),
    maxTokens: number(env, "EPHEMERIS_MAX_TOKENS", null, { integer: true, min: 1 }),
    llmTimeoutMs: number(env, "EPHEMERIS_LLM_TIMEOUT_MS", 300_000, { integer: true, min: 1000 }),
    // The Claude Code CLI the claude-code provider runs; launchd and cron need its full path.
    claudeBin: env.EPHEMERIS_CLAUDE_BIN || "claude",
    // How hard each tier thinks on claude-code. Medium for both since 12
    // November 2026: high on the deep tier spent the 5-hour plan window on
    // two dozen stocks.
    quickEffort: oneOf(env, "EPHEMERIS_QUICK_EFFORT", EFFORTS, "medium"),
    deepEffort: oneOf(env, "EPHEMERIS_DEEP_EFFORT", EFFORTS, "medium"),
    modelTiers: oneOf(env, "EPHEMERIS_MODEL_TIERS", Object.keys(MODEL_TIERS), "paper"),
    outputLanguage: env.EPHEMERIS_OUTPUT_LANGUAGE || "English",
    // The last date the models can know about, when MODEL_KNOWLEDGE (llm.js)
    // does not list them: a backtest dated after it is out of sample.
    modelKnowledgeDate: date(env, "EPHEMERIS_MODEL_KNOWLEDGE_DATE"),

    maxDebateRounds: number(env, "EPHEMERIS_MAX_DEBATE_ROUNDS", 1, { integer: true, min: 1 }),
    maxRiskRounds: number(env, "EPHEMERIS_MAX_RISK_ROUNDS", 1, { integer: true, min: 1 }),
    maxToolRounds: number(env, "EPHEMERIS_MAX_TOOL_ROUNDS", 20, { integer: true, min: 1 }),
    recursionLimit: 100,

    newsArticleLimit: 20,
    globalNewsLimit: 10,
    globalNewsLookbackDays: 7,
    globalNewsQueries: GLOBAL_NEWS_QUERIES,
    nse: flag(env, "EPHEMERIS_NSE"),

    // The Kronos forecast analyst, a local sidecar (docs/kronos.md); off unless turned on.
    kronos: flag(env, "EPHEMERIS_KRONOS"),
    kronosUrl: env.EPHEMERIS_KRONOS_URL || "http://127.0.0.1:4901",
    kronosDir: env.EPHEMERIS_KRONOS_DIR || join(homedir(), "workspace", "Kronos"),
    // One model, or several to track side by side (base,small); the first is drawn.
    kronosModel: kronosModels(env.EPHEMERIS_KRONOS_MODEL),
    kronosHorizon: number(env, "EPHEMERIS_KRONOS_HORIZON", 5, { integer: true, min: 1 }),
    kronosSamples: number(env, "EPHEMERIS_KRONOS_SAMPLES", 20, { integer: true, min: 2 }),

    holdingPeriodDays: number(env, "EPHEMERIS_HOLDING_PERIOD_DAYS", 5, { integer: true, min: 1 }),
    // The daily run covers the watchlist once every this many sessions
    // (runWatchlist in src/run.js); 1 runs every stock every day.
    dailyCycle: number(env, "EPHEMERIS_DAILY_CYCLE", 5, { integer: true, min: 1 }),
    // How many backtest cells run at once; cells that could share a lesson
    // still wait for each other (src/backtest.js runBacktest).
    sweepConcurrency: number(env, "EPHEMERIS_SWEEP_CONCURRENCY", 3, { integer: true, min: 1 }),
    benchmark: env.EPHEMERIS_BENCHMARK || null,

    // A Mac notification when a run finishes or stops (src/notify.js).
    notify: flag(env, "EPHEMERIS_NOTIFY", true),

    paperCapital: number(env, "EPHEMERIS_PAPER_CAPITAL", 1_000_000, { min: 1 }),
    paperCostBps: number(env, "EPHEMERIS_PAPER_COST_BPS", 12, { min: 0 }),
    // The most of a session's traded shares one paper order may take.
    paperMaxVolumeShare: number(env, "EPHEMERIS_PAPER_MAX_VOLUME_SHARE", 0.1, { min: 0.001 }),
    // The Sharpe ratio's risk-free rate: India's 91-day T-bill, about 5.5% in late 2026.
    riskFreeRate: number(env, "EPHEMERIS_RISK_FREE_RATE", 0.055, { min: 0 }),
  };
  // Every call is scored over the holding period, and over a month and a
  // quarter of sessions too, to show whether what it saw lasted.
  config.outcomeHorizons = [...new Set([config.holdingPeriodDays, 21, 63])].sort((a, b) => a - b);
  // A model not named defaults to the tier's provider's own default.
  config.quickModel = env.EPHEMERIS_QUICK_MODEL || defaultModel(config.quickProvider || config.llmProvider, "quick");
  config.deepModel = env.EPHEMERIS_DEEP_MODEL || defaultModel(config.deepProvider || config.llmProvider, "deep");
  // A risk debate of N rounds plus the research debate must fit the step limit.
  const steps = 1 + 2 * config.maxDebateRounds + 2 + 3 * config.maxRiskRounds + 1;
  if (steps >= config.recursionLimit) throw new Error(`debate rounds need more than ${config.recursionLimit} graph steps`);
  return config;
}
