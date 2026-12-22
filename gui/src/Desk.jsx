import { useEffect, useState } from "react";
import { api, readOnly } from "./api.js";
import { asOf, elapsed, exchange, isSettled, meaning, ratingLabel, rupees, scoreText, shortTimeFrame, summaryOf } from "./format.js";
import { KronosPanel } from "./Kronos.jsx";
import { ANALYST_LINES, LineMap, stations } from "./LineMap.jsx";
import { Markdown } from "./Markdown.jsx";
import { Observed } from "./Observed.jsx";
import { AgentStrip, LastPrice, PlanLine, Problem, Rating, useLoad } from "./shared.jsx";

function LiveRun({ job, onOpen, follow }) {
  const [problem, setProblem] = useState(null);
  async function resume() {
    try {
      follow((await api.continueRun()).request);
    } catch (err) {
      setProblem(err.message);
    }
  }
  const [, tick] = useState(0);
  useEffect(() => {
    if (job.status !== "running") return undefined;
    const id = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [job.status]);
  const start = job.events.find((e) => e.type === "start");
  const done = new Set(job.events.filter((e) => e.type === "node").map((e) => e.node));
  const analysts = job.request?.analysts ?? ANALYST_LINES.map((l) => l.key);
  const tools = job.events.filter((e) => e.type === "tool" || e.type === "warn").slice(-5).reverse();
  const took = job.status === "running" ? (job.base ? Date.now() - job.base : 0) : job.events.at(-1)?.at ?? 0;
  return (
    <div className="live">
      <p className="sr-only" role="status">{job.status === "running" ? `${done.size} agents finished` : job.status === "done" ? "Run done." : job.status === "failed" ? "Run stopped." : ""}</p>
      <header className="panel-head">
        <h2 id="route-h">{start ? `${start.instrument.symbol} as of ${asOf(start.date)}` : `${job.request?.ticker ?? "Run"}, starting`}</h2>
        <span className={`t${job.status === "running" ? " is-live" : ""}`} aria-hidden="true">{job.status === "running" ? `running ${elapsed(took)}` : job.status === "done" ? `done in ${elapsed(took)}` : "stopped"}</span>
      </header>
      <LineMap state={stations({ done, analysts, status: job.status })} />
      {job.status === "failed" && <p className="problem" role="alert">The run stopped: {job.error}</p>}
      {job.status === "failed" && job.sample && !readOnly && <p><button type="button" onClick={resume}>Continue this run</button> <span className="sub">Finished calls replay free from the journal.</span></p>}
      {problem && <p className="problem" role="alert">{problem}</p>}
      {job.status === "done" && <button type="button" className="link" onClick={() => onOpen(job.runId)}>Read the report</button>}
      {job.status === "running" && tools.length > 0 && (
        <ul className="toollog">
          {tools.map((e, i) => <li key={`${e.at}-${i}`}>{e.type === "warn" ? <b>{e.text}</b> : <>{e.agent[0].toUpperCase() + e.agent.slice(1)}: <code>{e.name}</code></>}</li>)}
        </ul>
      )}
    </div>
  );
}

function Decision({ run, onOpen }) {
  const s = run.state;
  const r = s.run_settings ?? {};
  return (
    <article className="decision">
      <Rating rating={s.final_rating} size="xl" />
      <p className="who"><b>{s.company_of_interest}</b> · {exchange(s.company_of_interest)}</p>
      <p className="means">In plain words: {meaning(s.final_rating)}.</p>
      <PlanLine plan={run.plan} call={run.call} symbol={s.company_of_interest} />
      <h3 className="sub-h">Why</h3>
      <Markdown className="prose" text={summaryOf(s.final_trade_decision)} />
      <p className="models">{r.llm_provider}: {r.quick_think_llm} for the team, {r.deep_think_llm} for the managers</p>
      <button type="button" className="link" onClick={() => onOpen(run.id)}>Read the report</button>
    </article>
  );
}

// Every saved run on one line each: the call, how it scored, and the trader's
// levels. The newest twenty show until the viewer asks for the rest.
const GLANCE = 20;

function Glance({ runs, holdingDays, openRun, catalog }) {
  const [all, setAll] = useState(false);
  if (!runs.length) return <p className="empty">No calls yet. Every run adds one, scored over the {holdingDays} trading days after the next session's close.</p>;
  const shortStops = runs.some((r) => r.shortStop != null);
  const shown = all ? runs : runs.slice(0, GLANCE);
  return (
    <>
      <div className="scroll">
        <table className="listing glance">
          <thead><tr><th>No.</th><th>Stock</th><th>Call</th><th className="n">Chance</th><th>Score</th><th>Action</th><th className="n">Last</th><th className="n">Entry</th><th className="n">Stop</th>{shortStops && <th className="n">Short stop</th>}<th className="n">Target</th><th>Time frame</th><th>As of</th><th>Analysts</th></tr></thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.id}>
                <td className="no">{catalog.get(r.id)}</td>
                <td><button type="button" className="rowlink" onClick={() => openRun(r.id)}>{r.symbol}</button></td>
                <td><span title={`In plain words: ${meaning(r.rating)}`}><Rating rating={r.rating} /></span></td>
                <td className="n" title={r.beatProbability == null ? "No chance stated" : `Chance to beat the index over ${r.horizonDays} sessions`}>{r.beatProbability == null ? "–" : `${Math.round(r.beatProbability * 100)}%`}</td>
                {isSettled(r.score) ? <td>{scoreText(r, holdingDays)}</td> : <td className="pending" title={`Scored over ${holdingDays} sessions from the next close`}>Pending</td>}
                <td>{r.action ?? "–"}</td>
                <td className="n"><LastPrice symbol={r.symbol} /></td>
                <td className="n">{rupees(r.entry)}</td>
                <td className="n">{rupees(r.stop)}</td>
                {shortStops && <td className="n">{rupees(r.shortStop)}</td>}
                <td className="n">{rupees(r.target)}</td>
                <td title={r.timeFrame ?? undefined}><span className="clip">{shortTimeFrame(r.timeFrame)}</span></td>
                <td>{asOf(r.date)}</td>
                <td><AgentStrip analysts={r.analysts} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {runs.length > GLANCE && <p className="more"><button type="button" className="link" aria-expanded={all} onClick={() => setAll(!all)}>{all ? `Show the newest ${GLANCE}` : `Show all ${runs.length} calls`}</button></p>}
    </>
  );
}

