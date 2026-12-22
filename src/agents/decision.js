// The three agents whose output is a decision (spec 04): the Research Manager
// judges the research debate, the Trader turns the plan into a proposal, and
// the Portfolio Manager makes the call. Prompts are TradingAgents'
// (Apache-2.0), reworded for Indian markets.

import { invokeStructured, modelFor } from "../llm.js";
import { INDIA_MARKET, languageInstruction, NO_EXTERNAL_TOOLS, portfolioOr } from "./context.js";
import { parseRating, REVIEW } from "./rating.js";
import { indexName } from "../india.js";
import {
  chanceLabel, portfolioDecision, renderPortfolioDecision, renderResearchPlan, renderTraderProposal, ResearchPlan, TraderProposal,
} from "./schemas.js";

const CONFLICT = "The debate always contains conflicting arguments; deciding which side is stronger is the job, so conflict alone is not a reason to Hold. " +
  "Commit to the side with the stronger case, sized by how decisively it wins. Choose Hold only when the evidence is still balanced after that weighing, " +
  "or too thin to support a call; do not manufacture a direction to appear decisive.";

const warn = (onEvent, agent) => (text) => onEvent({ type: "warn", agent, text });

export const researchManager = (deps) => async (state) => {
  const { config, onEvent } = deps;
  const debate = state.investment_debate_state;
  const prompt = `As the Research Manager and debate facilitator, your role is to critically evaluate this round of debate and deliver a clear, actionable investment plan for the trader.

${state.instrument_context}

---

**Rating Scale** (use exactly one):
- **Buy**: Strong conviction in the bull thesis; recommend taking or growing the position
- **Overweight**: Constructive view; recommend gradually increasing exposure
- **Hold**: Balanced view; recommend maintaining the current position
- **Underweight**: Cautious view; recommend trimming exposure
- **Sell**: Strong conviction in the bear thesis; recommend exiting or avoiding the position

${CONFLICT} Weigh the bull and bear cases on their merits, independent of which side spoke first or last.

---

**Debate History:**
${debate.history}

## Output

Write these sections, in this order, starting with the recommendation on its own line:

- **Recommendation**: exactly one of Buy / Overweight / Hold / Underweight / Sell
- **Rationale**: which arguments decided it
- **Strategic Actions**: concrete steps for the trader, sized against a standard allocation

${NO_EXTERNAL_TOOLS}${languageInstruction(config.outputLanguage)}`;
  const { text } = await invokeStructured(modelFor(deps, "manager"), ResearchPlan, "ResearchPlan", prompt, renderResearchPlan, warn(onEvent, "Research Manager"));
  return { investment_plan: text, investment_debate_state: { ...debate, current_response: text } };
};

export const trader = (deps) => async (state) => {
  const { config, onEvent } = deps;
  const market = (state.market_report ?? "").trim();
  const grounding = market
    ? "Ground concrete price levels (entry, stop-loss, position sizing) in the technical market report's price structure: current price, support/resistance, ATR, and volatility; use the research plan for direction and strategy. "
    : "";
  const messages = [
    {
      role: "system",
      content: "You are a trading agent analyzing market data to make investment decisions for an Indian equity. Based on your analysis, provide a specific recommendation to buy, sell, or hold. " +
        grounding +
        "State entry price and stop-loss as absolute price levels in rupees (for example 1307.5), never a percentage or a range; convert a percentage distance to the price level it implies, or omit the field if you cannot state a number. " +
        "The stop-loss protects the shares held after the trade, so it sits below entry; for a Sell it is the stop on what the trim leaves. A short's stop, above entry, goes in short_stop, and only if you also propose an intraday or F&O short. " +
        `${INDIA_MARKET} ${NO_EXTERNAL_TOOLS}${languageInstruction(config.outputLanguage)}`,
    },
    {
      role: "user",
      content: `Here is the research team's investment plan for ${state.company_of_interest}. ${state.instrument_context}\n\n` +
        (market ? `Technical Market Report:\n${market}\n\n` : "") +
        `${portfolioOr(state.portfolio_context)}\n\nProposed Investment Plan:\n${state.investment_plan}\n\nMake an informed, strategic trading decision.\n\n## Output\n\n` +
        "Write these sections, in this order, starting with the action on its own line:\n\n" +
        "- **Action**: exactly one of Buy / Hold / Sell. A research recommendation of Overweight is a Buy and Underweight is a Sell, sized by how strong the case is; conflict alone is not a Hold.\n" +
        "- **Reasoning**: why, against the plan and the price structure\n" +
        "- **Entry Price**, **Stop Loss**, **Position Sizing**: when you can state them\n" +
        "- **Short Stop**: only if you also propose an intraday or F&O short",
    },
  ];
  const { text, value } = await invokeStructured(modelFor(deps, "trader"), TraderProposal, "TraderProposal", messages, renderTraderProposal, warn(onEvent, "Trader"));
  return { trader_investment_plan: text, trader_proposal: value };
};

