// The demo's invented companies and the report prose written about them. No
// real company, person, publication or event belongs here. demo/build.js
// hands each function the figures it read off the invented price bars, so what
// a report says agrees with the chart beside it.

import { formatINR } from "../src/india.js";

// price is where the invented series starts, swing its daily volatility and
// dividend an optional [ex-date, rupees a share].
export const COMPANIES = [
  {
    symbol: "KETTLEWK.NS", name: "Nilgiri Kettle Works", price: 412, swing: 0.016, dividend: ["2026-10-23", 4.5],
    what: "makes steel and electric kettles for homes and tea stalls",
    drivers: ["festive-season orders from dealers", "a second electric kettle line that started this year", "the move from stove-top to electric kettles in small towns"],
    risks: ["stainless steel costs", "cheaper unbranded kettles", "stock piling up with dealers after the festive quarter"],
    news: ["The company said its second kettle line now runs two shifts.", "It raised list prices on stove-top models by about three per cent.", "A dealer meet set out a wider range for the winter season."],
    later: ["Dealers said festive stock of electric kettles sold through faster than planned.", "The company added a smaller travel kettle to the range.", "It said steel bought ahead of the season will cover the next two months."],
    revenue: 618, margin: 13.8, debt: 0.22, pe: 27,
  },
  {
    symbol: "CHHATRI.NS", name: "Chhatri Umbrellas", price: 236, swing: 0.022,
    what: "makes umbrellas and rainwear",
    drivers: ["early monsoon bookings from wholesalers", "a children's rainwear range", "shade canopies that sell outside the rainy season"],
    risks: ["a late or weak monsoon", "unsold stock carried into the dry months", "low-priced imports of folding umbrellas"],
    news: ["The company said advance bookings for next season opened earlier than last year.", "It added a canopy line aimed at street vendors.", "Management flagged higher fabric costs for the coming quarter."],
    later: ["The company said rainwear dispatches slowed after the monsoon, as usual.", "Canopy orders from vendors held up through the dry weeks.", "It offered wholesalers longer credit on next season's bookings."],
    revenue: 241, margin: 9.6, debt: 0.41, pe: 19,
  },
  {
    symbol: "BANYANCYC.NS", name: "Banyan Bicycles", price: 688, swing: 0.018,
    what: "makes bicycles and a small range of electric cycles",
    drivers: ["school-season orders", "a new electric cycle for delivery riders", "tenders for student cycles"],
    risks: ["slow tender payments", "falling demand for basic roadsters", "battery prices"],
    news: ["The company showed a cargo electric cycle for delivery riders.", "It won an order for student cycles to be delivered over two quarters.", "One assembly shed paused for a week of maintenance."],
    later: ["The first part of the student cycle order was delivered.", "A delivery fleet began trials of the cargo electric cycle.", "The company said battery prices eased for the coming quarter."],
    revenue: 934, margin: 8.7, debt: 0.35, pe: 22,
  },
  {
    symbol: "JUGNULAMP.NS", name: "Jugnu Lamps", price: 154, swing: 0.024,
    what: "makes LED lamps and street-light fittings",
    drivers: ["street-light replacement tenders", "solar lanterns for rural dealers", "lower chip costs"],
    risks: ["constant price cuts in LED bulbs", "long receivable days on public orders", "warranty claims on outdoor fittings"],
    news: ["The company said it shipped the first batch of a street-light order.", "It cut the price of its basic bulb pack to hold shelf space.", "A solar lantern with a longer warranty went on sale."],
    later: ["A second street-light order was confirmed for delivery next year.", "The company said dues on two public orders are still unpaid.", "Solar lantern sales rose as rural dealers restocked."],
    revenue: 377, margin: 7.9, debt: 0.52, pe: 31,
  },
  {
    symbol: "PATANGLOG.NS", name: "Patang Logistics", price: 522, swing: 0.017,
    what: "runs road freight and a few regional warehouses",
    drivers: ["higher truck utilisation", "two new warehouses near farm markets", "contract freight replacing spot loads"],
    risks: ["diesel prices", "reliance on one large customer", "driver shortages in peak months"],
    news: ["The company opened a regional warehouse and said it is mostly leased.", "It added trucks on long-term contract for a farm-produce client.", "Management said spot freight rates softened through the month."],
    later: ["The new warehouse near the farm market is now fully leased.", "Diesel costs held steady and contract rates were renewed.", "The company reported a shortage of drivers in the harvest weeks."],
    revenue: 1286, margin: 11.2, debt: 0.64, pe: 17,
  },
  {
    symbol: "AAMCOLD.NS", name: "Aam Cold Storage", price: 341, swing: 0.019,
    what: "stores fruit and vegetables in chilled warehouses",
    drivers: ["full chambers through the mango season", "rooftop solar cutting power bills", "new chambers for frozen peas"],
    risks: ["power tariffs", "a poor mango crop", "equipment breakdowns in summer"],
    news: ["The company commissioned rooftop solar at its largest site.", "It said chamber occupancy held up after the fruit season.", "Work began on two frozen-food chambers."],
    later: ["Both frozen-food chambers began taking stock.", "The company said rooftop solar lowered its October power bill.", "Occupancy dipped after the festival stocks moved out."],
    revenue: 198, margin: 21.4, debt: 0.71, pe: 24,
  },
  {
    symbol: "MONSOONCO.NS", name: "Monsoon Seeds", price: 866, swing: 0.02,
    what: "breeds and sells vegetable and pulse seeds",
    drivers: ["a good sowing season", "two newly released hybrid seeds", "dealer reach in dry districts"],
    risks: ["erratic rainfall", "returns of unsold seed packets", "limits on seed pricing"],
    news: ["The company released a short-duration pulse seed for dry districts.", "Dealers reported brisk winter-crop bookings.", "It wrote off a small lot of seed that failed germination tests."],
    later: ["Winter-crop seed packets sold well in the dry districts.", "The company applied to release a new tomato hybrid.", "It said unsold seed returns were lower than last year."],
    revenue: 457, margin: 16.9, debt: 0.09, pe: 33,
  },
  {
    symbol: "DOSAWORKS.NS", name: "Dosa Works", price: 279, swing: 0.023,
    what: "sells ready batter and chilled breakfast foods",
    drivers: ["expansion into three more cities", "repeat orders through quick delivery", "a longer shelf-life batter"],
    risks: ["spoilage", "rice and lentil prices", "heavy spending to enter new cities"],
    news: ["The company began supplying batter in a new city.", "It said a new pack keeps batter fresh two days longer.", "Management warned that launch spending will weigh on margins."],
    later: ["Batter sales in the newest city passed the company's first target.", "Rice prices rose and the company raised one pack price.", "It opened a second kitchen to cut delivery times."],
    revenue: 163, margin: 5.4, debt: 0.28, pe: 46,
  },
];

