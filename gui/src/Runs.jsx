import { Fragment, useEffect, useRef } from "react";
import { api } from "./api.js";
import { asOf, exchange, meaning, ratingLabel, summaryOf, turnsOf } from "./format.js";
import { KronosPanel } from "./Kronos.jsx";
import { LineMap, stations } from "./LineMap.jsx";
import { Markdown } from "./Markdown.jsx";
import { AgentStrip, analystNames, PlanLine, Problem, Rating, useLoad } from "./shared.jsx";

const SECTIONS = [
  ["decision", "Portfolio Manager", (s) => s.final_trade_decision],
  ["market", "Market analyst", (s) => s.market_report],
  ["sentiment", "Sentiment analyst", (s) => s.sentiment_report],
  ["news", "News analyst", (s) => s.news_report],
  ["fundamentals", "Fundamentals analyst", (s) => s.fundamentals_report],
  ["kronos", "Kronos forecast", (s) => s.kronos_report],
  ["bull", "Bull researcher", (s) => s.investment_debate_state?.bull_history],
  ["bear", "Bear researcher", (s) => s.investment_debate_state?.bear_history],
  ["manager", "Research Manager", (s) => s.investment_plan],
  ["trader", "Trader", (s) => s.trader_investment_plan],
  ["aggressive", "Aggressive risk analyst", (s) => s.risk_debate_state?.aggressive_history],
  ["conservative", "Conservative risk analyst", (s) => s.risk_debate_state?.conservative_history],
  ["neutral", "Neutral risk analyst", (s) => s.risk_debate_state?.neutral_history],
];

const scrollTo = (id) => document.getElementById(id)?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
const jump = (section) => scrollTo(`part-${section}`);

// The two debates' parts, each a speaker's turns.
const DEBATES = new Set(["bull", "bear", "aggressive", "conservative", "neutral"]);

// One turn reads as the speaker's report; more read round by round.
function Turns({ text }) {
  const turns = turnsOf(text);
  if (turns.length < 2) return <Markdown text={turns[0] ?? text} />;
  return turns.map((turn, i) => <Fragment key={i}><p className="turn">Round {i + 1}</p><Markdown text={turn} /></Fragment>);
}

function RunDetail({ id, focus, number }) {
  const run = useLoad(() => api.run(id), [id]);
  const head = useRef(null);
  // Land on the named part, or move focus to the head so a screen reader hears the new run.
  useEffect(() => {
    if (run.data && focus) jump(focus);
    else if (run.data) head.current?.focus({ preventScroll: true });
  }, [run.data, focus]);
  if (run.error) return <Problem error={run.error} what="this run" />;
  if (!run.data) return <p className="empty">{run.loading ? "Opening the report…" : "This run is no longer on disk."}</p>;
  const s = run.data.state;
  const r = s.run_settings ?? {};
  // Kronos's part holds its chart even when the run kept no report text.
  const kronos = Boolean(s.kronos_forecast || s.kronos_note);
  const parts = SECTIONS.map(([key, title, pick]) => [key, title, (pick(s) ?? "").trim()]).filter(([key, , text]) => text || (key === "kronos" && kronos));
  const stages = run.data.stages ?? [];
  const why = summaryOf(s.final_trade_decision);
  return (
    <article className="report">
      <header className="report-head">
        <h2 ref={head} tabIndex={-1}><Rating rating={s.final_rating} size="lg" /> <span>{s.company_of_interest}</span></h2>
        <p className="who"><span className="cat-no">{number}</span> · {exchange(s.company_of_interest)} · as of {asOf(s.trade_date)}</p>
        <p className="means">In plain words: {meaning(s.final_rating)}.</p>
        <PlanLine plan={run.data.plan} call={run.data.call} />
        {why && <><h3 className="sub-h">Why</h3><Markdown className="prose" text={why} /></>}
        {kronos && <KronosPanel state={s} plan={run.data.plan} compact />}
        <details className="run-meta">
          <summary>How it ran</summary>
          <p><AgentStrip analysts={r.analysts} /> {analystNames(r.analysts)} · {r.llm_provider}: {r.quick_think_llm} for the team, {r.deep_think_llm} for the managers{r.model_tiers ? `, ${r.model_tiers} model split` : ""} · {r.max_debate_rounds} debate round{r.max_debate_rounds === 1 ? "" : "s"}</p>
        </details>
        {run.data.cost && !stages.length && <p className="sub">{run.data.cost}.</p>}
      </header>
      <LineMap id="report-route" state={stations({ done: new Set(), analysts: r.analysts ?? [], status: "done" })} onSelect={jump} verdict={ratingLabel(s.final_rating)} caption="Pick a station to jump to that agent's report." />
      {stages.length > 0 && <Stages stages={stages} />}
      {parts.map(([key, title, text]) => (
        <section key={key} id={`part-${key}`} className={`part${key === "decision" ? " part-decision" : ""}`}>
          <header className="panel-head"><h3>{title}</h3><button type="button" className="link" aria-label="Back to the route" onClick={() => scrollTo("report-route")}>Route</button></header>
          {key === "kronos" && kronos && <KronosPanel state={s} plan={run.data.plan} />}
          {DEBATES.has(key) ? <Turns text={text} /> : text && <Markdown text={text} />}
        </section>
      ))}
      {run.data.tools.length > 0 && (
        <details className="tools">
          <summary>Tool calls ({run.data.tools.length})</summary>
          <pre>{run.data.tools.join("\n")}</pre>
        </details>
      )}
      <p className="fineprint">Analysis only, not investment advice. Ephemeris placed no real order.</p>
    </article>
  );
}