export const portfolioManager = (deps) => async (state) => {
  const { config, onEvent } = deps;
  const risk = state.risk_debate_state;
  const odds = { days: config.holdingPeriodDays, index: indexName(state.company_of_interest) };
  const lessons = state.past_context ? `- Lessons from prior decisions and outcomes:\n${state.past_context}\n` : "";
  const prompt = `As the Portfolio Manager, synthesize the risk analysts' debate and deliver the final trading decision.

${state.instrument_context}

${portfolioOr(state.portfolio_context)}

${INDIA_MARKET}

---

**Rating Scale** (use exactly one):
- **Buy**: Strong conviction to enter or add to position
- **Overweight**: Favorable outlook, gradually increase exposure
- **Hold**: Maintain current position, no action needed
- **Underweight**: Reduce exposure, take partial profits
- **Sell**: Exit position or avoid entry

**Context:**
- Research Manager's investment plan: **${state.investment_plan}**
- Trader's transaction proposal: **${state.trader_investment_plan}**
${lessons}
**Risk Analysts Debate History:**
${risk.history}

---

Ground every conclusion in specific evidence from the analysts. The risk debate always contains conflicting stances; deciding which is stronger is the job, so conflict alone is not a reason to Hold. Commit to the stronger case, sized by how decisively it wins. Choose Hold only when the evidence is still balanced after that weighing, or too thin to support a call; do not force a direction to appear decisive. Weigh the analysts on their merits, independent of speaking order.

## Output

Write these sections, in this order, starting with the rating on its own line:

- **Rating**: exactly one of Buy / Overweight / Hold / Underweight / Sell
- **View**: exactly one of Outperform / In line / Underperform: what you expect the stock to do against the ${odds.index} over the next ${odds.days} trading days, apart from the rating. The rating is what this account should do; the view is your forecast of the price, and it is what your record is scored on. A Sell on a stock the account does not hold says stay out, and its view can still be In line
- **Executive Summary**: the call and how to act on it
- **Investment Thesis**: the evidence that decided it, and what would change it
- **${chanceLabel(odds)}**: from 0 to 1, the chance the stock beats the ${odds.index} over the next ${odds.days} trading days from the next session's close; it should agree with the view

${NO_EXTERNAL_TOOLS}${languageInstruction(config.outputLanguage)}`;
  const { text, value } = await invokeStructured(modelFor(deps, "manager"), portfolioDecision(odds), "PortfolioDecision", prompt, (d) => renderPortfolioDecision(d, odds), warn(onEvent, "Portfolio Manager"));
  // The typed rating is the decision; read back from text, a rating the thesis
  // quotes could replace it.
  return {
    final_trade_decision: text,
    portfolio_decision: value,
    final_rating: value ? value.rating : text ? parseRating(text) : REVIEW,
    risk_debate_state: { ...risk, latest_speaker: "Judge" },
  };
};
