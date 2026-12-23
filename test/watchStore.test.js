import test from "node:test";
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";

globalThis.document = { querySelector: () => null };
const sent = [];
// What the desk holds: a read answers with it, a save that is accepted replaces it.
let desk = { sections: [] };
globalThis.fetch = async (url, init) => {
  if (!init) return { ok: true, json: async () => desk };
  const list = JSON.parse(init.body);
  sent.push(list);
  if (list.sections.some((s) => s.symbols.includes("BAD.NS"))) return { ok: false, status: 400, json: async () => ({ error: "BAD.NS is not listed on NSE or BSE" }) };
  // The first save waits on a slow symbol lookup; the later ones answer at once.
  await sleep(sent.length === 2 ? 60 : 1);
  desk = list;
  return { ok: true, json: async () => list };
};
const { edits, updateWatchlist } = await import("../gui/src/watchlist.js");

test("watchlist edits made in quick succession each build on the one before, and a refused one leaves the list for the next", async () => {
  await updateWatchlist(() => ({ sections: [{ name: "Banks", symbols: ["HDFCBANK.NS"] }] }));
  const [first, second] = [
    updateWatchlist((l) => edits.addStocks(l, "Banks", ["ICICIBANK.NS"])),
    updateWatchlist((l) => edits.addStocks(l, "Banks", ["SBIN.NS"])),
  ];
  await Promise.all([first, second]);
  assert.deepEqual((await second).sections[0].symbols, ["HDFCBANK.NS", "ICICIBANK.NS", "SBIN.NS"]);
  await assert.rejects(updateWatchlist((l) => edits.addStocks(l, "Banks", ["BAD.NS"])), /BAD\.NS is not listed/);
  const after = await updateWatchlist((l) => edits.moveStock(l, "Banks", "SBIN.NS", -1));
  assert.deepEqual(after.sections[0].symbols, ["HDFCBANK.NS", "SBIN.NS", "ICICIBANK.NS"]);
});

test("an edit builds on what the terminal or another tab saved since this page last read the list", async () => {
  await updateWatchlist(() => ({ sections: [{ name: "Banks", symbols: ["HDFCBANK.NS"] }] }));
  desk = { sections: [{ name: "Banks", symbols: ["HDFCBANK.NS", "SBIN.NS"] }, { name: "IT", symbols: ["TCS.NS"] }] };
  const saved = await updateWatchlist((l) => edits.addStocks(l, "Banks", ["ICICIBANK.NS"]));
  assert.deepEqual(saved.sections.map((s) => s.symbols), [["HDFCBANK.NS", "SBIN.NS", "ICICIBANK.NS"], ["TCS.NS"]]);
  desk = { sections: [{ name: "IT", symbols: ["TCS.NS"] }] };
  await assert.rejects(updateWatchlist((l) => edits.addStocks(l, "Banks", ["AXISBANK.NS"])), /no section named "Banks"/);
  assert.deepEqual(desk.sections.map((s) => s.name), ["IT"], "nothing was saved");
});
