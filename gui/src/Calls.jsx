import { useEffect, useState } from "react";
import { api, readOnly } from "./api.js";
import { EquityChart } from "./EquityChart.jsx";
import { asOf, pct, rupees, tone } from "./format.js";
import { KronosRecord } from "./Kronos.jsx";
import { Markdown } from "./Markdown.jsx";
import { Observed } from "./Observed.jsx";
import { Record, share, span } from "./Record.jsx";
import { Problem, Rating, useLoad } from "./shared.jsx";

const SAMPLE = { false: "in sample", null: "unknown" };

// Which of the call's price target and stop traded first, over a quarter of sessions.
function Levels({ levels: l }) {
  if (!l) return <td className="pending">open</td>;
  if (l.first === "none") return <td>–</td>;
  const levels = [l.target != null && `target ${rupees(l.target)}`, l.stop != null && `stop ${rupees(l.stop)}`].filter(Boolean).join(", ");
  const words = { target: "target first", stop: "stop first", both: "both, same day", neither: "neither" }[l.first];
  return <td title={`${levels}; ${l.first === "neither" ? `neither traded in ${l.sessions} sessions` : `after ${l.sessions} sessions`}`}>{words}{l.first === "neither" ? "" : `, ${asOf(l.date)}`}</td>;
}

// Every call with its outcome over each horizon, newest first.
function CallsTable({ calls, horizons, holdingDays }) {
  const [open, setOpen] = useState(null);
  if (!calls.length) return null;
  const samples = calls.some((c) => c.outOfSample !== true);
  const width = 5 + horizons.length + 1 + (samples ? 1 : 0) + 1;
  return (
    <div className="scroll">
      <table className="listing">
        <thead><tr>
          <th>As of</th><th>Stock</th><th>Rating</th><th title="Portfolio Manager's forecast against the index, which scoring checks">View</th><th className="n">Chance stated</th>
          {horizons.map((d) => <th key={d} className="n">vs index, {span(d)}</th>)}
          <th>Target or stop</th>{samples && <th>Sample</th>}<th>Reflection</th>
        </tr></thead>
        <tbody>
          {calls.map((c) => [
            <tr key={c.runId}>
              <td className="when">{asOf(c.asOf)}</td><td>{c.symbol}</td><td><Rating rating={c.rating} /></td><td>{c.view ?? "–"}</td>
              <td className="n">{c.beatProbability == null ? "–" : share(c.beatProbability)}</td>
              {horizons.map((d) => {
                const o = c.outcomes[d];
                if (o) return <td key={d} className={`n ${tone(o.alpha, 1)}`} title={`The stock ${pct(o.raw, 1)}, settled ${asOf(o.resolved)}`}>{pct(o.alpha, 1)}</td>;
                return d === holdingDays ? <td key={d} className="n pending">pending</td> : <td key={d} className="n">–</td>;
              })}
              <Levels levels={c.levels} />
              {samples && <td className={c.outOfSample === true ? undefined : "pending"}>{SAMPLE[c.outOfSample] ?? "out of sample"}</td>}
              <td>{c.reflection ? <button type="button" className="link" aria-expanded={open === c.runId} onClick={() => setOpen(open === c.runId ? null : c.runId)}>{open === c.runId ? "Hide" : "Read"}</button> : "–"}</td>
            </tr>,
            open === c.runId && <tr key={`${c.runId}-r`} className="reflection"><td colSpan={width}><Markdown text={c.reflection} /></td></tr>,
          ])}
        </tbody>
      </table>
    </div>
  );
}

function ScoreTable({ score }) {
  if (!score.byRating.length) return null;
  return (
    <div className="scroll"><table className="listing score">
      <thead><tr><th>Rating</th><th className="n">Calls</th><th className="n">Called the direction</th><th className="n">Mean alpha</th></tr></thead>
      <tbody>{score.byRating.map((r) => (
        <tr key={r.rating}><td><Rating rating={r.rating} /></td><td className="n">{r.n}</td><td className="n">{r.hitRate == null ? "no direction" : share(r.hitRate)}</td>
          <td className={`n ${tone(r.meanAlpha)}`}>{pct(r.meanAlpha)}</td></tr>
      ))}</tbody>
    </table></div>
  );
}

const fixed = (x) => (x == null ? "n/a" : x.toFixed(2));

