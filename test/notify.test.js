import test from "node:test";
import assert from "node:assert/strict";
import { chmod, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig } from "../src/config.js";
import { NoDataError } from "../src/data/errors.js";
import { dailyNotice, notify, runNotice, sendNotice } from "../src/notify.js";
import { RunStopped } from "../src/run.js";

const GUI = "http://127.0.0.1:4900";
const report = "/tmp/results/M&M.NS/2026-11-03_170000/complete_report.md";
const finished = (rating, extra = {}, symbol = "M&M.NS") => ({
  result: { instrument: { symbol }, state: { final_rating: rating }, runId: `${symbol}/2026-11-03_170000`, reportPath: report, warnings: [], ...extra },
  startedAt: 0,
});
const after = (minutes) => ({ gui: GUI, now: minutes * 60_000 });

test("a finished run names its rating and opens it, in the GUI or else as the report file", () => {
  assert.deepEqual(runNotice(finished("Overweight"), after(14)), {
    title: "M&M.NS: Overweight", message: "Finished in 14 min", sound: false, open: `${GUI}/#runs/M&M.NS/2026-11-03_170000`,
  });
  assert.equal(runNotice(finished("Overweight"), { gui: null, now: 0 }).open, "file:///tmp/results/M&M.NS/2026-11-03_170000/complete_report.md");
  assert.equal(runNotice(finished("REVIEW"), after(1)).title, "M&M.NS: no rating could be read");
  assert.equal(runNotice(finished("Hold", { warnings: ["the run is saved, but adding it to the memory log failed: no"] }), after(2)).message,
    "Finished in 2 min; the run is saved, but adding it to the memory log failed: no");
});

test("a stopped run gives the cause without the continue tail, with sound", () => {
  const error = new RunStopped(new Error("fetch failed"), "abc123", "M&M.NS");
  assert.deepEqual(runNotice({ error, startedAt: 0 }, after(6)), { title: "M&M.NS stopped", message: "After 6 min: fetch failed", sound: true, open: `${GUI}/#desk` });
  assert.equal(runNotice({ error, startedAt: 0 }, { gui: null, now: 0 }).open, null);
  const long = new RunStopped(new Error(`bad\nreply ${"x".repeat(400)}`), "abc123", "TCS.NS");
  const { message } = runNotice({ error: long, startedAt: 0 }, after(6));
  assert.ok(message.length <= 180 && !message.includes("\n"), message);
});

test("a refused or blocked run says nothing", () => {
  assert.equal(runNotice({ error: new NoDataError("too little history"), startedAt: 0 }, after(0)), null);
  assert.equal(runNotice({ error: new Error("OPENROUTER_API_KEY is not set"), startedAt: 0 }, after(0)), null);
});

const day = (ratings = [], more = {}) => ({
  ran: ratings.map(([symbol, rating]) => [`${symbol}/2026-11-03_170000`, rating]), ends: { stopped: [], blocked: [] }, stopped: null, ...more,
});
const holds = (n) => Array.from({ length: n }, (_, i) => [`H${i}.NS`, "Hold"]);
const quote = "Yahoo quote for TCS.NS request failed: fetch failed";

test("a daily run that finished names every rating but Hold, which it counts", () => {
  const result = day([["RELIANCE.NS", "Sell"], ...holds(6), ["HINDUNILVR.NS", "Underweight"]]);
  assert.deepEqual(dailyNotice({ result }, { gui: GUI }), {
    title: "Daily run: 8 finished", message: "Sell RELIANCE.NS, Underweight HINDUNILVR.NS, 6 Hold", sound: false, open: `${GUI}/#runs`,
  });
  assert.equal(dailyNotice({ result: day([["TCS.NS", "REVIEW"]]) }, { gui: null }).message, "no rating for TCS.NS");
  assert.equal(dailyNotice({ result }, { gui: null }).open, null);
  assert.match(dailyNotice({ result, reminder: "add the holidays" }, { gui: null }).message, /6 Hold; add the holidays$/);
});

test("a daily run's title says what stopped or was blocked, and the message gives the first reason", () => {
  const blocked = Array.from({ length: 25 }, (_, i) => [`B${i}.NS`, quote]);
  assert.deepEqual(dailyNotice({ result: day([], { ends: { stopped: [], blocked } }) }, { gui: GUI }), {
    title: "Daily run: 0 finished, 25 blocked", message: `Reason: ${quote}`, sound: true, open: `${GUI}/#runs`,
  });
  const one = dailyNotice({ result: day(holds(7), { ends: { stopped: [["TCS.NS", "[429] slow down"]], blocked: [] } }) }, { gui: GUI });
  assert.equal(one.title, "Daily run: 7 finished, 1 stopped");
  assert.equal(one.message, "7 Hold; [429] slow down");
  assert.equal(one.sound, true);
  const many = day(Array.from({ length: 30 }, (_, i) => [`STOCK${i}.NS`, "Sell"]), { ends: { stopped: [["TCS.NS", quote]], blocked: [] } });
  const { message } = dailyNotice({ result: many }, { gui: GUI });
  assert.ok(message.length <= 180 && message.endsWith(quote), `the ratings are cut, not the reason: ${message}`);
  const wordy = day(holds(7), { ends: { stopped: [["TCS.NS", "x".repeat(300)]], blocked: [] } });
  assert.match(dailyNotice({ result: wordy }, { gui: GUI }).message, /^7 Hold; x+\.\.\.$/, "a long reason is cut and the ratings stay");
});

