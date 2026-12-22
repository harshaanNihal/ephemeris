// One settlement pass: the memory log's calls whose holding window has
// traded, with their reflections; every run's outcome over each horizon that
// has traded, written into its report; every Kronos forecast whose horizon has
// traded; then one commit of the data folder. Backtest sweeps have their
// runs' outcomes scored in the same pass, which needs only prices. Each run
// starts with one, and so do `ephemeris settle`, the Calls view's button and
// the end of a backtest sweep.

import { commitHome } from "./backup.js";
import { settleKronos } from "./kronosRecord.js";
import { tryLock, withLock } from "./lock.js";
import { settleMemory } from "./memory.js";
import { dirs, loadOutcomes, settleLevels, settleOutcomes } from "./calls.js";
import { join } from "node:path";
import { sweepConfig } from "./config.js";
import { refreshSummaries } from "./report.js";

// Every run's outcomes under one results tree, written into its reports.
async function scoreRuns(config, data, failed) {
  const { added, failed: missed } = await settleOutcomes({ config, data })
    .catch((error) => ({ added: [], failed: [["calls", "", `outcomes not scored: ${error.message}`]] }));
  failed.push(...missed);
  const levels = await settleLevels({ config, data })
    .catch((error) => ({ added: [], failed: [["levels", "", `levels not checked: ${error.message}`]] }));
  failed.push(...levels.failed);
  if (added.length) {
    await refreshSummaries(config.resultsDir, await loadOutcomes(config.outcomesPath), config.holdingPeriodDays)
      .catch((error) => failed.push(["reports", "", `scores not written into the reports: ${error.message}`]));
  }
  return { scored: added.map((o) => [o.runId, `${o.days}d`]), levels: levels.added.map((l) => l.runId) };
}

// One pass at a time per log; a pass already running elsewhere is left to do
// the work, unless `wait` asks to run once it is done. A pass keeps its lock
// fresh while it works, so one left untouched for two minutes, or whose
// process has exited, is a crashed pass.
const STALE = 2 * 60 * 1000;
const lockOf = (config) => `${config.memoryLogPath}.settle.lock`;

export async function settle({ config, data, quick, wait = false }) {
  if (wait) return withLock(lockOf(config), STALE, () => pass({ config, data, quick }));
  const release = await tryLock(lockOf(config), STALE);
  if (!release) return { settled: [], scored: [], kronos: [], levels: [], failed: [], skipped: true };
  try {
    return await pass({ config, data, quick });
  } finally {
    await release();
  }
}

async function pass({ config, data, quick }) {
  const path = config.memoryLogPath;
  const result = await settleMemory({ path, quick, data, config });
  ({ scored: result.scored, levels: result.levels } = await scoreRuns(config, data, result.failed));
  for (const id of await dirs(join(config.resultsDir, "backtest"))) {
    // A sweep still running scores itself under its own lock; it is left to it.
    const local = sweepConfig(config, id);
    const release = await tryLock(lockOf(local), STALE);
    if (!release) continue;
    try {
      const sweep = await scoreRuns(local, data, result.failed);
      for (const [runId, days] of sweep.scored) result.scored.push([`backtest ${id} ${runId}`, days]);
      for (const runId of sweep.levels) result.levels.push(`backtest ${id} ${runId}`);
    } finally {
      await release();
    }
  }
  const kronos = await settleKronos({ config, data })
    .catch((error) => (result.failed.push(["kronos", "", `forecasts not scored: ${error.message}`]), []));
  result.kronos = kronos.map((e) => [e.symbol, e.asOf]);
  const done = [...result.settled, ...result.scored, ...result.kronos.map(([ticker, date]) => [`Kronos ${ticker}`, date]), ...result.levels.map((runId) => [runId, "levels"])];
  if (done.length) await commitHome(config.home, `settle: ${done.map(([ticker, date]) => `${ticker} ${date}`).join(", ")}`);
  return result;
}
