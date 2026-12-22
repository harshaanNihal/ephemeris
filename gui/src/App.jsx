import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, demo, readOnly } from "./api.js";
import { Calls } from "./Calls.jsx";
import { Desk } from "./Desk.jsx";
import { istClock, pct, tone } from "./format.js";
import { Paper } from "./Paper.jsx";
import { quoteFor, useQuotes } from "./quotes.js";
import { RunLocally } from "./RunLocally.jsx";
import { Runs } from "./Runs.jsx";
import { Settings } from "./Settings.jsx";
import { Sidebar } from "./Sidebar.jsx";
import { Problem, useLoad } from "./shared.jsx";

// Settings changes the watchlist, so a read-only page has none.
const VIEWS = [["desk", "Desk"], ["runs", "Runs"], ["paper", "Paper book"], ["calls", "Calls"], ...(readOnly ? [] : [["settings", "Settings"]]), ...(demo ? [["run-it", "Run it yourself"]] : [])];

// The view is the hash up to its first slash; a notification's link adds a
// run's id after it, taken as written.
function readHash() {
  const hash = location.hash.slice(1);
  const slash = hash.indexOf("/");
  const name = slash < 0 ? hash : hash.slice(0, slash);
  const view = VIEWS.some(([k]) => k === name) ? name : "desk";
  return { view, id: view === "runs" && slash >= 0 ? hash.slice(slash + 1) || null : null };
}

