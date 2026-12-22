// The trading firm as a LangGraph.js graph (spec 02): analysts and the Memory
// Log in parallel, a join, the Bull/Bear debate, Research Manager, Trader, the
// three-way risk debate and the Portfolio Manager.

import { Annotation, END, START, StateGraph } from "@langchain/langgraph";
import { fundamentalsAnalyst, marketAnalyst, newsAnalyst, sentimentAnalyst } from "./agents/analysts.js";
import { instrumentContext } from "./agents/context.js";
import { kronosAnalyst } from "./agents/kronos.js";
import { aggressiveAnalyst, bearResearcher, bullResearcher, conservativeAnalyst, neutralAnalyst } from "./agents/debate.js";
import { portfolioManager, researchManager, trader } from "./agents/decision.js";
import { forNode } from "./journal.js";
import { modelFor } from "./llm.js";
import { loadCalls, loadOutcomes } from "./calls.js";
import { pastContext } from "./memory.js";
import { recordNote } from "./scorecard.js";
import { settle } from "./settle.js";
import { isHistorical } from "./pointintime.js";

export const ANALYSTS = {
  market: ["Market Analyst", marketAnalyst],
  sentiment: ["Sentiment Analyst", sentimentAnalyst],
  news: ["News Analyst", newsAnalyst],
  fundamentals: ["Fundamentals Analyst", fundamentalsAnalyst],
  // Off unless EPHEMERIS_KRONOS is on (docs/kronos.md).
  kronos: ["Kronos Analyst", kronosAnalyst],
};

const field = (initial) => Annotation({ reducer: (_, next) => next, default: () => initial });

const State = Annotation.Root({
  run: field(null),
  company_of_interest: field(""),
  trade_date: field(""),
  instrument_context: field(""),
  portfolio_context: field(""),
  market_report: field(""),
  sentiment_report: field(""),
  news_report: field(""),
  fundamentals_report: field(""),
  kronos_report: field(""),
  kronos_forecast: field(null),
  kronos_forecasts: field(null),
  kronos_note: field(""),
  investment_debate_state: field(null),
  investment_plan: field(""),
  trader_investment_plan: field(""),
  // The trader's and Portfolio Manager's structured output, null when the
  // agent fell back to free text; call.json is built from them.
  trader_proposal: field(null),
  portfolio_decision: field(null),
  risk_debate_state: field(null),
  final_trade_decision: field(""),
  final_rating: field(""),
  past_context: field(""),
  memory_note: field(""),
});

// Bull opens; each speaker adds one to the count; after max_debate_rounds turns
// each, the Research Manager judges (spec 02).
export function nextInDebate(state, rounds) {
  const d = state.investment_debate_state;
  if (d.count >= 2 * rounds) return "Research Manager";
  return d.current_response.startsWith("Bull") ? "Bear Researcher" : "Bull Researcher";
}

export function nextInRiskDebate(state, rounds) {
  const r = state.risk_debate_state;
  if (r.count >= 3 * rounds) return "Portfolio Manager";
  if (r.latest_speaker.startsWith("Aggressive")) return "Conservative Analyst";
  if (r.latest_speaker.startsWith("Conservative")) return "Neutral Analyst";
  return "Aggressive Analyst";
}

const memoryLog = (deps) => async (state) => {
  const { data, config } = deps;
  let note = "";
  try {
    const done = await settle({ config, data, quick: modelFor(deps, "reflection") });
    if (done.failed.length) note = `${done.failed.length} past decision(s) could not be settled this run and stay pending.`;
  } catch (error) {
    note = `Past decisions could not be settled this run (${error.message}); they stay pending.`;
  }
  let past = "";
  try {
    past = await pastContext(config.memoryLogPath, state.company_of_interest, { asOf: isHistorical(state.trade_date) ? state.trade_date : null });
  } catch (error) {
    note ||= `The memory log could not be read this run (${error.message}).`;
  }
  // The desk's own record leads the lessons once it has enough calls to say anything.
  try {
    const [calls, outcomes] = await Promise.all([loadCalls(config.resultsDir), loadOutcomes(config.outcomesPath)]);
    past = [recordNote(calls, outcomes, { asOf: state.trade_date, days: config.holdingPeriodDays, costBps: config.paperCostBps }), past].filter(Boolean).join("\n\n");
  } catch (error) {
    note ||= `The desk's record could not be read this run (${error.message}).`;
  }
  return { past_context: past, memory_note: note };
};

export function buildGraph(deps, analysts) {
  const { config } = deps;
  const g = new StateGraph(State);
  const first = [];
  for (const key of analysts) {
    const [name, make] = ANALYSTS[key];
    g.addNode(name, make(forNode(deps, name)));
    first.push(name);
  }
  const node = (name, make) => g.addNode(name, make(forNode(deps, name)));
  node("Memory Log", memoryLog);
  node("Bull Researcher", bullResearcher);
  node("Bear Researcher", bearResearcher);
  node("Research Manager", researchManager);
  node("Trader", trader);
  node("Aggressive Analyst", aggressiveAnalyst);
  node("Conservative Analyst", conservativeAnalyst);
  node("Neutral Analyst", neutralAnalyst);
  node("Portfolio Manager", portfolioManager);
  first.push("Memory Log");
  for (const name of first) g.addEdge(START, name);
  g.addEdge(first, "Bull Researcher");
  const debate = ["Bull Researcher", "Bear Researcher", "Research Manager"];
  for (const node of ["Bull Researcher", "Bear Researcher"]) {
    g.addConditionalEdges(node, (s) => nextInDebate(s, config.maxDebateRounds), debate);
  }
  g.addEdge("Research Manager", "Trader").addEdge("Trader", "Aggressive Analyst");
  const risk = ["Aggressive Analyst", "Conservative Analyst", "Neutral Analyst", "Portfolio Manager"];
  for (const node of risk.slice(0, 3)) {
    g.addConditionalEdges(node, (s) => nextInRiskDebate(s, config.maxRiskRounds), risk);
  }
  g.addEdge("Portfolio Manager", END);
  return g.compile();
}

export function initialState({ instrument, tradeDate, portfolioContext = "", config }) {
  return {
    run: { ...instrument, tradeDate, cacheDir: config.cacheDir, nse: config.nse },
    company_of_interest: instrument.symbol,
    trade_date: tradeDate,
    instrument_context: instrumentContext(instrument, tradeDate),
    portfolio_context: portfolioContext,
    investment_debate_state: { bull_history: "", bear_history: "", history: "", current_response: "", count: 0 },
    risk_debate_state: {
      aggressive_history: "", conservative_history: "", neutral_history: "", history: "", latest_speaker: "",
      current_aggressive_response: "", current_conservative_response: "", current_neutral_response: "", count: 0,
    },
  };
}

// Runs one analysis and returns the final state. `onEvent` hears each finished
// node, each tool call and each fallback warning.
export async function runAnalysis({ instrument, tradeDate, analysts, portfolioContext, deps }) {
  const graph = buildGraph(deps, analysts);
  let state = initialState({ instrument, tradeDate, portfolioContext, config: deps.config });
  const stream = await graph.stream(state, { streamMode: ["updates", "values"], recursionLimit: deps.config.recursionLimit });
  for await (const [mode, chunk] of stream) {
    if (mode === "values") state = chunk;
    else for (const node of Object.keys(chunk)) deps.onEvent({ type: "node", node });
  }
  return state;
}