test("a daily run at the plan limit says so and carries the limit's line", () => {
  const limit = "claude: You've hit your 5-hour limit · resets 9:50pm (Asia/Calcutta)";
  const result = day(holds(3), { stopped: limit, ends: { stopped: [["TCS.NS", limit]], blocked: [] } });
  assert.deepEqual(dailyNotice({ result }, { gui: GUI }), {
    title: "Daily run stopped at the plan limit: 3 finished",
    message: "Reason: You've hit your 5-hour limit · resets 9:50pm (Asia/Calcutta); 3 Hold", sound: true, open: `${GUI}/#runs`,
  });
});

test("a daily run says when settling or backup failed, or the run itself threw", () => {
  const settled = dailyNotice({ result: day(holds(2)), failed: ["settling", new Error("disk full")] }, { gui: GUI });
  assert.deepEqual([settled.title, settled.message, settled.sound], ["Daily run: 2 finished", "2 Hold; settling failed: disk full", true]);
  assert.equal(dailyNotice({ result: day(), failed: ["backup", new Error("no passphrase")] }, { gui: GUI }).message, "backup failed: no passphrase");
  const threw = dailyNotice({ failed: ["daily run", new Error("disk full")] }, { gui: GUI });
  assert.deepEqual([threw.title, threw.message, threw.sound], ["Daily run stopped", "Reason: disk full", true]);
});

test("a daily run with nothing finished, stopped, blocked or failed says nothing", () => {
  assert.equal(dailyNotice({ result: day([], { skipped: [["TCS.NS", "already run"]], failed: [["??", "not a symbol"]] }) }, { gui: GUI }), null);
});

test("notifications are on unless EPHEMERIS_NOTIFY says off; the other switches stay off when blank", () => {
  assert.equal(loadConfig({}).notify, true);
  assert.equal(loadConfig({ EPHEMERIS_NOTIFY: "  " }).notify, true);
  assert.equal(loadConfig({ EPHEMERIS_NOTIFY: "off" }).notify, false);
  assert.equal(loadConfig({ EPHEMERIS_NSE: "" }).nse, false);
});

// A stand-in notifier that records what it was given. Tests name it by its
// full path, so the real one is never run.
async function fake(body = 'printf "%s\\n" "$@" > "$0.args"\n/usr/bin/env > "$0.env"\ncat > /dev/null') {
  const bin = join(await mkdtemp(join(tmpdir(), "ephemeris-notify-")), "notifier");
  await writeFile(bin, `#!/bin/sh\n${body}\n`);
  await chmod(bin, 0o755);
  const read = (what) => readFile(`${bin}.${what}`, "utf8").then((t) => t.trimEnd().split("\n"), () => null);
  return { bin, read };
}
const mac = (bin) => ({ bin, platform: "darwin" });
const notice = { title: "TCS.NS: Hold", message: "Finished in 1 min", sound: false, open: null };

test("the notifier gets the notice as arguments, and only PATH and HOME", async () => {
  const { bin, read } = await fake();
  await sendNotice(notice, mac(bin));
  assert.deepEqual(await read("args"), ["-title", "TCS.NS: Hold", "-message", "Finished in 1 min"]);
  const env = await read("env");
  assert.ok(env.some((l) => /^PATH=.*:\/opt\/homebrew\/bin:\/usr\/local\/bin$/.test(l)));
  assert.deepEqual(env.map((l) => l.split("=")[0]).filter((k) => !["PATH", "HOME", "PWD", "SHLVL", "_", "OLDPWD"].includes(k)), []);
  await sendNotice({ ...notice, sound: true, open: `${GUI}/#runs/M&M.NS/2026-11-03_170000` }, mac(bin));
  assert.deepEqual((await read("args")).slice(4), ["-sound", "default", "-open", `${GUI}/#runs/M&M.NS/2026-11-03_170000`]);
});

test("a notifier that is missing, fails or reads its input still resolves; nothing is sent for no notice or off macOS", async () => {
  await sendNotice(notice, mac("/nowhere/terminal-notifier"));
  await sendNotice(notice, mac((await fake("exit 3")).bin));
  await sendNotice(notice, mac((await fake("cat > /dev/null")).bin));
  await sendNotice({ ...notice, title: "a\0b" }, mac((await fake()).bin));
  const { bin, read } = await fake();
  await sendNotice(null, mac(bin));
  await sendNotice(notice, { bin, platform: "linux" });
  assert.equal(await read("args"), null);
});

test("a finished run is sent with the given port's GUI, never fails on an odd ending, and EPHEMERIS_NOTIFY=off silences it", async () => {
  const { bin, read } = await fake();
  const ending = { ...finished("Hold"), port: 5123 };
  await notify(loadConfig({ EPHEMERIS_NOTIFY: "off" }), runNotice, ending, mac(bin));
  assert.equal(await read("args"), null);
  await notify(loadConfig({}), runNotice, ending, mac(bin));
  assert.equal((await read("args")).at(-1), "http://127.0.0.1:5123/#runs/M&M.NS/2026-11-03_170000");
  await notify(loadConfig({}), runNotice, { result: {}, port: 5123 }, mac(bin));
});
