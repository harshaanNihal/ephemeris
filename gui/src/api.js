// Where the GUI's data comes from: the local server's API, or, on an exported
// page, the snapshot written beside it (read-only: no runs, no settling).

const marker = document.querySelector('meta[name="ephemeris-snapshot"]');
export const readOnly = Boolean(marker);
// The public demo (demo/build.js): a read-only page whose data is invented.
export const demo = Boolean(document.querySelector('meta[name="ephemeris-demo"]'));

let frozen;
const snapshot = () => (frozen ??= fetch(marker.content).then((r) => r.json()));

// An exported page keeps its runs' reports in one file a month, by the run's date.
const months = new Map();
function frozenRun(id) {
  const month = id.split("/")[1]?.slice(0, 7);
  if (!months.has(month)) {
    const read = fetch(`runs-${month}.json`).then((r) => (r.ok ? r.json() : {}));
    read.catch(() => months.delete(month));
    months.set(month, read);
  }
  return months.get(month).then((runs) => runs[id] ?? null);
}

async function call(path, init) {
  const res = await fetch(`api/${path}`, init);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `the desk answered ${res.status}`);
  return body;
}
const post = (path, body = {}) => call(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const from = (pick, live) => () => (readOnly ? snapshot().then(pick) : live());

export const api = {
  config: from((s) => s.config, () => call("config")),
  runs: from((s) => s.runs, () => call("runs")),
  run: (id) => (readOnly ? frozenRun(id) : call(`runs/${encodeURIComponent(id)}`)),
  paper: from((s) => s.paper, () => call("paper")),
  calls: from((s) => s.calls, () => call("calls")),
  backtests: from((s) => s.backtests, () => call("backtests")),
  quotes: from((s) => s.quotes, () => call("quotes")),
  watchlist: from((s) => s.watchlist ?? { sections: [] }, () => call("watchlist")),
  saveWatchlist: (list) => post("watchlist", list),
  search: (q) => call(`search?q=${encodeURIComponent(q)}`),
  exportedAt: () => (readOnly ? snapshot().then((s) => s.exportedAt) : Promise.resolve(null)),
  job: () => (readOnly ? Promise.resolve(null) : call("job")),
  startRun: (request) => post("runs", request),
  continueRun: () => post("runs/continue", {}),
  settle: () => post("calls/settle"),
  // Calls `onEvent` for every event of the current run, past ones first.
  follow(onEvent) {
    const source = new EventSource("api/job/events");
    source.onmessage = (m) => onEvent(JSON.parse(m.data));
    return () => source.close();
  },
};