export const SECTIONS = [
  ["Household", ["KETTLEWK.NS", "CHHATRI.NS", "JUGNULAMP.NS"]],
  ["Farm and food", ["MONSOONCO.NS", "AAMCOLD.NS", "DOSAWORKS.NS"]],
  ["Transport", ["BANYANCYC.NS", "PATANGLOG.NS"]],
];

const signed = (x) => `${x >= 0 ? "+" : ""}${(x * 100).toFixed(1)}%`;
const BULLISH = new Set(["Buy", "Overweight"]);
export const sideOfRating = (rating) => (BULLISH.has(rating) ? 1 : rating === "Hold" ? 0 : -1);

// f: { last, month, average, rsi, high, low, plan, rating, index, chance }
export function market(c, f, pick) {
  const above = f.last >= f.average;
  return [
    `## ${c.symbol}: price action`,
    pick([
      `${c.name} closed at ${formatINR(f.last)}, ${signed(f.month)} over the last 20 sessions.`,
      `The last close is ${formatINR(f.last)}. The stock moved ${signed(f.month)} in 20 sessions.`,
      `Over 20 sessions the price moved ${signed(f.month)} to ${formatINR(f.last)}.`,
    ]),
    pick([
      `It trades ${above ? "above" : "below"} its 50-day average of ${formatINR(f.average)}, so the medium trend is ${above ? "still up" : "under pressure"}.`,
      `The 50-day average sits at ${formatINR(f.average)}. The price is ${above ? "over" : "under"} it.`,
    ]),
    "",
    "| Measure | Value |",
    "|---|---:|",
    `| Last close | ${formatINR(f.last)} |`,
    `| 50-day average | ${formatINR(f.average)} |`,
    `| 14-day RSI | ${f.rsi.toFixed(0)} |`,
    `| 20-session low | ${formatINR(f.low)} |`,
    `| 20-session high | ${formatINR(f.high)} |`,
    "",
    f.rsi > 65 ? "Momentum is stretched. A pause would not be surprising." : f.rsi < 35 ? "The stock looks washed out in the short run." : pick(["Momentum is neither hot nor washed out.", "Momentum gives no strong signal either way."]),
    `Support sits near ${formatINR(f.low)} and resistance near ${formatINR(f.high)}.`,
  ].join("\n");
}

