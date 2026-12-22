import test from "node:test";
import assert from "node:assert/strict";
import { extractRating, parseRating } from "../src/agents/rating.js";

test("the decision's own rating line wins", () => {
  assert.equal(extractRating("**Rating**: Overweight\n\nThe consensus rating: Buy"), "Overweight");
  assert.equal(extractRating("## Final Rating - SELL\nbody"), "Sell");
  assert.equal(extractRating("Rating：Underweight"), "Underweight"); // fullwidth colon
  assert.equal(extractRating("# Heading\n- **Rating**: Buy"), "Buy");
});

test("no label, or disagreeing labels, is no call", () => {
  assert.equal(extractRating("We are not a Sell here; this is a Buy for patient holders."), null);
  assert.equal(parseRating("This stock is a buy."), "REVIEW");
  assert.equal(extractRating("Summary first.\nRating: Buy\nRating: Sell"), null);
  assert.equal(extractRating("Rating: Buy\nRating: Sell"), "Buy"); // the opening line is the call, as upstream
  assert.equal(extractRating("**Rating Scale**: Buy, Overweight, Hold\nNo decision."), null);
});

test("someone else's rating does not count when the decision has its own", () => {
  assert.equal(extractRating("Trader's rating: Buy\n\n**Rating**: Hold"), "Hold");
  assert.equal(extractRating("Operating margin: Sell-side estimates"), null);
});

test("a double-escaped newline in a structured reply renders as a paragraph break", async () => {
  const { renderPortfolioDecision } = await import("../src/agents/schemas.js");
  const text = renderPortfolioDecision({ rating: "Hold", executive_summary: "Wait.", investment_thesis: "First point.\\n\\nSecond point." }, { days: 5, index: "Nifty 50" });
  assert.match(text, /First point\.\n\nSecond point\./);
  assert.doesNotMatch(text, /\\n/);
});
