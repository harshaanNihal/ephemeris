import assert from "node:assert/strict";
import { test } from "node:test";
import { pct, reachOf, tone, turnsOf } from "../gui/src/format.js";

test("a debate history splits into its turns without the speaker's tag", () => {
  const two = "\nBull Analyst: # Bull Case\n\nFirst.\nBear Analyst: wrong part\nBull Analyst: Second turn.";
  assert.deepEqual(turnsOf("\nBull Analyst: # Bull Case\n\nFirst.\nBull Analyst: Second turn."), ["# Bull Case\n\nFirst.", "Second turn."]);
  assert.equal(turnsOf(two).length, 3);
  const one = turnsOf("\nBull Analyst: # Bull Case for SBIN.NS (State Bank of India)\n\nThe bear hasn't spoken yet.");
  assert.equal(one.length, 1);
  assert.match(one[0], /^# Bull Case/);
  assert.deepEqual(turnsOf(""), []);
});

test("the per-call scale covers nine calls in ten, not the outlier", () => {
  const moves = [0.01, -0.02, 0.03, -0.04, 0.05, 0.06, -0.07, 0.08, 0.09, 0.11, -0.12, 0.9];
  assert.equal(reachOf(moves), 0.15);
  assert.equal(reachOf([]), 0.02);
});

test("a move that rounds to zero prints unsigned and takes no tone", () => {
  assert.equal(pct(-0.00001), "0.00%");
  assert.equal(pct(-0.0004, 1), "0.0%");
  assert.equal(tone(-0.00001), "");
  assert.equal(tone(-0.0004, 1), "");
  assert.equal(pct(-0.001), "−0.10%");
  assert.equal(tone(-0.001), "down");
});
