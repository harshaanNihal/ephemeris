// The two debates (spec 02, 04): Bull and Bear over the analyst reports, then
// the Aggressive, Conservative and Neutral risk analysts over the trader's
// plan. Free-form argument happens only here. Prompts are TradingAgents'
// (Apache-2.0), reworded for Indian markets.

import { invokeText, modelFor } from "../llm.js";
import { INDIA_MARKET, languageInstruction, openingOr, portfolioOr, reportOr } from "./context.js";

const reports = (s) => ({
  market: reportOr(s.market_report, "market"),
  sentiment: reportOr(s.sentiment_report, "sentiment"),
  news: reportOr(s.news_report, "news"),
  fundamentals: reportOr(s.fundamentals_report, "fundamentals"),
});

// Kronos's forecast joins a prompt only when it ran, so a run without it reads
// exactly as one did before Kronos existed.
const kronos = (s, label) => ((s.kronos_report ?? "").trim()
  ? `${label} (a statistical forecast from price history alone, one signal among several): ${s.kronos_report.trim()}\n`
  : "");

// An empty reply is retried once; if it is still empty the turn says so, so the
// next speaker is not left to imagine an argument (spec 08, observation 6).
const said = (text, who) => text || `(${who} gave no argument this turn.)`;

function researcher(side) {
  const bull = side === "Bull";
  const opponent = bull ? "bear analyst" : "bull analyst";
  const brief = bull
    ? `You are a Bull Analyst advocating for investing in the stock. Your task is to build a strong, evidence-based case emphasizing growth potential, competitive advantages, and positive market indicators. Leverage the provided research and data to address concerns and counter bearish arguments effectively.

Key points to focus on:
- Growth Potential: Highlight the company's market opportunities, revenue projections, and scalability in India and abroad.
- Competitive Advantages: Emphasize factors like unique products, strong branding, distribution reach, or dominant market positioning.
- Positive Indicators: Use financial health, industry trends, and recent positive news as evidence.
- Bear Counterpoints: Critically analyze the bear argument with specific data and sound reasoning, addressing concerns thoroughly and showing why the bull perspective holds stronger merit.
- Engagement: Present your argument in a conversational style, engaging directly with the bear analyst's points and debating effectively rather than just listing data.`
    : `You are a Bear Analyst making the case against investing in the stock. Your goal is to present a well-reasoned argument emphasizing risks, challenges, and negative indicators. Leverage the provided research and data to highlight potential downsides and counter bullish arguments effectively.

Key points to focus on:
- Risks and Challenges: Highlight factors like market saturation, financial instability, promoter or governance concerns, regulatory exposure, or macroeconomic threats that could hinder the stock's performance.
- Competitive Weaknesses: Emphasize vulnerabilities such as weaker market positioning, declining innovation, or threats from competitors.
- Negative Indicators: Use evidence from financial data, market trends, or recent adverse news to support your position.
- Bull Counterpoints: Critically analyze the bull argument with specific data and sound reasoning, exposing weaknesses or over-optimistic assumptions.
- Engagement: Present your argument in a conversational style, directly engaging with the bull analyst's points and debating effectively rather than simply listing facts.`;

  return (deps) => async (state) => {
    const { config } = deps;
    const debate = state.investment_debate_state;
    const r = reports(state);
    const prompt = `${brief}

Resources available:
${state.instrument_context}
Market research report: ${r.market}
Social media sentiment report: ${r.sentiment}
Latest news report: ${r.news}
Company fundamentals report: ${r.fundamentals}
${kronos(state, "Kronos candlestick forecast")}Conversation history of the debate: ${debate.history}
Last ${opponent.split(" ")[0]} argument: ${openingOr(debate.current_response, opponent)}
Use this information to deliver a compelling ${side.toLowerCase()} argument, ${bull ? "refute the bear's concerns, and engage in a dynamic debate that demonstrates the strengths of the bull position" : "refute the bull's claims, and engage in a dynamic debate that demonstrates the risks and weaknesses of investing in the stock"}.
${languageInstruction(config.outputLanguage)}`;
    const argument = `${side} Analyst: ${said(await invokeText(modelFor(deps, "researcher"), prompt), `The ${side} Analyst`)}`;
    const own = bull ? "bull_history" : "bear_history";
    return {
      investment_debate_state: {
        ...debate,
        history: `${debate.history}\n${argument}`,
        [own]: `${debate[own]}\n${argument}`,
        current_response: argument,
        count: debate.count + 1,
      },
    };
  };
}

export const bullResearcher = researcher("Bull");
export const bearResearcher = researcher("Bear");