function useHash() {
  const [at, setAt] = useState(readHash);
  useEffect(() => {
    const on = () => setAt(readHash());
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  return at;
}

// The two indices at the head of the watchlist.
function Indices() {
  const quotes = useQuotes();
  const shown = [["^NSEI", "NIFTY 50"], ["^BSESN", "SENSEX"]].map(([symbol, label]) => [label, quoteFor(quotes, symbol)]).filter(([, q]) => q);
  return (
    <p className="indices">
      {shown.map(([label, q]) => (
        <span key={label}><b>{label}</b> {q.price.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} <span className={`move ${tone(q.changePct)}`}>{pct(q.changePct)}</span></span>
      ))}
    </p>
  );
}

function ThemeSwitch() {
  const [dark, setDark] = useState(() => document.documentElement.dataset.theme === "dark");
  function flip() {
    const next = dark ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem("ephemeris-theme", next); } catch { /* storage blocked: this visit only */ }
    setDark(!dark);
  }
  return (
    <button type="button" className="theme" onClick={flip} aria-pressed={dark} title={dark ? "Switch to the light theme" : "Switch to the dark theme"}>
      <svg viewBox="0 0 16 16" aria-hidden="true">{dark
        ? <g fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><circle cx="8" cy="8" r="3" /><path d="M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M3.4 12.6l1.1-1.1M11.5 4.5l1.1-1.1" /></g>
        : <path d="M13.5 9.6A5.8 5.8 0 0 1 6.4 2.5a5.8 5.8 0 1 0 7.1 7.1z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />}</svg>
      <span className="theme-label">{dark ? "Light" : "Dark"}</span>
    </button>
  );
}

function Clock() {
  const quotes = useQuotes();
  const [label, setLabel] = useState(istClock);
  useEffect(() => {
    const id = setInterval(() => setLabel(istClock()), 30_000);
    return () => clearInterval(id);
  }, []);
  const now = { label, open: Boolean(quotes?.open) };
  return <p className="clock"><span className={`dot${now.open ? " is-open" : ""}`} aria-hidden="true" />NSE {now.open ? "open" : "closed"}<span className="clock-time"> · {now.label}</span></p>;
}

// The live run, rebuilt from the server's event stream.
function useJob(onFinish) {
  const [job, setJob] = useState(null);
  const follow = useCallback((request) => {
    setJob({ status: "running", request, events: [] });
    const stop = api.follow((event) => {
      setJob((j) => {
        const next = { ...j, events: [...j.events, event], base: Date.now() - event.at };
        if (event.type === "done") Object.assign(next, { status: "done", runId: event.runId });
        if (event.type === "failed") Object.assign(next, { status: "failed", error: event.error, sample: event.sample });
        return next;
      });
      if (event.type === "done" || event.type === "failed") {
        stop();
        onFinish(event);
      }
    });
  }, [onFinish]);
  useEffect(() => {
    api.job().then((j) => j && (j.status === "running" ? follow(j.request) : setJob(j)), () => {});
  }, [follow]);
  return [job, follow];
}

export function App() {
  const { view, id: linked } = useHash();
  const config = useLoad(api.config, []);
  const runs = useLoad(api.runs, []);
  const exported = useLoad(api.exportedAt, []);
  const [selected, setSelected] = useState(() => ({ id: readHash().id, focus: null }));
  // The same object when the id has not changed, so the page keeps its place.
  useEffect(() => {
    if (linked) setSelected((s) => (s.id === linked ? s : { id: linked, focus: null }));
  }, [linked]);
  // A section to land on once a view opens, such as Calls' Every call; it lasts one landing.
  const [landing, setLanding] = useState(null);
  const openView = useCallback((name, target) => {
    setLanding(target);
    location.hash = name;
  }, []);
  const openRun = useCallback((id, focus = null) => {
    setSelected({ id, focus });
    location.hash = "runs";
  }, []);
  // A new view or run opens at its top, unless a station named a part or a link a section to land on.
  useEffect(() => {
    if (!(view === "runs" && selected.focus) && !landing) scrollTo(0, 0);
  }, [view, selected]); // eslint-disable-line react-hooks/exhaustive-deps
  // The server numbers every run in the order it was saved (listRuns).
  const catalog = useMemo(() => new Map((runs.data ?? []).map((r) => [r.id, r.number])), [runs.data]);
  const paper = useLoad(api.paper, [runs.data]);
  const reloadRuns = runs.reload;
  // A link can name a run saved after the list was read: read it again, once per id.
  const sought = useRef(new Set());
  useEffect(() => {
    if (!linked || !runs.data || sought.current.has(linked) || runs.data.some((r) => r.id === linked)) return;
    sought.current.add(linked);
    reloadRuns();
  }, [linked, runs.data, reloadRuns]);
  const [job, follow] = useJob(reloadRuns);
  const views = useMemo(() => ({
    desk: () => <Desk config={config.data} runs={runs} job={job} follow={follow} openRun={openRun} openView={openView} catalog={catalog} />,
    runs: () => <Runs runs={runs} selected={selected.id} focus={selected.focus} openRun={openRun} catalog={catalog} />,
    paper: () => <Paper />,
    calls: () => <Calls config={config.data} openRun={openRun} landing={landing} onLanded={() => setLanding(null)} />,
    settings: () => <Settings config={config.data} />,
    "run-it": () => <RunLocally />,
  }), [config.data, runs, job, follow, openRun, openView, landing, selected, catalog]);

  return (
    <>
      <header className={demo ? "top is-demo" : "top"}>
        <div className="top-idx">{config.data && <Indices />}</div>
        <div className="top-main">
          <h1 className="mark"><a href="#desk">Ephemeris</a></h1>
          <nav className="tabs" aria-label="Sections">
            {VIEWS.map(([key, label]) => <a key={key} href={`#${key}`} aria-current={view === key ? "page" : undefined}>{label}</a>)}
          </nav>
          {config.data && !readOnly && <Clock />}
          <ThemeSwitch />
        </div>
      </header>
      {demo && (
        <p className="notice demo-notice">
          <b>This is a demo.</b> Every company, price, rating and score here is invented, including how the named models did. Nothing here is advice. The real app runs on your own computer. <a href="#run-it">How to run it yourself</a>
        </p>
      )}
      <div className={`shell${demo ? " is-demo" : ""}${view === "run-it" ? " is-guide" : ""}`}>
        <main className="page">
          {readOnly && !demo && (
            <p className="notice">
              A read-only copy{exported.data ? `, exported ${new Date(exported.data).toLocaleString("en-GB", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })} IST` : ""}.
              These ratings are model output for analysis only, not research or investment advice. Sharing them with others needs SEBI Research Analyst registration.
            </p>
          )}
          {config.error ? <Problem error={config.error} what="the desk's settings" /> : config.data ? views[view]() : <p className="empty">Opening the desk…</p>}
        </main>
        {config.data && <Sidebar config={config.data} runs={runs.data} paper={paper} job={job} follow={follow} openRun={openRun} />}
      </div>
      <footer className="foot">
        <p>Ephemeris, for NSE and BSE. Analysis and paper trading only, not investment advice, and it places no real orders. Built on <a href="https://github.com/TauricResearch/TradingAgents" target="_blank" rel="noopener noreferrer">TradingAgents</a> by Tauric Research, Apache-2.0.</p>
      </footer>
    </>
  );
}