export function sentiment(c, f, pick) {
  const side = sideOfRating(f.rating);
  // A call against the recent move reads as the milder band.
  const against = side * f.month < 0;
  const band = side > 0 ? (against ? "Mildly Bullish" : "Bullish") : side < 0 ? (against ? "Mildly Bearish" : "Bearish") : pick(["Neutral", "Mixed"]);
  const score = side > 0 ? 6.1 : side < 0 ? 3.9 : 5.0;
  return {
    overall_band: band, overall_score: score, confidence: pick(["low", "medium"]),
    narrative: [
      pick([
        `Chatter about ${c.name} is thin, as it usually is for a company of this size.`,
        `Only a few dozen headlines and posts mention ${c.name} this week.`,
        `Interest in ${c.name} is modest and comes mostly from small investors.`,
      ]),
      "",
      "| Signal | Reading |",
      "|---|---|",
      `| Trade press | ${side > 0 ? "leans positive" : side < 0 ? "leans cautious" : "mixed"} |`,
      `| Social posts | ${f.month > 0 ? (side < 0 ? "wary despite the recent rise" : "cheerful after the recent rise") : side > 0 ? "hoping for a bounce after the recent fall" : "grumbling about the recent fall"} |`,
      `| Main theme | ${pick(c.drivers)} |`,
      `| Main worry | ${pick(c.risks)} |`,
    ].join("\n"),
  };
}

export function news(c, f, pick, [first, second]) {
  return [
    `## Company news for ${c.name}`,
    `- ${first}`,
    `- ${second}`,
    "",
    "## The wider market",
    pick([
      `The ${f.index} drifted through a quiet fortnight. Rates were left unchanged.`,
      `Food inflation eased a little. The ${f.index} showed no clear direction.`,
      `Crude stayed in a narrow band, which helps transport and packaging costs.`,
      `The rupee was steady. Buying in smaller companies was patchy.`,
    ]),
    "",
    pick([`The item that matters most here is ${c.drivers[0]}.`, `The point to watch is ${c.risks[0]}.`, "None of this changes the long view on its own."]),
  ].join("\n");
}