// Where a run's model and data calls went, stage by stage, from its journal.
function Stages({ stages }) {
  const minutes = (ms) => (ms / 60000).toFixed(1);
  const k = (n) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));
  const total = (key) => stages.reduce((s, x) => s + (x[key] ?? 0), 0);
  const usd = (s) => (s.priced === false || s.usd == null ? "n/a" : `$${s.usd.toFixed(2)}`);
  const priced = stages.every((s) => s.priced !== false && s.usd != null);
  return (
    <details className="stages">
      <summary>Where the run went: {total("modelCalls")} model calls, {minutes(total("ms"))} minutes of model and data time{priced ? `, about $${total("usd").toFixed(2)} at API prices` : ""}</summary>
      <div className="scroll"><table className="listing">
        <thead><tr><th>Stage</th><th className="n">Model calls</th><th className="n">Data calls</th><th className="n">Replayed</th><th className="n">Tokens in</th><th className="n">Tokens out</th><th className="n">Cost</th><th className="n">Minutes</th></tr></thead>
        <tbody>{stages.toSorted((a, b) => b.ms - a.ms).map((s) => (
          <tr key={s.stage}><td>{s.stage}</td><td className="n">{s.modelCalls}</td><td className="n">{s.dataCalls}</td><td className="n">{s.replayed}</td><td className="n">{k(s.tokensIn)}</td><td className="n">{k(s.tokensOut)}</td><td className="n">{usd(s)}</td><td className="n">{minutes(s.ms)}</td></tr>
        ))}</tbody>
      </table></div>
    </details>
  );
}

export function Runs({ runs, selected, focus, openRun, catalog }) {
  const id = selected ?? runs.data?.[0]?.id;
  if (runs.error) return <Problem error={runs.error} what="runs" />;
  if (runs.data && !runs.data.length) return <p className="empty">No runs yet. Start one under New run.</p>;
  return (
    <div className="runs">
      <nav className="runlist" aria-label="Saved runs">
        <header className="panel-head"><h2>Runs</h2><span>{runs.data?.length ?? ""} saved</span></header>
        <ul className="runitems">
          {(runs.data ?? []).map((r) => (
            <li key={r.id}>
              <button type="button" className="runitem" aria-current={r.id === id ? "true" : undefined} onClick={() => openRun(r.id)}>
                <b>{r.symbol}</b><Rating rating={r.rating} />
                <small>{catalog.get(r.id)} · as of {asOf(r.date)}</small>
              </button>
            </li>
          ))}
        </ul>
      </nav>
      {id && <RunDetail key={id} id={id} focus={focus} number={catalog.get(id)} />}
    </div>
  );
}
