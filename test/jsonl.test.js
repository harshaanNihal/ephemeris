import test from "node:test";
import assert from "node:assert/strict";
import { appendFile, mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appendLine, readLines } from "../src/jsonl.js";
import { openJournal } from "../src/journal.js";
import { loadOutcomes } from "../src/calls.js";

test("a line cut short is skipped, and the next one starts on a line of its own", async () => {
  const path = join(await mkdtemp(join(tmpdir(), "ephemeris-jsonl-")), "deep", "outcomes.jsonl");
  await appendLine(path, { runId: "TCS.NS/1", days: 5 });
  await appendFile(path, '{"runId":"TCS.NS/2","da');
  await appendLine(path, { runId: "TCS.NS/3", days: 5 });
  assert.deepEqual((await loadOutcomes(path)).map((o) => o.runId), ["TCS.NS/1", "TCS.NS/3"]);
  assert.equal((await readFile(path, "utf8")).split("\n").length, 4);
  assert.deepEqual(await readLines(join(path, "missing.jsonl")), []);
});

test("a journal with a torn last line still continues its run", async () => {
  const path = join(await mkdtemp(join(tmpdir(), "ephemeris-torn-")), "abc123.jsonl");
  const journal = await openJournal(path);
  await journal.remember("Trader", "data", { fn: "bars" }, async () => [1, 2]);
  await journal.flush();
  await appendFile(path, '{"key":"half');
  const again = await openJournal(path);
  let asked = 0;
  assert.deepEqual(await again.remember("Trader", "data", { fn: "bars" }, async () => (asked++, [9])), [1, 2]);
  assert.equal(asked, 0, "the finished call replays");
});
