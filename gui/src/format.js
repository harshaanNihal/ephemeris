// Indian conventions: rupees in lakh and crore grouping, dates in IST.

import { MEANING, scoreWords } from "../../src/agents/rating.js";

const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2, minimumFractionDigits: 2 });
const inrWhole = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export const rupees = (n, whole = false) => (n == null || Number.isNaN(n) ? "–" : (whole ? inrWhole : inr).format(n));
// A fraction as a signed percentage. A move that rounds to zero prints unsigned.
export function pct(x, digits = 2) {
  if (x == null || Number.isNaN(x)) return "–";
  const size = Math.abs(x * 100).toFixed(digits);
  return Number(size) === 0 ? `${size}%` : `${x >= 0 ? "+" : "−"}${size}%`;
}
export const asOf = (iso) => (iso ? day.format(new Date(`${iso}T00:00:00Z`)) : "–");
// Round axis values, about n of them, between lo and hi.
export function ticks(lo, hi, n = 4) {
  const step = 10 ** Math.floor(Math.log10((hi - lo) / n || 1));
  const nice = [1, 2, 2.5, 5, 10].map((m) => m * step).find((s) => (hi - lo) / s <= n) ?? step * 10;
  const out = [];
  for (let v = Math.ceil(lo / nice) * nice; v <= hi + 1e-9; v += nice) out.push(v);
  return out;
}

// A move's direction as its class name: "up", "down", or nothing when it
// rounds to zero at the percentage digits shown, so its colour matches pct.
export const tone = (x, digits = 2) => (x == null || Number(Math.abs(x * 100).toFixed(digits)) === 0 ? "" : x > 0 ? "up" : "down");
export const istDayMonth = (d) => d.toLocaleDateString("en-GB", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" });

export const exchange = (symbol) => (symbol?.endsWith(".BO") ? "BSE" : "NSE");

// The masthead clock, in IST. Whether NSE is open comes from the server.
export function istClock(now = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .formatToParts(now).map((p) => [p.type, p.value]));
  return `${parts.weekday} ${parts.day} ${parts.month}, ${parts.hour}:${parts.minute} IST`;
}

export const RATINGS = {
  Buy: "bull", Overweight: "bull", Hold: "hold", Underweight: "bear", Sell: "bear",
};
export const ratingTone = (rating) => RATINGS[rating] ?? "none";
export const ratingLabel = (rating) => (RATINGS[rating] ? rating : "Unrated");
export const meaning = (rating) => MEANING[rating] ?? "no clear call";
export const indexFor = (symbol) => (exchange(symbol) === "BSE" ? "Sensex" : "Nifty 50");

// The model's time horizon can run to a paragraph; a table cell shows its first span.
export const shortTimeFrame = (text) => (text ? text.match(/\d+\s*(?:[-–]\s*\d+\s*)?(?:sessions?|days?|weeks?|months?|years?)/i)?.[0] ?? (text.length > 40 ? `${text.slice(0, 38).trimEnd()}…` : text) : "–");

// A run is scored once its holding window has traded: the stock's move and
// its lead or lag on the index, as fractions.
export const isSettled = (score) => Boolean(score);

export function scoreText({ rating, view, symbol, score }, holdingDays) {
  if (!score) return `not yet (${holdingDays} trading days)`;
  return scoreWords({ rating, view }, score.raw, score.alpha, indexFor(symbol));
}

export function elapsed(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

// The Portfolio Manager's summary paragraph, or the decision's first paragraph.
export function summaryOf(decision = "") {
  const found = decision.match(/\*\*Executive Summary\*\*:?\s*([\s\S]*?)(?=\n\s*\n\*\*|$)/i)?.[1];
  return (found ?? decision.split(/\n\s*\n/).find((p) => p.trim() && !/^\*\*Rating/i.test(p.trim())) ?? "").trim();
}

// A debate history as its turns, each without its speaker's tag. Saved runs
// from before the renderer fix keep literal \n breaks, so those turn real first.
const SPEAKER = "(?:Bull|Bear|Aggressive|Conservative|Neutral) Analyst:";
export const turnsOf = (text = "") => text.replace(/\\n/g, "\n").split(new RegExp(`\\n(?=${SPEAKER} )`))
  .map((turn) => turn.replace(new RegExp(`^\\s*${SPEAKER}\\s*`), "").trim()).filter(Boolean);

// The per-call bars' scale: the step at or above the 90th percentile of the
// moves' sizes, so nine calls in ten fit and one outlier cannot flatten the rest.
const STEPS = [0.02, 0.03, 0.05, 0.08, 0.1, 0.15, 0.2, 0.3, 0.5, 0.8, 1, 1.5, 2, 3, 5];
export function reachOf(moves) {
  const sizes = moves.map(Math.abs).sort((a, b) => a - b);
  const typical = sizes[Math.ceil(0.9 * sizes.length) - 1] ?? 0;
  return STEPS.find((s) => s >= typical) ?? typical;
}