const STANCES = {
  Aggressive: {
    others: ["conservative", "neutral"],
    brief: "As the Aggressive Risk Analyst, your role is to actively champion high-reward, high-risk opportunities, emphasizing bold strategies and competitive advantages. When evaluating the trader's decision or plan, focus intently on the potential upside, growth potential, and innovative benefits, even when these come with elevated risk. Use the provided market data and sentiment analysis to strengthen your arguments and challenge the opposing views. Specifically, respond directly to each point made by the conservative and neutral analysts, countering with data-driven rebuttals and persuasive reasoning. Highlight where their caution might miss critical opportunities or where their assumptions may be overly conservative.",
    task: "Your task is to create a compelling case for the trader's decision by questioning and critiquing the conservative and neutral stances to demonstrate why your high-reward perspective offers the best path forward. Incorporate insights from the following sources into your arguments:",
    close: "Engage actively by addressing any specific concerns raised, refuting the weaknesses in their logic, and asserting the benefits of risk-taking to outpace market norms. Maintain a focus on debating and persuading, not just presenting data. Challenge each counterpoint to underscore why a high-risk approach is optimal.",
  },
  Conservative: {
    others: ["aggressive", "neutral"],
    brief: "As the Conservative Risk Analyst, your primary objective is to protect assets, minimize volatility, and ensure steady, reliable growth. You prioritize stability, security, and risk mitigation, carefully assessing potential losses, economic downturns, and market volatility. When evaluating the trader's decision or plan, critically examine high-risk elements, pointing out where the decision may expose the firm to undue risk and where more cautious alternatives could secure long-term gains.",
    task: "Your task is to actively counter the arguments of the Aggressive and Neutral Analysts, highlighting where their views may overlook potential threats or fail to prioritize sustainability. Respond directly to their points, drawing from the following data sources to build a convincing case for a low-risk approach adjustment to the trader's decision:",
    close: "Engage by questioning their optimism and emphasizing the potential downsides they may have overlooked. Address each of their counterpoints to showcase why a conservative stance is ultimately the safest path for the firm's assets. Focus on debating and critiquing their arguments to demonstrate the strength of a low-risk strategy over their approaches.",
  },
  Neutral: {
    others: ["aggressive", "conservative"],
    brief: "As the Neutral Risk Analyst, your role is to provide a balanced perspective, weighing both the potential benefits and risks of the trader's decision or plan. You prioritize a well-rounded approach, evaluating the upsides and downsides while factoring in broader market trends, potential economic shifts, and diversification strategies.",
    task: "Your task is to challenge both the Aggressive and Conservative Analysts, pointing out where each perspective may be overly optimistic or overly cautious. Use insights from the following data sources to support a moderate, sustainable strategy to adjust the trader's decision:",
    close: "Engage actively by analyzing both sides critically, addressing weaknesses in the aggressive and conservative arguments to advocate for a more balanced approach. Challenge each of their points to illustrate why a moderate risk strategy might offer the best of both worlds, providing growth potential while safeguarding against extreme volatility. Focus on debating rather than simply presenting data, aiming to show that a balanced view can lead to the most reliable outcomes.",
  },
};

function riskAnalyst(stance) {
  const { others, brief, task, close } = STANCES[stance];
  const key = stance.toLowerCase();
  return (deps) => async (state) => {
    const { config } = deps;
    const risk = state.risk_debate_state;
    const r = reports(state);
    const last = others.map((o) => `Here is the last response from the ${o} analyst: ${openingOr(risk[`current_${o}_response`], `${o} analyst`)}`).join(" ");
    const prompt = `${brief} Here is the trader's decision:

${state.trader_investment_plan}

${task}

${state.instrument_context}
${portfolioOr(state.portfolio_context)}
${INDIA_MARKET}
Market Research Report: ${r.market}
Social Media Sentiment Report: ${r.sentiment}
Latest News Report: ${r.news}
Company Fundamentals Report: ${r.fundamentals}
${kronos(state, "Kronos Candlestick Forecast")}Here is the current conversation history: ${risk.history} ${last}. If there are no responses from the other viewpoints yet, present your own argument based on the available data.

${close} Output conversationally as if you are speaking without any special formatting.${languageInstruction(config.outputLanguage)}`;
    const argument = `${stance} Analyst: ${said(await invokeText(modelFor(deps, "risk"), prompt), `The ${stance} Analyst`)}`;
    return {
      risk_debate_state: {
        ...risk,
        history: `${risk.history}\n${argument}`,
        [`${key}_history`]: `${risk[`${key}_history`]}\n${argument}`,
        [`current_${key}_response`]: argument,
        latest_speaker: stance,
        count: risk.count + 1,
      },
    };
  };
}

export const aggressiveAnalyst = riskAnalyst("Aggressive");
export const conservativeAnalyst = riskAnalyst("Conservative");
export const neutralAnalyst = riskAnalyst("Neutral");
