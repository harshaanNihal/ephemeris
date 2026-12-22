import { useState } from "react";
import { resolvesOn } from "../../src/india.js";
import { asOf, pct, reachOf } from "./format.js";
import { Rating } from "./shared.jsx";
import { sideOf } from "../../src/agents/rating.js";
import { leftOut } from "../../src/scorecard.js";

// Predicted against observed: is each call going the way it said? A call says
// it with its view (Outperform, In line, Underperform), or before views with
// its rating's lean. Calls come in batches, one per date. A batch's bar counts
// where its calls stand over the chosen horizon; opened, it has a row per call
// whose bar runs from the index to the stock's lead or lag on it. Green is the
// way the call said, red against it, solid once the window has settled and
// pale while it trades. A row the record does not score is faded.

const SPAN = { 5: "1 week", 21: "1 month", 63: "1 quarter" };
const span = (d) => SPAN[d] ?? `${d} sessions`;

// Where a call stands, in the order the bars stack them.
const STATES = [
  ["right", "came true"],
  ["ahead", "going its way"],
  ["hold", "no direction"],
  ["behind", "going against it"],
  ["wrong", "did not come true"],
  ["none", "no session yet"],
];
const WORDS = Object.fromEntries(STATES);

// The settled outcome over `days` sessions, else the latest point of the
// call's track within them.
function standing(call, days) {
  const settled = call.outcomes[days];
  const point = settled ? { ...settled, date: settled.resolved, sessions: days } : call.track?.findLast((p) => p.sessions <= days) ?? null;
  const side = sideOf(call);
  const state = !point ? "none" : !side ? "hold" : point.alpha * side > 0 ? (settled ? "right" : "ahead") : settled ? "wrong" : "behind";
  const left = leftOut({ ...call, ...settled });
  return { call, point, settled: Boolean(settled), state, left, faded: call.outOfSample !== true || Boolean(left) };
}

const count = (rows) => STATES.map(([key]) => [key, rows.filter((r) => r.state === key).length]).filter(([, n]) => n);
const words = (counts) => counts.map(([key, n]) => `${n} ${WORDS[key]}`).join(" · ");

function Split({ rows, className = "" }) {
  const counts = count(rows);
  return (
    <span className={`split ${className}`} role="img" aria-label={words(counts)}>
      {counts.map(([key, n]) => <i key={key} className={`is-${key}`} style={{ flexGrow: n }} />)}
    </span>
  );
}

// A bar past the scale runs to the cell's edge and ends in a cap.
function Bar({ alpha, reach }) {
  const over = alpha != null && Math.abs(alpha) > reach;
  const width = alpha == null ? 0 : (Math.min(1, Math.abs(alpha) / reach) * 50);
  return <span className="track">{alpha != null && <i className={`${alpha >= 0 ? "ahead-of" : "behind-of"}${over ? " is-over" : ""}`} style={{ width: `${width}%` }} />}</span>;
}