// A sweep scored the paper's way: the agents' ratings traded as positions,
// beside the five rule-based baselines over the same sessions.
function Evaluation({ report }) {
  const agents = report.results[0];
  const hold = report.results.find((r) => r.name === "Buy and hold");
  const curve = agents.curve.map((p, i) => ({ date: p.date, equity: p.value, benchmark: hold.curve[i]?.value ?? p.value }));
  return (
    <section className="evaluation">
      <h5>{report.ticker}, {asOf(report.from)} to {asOf(report.to)} <span className="sub">{report.decisions} decisions, the paper's metrics</span></h5>
      <div className="scroll"><table className="listing">
        <thead><tr><th>Strategy</th><th className="n">Cumulative return</th><th className="n">Annualized</th><th className="n">Sharpe</th><th className="n">Max drawdown</th><th className="n">Trades</th></tr></thead>
        <tbody>{report.results.map((r) => (
          <tr key={r.name} className={r === agents ? "is-selected" : ""}><td>{r === agents ? "Ephemeris agents" : r.name}</td>
            <td className={`n ${tone(r.cr)}`}>{pct(r.cr)}</td><td className="n">{pct(r.arr)}</td>
            <td className="n">{fixed(r.sharpe)}</td><td className="n">{r.mdd ? pct(-r.mdd) : "0.00%"}</td><td className="n">{r.trades}</td></tr>
        ))}</tbody>
      </table></div>
      {curve.length > 1 && <EquityChart curve={curve} base={report.capital} labels={{ a: "Ephemeris agents", b: "Buy and hold", aShort: "Agents", bShort: "Hold" }} />}
      <ul className="params">
        <li>Starting capital {rupees(report.capital, true)}, {report.costBps} basis points a side, risk-free rate {(report.riskFree * 100).toFixed(2)}%.</li>
        {Object.values(report.params).map((p) => <li key={p}>{p[0].toUpperCase() + p.slice(1)}.</li>)}
      </ul>
    </section>
  );
}

export function Calls({ config, openRun, landing, onLanded }) {
  const calls = useLoad(api.calls, []);
  // Land on the named section once the calls it sits among have loaded.
  useEffect(() => {
    if (!calls.data || !landing) return;
    document.getElementById(landing)?.scrollIntoView({ block: "start" });
    onLanded();
  }, [calls.data, landing, onLanded]);
  const sweeps = useLoad(api.backtests, []);
  const [settling, setSettling] = useState(null);
  async function settle() {
    setSettling({ busy: true });
    try {
      const r = await api.settle();
      setSettling({ text: r.skipped ? "Another settlement is already running." : `Settled ${r.settled} decision${r.settled === 1 ? "" : "s"}, scored ${r.scored} outcome${r.scored === 1 ? "" : "s"} and ${r.kronos ?? 0} Kronos forecast${r.kronos === 1 ? "" : "s"}.${r.failed.length ? ` ${r.failed.length} cannot settle yet.` : ""}` });
      calls.reload();
      sweeps.reload();
    } catch (err) {
      setSettling({ error: err.message });
    }
  }
  if (calls.error) return <Problem error={calls.error} what="calls" />;
  const c = calls.data;
  return (
    <div className="calls">
      <h2 className="band">Track record
        {!readOnly && <button type="button" onClick={settle} disabled={settling?.busy}>{settling?.busy ? "Settling…" : "Settle due calls"}</button>}
      </h2>
      {settling?.text && <p className="note" role="status">{settling.text}</p>}
      {settling?.error && <p className="problem" role="alert">{settling.error}</p>}
      {c ? (
        <>
          <Record record={c.record} holdingDays={c.holdingDays} />
          {c.record.find((r) => r.days === c.holdingDays).out.byRating.length > 0 && (
            <>
              <h3 className="band">By rating <span className="sub">out of sample, over {span(c.holdingDays)}</span></h3>
              <ScoreTable score={c.record.find((r) => r.days === c.holdingDays).out} />
            </>
          )}
          <h3 className="band" id="every-call">Every call</h3>
          <Observed calls={c.calls} horizons={c.horizons} holdingDays={c.holdingDays} openRun={openRun} />
          <CallsTable calls={c.calls} horizons={c.horizons} holdingDays={c.holdingDays} />
          <h3 className="band">Kronos record</h3>
          <KronosRecord entries={c.kronos} />
        </>
      ) : <p className="empty">Reading the calls…</p>}
      <h3 className="band">Backtest sweeps</h3>
      {sweeps.error ? <Problem error={sweeps.error} what="backtest sweeps" /> : sweeps.data?.length ? sweeps.data.map((s) => (
        <section key={s.id} className="sweep">
          <h4>{s.id}</h4>
          <Record record={s.record} holdingDays={c?.holdingDays ?? s.record[0].days} level={5} />
          <ScoreTable score={s.record[0].out} />
          {s.evaluation?.map((report) => <Evaluation key={report.ticker} report={report} />)}
        </section>
      )) : sweeps.data && <p className="empty">No sweeps yet. A sweep runs a grid of dates per ticker from the terminal, for example <code>ephemeris backtest TCS.NS,INFY.NS --start 2026-09-01 --end 2026-10-15</code>.</p>}
      <p className="fineprint">Each call is one model sample, and Ephemeris does not archive social posts, so a rerun will not reproduce these scores. Ranges are 90% and count calls on one stock whose windows overlap as one. Sweeps are also scored the TradingAgents paper's way: cumulative return, annualized return, Sharpe ratio and maximum drawdown against Buy and hold, MACD, KDJ and RSI, ZMR and SMA.</p>
    </div>
  );
}
