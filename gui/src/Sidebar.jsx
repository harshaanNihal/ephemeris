import { useCallback, useEffect, useState } from "react";
import { api, demo, readOnly } from "./api.js";
import { istDayMonth, pct, rupees, tone } from "./format.js";
import { refreshQuotes, useQuotes } from "./quotes.js";
import { PaperLine, Problem } from "./shared.jsx";
import { StockSearch } from "./StockSearch.jsx";
import { edits, updateWatchlist, useWatchlist } from "./watchlist.js";

function quoteTime(q, open) {
  if (!q?.at) return "";
  const at = new Date(q.at);
  const time = at.toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" });
  const day = istDayMonth(at) === istDayMonth(new Date()) ? "" : `${istDayMonth(at)}, `;
  if (demo) return `Invented prices, ${istDayMonth(at)}`;
  if (readOnly) return `Prices at export, ${day}${time} IST`;
  return open ? `Live, ${q.delayMinutes ?? 15} min delayed` : `Closing prices, ${day}${time} IST`;
}

// A quote's IST trading day, as YYYY-MM-DD so days compare in order.
const istDay = (at) => new Date(at).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

// One stock with its last price. A stock with a saved run opens its latest one.
// A quote older than the list's own says, in place of its move, the day the stock last traded.
function Row({ symbol, q, latestDay, run, openRun, onRemove }) {
  const [base, suffix] = symbol.split(".");
  const stale = q?.at && latestDay && istDay(q.at) < latestDay ? `last traded ${istDayMonth(new Date(q.at))}` : null;
  // pct and tone treat a percentage that rounds to zero; the rupee change needs its own check.
  const flat = q?.change != null && Math.abs(q.change) < 0.005;
  const move = stale ?? (q?.change == null ? "" : `${flat ? "" : q.change >= 0 ? "+" : "−"}${Math.abs(q.change).toFixed(2)} (${pct(q.changePct)})`);
  const moveTone = stale || flat ? "" : tone(q?.changePct);
  const body = (
    <>
      <span className="wl-name"><b>{base}</b> <small>{suffix === "BO" ? "BSE" : "NSE"}</small></span>
      <span className={`wl-price ${moveTone}`}>{q ? rupees(q.price) : "–"}</span>
      <span className="wl-co">{q?.name ?? "price at the next refresh"}</span>
      <span className={`wl-move ${stale ? "is-stale" : moveTone}`}>{move}</span>
    </>
  );
  return (
    <li className={onRemove ? "removable" : undefined}>
      {run ? <button type="button" className="wl-row" onClick={() => openRun(run)} aria-label={`${symbol}${q ? `, ${rupees(q.price)}, ${stale ?? pct(q.changePct)}` : ""}. Open its latest run`}>{body}</button> : <div className="wl-row">{body}</div>}
      {onRemove && <button type="button" className="wl-remove" onClick={onRemove} aria-label={`Remove ${symbol} from this section`} title="Remove from this section">×</button>}
    </li>
  );
}

// The tab a viewer last had open: a convenience, so a blocked store only forgets it.
const TAB = "ephemeris-watch-tab";
const rememberedTab = () => {
  try { return localStorage.getItem(TAB); } catch { return null; }
};

