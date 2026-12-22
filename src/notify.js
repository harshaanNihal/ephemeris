// A Mac notification when a run finishes or stops, and one at the end of a
// daily run. Nothing here may fail or change a run.

import { execFile } from "node:child_process";
import { pathToFileURL } from "node:url";
import { REVIEW } from "./agents/rating.js";
import { RunStopped } from "./run.js";

const LIMIT = 180;
const cut = (text, max = LIMIT) => (text.length <= max ? text : `${text.slice(0, Math.max(0, max - 3))}...`);
const oneLine = (text) => String(text).replace(/[\s\p{Cc}]+/gu, " ").trim();
// terminal-notifier drops a message that starts with [ ( { " or ' and reads a
// leading - as an option, so one that does starts with a word.
const tidy = (text) => cut(/^[\p{L}\p{N}]/u.test(oneLine(text)) ? oneLine(text) : `Reason: ${oneLine(text)}`);

// One run's ending, `{ result }` or `{ error }` with `startedAt`, as a notice.
// Refused and blocked runs get none. `gui` is its address, or null when it
// does not answer.
export function runNotice({ result, error, startedAt }, { gui, now = Date.now() }) {
  const minutes = Math.round((now - startedAt) / 60_000);
  if (error) {
    if (!(error instanceof RunStopped)) return null;
    return { title: `${error.symbol} stopped`, message: tidy(`After ${minutes} min: ${error.cause.message}`), sound: true, open: gui && `${gui}/#desk` };
  }
  const { instrument, state, runId, reportPath, warnings = [] } = result;
  const rating = state.final_rating === REVIEW ? "no rating could be read" : state.final_rating;
  return {
    title: `${instrument.symbol}: ${rating}`,
    message: tidy([`Finished in ${minutes} min`, ...warnings].join("; ")),
    sound: false,
    open: gui ? `${gui}/#runs/${runId}` : pathToFileURL(reportPath).href,
  };
}

// The daily run's one notice, from runWatchlist's result and `failed`, the
// [step, error] that threw after it, or in it, leaving no result. A
// `reminder` for the user goes last, and never causes a notice by itself.
export function dailyNotice({ result, failed, reminder }, { gui }) {
  const { ran = [], ends = { stopped: [], blocked: [] }, stopped: limit = null } = result ?? {};
  const { stopped, blocked } = ends;
  if (!ran.length && !stopped.length && !blocked.length && !limit && !failed) return null;

  const named = ran.filter(([, rating]) => rating !== "Hold")
    .map(([id, rating]) => `${rating === REVIEW ? "no rating for" : rating} ${id.split("/")[0]}`);
  const held = ran.length - named.length;
  const ratings = [...named, ...(held ? [`${held} Hold`] : [])].join(", ");

  let title = `Daily run: ${[`${ran.length} finished`, stopped.length && `${stopped.length} stopped`, blocked.length && `${blocked.length} blocked`].filter(Boolean).join(", ")}`;
  if (limit) title = `Daily run stopped at the plan limit: ${ran.length} finished`;
  if (!result) title = "Daily run stopped";

  const first = limit?.replace(/^claude: /, "") ?? stopped[0]?.[1] ?? blocked[0]?.[1];
  // Each reason is capped, so a provider's long reply cannot push out the rest.
  const why = [first, failed && (result ? `${failed[0]} failed: ${failed[1].message}` : `Reason: ${failed[1].message}`)].filter(Boolean).map((r) => cut(oneLine(r), 100));
  const reason = why.join("; ");
  // The limit's line leads, so its reset time is never cut; otherwise the
  // ratings lead and are cut to leave the reason whole.
  const parts = limit || !ratings ? [reason, ratings] : [reason ? cut(ratings, Math.max(LIMIT - reason.length - 2, 20)) : ratings, reason];
  let message = [...parts, reminder].filter(Boolean).join("; ");
  if (first && (limit || !ratings)) message = `Reason: ${message}`;
  return { title, message: tidy(message), sound: Boolean(stopped.length || blocked.length || limit || failed), open: gui && `${gui}/#runs` };
}

// Hands a notice to terminal-notifier, never through a shell, and always resolves.
export function sendNotice(notice, { bin = "terminal-notifier", platform = process.platform } = {}) {
  if (!notice || platform !== "darwin") return Promise.resolve();
  const { title, message, sound, open } = notice;
  const args = ["-title", title, "-message", message, ...(sound ? ["-sound", "default"] : []), ...(open ? ["-open", open] : [])];
  // launchd's PATH lacks Homebrew's folders; no key from .env goes along.
  const env = { PATH: `${process.env.PATH ?? "/usr/bin:/bin"}:/opt/homebrew/bin:/usr/local/bin`, HOME: process.env.HOME ?? "" };
  return new Promise((resolve) => {
    const { stdin } = execFile(bin, args, { env, timeout: 10_000, killSignal: "SIGKILL" }, () => resolve());
    stdin?.on("error", () => {});
    stdin?.end();
  }).catch(() => {});
}

// Whether the GUI answers on its usual port, for a command line run to link to.
const guiAt = (url) => fetch(`${url}/api/job`, { signal: AbortSignal.timeout(1000) }).then((r) => (r.ok ? url : null), () => null);

// Builds and sends one notice, `build` being runNotice or dailyNotice. The
// server's ending carries its port; the command line's does not.
export async function notify(config, build, ending, send) {
  if (!config.notify) return;
  try {
    // Nothing to say, as for a refused run: do not wait on the GUI to find out.
    if (!build(ending, { gui: null })) return;
    const gui = ending.port ? `http://127.0.0.1:${ending.port}` : await guiAt("http://127.0.0.1:4900");
    await sendNotice(build(ending, { gui }), send);
  } catch { /* a notification is never worth an error */ }
}
