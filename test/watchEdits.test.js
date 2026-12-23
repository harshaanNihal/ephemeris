import test from "node:test";
import assert from "node:assert/strict";
import { edits } from "../gui/src/watchEdits.js";

test("the GUI's watchlist edits reorder, rename, move and remove without touching other sections", () => {
  let list = { sections: [{ name: "Banks", symbols: ["HDFCBANK.NS", "ICICIBANK.NS"] }, { name: "Small caps", symbols: ["EXAMPLE.BO"] }] };
  list = edits.moveSection(list, "small caps", -1);
  assert.deepEqual(list.sections.map((s) => s.name), ["Small caps", "Banks"]);
  assert.deepEqual(edits.moveSection(list, "Small caps", -1), list, "the first cannot go higher");
  list = edits.moveStock(list, "Banks", "ICICIBANK.NS", -1);
  assert.deepEqual(list.sections[1].symbols, ["ICICIBANK.NS", "HDFCBANK.NS"]);
  list = edits.moveStockTo(list, "Banks", "HDFCBANK.NS", "Small caps");
  assert.deepEqual(list.sections.map((s) => s.symbols), [["EXAMPLE.BO", "HDFCBANK.NS"], ["ICICIBANK.NS"]]);
  assert.deepEqual(edits.moveStockTo(list, "Banks", "ICICIBANK.NS", "Small caps").sections[0].symbols, ["EXAMPLE.BO", "HDFCBANK.NS", "ICICIBANK.NS"]);
  list = edits.renameSection(list, "Banks", "  PSU banks ");
  assert.equal(list.sections[1].name, "PSU banks");
  list = edits.addStocks(edits.addSection(list, "Watch"), "watch", ["WIPRO.NS"]);
  assert.deepEqual(list.sections.at(-1), { name: "Watch", symbols: ["WIPRO.NS"] });
  assert.deepEqual(edits.removeStock(list, "Small caps", "EXAMPLE.BO").sections[0].symbols, ["HDFCBANK.NS"]);
  assert.deepEqual(edits.dropSection(list, "psu banks").sections.map((s) => s.name), ["Small caps", "Watch"]);
  const tuned = edits.setModels(list, "Watch", { quick: "claude-sonnet-5-5", deep: "claude-opus-5-5" });
  assert.deepEqual(tuned.sections.at(-1).models, { quick: "claude-sonnet-5-5", deep: "claude-opus-5-5" });
  assert.equal("models" in edits.setModels(tuned, "Watch", null).sections.at(-1), false, "none goes back to .env's models");
});

test("an edit for a section or stock that has gone is refused, so nothing is lost or falsely reported", () => {
  const list = { sections: [{ name: "Banks", symbols: ["HDFCBANK.NS"] }] };
  assert.throws(() => edits.moveStockTo(list, "Banks", "HDFCBANK.NS", "Gone"), /no section named "Gone"/);
  assert.throws(() => edits.moveStockTo(list, "Banks", "SBIN.NS", "Banks"), /SBIN\.NS is no longer in Banks/);
  for (const edit of [() => edits.addStocks(list, "Gone", ["SBIN.NS"]), () => edits.renameSection(list, "Gone", "Other"), () => edits.moveSection(list, "Gone", 1), () => edits.setModels(list, "Gone", null)]) assert.throws(edit, /no section named "Gone"/);
  assert.throws(() => edits.moveStock(list, "Banks", "SBIN.NS", 1), /SBIN\.NS is no longer in Banks/);
});