// One list at a time, as a broker app shows its watchlists: All is every stock
// the desk prices (each section's, each with a run, each held on paper), and
// each section is its own tab with a box that adds stocks to it. Settings
// organizes the sections.
function Watchlist({ runs, openRun }) {
  const quotes = useQuotes();
  const { list } = useWatchlist();
  const [tab, setTab] = useState(rememberedTab);
  const [error, setError] = useState(null);
  const byQuote = new Map((quotes?.quotes ?? []).map((q) => [q.symbol, q]));
  const latest = new Map();
  for (const r of runs ?? []) if (!latest.has(r.symbol)) latest.set(r.symbol, r.id);
  const sections = list?.sections ?? [];
  const desk = (quotes?.quotes ?? []).map((q) => q.symbol).filter((s) => !s.startsWith("^"));
  const current = sections.find((s) => s.name === tab) ?? null;
  const shown = current ? current.symbols : desk;
  // The head stamps the newest stock quote; a stock that has not traded since keeps an older one.
  const stamp = (quotes?.quotes ?? []).filter((q) => !q.symbol.startsWith("^") && q.at).reduce((a, q) => (!a || q.at > a.at ? q : a), null);
  const latestDay = stamp ? istDay(stamp.at) : null;

  function choose(name) {
    setTab(name);
    try { localStorage.setItem(TAB, name ?? ""); } catch { /* storage blocked: this visit only */ }
  }
  async function change(edit) {
    setError(null);
    try {
      await updateWatchlist(edit);
      refreshQuotes();
      return true;
    } catch (e) {
      setError(e.message);
      return false;
    }
  }

  return (
    <section className="watch" aria-labelledby="watch-h">
      <header className="side-head">
        <h2 id="watch-h">Watchlist</h2>
        <span>{stamp ? quoteTime(stamp, quotes.open) : ""}</span>
      </header>
      {sections.length > 0 && (
        <nav className="wl-tabs" aria-label="Watchlist sections">
          {[[null, "All", desk.length], ...sections.map((s) => [s.name, s.name, s.symbols.length])].map(([name, label, count]) => (
            <button key={label} type="button" aria-pressed={(current?.name ?? null) === name} onClick={() => choose(name)}>{label} <span>{count}</span></button>
          ))}
        </nav>
      )}
      {!readOnly && current && <StockSearch id="wl-search" label={`Add a stock to ${current.name}`} placeholder="Add a stock: symbol or company" onPick={(symbol) => change((l) => edits.addStocks(l, current.name, [symbol]))} />}
      {!quotes ? <p className="empty">Fetching prices…</p> : !shown.length ? (
        <p className="empty">{current ? `${current.name} has no stocks yet. Add one in the box above.` : "No stocks yet. Every stock you run joins this list."}</p>
      ) : (
        <ul className="watchlist">
          {shown.map((symbol) => <Row key={symbol} symbol={symbol} q={byQuote.get(symbol)} latestDay={latestDay} run={latest.get(symbol)} openRun={openRun} onRemove={!readOnly && current ? () => change((l) => edits.removeStock(l, current.name, symbol)) : null} />)}
        </ul>
      )}
      {error && <p className="problem wl-problem" role="alert">{error}</p>}
      {!readOnly && list && (
        <p className="wl-organize">
          <a href="#settings">{sections.length ? "Organize sections" : "Group stocks into sections"}</a>
          {!sections.length && <span className="hint"> such as Banks or Small caps, each a tab here.</span>}
        </p>
      )}
    </section>
  );
}

// Today in India by the browser's clock, looked up again when the page is
// returned to, so a tab left open overnight does not offer yesterday.
function useToday() {
  const [today, setToday] = useState(() => istDay(Date.now()));
  const refresh = useCallback(() => setToday(istDay(Date.now())), []);
  useEffect(() => {
    addEventListener("focus", refresh);
    addEventListener("visibilitychange", refresh);
    return () => {
      removeEventListener("focus", refresh);
      removeEventListener("visibilitychange", refresh);
    };
  }, [refresh]);
  return [today, refresh];
}

