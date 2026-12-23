// Company and market news for India: Google News (India edition) searched by
// window, plus NSE corporate announcements when NSE access is on.

import { addDays } from "../india.js";
import { inWindow } from "../pointintime.js";
import { NoDataError, UnavailableError } from "./errors.js";
import { fetchText, xmlBlocks } from "./http.js";
import { announcements } from "./nse.js";

// Google's after:/before: operators bound the search itself, so a past window
// gets that window's articles; each is then checked against the window in IST.
export async function googleNews(query, start, end, limit) {
  const q = new URLSearchParams({ q: `${query} after:${addDays(start, -1)} before:${addDays(end, 1)}`, hl: "en-IN", gl: "IN", ceid: "IN:en" });
  const { text } = await fetchText(`https://news.google.com/rss/search?${q}`);
  // A consent or block page also answers 200; it must not read as a quiet week.
  if (!/<rss[\s>]/i.test(text)) throw new UnavailableError("Google News answered with something other than a news feed");
  const byTitle = new Map();
  for (const item of xmlBlocks(text, "item")) {
    const source = item.text("source");
    // Google appends " - <source>" to every title.
    const title = item.text("title").endsWith(` - ${source}`) ? item.text("title").slice(0, -(source.length + 3)) : item.text("title");
    const publishedMs = Date.parse(item.text("pubDate"));
    if (inWindow(publishedMs, start, end) && !byTitle.has(title)) byTitle.set(title, { title, source, publishedMs, link: item.text("link") });
  }
  return [...byTitle.values()].sort((a, b) => b.publishedMs - a.publishedMs).slice(0, limit);
}

const day = (ms) => new Date(ms + 5.5 * 3600e3).toISOString().slice(0, 10);
const format = (articles) => articles.map((a) => `### ${a.title} (source: ${a.source}, ${day(a.publishedMs)})`).join("\n");

export const shortName = (name) => name.replace(/\s+(Limited|Ltd\.?)$/i, "").trim();

export async function companyNews({ symbol, base, name, nse }, start, end, limit = 20) {
  const articles = await googleNews(`"${shortName(name)}"`, start, end, limit);
  const parts = [];
  // The search is bounded by date, so finding nothing is an answer; a search
  // that fails throws.
  parts.push(articles.length
    ? `## ${symbol} news (Google News India), from ${start} to ${end}:\n\n${format(articles)}`
    : `No news found for ${symbol} (${shortName(name)}) between ${start} and ${end}`);
  if (nse) {
    const filed = await announcements(nse, base, start, end).catch((e) => e);
    parts.push(filed instanceof Error
      ? `<NSE announcements unavailable: ${filed.message}>`
      : `## NSE corporate announcements, ${start} to ${end}:\n\n${filed.filter((a) => a.at && inWindow(a.at.ms, start, end))
        .map((a) => `### ${a.subject} (${a.at.date})\n${a.text.slice(0, 400)}`).join("\n") || "none filed"}`);
  }
  return parts.join("\n\n");
}

export async function globalNews(asOfDate, lookBackDays, limit, queries) {
  const start = addDays(asOfDate, -lookBackDays);
  const found = [];
  for (const query of queries) {
    for (const a of await googleNews(query, start, asOfDate, limit)) {
      if (!found.some((f) => f.title === a.title)) found.push(a);
    }
    if (found.length >= limit) break;
  }
  if (!found.length) throw new NoDataError(`no market news found between ${start} and ${asOfDate}`);
  return `## Indian market and macro news, from ${start} to ${asOfDate}:\n\n${format(found.slice(0, limit))}`;
}
