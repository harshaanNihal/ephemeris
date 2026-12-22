// Structured outputs for the decision agents and the Sentiment Analyst, and
// the markdown each one is rendered to (spec 04). Field descriptions double as
// the model's output instructions.

import { z } from "zod";
import { RATINGS, VIEWS } from "./rating.js";

const rating = (what) => z.enum(RATINGS).describe(
  `${what}. Exactly one of Buy / Overweight / Hold / Underweight / Sell. Conflicting arguments alone are not a reason ` +
  "to Hold: commit to the stronger side, sized by how decisively it wins. Choose Hold only when the evidence is still " +
  "balanced after weighing, or too thin to support a call.");

// Prices arrive as numbers, placeholders ("N/A"), percentages ("15%"), ranges
// ("1,250-1,300") or formatted strings ("₹1,307.90"). Only a single number is a price.
const price = (description) => z.union([z.number(), z.string(), z.null()]).optional().describe(description);

export function toPrice(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!text || text.endsWith("%")) return null;
  const cleaned = text.replace(/^(₹|rs\.?|inr)\s*/i, "").replace(/,/g, "").trim();
  return /^-?\d+(\.\d+)?$/.test(cleaned) ? Number(cleaned) : null;
}

const shown = (v) => (v == null || v === "" ? "not provided" : v);

// Models sometimes double-escape newlines inside a structured reply, leaving a
// literal \n in the report; they are paragraph breaks.
const prose = (text) => String(text ?? "").replace(/\\n/g, "\n");

export const ResearchPlan = z.object({
  recommendation: rating("The investment recommendation"),
  rationale: z.string().describe("Conversational summary of the key points from both sides of the debate, ending with which arguments led to the recommendation."),
  strategic_actions: z.string().describe("Concrete steps for the trader, with sizing guidance relative to a standard allocation. The research team does not see the caller's holdings."),
});

export const renderResearchPlan = (p) =>
  [`**Recommendation**: ${p.recommendation}`, "", `**Rationale**: ${prose(p.rationale)}`, "", `**Strategic Actions**: ${prose(p.strategic_actions)}`].join("\n");

export const TraderProposal = z.object({
  action: z.enum(["Buy", "Hold", "Sell"]).describe("The transaction direction. Exactly one of Buy / Hold / Sell. Sell means exit or avoid; a retail account cannot hold an overnight short in Indian cash equities."),
  reasoning: z.string().describe("The case for this action, anchored in the analysts' reports and the research plan. Two to four sentences."),
  entry_price: price("Optional entry price as an absolute number in rupees (e.g. 1307.5), never a percentage or a range."),
  stop_loss: price("Optional stop-loss on the shares held after this trade (a Buy's position, a Hold, or what a Sell's trim leaves), below the entry price. An absolute price in rupees (e.g. 1229), never a percentage; convert a percentage distance to the price it implies, or omit it. Omit it on a full exit."),
  short_stop: price("Only if you also propose a short: the price above entry at which the short is covered, in rupees. A retail cash account cannot hold a short overnight, so a short here is an intraday or F&O trade. Omit it otherwise."),
  position_sizing: z.string().nullable().optional().describe("Optional sizing guidance, e.g. '5% of portfolio'."),
});

// A stop on shares held sits below entry and a short's stop above it; one on
// the wrong side is the other kind put in the wrong field, and is dropped.
export function traderLevels(p) {
  const entry = toPrice(p.entry_price);
  const keep = (stop, onRightSide) => (stop != null && entry != null && !onRightSide(stop) ? null : stop);
  return { entry, stop: keep(toPrice(p.stop_loss), (stop) => stop < entry), shortStop: keep(toPrice(p.short_stop), (stop) => stop > entry) };
}

export function renderTraderProposal(p) {
  const { entry, stop, shortStop } = traderLevels(p);
  return [
    `**Action**: ${p.action}`, "", `**Reasoning**: ${prose(p.reasoning)}`, "",
    `**Entry Price**: ${shown(entry)}`, "", `**Stop Loss**: ${shown(stop)}`, "",
    `**Short Stop**: ${shown(shortStop)}`, "",
    `**Position Sizing**: ${shown(p.position_sizing)}`, "", `FINAL TRANSACTION PROPOSAL: **${p.action.toUpperCase()}**`,
  ].join("\n");
}

// The Portfolio Manager's chance that the stock beats its index, read as a
// fraction. Models write it as 0.62, 62 or "62%"; anything else is no answer.
export function toProbability(value) {
  const text = typeof value === "string" ? value.trim() : "";
  const n = typeof value === "number" ? value : text ? Number(text.replace(/%$/, "")) : NaN;
  if (!Number.isFinite(n)) return null;
  const p = text.endsWith("%") || n > 1 ? n / 100 : n;
  return p >= 0 && p <= 1 ? p : null;
}