export function RunForm({ config, busy, onStart }) {
  const [today, refreshToday] = useToday();
  // An empty date is today: it is left out of the request and the desk uses its own.
  const [form, setForm] = useState(() => ({
    ticker: "", date: "", depth: String(config.depth), provider: config.provider,
    quickModel: config.quickModel ?? "", deepModel: config.deepModel ?? "", tiers: config.tiers,
    analysts: config.analysts.map((a) => a.key).filter((key) => key !== "kronos" || config.kronosUp), paper: false,
  }));
  const [error, setError] = useState(null);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));
  function pickProvider(e) {
    const provider = e.target.value;
    const same = provider === config.provider;
    const [quick, deep] = config.defaultModels[provider] ?? ["", ""];
    setForm((f) => ({ ...f, provider, quickModel: same ? config.quickModel : quick, deepModel: same ? config.deepModel : deep }));
  }
  function toggleAnalyst(key) {
    setForm((f) => ({ ...f, analysts: f.analysts.includes(key) ? f.analysts.filter((k) => k !== key) : [...f.analysts, key] }));
  }
  async function submit(e) {
    e.preventDefault();
    setError(null);
    try {
      const job = await api.startRun({ ...form, date: form.date || undefined, depth: Number(form.depth) });
      onStart(job.request);
    } catch (err) {
      setError(err.message);
    }
  }
  return (
    <section className="newrun" aria-labelledby="newrun-h">
      <header className="side-head"><h2 id="newrun-h">New run</h2></header>
      <form className="runform" onSubmit={submit} onFocus={refreshToday}>
        <div className="fields">
          <label htmlFor="ticker">Ticker<input id="ticker" required autoComplete="off" spellCheck="false" placeholder="RELIANCE.NS" value={form.ticker} onChange={set("ticker")} /></label>
          <label htmlFor="date">As of<input id="date" type="date" max={today} required value={form.date || today} onChange={(e) => { const date = e.target.value; setForm((f) => ({ ...f, date: date === today ? "" : date })); }} /></label>
          <label htmlFor="depth" className="wide">Debate depth
            <select id="depth" value={form.depth} onChange={set("depth")}>
              <option value="1">Shallow, 1 round</option><option value="3">Medium, 3 rounds</option><option value="5">Deep, 5 rounds</option>
            </select>
          </label>
        </div>
        <fieldset className="checks">
          <legend>Analysts</legend>
          {config.analysts.map((a) => (
            <label key={a.key} htmlFor={`analyst-${a.key}`}><input id={`analyst-${a.key}`} type="checkbox" checked={form.analysts.includes(a.key)} disabled={a.key === "kronos" && !config.kronosUp} onChange={() => toggleAnalyst(a.key)} />{a.name.replace(" Analyst", "")}</label>
          ))}
          {!config.kronosUp && <p className="hint">Kronos is off. Start it with <code>ephemeris kronos</code>.</p>}
          <label htmlFor="paper" className="paper-check"><input id="paper" type="checkbox" checked={form.paper} onChange={set("paper")} />Record a paper order</label>
        </fieldset>
        <details className="modelset">
          <summary>Models <span>{form.provider}, {form.tiers} split</span></summary>
          <div className="fields">
            <label htmlFor="provider">Provider<select id="provider" value={form.provider} onChange={pickProvider}>{config.providers.map((p) => <option key={p}>{p}</option>)}</select></label>
            <label htmlFor="tiers">Model split
              <select id="tiers" value={form.tiers} onChange={set("tiers")}>
                <option value="paper">Paper: deep model writes and decides</option><option value="original">Original: deep model for managers only</option>
              </select>
            </label>
            <label htmlFor="quick" className="wide">Quick model<input id="quick" spellCheck="false" value={form.quickModel} onChange={set("quickModel")} /></label>
            <label htmlFor="deep" className="wide">Deep model<input id="deep" spellCheck="false" value={form.deepModel} onChange={set("deepModel")} /></label>
          </div>
        </details>
        <div className="go">
          <button type="submit" className="primary" disabled={busy || !form.analysts.length}>{busy ? "Run in progress" : "Start run"}</button>
          <p className="hint">{form.tiers === "paper" ? "13 to 18 minutes" : "Shorter than the paper split"}. {form.provider === "claude-code" ? "Uses your Claude plan's limits through the claude CLI." : `Spends credits on your ${form.provider} key.`}</p>
        </div>
        {error && <p className="problem" role="alert">{error}</p>}
      </form>
    </section>
  );
}

function PaperSummary({ paper }) {
  return (
    <section className="side-paper" aria-labelledby="side-paper-h">
      <header className="side-head"><h2 id="side-paper-h"><a href="#paper">Paper book</a></h2><span>{paper.data ? `${rupees(paper.data.capital, true)} capital` : ""}</span></header>
      {paper.error ? <Problem error={paper.error} what="the paper book" /> : <PaperLine paper={paper.data} compact />}
    </section>
  );
}

export function Sidebar({ config, runs, paper, job, follow, openRun }) {
  return (
    <aside className="sidebar" aria-label="Watchlist and new run">
      <Watchlist runs={runs} openRun={openRun} />
      {!readOnly && <RunForm config={config} busy={job?.status === "running"} onStart={follow} />}
      <PaperSummary paper={paper} />
      <p className="side-note">Analysis and paper trading only. Ephemeris places no real orders.</p>
    </aside>
  );
}
