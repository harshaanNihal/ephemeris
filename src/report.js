// What a finished run leaves on disk (spec 03, 08): the original's state-log
// shape, the per-agent markdown tree and one complete report.

import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { MEANING, runRating, scoreWords } from "./agents/rating.js";
import { callOf, readCall, runDirs, writeCall } from "./calls.js";
import { knownUntil } from "./llm.js";

const SECTIONS = [
  ["I. Analyst Team Reports", "1_analysts", [
    ["Market Analyst", "market.md", ["market_report"]],
    ["Sentiment Analyst", "sentiment.md", ["sentiment_report"]],
    ["News Analyst", "news.md", ["news_report"]],
    ["Fundamentals Analyst", "fundamentals.md", ["fundamentals_report"]],
    ["Kronos Analyst", "kronos.md", ["kronos_report"]],
  ]],
  ["II. Research Team Decision", "2_research", [
    ["Bull Researcher", "bull.md", ["investment_debate_state", "bull_history"]],
    ["Bear Researcher", "bear.md", ["investment_debate_state", "bear_history"]],
    ["Research Manager", "manager.md", ["investment_plan"]],
  ]],
  ["III. Trading Team Plan", "3_trading", [["Trader", "trader.md", ["trader_investment_plan"]]]],
  ["IV. Risk Management Team Decision", "4_risk", [
    ["Aggressive Analyst", "aggressive.md", ["risk_debate_state", "aggressive_history"]],
    ["Conservative Analyst", "conservative.md", ["risk_debate_state", "conservative_history"]],
    ["Neutral Analyst", "neutral.md", ["risk_debate_state", "neutral_history"]],
  ]],
  ["V. Portfolio Manager Decision", "5_portfolio", [["Portfolio Manager", "decision.md", ["final_trade_decision"]]]],
];

export function runSettings(config, analysts) {
  return {
    version: "ephemeris 0.1.0",
    llm_provider: config.llmProvider,
    deep_think_provider: config.deepProvider || config.llmProvider,
    deep_think_llm: config.deepModel,
    quick_think_provider: config.quickProvider || config.llmProvider,
    quick_think_llm: config.quickModel,
    model_tiers: config.modelTiers,
    analysts,
    max_debate_rounds: config.maxDebateRounds,
    max_risk_discuss_rounds: config.maxRiskRounds,
    output_language: config.outputLanguage,
    holding_period_days: config.holdingPeriodDays,
    models_know_until: knownUntil(config.quickModel, config.deepModel, config.modelKnowledgeDate),
    nse_filings: config.nse,
  };
}

export const stateLog = (s, settings) => ({
  company_of_interest: s.company_of_interest,
  trade_date: s.trade_date,
  market_report: s.market_report,
  sentiment_report: s.sentiment_report,
  news_report: s.news_report,
  fundamentals_report: s.fundamentals_report,
  ...(s.kronos_forecast ? { kronos_report: s.kronos_report, kronos_forecast: s.kronos_forecast, ...(s.kronos_forecasts && { kronos_forecasts: s.kronos_forecasts }) } : {}),
  investment_debate_state: {
    bull_history: s.investment_debate_state.bull_history,
    bear_history: s.investment_debate_state.bear_history,
    history: s.investment_debate_state.history,
    current_response: s.investment_debate_state.current_response,
  },
  trader_investment_plan: s.trader_investment_plan,
  risk_debate_state: {
    aggressive_history: s.risk_debate_state.aggressive_history,
    conservative_history: s.risk_debate_state.conservative_history,
    neutral_history: s.risk_debate_state.neutral_history,
    history: s.risk_debate_state.history,
  },
  investment_plan: s.investment_plan,
  final_trade_decision: s.final_trade_decision,
  final_rating: runRating(s),
  run_settings: settings,
});

const at = (state, path) => path.reduce((v, k) => v?.[k], state);

const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });
const money = (n) => (n == null ? "not given" : inr.format(n));

// `outcome` is the run's score over the holding period, once it has traded.
function summary(call, outcome) {
  const { rating, plan: p } = call;
  const index = call.benchmark === "^BSESN" ? "Sensex" : "Nifty 50";
  const score = outcome ? scoreWords(call, outcome.raw, outcome.alpha, index) : "not yet";
  const chance = call.beatProbability == null ? "not given" : `${Math.round(call.beatProbability * 100)}% over ${call.horizonDays} sessions`;
  const row = [rating, MEANING[rating] ?? "no clear call", p.action ?? "not given", money(p.entry), money(p.stop), money(p.shortStop), money(p.target), p.timeFrame ?? "not given", chance, score];
  return [
    "## Summary", "",
    "| Rating | In plain words | Action | Entry | Stop | Short stop | Target | Time frame | Chance to beat the index | Score |",
    "|---|---|---|---|---|---|---|---|---|---|",
    `| ${row.map((c) => c.replace(/\|/g, "\\|")).join(" | ")} |`, "",
    outcome
      ? `Scored against the ${index} over ${outcome.days} trading days from the first close after the analysis date, settled ${outcome.resolved}.`
      : `The score compares the stock with the ${index} once its holding window has traded. \`ephemeris settle\` fills it in.`,
  ].join("\n");
}

