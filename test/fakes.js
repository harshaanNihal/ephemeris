// A scripted chat model and data source, so the graph runs without a network.

import { AIMessage } from "@langchain/core/messages";

const STRUCTURED = {
  ResearchPlan: { recommendation: "Overweight", rationale: "Bull case on volume.", strategic_actions: "Add in two tranches." },
  TraderProposal: { action: "Buy", reasoning: "Plan says Overweight.", entry_price: "₹1,300.50", stop_loss: "5%", position_sizing: "4% of portfolio" },
  PortfolioDecision: { rating: "Overweight", view: "Outperform", executive_summary: "Add gradually.", investment_thesis: "Volume and MACD.", price_target: 1400, time_horizon: "3-6 months", beat_probability: 0.6 },
  SentimentReport: { overall_band: "Mildly Bullish", overall_score: 6, confidence: "low", narrative: "Few posts." },
};

const textOf = (input) => (typeof input === "string" ? input : JSON.stringify(input));

export function fakeModel({ empty = () => false, toolPlan = {} } = {}) {
  const calls = [];
  const model = {
    calls,
    async invoke(input) {
      const text = textOf(input);
      calls.push(text);
      if (empty(text)) return new AIMessage("");
      const speaker = text.match(/As the (\w+) Risk Analyst|You are a (Bull|Bear) Analyst/);
      return new AIMessage(speaker ? `argument from ${speaker[1] ?? speaker[2]}` : "**Rating**: Hold\n\nlesson text");
    },
    bindTools(tools) {
      const names = tools.map((t) => t.name);
      return {
        async invoke(messages) {
          const asked = messages.filter((m) => m.tool_calls?.length).length;
          const plan = toolPlan[names[0]] ?? [[{ name: names[0], args: { start_date: "2026-10-01", end_date: "2026-12-31", curr_date: "2026-12-31" } }]];
          if (asked < plan.length) return new AIMessage({ content: "", tool_calls: plan[asked].map((c, i) => ({ ...c, id: `call_${asked}_${i}` })) });
          return new AIMessage(`report using ${names.join(",")}`);
        },
      };
    },
    withStructuredOutput(_schema, { name, includeRaw }) {
      return {
        invoke: async (input) => {
          calls.push(`${name}:${textOf(input)}`);
          return includeRaw ? { raw: new AIMessage(""), parsed: STRUCTURED[name] } : STRUCTURED[name];
        },
      };
    },
  };
  return model;
}

export function fakeData(closes = {}) {
  const seen = [];
  const record = (name) => async (run, ...args) => (seen.push([name, ...args]), `${name} data`);
  return {
    seen,
    stockData: record("stockData"), indicatorWindow: record("indicatorWindow"), snapshot: record("snapshot"),
    companyNews: record("companyNews"), globalNews: async (...args) => (seen.push(["globalNews", ...args]), "global news"),
    macro: record("macro"), fundamentals: record("fundamentals"), statement: record("statement"), insider: record("insider"),
    stocktwits: record("stocktwits"), reddit: record("reddit"),
    closes: async (symbol, from, to) => (closes[symbol] ?? []).filter((b) => b.date >= from && b.date <= to),
  };
}
