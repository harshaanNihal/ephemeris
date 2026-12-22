import { kronosNotes } from "../../src/agents/kronosNotes.js";
import { readOnly } from "./api.js";
import { asOf, pct, ratingLabel, ratingTone, rupees, tone } from "./format.js";
import { KronosChart } from "./KronosChart.jsx";

// Kronos beside the desk's own call: agreement is the forecast's direction
// against the rating's side, never a verdict on either.
function agreement(direction, rating) {
  const side = ratingTone(rating);
  if (side === "none") return "The desk made no readable call, so there is nothing to compare.";
  if (direction === "No clear direction") return "Kronos shows no clear direction, so it neither backs nor opposes the call.";
  if (side === "hold") return `Kronos leans ${direction.toLowerCase()}; the desk holds, so they do not clash.`;
  return (direction === "Up") === (side === "bull") ? "Kronos points the same way as the desk." : "Kronos points against the desk.";
}

// Each model the run asked, on the same candles, and whether they agree.
function Compared({ forecasts }) {
  const sides = new Set(forecasts.map((k) => k.direction));
  const agree = sides.size === 1 && !sides.has("No clear direction");
  return (
    <p className="fineprint">
      {forecasts.map((k) => `${k.model.replace("NeoQuasar/", "")}: ${k.direction}, ${pct(k.move, 1)} (${k.pathsUp} of ${k.samples} paths up)`).join(" · ")}.{" "}
      {agree ? "The models agree." : "The desk should not lean on the forecast."}
    </p>
  );
}

// `compact` draws the chart and Kronos's signal for a run's head, which
// already shows the call; the comparison and spec sit in the Kronos part.
export function KronosPanel({ state, plan, compact }) {
  const f = state.kronos_forecast;
  if (!f) {
    return (
      <p className="empty">
        {state.kronos_note ? `Kronos was ${state.kronos_note}.` : "This run has no Kronos forecast."}
        {!readOnly && !state.kronos_note && <> Turn it on with <code>EPHEMERIS_KRONOS=on</code> in <code>.env</code> and start it with <code>ephemeris kronos</code>.</>}
      </p>
    );
  }
  const end = f.steps.at(-1);
  // Another model on the same candles that points elsewhere weakens the signal;
  // say so where the signal is read, not only in the fine print.
  const others = (state.kronos_forecasts ?? []).filter((k) => k.model !== f.model && k.direction !== f.direction);
  // The desk's call leads; Kronos sits beside it at a smaller size, one signal in the debate.
  const signal = (
    <div>
      <h3>Kronos signal</h3>
      <p className={`signal tone-${f.direction === "Up" ? "bull" : f.direction === "Down" ? "bear" : "hold"}`}>{f.direction}, {pct(f.move, 1)}</p>
      <p>{pct(f.low, 1)} to {pct(f.high, 1)} by {asOf(end.date)}. {f.pathsUp} of {f.samples} paths end above {rupees(f.lastClose)}.</p>
      {others.length > 0 && <p className="split-note">{others.map((k) => `${k.model.replace("NeoQuasar/", "")} says ${k.direction}, ${pct(k.move, 1)}`).join("; ")}, so the two Kronos models disagree with each other.</p>}
      {compact && <p>{agreement(f.direction, state.final_rating)}</p>}
    </div>
  );
  // A run's head already shows the rating, so it gets the chart and the signal alone.
  if (compact) return <div className="kronos"><KronosChart forecast={f} /><div className="versus compact">{signal}</div></div>;
  const verdict = (
    <>
      <div>
        <h3>Desk's call</h3>
        <p className={`big tone-${ratingTone(state.final_rating)}`}>{ratingLabel(state.final_rating)}{plan?.action && plan.action.toLowerCase() !== String(state.final_rating).toLowerCase() ? `, ${plan.action}` : ""}</p>
        <p>{agreement(f.direction, state.final_rating)}</p>
      </div>
      {signal}
    </>
  );
  return (
    <div className="kronos">
      <KronosChart forecast={f} />
      {state.kronos_forecasts?.length > 1 && <Compared forecasts={state.kronos_forecasts} />}
      <div className="versus">
        {verdict}
        <details className="spec-more">
          <summary>Model and settings</summary>
          <dl className="summary spec">
            <div><dt>Model</dt><dd>{f.model.replace("NeoQuasar/", "")}</dd></div>
            <div><dt>Horizon</dt><dd>{f.horizon} sessions</dd></div>
            <div><dt>Candles read</dt><dd>{f.lookback}, up to {asOf(f.asOf)}</dd></div>
            <div><dt>Paths</dt><dd>{f.samples}</dd></div>
            <div><dt>Seed</dt><dd>{f.seed}</dd></div>
          </dl>
        </details>
        <p className="meta">Price history only, no news: one signal in the debate, never the call.</p>
        {kronosNotes(f, asOf).map((n) => <p key={n.kind} className="caution" role="note">{n.title}: {n.text}</p>)}
      </div>
    </div>
  );
}

// Each Kronos forecast, scored once its horizon has traded (docs/kronos.md).
export function KronosRecord({ entries = [] }) {
  if (!entries.length) return <p className="empty">No Kronos forecast scored yet. Settling calls scores each one after its five sessions trade.</p>;
  const called = entries.filter((e) => e.directionRight != null);
  const inside = entries.filter((e) => e.inRange).length;
  const off = entries.reduce((t, e) => t + Math.abs(e.medianError), 0) / entries.length;
  return (
    <>
      <dl className="summary">
        <div><dt>Scored</dt><dd>{entries.length}</dd></div>
        <div><dt>Direction right</dt><dd>{called.length ? `${called.filter((e) => e.directionRight).length} of ${called.length}` : "–"}</dd></div>
        <div><dt>Inside the range</dt><dd>{inside} of {entries.length}</dd></div>
        <div><dt>Median off by</dt><dd>{(off * 100).toFixed(1)}% on average</dd></div>
      </dl>
      <div className="scroll">
        <table className="listing">
          <thead><tr><th>Stock</th><th>Model</th><th>Last candle</th><th>Kronos</th><th className="n">Range</th><th className="n">Actual</th><th>Direction</th><th>Range</th><th>Settled</th></tr></thead>
          <tbody>{entries.map((e) => (
            <tr key={`${e.runId}|${e.model}`}>
              <td>{e.symbol}{e.shortHistory && <span className="pending"> short history</span>}{!e.pointInTime && <span className="pending"> not point-in-time</span>}</td>
              <td>{e.model.replace("NeoQuasar/", "")}</td>
              <td>{asOf(e.asOf)}</td><td>{e.direction}, {pct(e.move, 1)}</td><td className="n">{pct(e.low, 1)} to {pct(e.high, 1)}</td>
              <td className={`n ${tone(e.actualMove, 1)}`}>{pct(e.actualMove, 1)}</td>
              <td>{e.directionRight == null ? "no call" : e.directionRight ? "right" : "wrong"}</td><td>{e.inRange ? "inside" : "outside"}</td><td>{asOf(e.resolved)}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </>
  );
}