// q: the latest reported quarter's figures, which change when results come out.
export function fundamentals(c, f, pick, q) {
  return [
    `## ${c.name}: the books`,
    `The company ${c.what}. ${pick(["Figures are the four quarters", "The figures below cover the four reported quarters"])} to ${q.to}.`,
    "",
    "| Item | Value |",
    "|---|---:|",
    `| Revenue | ₹${q.revenue} crore |`,
    `| Operating margin | ${q.margin}% |`,
    `| Debt to equity | ${q.debt} |`,
    `| Price to earnings | ${(c.pe * (f.last / c.price)).toFixed(1)} |`,
    "",
    q.debt > 0.5 ? "Borrowing is high enough to matter if earnings slip." : "The balance sheet is not a worry.",
    q.margin > 12 ? "Margins leave room to absorb a bad quarter." : "Margins are thin, so small cost changes show up quickly.",
  ].join("\n");
}

export function bull(c, f, pick, round) {
  if (round > 1) return `${pick(["The bear keeps returning to", "My colleague leans hard on"])} ${c.risks[0]}. That is known and visible in the price. The market has not priced the gain from ${c.drivers[1]}.`;
  return [
    pick(["My case rests on", "The reason to own this is", "I would start with"]) + ` ${c.drivers[0]}, helped by ${c.drivers[2]}.`,
    `The bear points to ${pick(c.risks)}. The company has handled that before, and a price of ${formatINR(f.last)} already allows for some of it.`,
    `Holding above ${formatINR(f.low)} keeps the case intact.`,
  ].join(" ");
}

export function bear(c, f, pick, round) {
  if (round > 1) return `Visible does not mean priced. Add ${c.risks[1]} in the same quarter and ${formatINR(f.low)} will not hold.`;
  return [
    pick(["The trouble is", "What worries me is", "I cannot look past"]) + ` ${c.risks[0]}, with ${c.risks[1]} close behind.`,
    `The bull makes much of ${c.drivers[0]}, but the gain has not yet shown up in cash.`,
    `The stock moved ${signed(f.month)} in 20 sessions, and ${f.month > 0 ? "that leaves little room for a miss" : "the market may be seeing this already"}.`,
  ].join(" ");
}

export function plan(c, f, pick) {
  const side = sideOfRating(f.rating);
  return {
    recommendation: f.rating,
    rationale: side > 0
      ? `The bull case carried the debate. The nearer and clearer force is ${c.drivers[0]}, ahead of ${c.risks[0]}.`
      : side < 0
        ? `The bear case carried the debate. The risk from ${c.risks[0]} is nearer than any gain from ${c.drivers[0]}.`
        : `Neither side landed a clean blow. The case from ${c.drivers[0]} and the risk from ${c.risks[0]} roughly cancel out.`,
    strategic_actions: side > 0
      ? pick([`Build the position near ${formatINR(f.last)} with a firm stop. Keep it within the usual size.`, `Buy in one step, sized no larger than a normal holding.`])
      : side < 0
        ? pick(["Trim or exit what is held. Do not add on a bounce.", "Reduce exposure and wait for the next set of results."])
        : "Keep what is held. Add nothing until the next set of results.",
  };
}

export function trade(c, f, pick) {
  const side = sideOfRating(f.rating);
  const p = f.plan;
  return {
    action: side > 0 ? "Buy" : side < 0 ? "Sell" : "Hold",
    reasoning: side > 0
      ? `Entry at ${formatINR(p.entry)} with a stop at ${formatINR(p.stop)} risks little against a target of ${formatINR(p.target)}. ${pick(["The trend and the research plan agree.", "The research plan supports a measured buy."])}`
      : side < 0
        ? `The research plan calls for less exposure. ${p.stop ? `Shares still held are guarded at ${formatINR(p.stop)}.` : "Exit the holding in full."}${p.shortStop ? ` Any intraday short is covered at ${formatINR(p.shortStop)}.` : ""}`
        : `The evidence is balanced. Hold, and give up the position below ${formatINR(p.stop)}.`,
    entry_price: p.entry, stop_loss: p.stop, short_stop: p.shortStop,
    position_sizing: side > 0 ? (f.rating === "Buy" ? "10% of the portfolio" : "add 5% of the portfolio") : side < 0 ? (f.rating === "Sell" ? "hold none" : "halve the holding") : "unchanged",
  };
}