// `odds` is the window the call is scored on: { days, index }. The chance of
// beating the index over it is a Ephemeris addition, not the paper's: it is
// what makes a call checkable for calibration.
export const portfolioDecision = (odds) => z.object({
  rating: rating("The final position rating, picked from the risk analysts' debate"),
  view: z.enum(VIEWS).describe(
    `Your forecast, apart from the rating: whether the stock beats the ${odds.index} over the next ${odds.days} trading days from the next session's close (Outperform), lags it (Underperform), or is too close to call (In line). ` +
    "The rating says what this account should do with its book and its risk; the view says what you expect the price to do. They can differ: a Sell on a stock the account does not hold means stay out, and its view can still be In line."),
  executive_summary: z.string().describe("A concise action plan covering entry strategy, position sizing, key risk levels in rupees, and time horizon. Two to four sentences."),
  investment_thesis: z.string().describe("Detailed reasoning anchored in specific evidence from the analysts' debate. If prior lessons are in the prompt, incorporate them."),
  price_target: price("Optional target price in rupees."),
  time_horizon: z.string().nullable().optional().describe("Optional recommended holding period, e.g. '3-6 months'."),
  beat_probability: z.union([z.number(), z.string(), z.null()]).optional().describe(
    `The chance, from 0 to 1, that the stock beats the ${odds.index} over the next ${odds.days} trading days from the next session's close. ` +
    "0.5 means no edge either way. It is your forecast and agrees with the view, not the rating: above 0.5 for Outperform, below 0.5 for Underperform, near 0.5 for In line."),
});

export const chanceLabel = (odds) => `Chance to beat the ${odds.index} over ${odds.days} sessions`;
const percent = (p) => (p == null ? "not provided" : `${Math.round(p * 100)}%`);

export const renderPortfolioDecision = (d, odds) => [
  `**Rating**: ${d.rating}`, "", `**View**: ${d.view ? `${d.view} against the ${odds.index} over ${odds.days} sessions` : "not provided"}`, "", `**Executive Summary**: ${prose(d.executive_summary)}`, "",
  `**Investment Thesis**: ${prose(d.investment_thesis)}`, "", `**Price Target**: ${shown(toPrice(d.price_target))}`, "",
  `**Time Horizon**: ${shown(d.time_horizon)}`, "", `**${chanceLabel(odds)}**: ${percent(toProbability(d.beat_probability))}`,
].join("\n");

export const SentimentReport = z.object({
  overall_band: z.enum(["Bullish", "Mildly Bullish", "Neutral", "Mixed", "Mildly Bearish", "Bearish"]).describe("Overall sentiment direction. Use Mixed when sources point in clearly different directions; Neutral only when all sources are silent."),
  overall_score: z.number().min(0).max(10).describe("0 = maximally bearish, 5 = neutral, 10 = maximally bullish. Bullish ~6.5-10, Mildly Bullish ~5.5-6.4, Neutral/Mixed ~4.5-5.5, Mildly Bearish ~3.5-4.4, Bearish ~0-3.4."),
  confidence: z.enum(["low", "medium", "high"]).describe("low when a source returned a placeholder or fewer than 5 data points; medium when data is sparse; high when all sources returned substantive data."),
  narrative: z.string().describe("Source-by-source breakdown with specific evidence, cross-source divergences, dominant themes, catalysts and risks, and a markdown table of key sentiment signals."),
});

export const renderSentimentReport = (r) => [
  `**Overall Sentiment:** **${r.overall_band}** (Score: ${r.overall_score.toFixed(1)}/10)`,
  `**Confidence:** ${r.confidence[0].toUpperCase()}${r.confidence.slice(1)}`, "", prose(r.narrative),
].join("\n");

// The paper's auxiliary sentiment model (arXiv:2412.20138, section 5.2: social
// posts "scored by auxiliary language models"): one score per headline or post.
export const SentimentScores = z.object({
  items: z.array(z.object({
    source: z.enum(["news", "stocktwits", "reddit"]),
    item: z.string().describe("The first few words of the headline or post"),
    score: z.number().min(-1).max(1).describe("-1 very bearish for the stock, 0 neutral or not about it, 1 very bullish"),
  })).describe("One entry for every headline, message and post; none for headers or placeholders"),
});

export function renderSentimentScores({ items }) {
  if (!items.length) return "<no headlines or posts to score>";
  const rows = ["news", "stocktwits", "reddit"].map((source) => {
    const mine = items.filter((i) => i.source === source).map((i) => i.score);
    if (!mine.length) return `| ${source} | 0 | – | 0 | 0 | 0 |`;
    const mean = mine.reduce((a, b) => a + b, 0) / mine.length;
    const count = (test) => mine.filter(test).length;
    return `| ${source} | ${mine.length} | ${mean >= 0 ? "+" : ""}${mean.toFixed(2)} | ${count((s) => s > 0.25)} | ${count((s) => s < -0.25)} | ${count((s) => s >= -0.25 && s <= 0.25)} |`;
  });
  const ranked = [...items].sort((a, b) => b.score - a.score);
  const line = (i) => `- (${i.source}, ${i.score >= 0 ? "+" : ""}${i.score.toFixed(2)}) ${i.item}`;
  return ["| Source | Scored | Mean (-1 to 1) | Bullish | Bearish | Neutral |", "|---|---:|---:|---:|---:|---:|", ...rows, "",
    "Most bullish:", ...ranked.slice(0, 3).filter((i) => i.score > 0).map(line), "Most bearish:", ...ranked.slice(-3).reverse().filter((i) => i.score < 0).map(line)].join("\n");
}