// Puts the summary straight after the report's header, replacing an earlier
// one. Agent text further down may have its own "## Summary"; it is left alone.
function withSummary(report, block) {
  const first = report.indexOf("\n## ");
  if (first < 0) return `${report.trimEnd()}\n\n${block}\n`;
  const rest = report.startsWith("\n## Summary\n", first) ? report.indexOf("\n## ", first + 1) : first;
  return `${report.slice(0, first + 1)}${block}\n${rest < 0 ? "" : report.slice(rest)}`;
}

// Brings every saved report under resultsDir up to date: adds the summary to
// reports written before it existed and fills in each run's score over
// `days` once it has traded. Rerunning it changes nothing. Returns the files
// it rewrote.
// ponytail: reads every run on each pass; index the runs if this grows past a few hundred.
export async function refreshSummaries(resultsDir, outcomes, days) {
  const scored = new Map(outcomes.filter((o) => o.days === days).map((o) => [o.runId, o]));
  const changed = [];
  for await (const { id, dir } of runDirs(resultsDir)) {
    const path = join(dir, "complete_report.md");
    const call = await readCall(dir);
    const report = await readFile(path, "utf8").catch(() => null);
    if (!call || report == null) continue;
    const next = withSummary(report, summary(call, scored.get(id)));
    if (next !== report) {
      await writeFile(path, next);
      changed.push(path);
    }
  }
  return changed;
}

// The run's model calls in US dollars, null while any model has no known
// price. A replayed call costs nothing again.
export const runCost = ({ stages }) => (stages.every((s) => s.priced !== false) ? stages.reduce((sum, s) => sum + (s.usd ?? 0), 0) : null);

// What a run's model and data calls cost, from its journal: { sample, stages }.
export function usageLine({ stages }) {
  const sum = (k) => stages.reduce((s, x) => s + x[k], 0);
  const calls = sum("modelCalls");
  if (!calls) return null;
  const k = (n) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 1e5 ? 0 : 1)}k` : String(n));
  const top = stages.toSorted((a, b) => b.ms - a.ms)[0];
  const replayed = sum("replayed");
  const usd = runCost({ stages });
  return `${calls} model calls${replayed ? ` (${replayed} call${replayed === 1 ? "" : "s"} replayed from the journal)` : ""}, ${k(sum("tokensIn"))} tokens in and ${k(sum("tokensOut"))} out${usd == null ? "" : `, about $${usd.toFixed(2)} at API prices`}, ` +
    `${(sum("ms") / 60000).toFixed(1)} minutes of model and data time; the most in the ${top.stage} (${(top.ms / 60000).toFixed(1)} minutes)`;
}

// The run's files are written beside their place under a hidden name and
// moved in whole, so a run is saved complete or not at all; a hidden folder
// is never read as a run. A report written again to one folder (a sweep cell
// rerun) replaces it.
export async function writeReport(final, state, settings, toolLog = [], usage = null) {
  const dir = join(dirname(final), `.${basename(final)}.partial`);
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  const generated = new Date().toISOString();
  const call = { ...callOf(state, settings, generated), ...(usage && { sample: usage.sample, usd: runCost(usage) }) };
  const cost = usage && usageLine(usage);
  const sections = [];
  for (const [heading, folder, agents] of SECTIONS) {
    const written = agents.map(([agent, file, path]) => [agent, file, (at(state, path) ?? "").trim()]).filter(([, , text]) => text);
    if (!written.length) continue;
    await mkdir(join(dir, folder), { recursive: true });
    for (const [, file, text] of written) await writeFile(join(dir, folder, file), `${text}\n`);
    sections.push(`## ${heading}\n\n${written.map(([agent, , text]) => `### ${agent}\n${text}`).join("\n\n")}`);
  }
  const s = settings;
  const header = [
    `# Trading Analysis Report: ${state.company_of_interest}`, "",
    `- Analysis date: ${state.trade_date}`,
    `- Rating: ${call.rating}`,
    `- Generated: ${generated}`,
    `- ${s.version}: deep ${s.deep_think_provider} ${s.deep_think_llm}, quick ${s.quick_think_provider} ${s.quick_think_llm}, ${s.model_tiers} model split`,
    `- Analysts: ${s.analysts.join(", ")}; research debate rounds ${s.max_debate_rounds}, risk debate rounds ${s.max_risk_discuss_rounds}`,
    ...(state.memory_note ? [`- Memory log: ${state.memory_note}`] : []),
    ...(state.kronos_note ? [`- Kronos: ${state.kronos_note}`] : []),
    ...(cost ? [`- Cost: ${cost}. Sample ${usage.sample}.`] : []),
    "- Analysis only, not investment advice. No order was placed.",
  ].join("\n");
  await writeFile(join(dir, "complete_report.md"), `${header}\n\n${summary(call)}\n\n${sections.join("\n\n")}\n`);
  await writeCall(dir, call);
  await writeFile(join(dir, "state.json"), `${JSON.stringify(stateLog(state, settings), null, 2)}\n`);
  if (toolLog.length) await writeFile(join(dir, "tool_calls.log"), `${toolLog.join("\n")}\n`);
  if (usage) await writeFile(join(dir, "usage.json"), `${JSON.stringify(usage, null, 2)}\n`);
  await rename(dir, final).catch(async (error) => {
    if (error.code !== "ENOTEMPTY" && error.code !== "EEXIST") throw error;
    await rm(final, { recursive: true, force: true });
    await rename(dir, final);
  });
  return join(final, "complete_report.md");
}
