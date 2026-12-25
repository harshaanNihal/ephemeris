// The Kronos record (docs/kronos.md): each saved forecast scored once its
// horizon has traded, one JSON line per forecast in config.kronosLogPath,
// beside the memory log, which keeps TradingAgents' own format. Moves are
// measured from the forecast's last candle on today's price adjustment, so a
// split in between cannot fake a hit.

import { addDays } from "./india.js";
import { appendLine, readLines } from "./jsonl.js";
import { readState, runDirs } from "./calls.js";

export const loadKronosLog = readLines;

// closes: daily bars from the forecast's last candle onwards.
export function scoreForecast(f, closes) {
  if (closes[0]?.date !== f.asOf || closes.length <= f.horizon) return null;
  const actualMove = closes[f.horizon].close / closes[0].close - 1;
  return {
    resolved: closes[f.horizon].date, actualMove,
    directionRight: f.direction === "No clear direction" ? null : (f.direction === "Up") === (actualMove > 0),
    inRange: actualMove >= f.low && actualMove <= f.high,
    medianError: actualMove - f.move,
  };
}

// Scores every saved forecast whose horizon has traded and that the log does
// not hold yet; rerunning it adds nothing. Runs inside the settle lock, so it
// is the log's only writer. Returns the new entries.
export async function settleKronos({ config, data }) {
  const path = config.kronosLogPath;
  const done = new Set((await loadKronosLog(path)).map((e) => `${e.runId}|${e.model}`));
  const added = [];
  for await (const { id, symbol, dir } of runDirs(config.resultsDir)) {
    const state = await readState(dir);
    for (const f of state?.kronos_forecasts ?? (state?.kronos_forecast ? [state.kronos_forecast] : [])) {
      if (done.has(`${id}|${f.model}`)) continue;
      const closes = await data.closes(symbol, f.asOf, addDays(f.asOf, Math.round((f.horizon * 7) / 5) + 10), config.cacheDir).catch(() => []);
      const score = scoreForecast(f, closes);
      if (!score) continue;
      const entry = {
        runId: id, symbol, asOf: f.asOf, horizon: f.horizon, lookback: f.lookback, model: f.model, direction: f.direction,
        move: f.move, low: f.low, high: f.high, shortHistory: Boolean(f.shortHistory), pointInTime: f.pointInTime,
        ...score, scoredAt: new Date().toISOString(),
      };
      await appendLine(path, entry);
      added.push(entry);
    }
  }
  return added;
}