export function Desk({ runs, job, follow, openRun, openView, catalog, config }) {
  const latest = runs.data?.[0];
  const run = useLoad(() => (latest ? api.run(latest.id) : Promise.resolve(null)), [latest?.id]);
  const calls = useLoad(api.calls, [runs.data]);
  const s = run.data?.state;
  const live = job && job.status === "running";
  const opening = !run.data && (runs.loading || run.loading);
  return (
    <div className="desk">
      <section className="panel lead" aria-labelledby="latest">
        <header className="panel-head"><h2 id="latest">Latest call</h2>{s && <span>{catalog.get(run.data.id)} · as of {asOf(s.trade_date)}</span>}</header>
        {runs.error ? <Problem error={runs.error} what="runs" /> : run.error ? <Problem error={run.error} what="the latest run" />
          : run.data ? <Decision run={run.data} onOpen={openRun} /> : opening ? <p className="empty">Opening the latest run…</p>
          : <p className="empty">No runs yet. Start one under New run, or run <code>ephemeris --ticker RELIANCE.NS</code>.</p>}
      </section>
      <section className="panel kronos-panel" aria-labelledby="kronos-h">
        <header className="panel-head"><h2 id="kronos-h">Kronos forecast</h2>{s?.kronos_forecast && <span>next {s.kronos_forecast.horizon} sessions · {s.kronos_forecast.model.replace("NeoQuasar/", "")}</span>}</header>
        {s ? <KronosPanel state={s} plan={run.data.plan} /> : opening ? <p className="empty">Opening the latest run…</p> : !run.error && <p className="empty">The forecast appears with the first run.</p>}
      </section>
      <section className="panel route-panel" aria-labelledby="route-h">
        {job && (live || job.status !== "done" || job.runId !== run.data?.id) ? <LiveRun key={job.request?.ticker ?? "job"} job={job} onOpen={openRun} follow={follow} /> : run.data && (
          <>
            <header className="panel-head"><h2 id="route-h">{catalog.get(run.data.id)}, every station called</h2><span>{s.company_of_interest} · {(s.run_settings?.analysts ?? []).length} analysts</span></header>
            <LineMap
              state={stations({ done: new Set(), analysts: s.run_settings?.analysts ?? [], status: "done" })}
              onSelect={(section) => openRun(run.data.id, section)}
              verdict={ratingLabel(s.final_rating)}
              caption="Each station opens its part of the report."
            />
          </>
        )}
        {!job && !run.data && (opening ? <p className="empty" id="route-h">Opening the latest run…</p> : !run.error && <p className="empty" id="route-h">Start a run to see its route here.</p>)}
      </section>
      <section className="panel observed-panel" aria-labelledby="observed-h">
        <header className="panel-head"><h2 id="observed-h">Predicted against observed</h2><a href="#calls">Track record</a></header>
        {calls.error ? <Problem error={calls.error} what="calls" /> : calls.data && <Observed calls={calls.data.calls} horizons={calls.data.horizons} holdingDays={calls.data.holdingDays} openRun={openRun} limit={6} onOlder={() => openView("calls", "every-call")} />}
      </section>
      <section className="panel calls-strip" aria-labelledby="calls-h">
        <header className="panel-head"><h2 id="calls-h">Every call at a glance</h2><a href="#calls">Scores and reflections</a></header>
        {runs.data && <Glance runs={runs.data} holdingDays={config.holdingDays} openRun={openRun} catalog={catalog} />}
      </section>
    </div>
  );
}