function Batch({ date, rows, days, reach, open, openRun }) {
  const sorted = rows.toSorted((a, b) => (b.point?.alpha ?? -Infinity) - (a.point?.alpha ?? -Infinity));
  const traded = Math.max(0, ...rows.map((r) => r.point?.sessions ?? 0));
  const due = resolvesOn(date, days);
  const when = rows.every((r) => r.settled) ? `settled after the close on ${asOf(due)}`
    : `${traded ? `${traded} of ${days} sessions traded` : "no session traded yet"}, settles after the close on ${asOf(due)}`;
  return (
    <details className="batch" open={open}>
      <summary>
        <span className="batch-date"><b>{asOf(date)}</b> {rows.length} call{rows.length === 1 ? "" : "s"}</span>
        <Split rows={rows} />
        <span className="batch-when">{when}</span>
        <span className="batch-counts">{words(count(rows))}</span>
      </summary>
      <div className="scroll">
        <table className="listing tracker">
          <thead><tr>
            <th>Stock</th><th>Rating and view</th>
            <th className="axis-h" aria-label={`Lead or lag on the index, from ${pct(-reach, 0)} to ${pct(reach, 0)}`}><span className="scale"><span>{pct(-reach, 0)}</span><span>index</span><span>{pct(reach, 0)}</span></span></th>
            <th className="n">vs index</th><th className="n">Stock moved</th><th>Where it stands</th>
          </tr></thead>
          <tbody>
            {sorted.map(({ call, point, settled, state, left, faded }) => (
              <tr key={call.runId} className={`is-${state}${settled ? " is-settled" : ""}${faded ? " is-faded" : ""}`}>
                <td className="c-stock"><button type="button" className="rowlink" onClick={() => openRun(call.runId)}>{call.symbol}</button></td>
                <td className="c-call"><Rating rating={call.rating} />{call.view && <span className="view-of" title="Portfolio Manager's forecast against the index, which this row checks">{call.view}</span>}</td>
                <td className="bar-cell"><Bar alpha={point?.alpha} reach={reach} /></td>
                <td className="n c-vs">{pct(point?.alpha, 1)}</td>
                <td className="n c-moved" data-label="stock">{pct(point?.raw, 1)}</td>
                <td className={`c-status st-${state}`} title={[
                  `Chance stated: ${call.beatProbability == null ? "none" : `${Math.round(call.beatProbability * 100)}% to beat the index`}`,
                  point && `${settled ? "Settled" : "Through"} ${asOf(point.date)}, ${point.sessions} of ${days} sessions`,
                  left === "blind" ? `The ${call.blind.join(" and ")} analyst${call.blind.length > 1 ? "s" : ""} wrote with no data, so the record leaves this call out` : null,
                  left === "untraded" ? "The stock did not trade on this window's first or last session, so the record leaves it out" : null,
                  call.outOfSample === false ? "Dated inside the models' training data" : call.outOfSample == null ? "Training-data date unknown" : null,
                ].filter(Boolean).join(". ")}>{state === "hold" ? `no direction${settled ? ", settled" : ", so far"}` : WORDS[state]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

// `limit` keeps the newest batches; the split bar and legend still count every
// call, and `onOlder` opens the rest on Calls.
export function Observed({ calls, horizons, holdingDays, openRun, limit, onOlder }) {
  const [days, setDays] = useState(holdingDays);
  if (!calls.length) return <p className="empty">No calls yet. Each run adds one, checked against its index over {span(holdingDays)}, 1 month, 1 quarter.</p>;
  const rows = calls.map((c) => standing(c, days));
  const reach = reachOf(rows.filter((r) => r.point).map((r) => r.point.alpha));
  const every = [...Map.groupBy(rows, (r) => r.call.asOf)];
  const batches = limit ? every.slice(0, limit) : every;
  const older = every.length - batches.length;
  // The newest batch with a session traded opens; one with none would be empty rows.
  const opened = Math.max(0, batches.findIndex(([, batch]) => batch.some((r) => r.point)));
  const tally = Object.fromEntries(count(rows));
  const n = (key) => tally[key] ?? 0;
  const firstDue = rows.filter((r) => !r.settled).map((r) => resolvesOn(r.call.asOf, days)).sort()[0];
  const settled = rows.filter((r) => r.settled).length;
  return (
    <figure className="chart observed">
      <div className="observed-head">
        <fieldset className="segmented" aria-label="Horizon">
          {horizons.map((d) => (
            <label key={d}><input type="radio" name="observed-horizon" value={d} checked={days === d} onChange={() => setDays(d)} />{span(d)}</label>
          ))}
        </fieldset>
        <p className="tally">
          {settled ? `${settled} settled over ${span(days)}: ${n("right")} came true, ${n("wrong")} did not.` : `None has settled over ${span(days)} yet.`}
          {" "}{n("ahead") + n("behind") ? `Of ${n("ahead") + n("behind")} still trading, ${n("ahead")} ${n("ahead") === 1 ? "is" : "are"} going the way ${n("ahead") === 1 ? "it" : "they"} said.` : ""}
          {firstDue && !settled ? ` The first settles after the close on ${asOf(firstDue)}.` : ""}
        </p>
      </div>
      <Split rows={rows} className="split-all" />
      <ul className="legend standing">
        {STATES.map(([key, label]) => <li key={key}><i className={`swatch is-${key}`} />{label} <b>{n(key)}</b></li>)}
      </ul>
      {batches.map(([date, batch], i) => <Batch key={date} date={date} rows={batch} days={days} reach={reach} open={i === opened} openRun={openRun} />)}
      {older > 0 && <p className="more"><a href="#calls" onClick={(e) => { e.preventDefault(); onOlder(); }}>{older} older batch{older === 1 ? "" : "es"} on Calls</a></p>}
      {rows.some((r) => r.faded) && <p className="hint">The record leaves out faded rows: an analyst had no data, the stock did not trade on the window's first or last session, or the models may already know what followed.</p>}
      <figcaption className="sub">Each bar is the stock's lead or lag on its index (Nifty 50, or the Sensex for BSE listings) from the first close after the call. Green went the way the call said and red against it; solid bars have settled, pale ones are still trading. Open a batch for its calls, and a stock for its report.</figcaption>
    </figure>
  );
}
