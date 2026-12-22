// The five-tier scale and the parser that reads a decision's own rating line
// (spec 04). A decision with no readable rating is REVIEW, never a Hold.

export const RATINGS = ["Buy", "Overweight", "Hold", "Underweight", "Sell"];

// Each rating in plain words, for summaries a non-trader reads.
export const MEANING = {
  Buy: "buy it", Overweight: "own more than usual", Hold: "keep what you have",
  Underweight: "own less than usual", Sell: "sell it, or stay out",
};
export const REVIEW = "REVIEW";

const SET = new Set(RATINGS.map((r) => r.toLowerCase()));
const DASHES = String.raw`:\-‐-―`;
const OWN = String.raw`(?:(?:final|our|overall|my|recommended|updated|revised|new|current)\s+)*`;
const LINE = new RegExp(String.raw`^\s*(?<item>(?:[-+*•]|\d+[.)])\s+)?[\s*_#]*${OWN}rating[^\w${DASHES}]*[${DASHES}][\s*]*(?<value>\w+)`, "i");
const LABEL = new RegExp(String.raw`(?<![a-z])rating\b[^${DASHES}]*[${DASHES}][\s*]*(\w+)`, "gi");
const SCALE = /rating\s*(scale|options|legend)/i;
const LINE_BREAK = new RegExp("\\r\\n|[\\n\\r\\v\\f\\x1c-\\x1e\\x85" + String.fromCharCode(0x2028, 0x2029) + "]");

const cap = (w) => w[0].toUpperCase() + w.slice(1).toLowerCase();

export function extractRating(text) {
  if (!text) return null;
  const lines = text.normalize("NFKC").split(LINE_BREAK).filter((l) => l.trim() && !SCALE.test(l));
  const first = lines.find((l) => !l.trimStart().startsWith("#") || LINE.test(l)) ?? "";
  const m = first.match(LINE);
  const opening = m && SET.has(m.groups.value.toLowerCase()) ? m : null;
  if (opening && !opening.groups.item) return cap(opening.groups.value);

  const own = opening ? [cap(opening.groups.value)] : [];
  const labels = [];
  for (const line of lines) {
    const lm = line.match(LINE);
    if (lm && !lm.groups.item && SET.has(lm.groups.value.toLowerCase())) own.push(cap(lm.groups.value));
    for (const [, v] of line.matchAll(LABEL)) if (SET.has(v.toLowerCase())) labels.push(cap(v));
  }
  const found = own.length ? own : labels;
  return found.length && new Set(found).size === 1 ? found[0] : null;
}

export const parseRating = (text) => extractRating(text) ?? REVIEW;
export const runRating = (state) => state.final_rating || parseRating(state.final_trade_decision ?? "");

// Which way each rating leans: the side of a paper order, and how a call
// made before views is scored.
export const DIRECTION = { Buy: 1, Overweight: 1, Hold: 0, Underweight: -1, Sell: -1 };

// The Portfolio Manager's forecast against the index, apart from the rating,
// since 12 November 2026. The rating is what the account should do, and Sell
// also means "stay out", so 52 of the first 62 calls were bearish and were
// scored as forecasts that the stock would lag. The view is the forecast.
export const VIEWS = ["Outperform", "In line", "Underperform"];
export const VIEW_SIDE = { Outperform: 1, "In line": 0, Underperform: -1 };

// The side a call is scored on: its view, or its rating's lean for a call
// made before views.
export const sideOf = ({ view, rating }) => (view ? VIEW_SIDE[view] : DIRECTION[rating]) ?? 0;

// A settled call in plain words: how the stock moved, how that compares with
// the index, and whether it went the way the call said. Returns are fractions.
export function scoreWords(call, raw, alpha, index) {
  const moved = `${raw < 0 ? "fell" : "rose"} ${Math.abs(raw * 100).toFixed(1)}%, ${Math.abs(alpha * 100).toFixed(1)}% ${alpha < 0 ? "behind" : "ahead of"} the ${index}`;
  const side = sideOf(call);
  return side ? `${alpha * side > 0 ? "Right" : "Wrong"}: ${moved}` : moved;
}
