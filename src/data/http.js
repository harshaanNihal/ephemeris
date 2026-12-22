import { setTimeout as sleep } from "node:timers/promises";
import { UnavailableError } from "./errors.js";

// Every request says who is asking. No source is sent a browser's identity.
export const USER_AGENT = "ephemeris/0.1 (personal, non-commercial research tool)";

export async function fetchText(url, { headers = {}, timeoutMs = 15000 } = {}) {
  let response;
  try {
    response = await fetch(url, { headers: { "User-Agent": USER_AGENT, ...headers }, signal: AbortSignal.timeout(timeoutMs) });
  } catch (error) {
    throw new UnavailableError(`${new URL(url).host} unreachable: ${error.name}`);
  }
  if (!response.ok) throw new UnavailableError(`${new URL(url).host} answered HTTP ${response.status}`);
  return { text: await response.text(), response };
}

// Whether Yahoo answers at all: any reply will do, since only the network is in question.
const yahooAnswers = () => fetch("https://query1.finance.yahoo.com/", { method: "HEAD", headers: { "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(10_000) }).then(() => true, () => false);

// Returns a wait for the network. launchd starts a job missed in sleep during
// a maintenance wake, which can have no network and last 15 seconds. The wait
// counts tries rather than hours, because timers stand still while the Mac
// sleeps: an hour awake with no network, and it stops waiting for good.
export function networkWait({ probe = yahooAnswers, everyMs = 15_000, tries = 240, say = () => {} } = {}) {
  let gaveUp = false;
  return async () => {
    for (let i = 0; !gaveUp && !(await probe()); i++) {
      if (i === 0) say("Yahoo cannot be reached; waiting for the network");
      gaveUp = i + 1 >= tries;
      if (!gaveUp) await sleep(everyMs);
    }
  };
}

export const decodeEntities = (s) =>
  s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

export const stripTags = (html) => decodeEntities(html).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

// The blocks named `tag` in an RSS or Atom document, and a field reader for each.
export function xmlBlocks(xml, tag) {
  return [...xml.matchAll(new RegExp(`<${tag}[\\s>][\\s\\S]*?</${tag}>`, "g"))].map(([block]) => ({
    text: (name) => {
      const m = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`));
      return m ? decodeEntities(m[1]).trim() : "";
    },
    attr: (name, attr) => block.match(new RegExp(`<${name}[^>]*\\s${attr}="([^"]*)"`))?.[1] ?? "",
  }));
}