export function risk(c, f, pick) {
  const side = sideOfRating(f.rating);
  const target = formatINR(f.plan.target);
  return {
    aggressive: side > 0
      ? `The reward to ${target} is worth taking. ${pick(["A tight stop would shake us out on noise.", "Waiting for a lower price risks missing the move."])}`
      : side < 0 ? `Selling is right, and a half measure wastes it. There is no quick fix for ${c.risks[0]}.` : `Sitting still has a cost. If ${c.drivers[0]} comes through, we will be late.`,
    conservative: side > 0
      ? `The stop at ${formatINR(f.plan.stop)} is the part I insist on. News about ${c.risks[0]} can move this stock several per cent in a day.`
      : side < 0 ? `I agree with cutting. Capital kept is worth more than a bounce we might catch.` : `Holding is enough risk for now, given ${c.risks[1]}.`,
    neutral: pick([
      `Both points stand. Keep the size modest and judge the call against the ${f.index} in five sessions.`,
      `The plan is reasonable if the size stays within limits. A thin stock like this can gap either way.`,
      `I would follow the plan and write down what would change it, starting with ${c.drivers[0]}.`,
    ]),
  };
}

const HORIZONS = [
  ["2-4 weeks", "two to four weeks"],
  ["1-3 months", "one to three months"],
  ["5 sessions, then review", "five sessions"],
];

export function decision(c, f, pick) {
  const side = sideOfRating(f.rating);
  const p = f.plan;
  const [horizon, after] = pick(HORIZONS);
  return {
    rating: f.rating,
    view: side > 0 ? "Outperform" : side < 0 ? "Underperform" : "In line",
    executive_summary: side > 0
      ? `${f.rating === "Buy" ? "Buy" : "Add to"} ${c.name} near ${formatINR(p.entry)}, with a stop at ${formatINR(p.stop)} and a target of ${formatINR(p.target)}. ${pick([`Review after ${after}.`, "Keep the size within the usual limit."])}`
      : side < 0
        ? `${f.rating === "Sell" ? "Sell what is held, or stay out of," : "Cut the holding in"} ${c.name} near ${formatINR(p.entry)}. The downside level to watch is ${formatINR(p.target)}. ${p.stop ? `Guard the rest at ${formatINR(p.stop)}.` : "Do not average down."}`
        : `Keep the holding in ${c.name} as it is. Below ${formatINR(p.stop)} the view changes, and above ${formatINR(p.target)} it can be revisited.`,
    investment_thesis: [
      side > 0 ? `The stock has a reason to move now, thanks to ${c.drivers[0]}.` : side < 0 ? `The pressure that counts over the coming weeks is ${c.risks[0]}.` : "The case for and the case against are close to even.",
      pick([`The risk debate kept the size modest.`, `The conservative view set the stop.`, `The neutral view held that one window proves little.`]),
      `The main thing that would overturn this is ${side > 0 ? c.risks[0] : c.drivers[0]}.`,
    ].join(" "),
    price_target: p.target,
    time_horizon: horizon,
    beat_probability: f.chance,
  };
}

export function reflection(c, f, pick, { alpha }) {
  const side = sideOfRating(f.rating);
  const moved = `The five-day alpha was ${signed(alpha)}`;
  const lesson = pick(["Next time, ask what would move the price within the window, not only over a season.", "Next time, size for the chance of being early.", "Next time, give more weight to the trend already in place."]);
  if (!side) return `${moved}, and a Hold had no direction to test. Neither ${c.drivers[0]} nor ${c.risks[0]} settled the question. ${lesson}`;
  const argument = side > 0 ? c.drivers[0] : c.risks[0];
  return alpha * side > 0
    ? `${moved}, so the call pointed the right way. The point about ${argument} held up, though one window proves little. ${lesson}`
    : `${moved}, so the call pointed the wrong way. The argument from ${argument} did not show up in the price in time. ${lesson}`;
}
