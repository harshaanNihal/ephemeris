import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { buildDemo } from "../demo/build.js";
import { COMPANIES } from "../demo/story.js";

test("the demo page carries every view's data, all of it invented, and nothing from this machine", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "demo-test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  // A stand-in for the built GUI, so the test needs no build.
  await mkdir(join(dir, "gui"));
  await writeFile(join(dir, "gui", "index.html"), "<!doctype html><html><head><title>Ephemeris</title></head><body></body></html>");
  const out = await buildDemo({ gui: join(dir, "gui"), out: join(dir, "out") });
  const files = await readdir(out);
  const text = (await Promise.all(files.map((f) => readFile(join(out, f), "utf8")))).join("\n");
  const s = JSON.parse(await readFile(join(out, "snapshot.json"), "utf8"));

  assert.match(text, /<meta name="ephemeris-demo"/);
  assert.ok(s.runs.length >= 20 && s.calls.record.every((r) => r.out.hit) && s.calls.kronos.length, "runs, a record and Kronos scores");
  assert.ok(s.paper.positions.length && s.paper.curve.length && s.paper.actions.length && s.paper.orders.some((o) => o.status === "pending"), "a paper book");
  assert.ok(s.backtests[0].evaluation.length && s.watchlist.sections.length && s.quotes.quotes.length === COMPANIES.length + 2);
  for (const month of new Set(s.runs.map((r) => r.date.slice(0, 7)))) assert.ok(files.includes(`runs-${month}.json`), month);

  const allowed = new Set(COMPANIES.map((c) => c.symbol));
  assert.deepEqual([...new Set(text.match(/\b[A-Z0-9&-]+\.(NS|BO)\b/g))].filter((x) => !allowed.has(x)), []);
  assert.deepEqual([...new Set(text.match(/\^[A-Z]{3,}/g))].sort(), ["^BSESN", "^NSEI"]);
  for (const leak of ["/Users", homedir(), "ephemeris-demo-", "API_KEY", ...Object.entries(process.env).filter(([k, v]) => /_API_KEY$/.test(k) && v).map(([, v]) => v)]) {
    assert.ok(!text.includes(leak), `the page holds ${leak === homedir() ? "the home folder" : "something from this machine"}`);
  }
});
