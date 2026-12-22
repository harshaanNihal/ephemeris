import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { addTo, loadWatchlist, parseWatchlist, removeFrom, saveWatchlist, watchlistSymbols } from "../src/watchlist.js";

test("sections keep their order, take canonical symbols once each, and refuse what they cannot hold", () => {
  const list = parseWatchlist({ sections: [{ name: "  Banks ", symbols: ["hdfcbank", "HDFCBANK.NS", "NSE:ICICIBANK"] }, { name: "Small caps", symbols: ["EXAMPLE.BO", "HDFCBANK.NS"] }] });
  assert.deepEqual(list, { sections: [{ name: "Banks", symbols: ["HDFCBANK.NS", "ICICIBANK.NS"] }, { name: "Small caps", symbols: ["EXAMPLE.BO", "HDFCBANK.NS"] }] });
  assert.deepEqual(watchlistSymbols(list), ["HDFCBANK.NS", "ICICIBANK.NS", "EXAMPLE.BO"]);
  assert.deepEqual(watchlistSymbols(list, "small CAPS"), ["EXAMPLE.BO", "HDFCBANK.NS"]);
  assert.throws(() => watchlistSymbols(list, "Pharma"), /no section named "Pharma"; the sections are Banks, Small caps/);
  assert.throws(() => parseWatchlist({ sections: [{ name: "Banks", symbols: [] }, { name: "banks", symbols: [] }] }), /two sections are named "banks"/);
  assert.throws(() => parseWatchlist({ sections: [{ name: "", symbols: [] }] }), /section name/);
  assert.throws(() => parseWatchlist({ sections: [{ name: "Bad", symbols: ["AAPL.US"] }] }), /only NSE/);
  assert.throws(() => parseWatchlist([]), /a watchlist is/);
});

test("stocks are added to a section, made if new, and a section goes once it is emptied", async () => {
  let list = addTo({ sections: [] }, "Banks", ["HDFCBANK.NS"]);
  list = addTo(list, "banks", ["ICICIBANK.NS", "HDFCBANK.NS"]);
  list = addTo(list, "Textiles", ["WIPRO.NS"]);
  assert.deepEqual(list.sections.map((s) => [s.name, s.symbols]), [["Banks", ["HDFCBANK.NS", "ICICIBANK.NS"]], ["Textiles", ["WIPRO.NS"]]]);
  list = removeFrom(list, "Banks", ["HDFCBANK.NS"]);
  assert.deepEqual(list.sections[0].symbols, ["ICICIBANK.NS"]);
  list = removeFrom(list, "Textiles", ["WIPRO.NS"]);
  assert.deepEqual(list.sections.map((s) => s.name), ["Banks"]);
  assert.deepEqual(removeFrom(list, "Banks").sections, [], "no symbols named drops the section");
  assert.throws(() => removeFrom(list, "Pharma"), /no section named "Pharma"/);

  const path = join(await mkdtemp(join(tmpdir(), "ephemeris-watch-")), "watchlist.json");
  assert.deepEqual(await loadWatchlist(path), { sections: [] });
  await saveWatchlist(path, list);
  assert.deepEqual(await loadWatchlist(path), list);
});

test("a section may name its own models, and the daily run takes each section's stocks with them", async () => {
  const { watchlistBatches } = await import("../src/watchlist.js");
  const list = parseWatchlist({ sections: [
    { name: "Penny Stock Tracker", symbols: ["EXAMPLE.BO", "INFY.NS"], models: { quick: " claude-sonnet-5-5 ", deep: "claude-opus-5-5" } },
    { name: "Banks", symbols: ["HDFCBANK.NS", "INFY.NS"], models: { quick: "", deep: "" } },
  ] });
  assert.deepEqual(list.sections[0].models, { quick: "claude-sonnet-5-5", deep: "claude-opus-5-5" });
  assert.equal(list.sections[1].models, undefined, "empty models leave the section on .env's");
  assert.throws(() => parseWatchlist({ sections: [{ name: "X", symbols: [], models: { deep: "two words" } }] }), /is not a model name/);
  assert.deepEqual(watchlistBatches(list, { held: ["WIPRO.NS", "HDFCBANK.NS"] }), [
    { section: "Penny Stock Tracker", models: { quick: "claude-sonnet-5-5", deep: "claude-opus-5-5" }, symbols: ["EXAMPLE.BO", "INFY.NS"] },
    { section: "Banks", models: null, symbols: ["HDFCBANK.NS"] },
    { section: null, models: null, symbols: ["WIPRO.NS"] },
  ], "a stock in two sections runs once, with the first's models; held stocks come last");
  assert.deepEqual(watchlistBatches(list, { section: "penny stock tracker" }).map((b) => b.models.quick), ["claude-sonnet-5-5"]);
  assert.throws(() => watchlistBatches(list, { section: "Pharma" }), /no section named "Pharma"/);
});
