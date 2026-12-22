// Retail chatter for the Sentiment Analyst: StockTwits (Indian shares are
// listed as <SYMBOL>.NSE) and the Indian investing subreddits. Neither keeps an
// archive, so a past window they cannot reach is reported as unavailable.

import { coverageGap, inWindow } from "../pointintime.js";
import { fetchText, stripTags, xmlBlocks } from "./http.js";

export const SUBREDDITS = ["IndianStockMarket", "IndiaInvestments", "DalalStreetTalks", "IndianStreetBets"];

export async function stocktwits(base, start, end, limit = 30) {
  let body;
  try {
    ({ text: body } = await fetchText(`https://api.stocktwits.com/api/2/streams/symbol/${encodeURIComponent(base)}.NSE.json`, { headers: { Accept: "application/json" } }));
  } catch (error) {
    return `<stocktwits unavailable: ${error.message}>`;
  }
  const messages = (JSON.parse(body).messages ?? []).map((m) => ({
    at: Date.parse(m.created_at), tag: m.entities?.sentiment?.basic ?? "no-label", body: stripTags(m.body ?? ""),
  }));
  const kept = messages.filter((m) => inWindow(m.at, start, end)).slice(0, limit);
  if (!kept.length) {
    return coverageGap(messages.map((m) => m.at), start, end, "StockTwits", `messages about ${base}`) ?? `<no StockTwits messages for ${base}.NSE between ${start} and ${end}>`;
  }
  const count = (tag) => kept.filter((m) => m.tag === tag).length;
  return [`StockTwits ${base}.NSE: ${kept.length} messages, ${count("Bullish")} Bullish, ${count("Bearish")} Bearish, ${count("no-label")} unlabelled`,
    ...kept.map((m) => `[${new Date(m.at).toISOString().slice(0, 10)}] (${m.tag}) ${m.body.slice(0, 280)}`)].join("\n");
}

export async function reddit(base, name, start, end, perSub = 5) {
  const qs = new URLSearchParams({ q: `${base} OR "${name}"`, restrict_sr: "on", sort: "new", t: "month", limit: "100" });
  let xml;
  try {
    ({ text: xml } = await fetchText(`https://www.reddit.com/r/${SUBREDDITS.join("+")}/search.rss?${qs}`));
  } catch (error) {
    return `<Reddit unavailable: ${error.message}; this is not an absence of discussion>`;
  }
  const posts = xmlBlocks(xml, "entry").map((e) => ({
    sub: e.attr("category", "term"), at: Date.parse(e.text("published") || e.text("updated")),
    title: e.text("title"), body: stripTags(e.text("content")).slice(0, 240),
  }));
  const kept = posts.filter((p) => inWindow(p.at, start, end));
  if (!kept.length) {
    return coverageGap(posts.map((p) => p.at), start, end, "Reddit search", `discussion of ${base}`) ?? `<no Reddit posts found mentioning ${base} across r/${SUBREDDITS.join(", r/")} within ${start}..${end}>`;
  }
  return SUBREDDITS.map((sub) => {
    const mine = kept.filter((p) => p.sub.toLowerCase() === sub.toLowerCase()).slice(0, perSub);
    if (!mine.length) return `r/${sub}: <no posts found mentioning ${base}>`;
    return [`r/${sub}: ${mine.length} recent posts mentioning ${base}:`,
      ...mine.map((p) => `  [${new Date(p.at).toISOString().slice(0, 10)}] ${p.title}${p.body ? `\n    body excerpt: ${p.body}` : ""}`)].join("\n");
  }).join("\n\n");
}
