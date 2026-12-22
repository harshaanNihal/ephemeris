// The user's watchlist: stocks grouped into named sections ("Banks",
// "Small caps"), in the order the user keeps them. A stock may sit in more
// than one section, and a section may name the models its stocks run on
// instead of .env's. Saved as watchlist.json in the data folder:
//   { "sections": [{ "name": "Banks", "symbols": ["HDFCBANK.NS"],
//                   "models": { "quick": "claude-sonnet-5-5", "deep": "claude-opus-5-5" } }] }

import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { parseSymbol } from "./india.js";

const LIMITS = { sections: 30, symbols: 200, name: 40 };
const MODEL = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,79}$/;

// A section's own models: either tier may be left to .env, and none set is none.
function parseModels(models, name) {
  if (models == null) return null;
  const out = {};
  for (const tier of ["quick", "deep"]) {
    const id = String(models[tier] ?? "").trim();
    if (!id) continue;
    if (!MODEL.test(id)) throw new Error(`section "${name}": "${id}" is not a model name`);
    out[tier] = id;
  }
  return Object.keys(out).length ? out : null;
}

// A watchlist from outside (a file, a request) checked and put in canonical
// form: names trimmed and unique ignoring case, symbols as RELIANCE.NS and
// unique within their section. Throws on anything else.
export function parseWatchlist(input) {
  const sections = input?.sections;
  if (!Array.isArray(sections)) throw new Error("a watchlist is { sections: [{ name, symbols }] }");
  if (sections.length > LIMITS.sections) throw new Error(`at most ${LIMITS.sections} sections`);
  const seen = new Set();
  return {
    sections: sections.map((s) => {
      const name = String(s?.name ?? "").trim().replace(/\s+/g, " ");
      if (!name || name.length > LIMITS.name || /[\u0000-\u001f]/.test(name)) throw new Error(`a section name is 1 to ${LIMITS.name} characters, got "${name}"`);
      if (seen.has(name.toLowerCase())) throw new Error(`two sections are named "${name}"`);
      seen.add(name.toLowerCase());
      if (!Array.isArray(s.symbols) || s.symbols.length > LIMITS.symbols) throw new Error(`section "${name}" needs a list of at most ${LIMITS.symbols} symbols`);
      const models = parseModels(s.models, name);
      return { name, symbols: [...new Set(s.symbols.map((x) => parseSymbol(x).symbol))], ...(models && { models }) };
    }),
  };
}

export async function loadWatchlist(path) {
  const text = await readFile(path, "utf8").catch(() => null);
  return text ? parseWatchlist(JSON.parse(text)) : { sections: [] };
}

export async function saveWatchlist(path, list) {
  const checked = parseWatchlist(list);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(`${path}.tmp`, `${JSON.stringify(checked, null, 2)}\n`);
  await rename(`${path}.tmp`, path);
  return checked;
}

const find = (list, name) => list.sections.find((s) => s.name.toLowerCase() === String(name).trim().toLowerCase());

// The list with `symbols` added to a section, made at the end if it is new.
export function addTo(list, section, symbols) {
  const sections = list.sections.map((s) => ({ ...s, symbols: [...s.symbols] }));
  const name = String(section).trim();
  const target = find({ sections }, name) ?? (sections.push({ name, symbols: [] }), sections.at(-1));
  target.symbols.push(...symbols);
  return parseWatchlist({ sections });
}

// The list with `symbols` taken out of a section; with none named, or once it
// is empty, the section goes.
export function removeFrom(list, section, symbols = []) {
  const drop = new Set(symbols.map((x) => parseSymbol(x).symbol));
  const target = find(list, section);
  if (!target) throw new Error(`there is no section named "${section}"`);
  return {
    sections: list.sections
      .map((s) => (s === target ? { ...s, symbols: drop.size ? s.symbols.filter((x) => !drop.has(x)) : [] } : s))
      .filter((s) => s.name !== target.name || s.symbols.length),
  };
}

// What a daily run runs, in order, as batches that share their models: one
// section, or every section and then each held stock in none of them. A
// stock in two sections runs once, with the first one's models.
export function watchlistBatches(list, { section = null, held = [] } = {}) {
  if (section != null) {
    const target = find(list, section);
    if (!target) throw new Error(`there is no section named "${section}"; the sections are ${list.sections.map((s) => s.name).join(", ") || "none yet"}`);
    return [{ section: target.name, models: target.models ?? null, symbols: target.symbols }];
  }
  const seen = new Set();
  const batches = list.sections.map((s) => ({ section: s.name, models: s.models ?? null, symbols: s.symbols.filter((x) => !seen.has(x) && seen.add(x)) }));
  const rest = held.filter((x) => !seen.has(x));
  return [...batches, ...(rest.length ? [{ section: null, models: null, symbols: rest }] : [])].filter((b) => b.symbols.length);
}

// Every symbol in the list, or in one section, each once, in list order.
export function watchlistSymbols(list, section = null) {
  if (section != null) {
    const target = find(list, section);
    if (!target) throw new Error(`there is no section named "${section}"; the sections are ${list.sections.map((s) => s.name).join(", ") || "none yet"}`);
    return target.symbols;
  }
  return [...new Set(list.sections.flatMap((s) => s.symbols))];
}
