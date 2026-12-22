import { useState } from "react";
import { pct, ticks, tone } from "./format.js";
import { useWidth } from "./useWidth.js";

// The desk's record with its uncertainty (src/scorecard.js): out-of-sample
// figures, how stated chances held up, and the edge over each horizon.

export const share = (x) => (x == null ? "–" : `${Math.round(x * 100)}%`);
const SPAN = { 5: "1 week", 21: "1 month", 63: "1 quarter" };
export const span = (days) => SPAN[days] ?? `${days} sessions`;
const settledIn = (card) => card.out.calls + card.in.calls + card.unknown.calls;

// The figures row, each a one-line value. The rule-based baselines sit under
// it, beside the edge they match: like it, they are before charges.
function Figures({ card }) {
  const { out } = card;
  const c = out.calibration;
  return (
    <>
      <dl className="summary figures">
        <div title="Calls needed to tell this hit rate from a coin toss"><dt>Independent calls</dt><dd>{out.hit ? out.hit.independent : "–"}<span className="move">{!out.hit ? "none settled yet" : out.needed ? `of about ${out.needed} needed` : ""}</span></dd></div>
        <div>
          <dt>Direction right</dt>
          <dd>{share(out.hit?.rate)}{out.hit?.range && <span className="move">{share(out.hit.range[0])} to {share(out.hit.range[1])}</span>}</dd>
        </div>
        <div>
          <dt>Edge a call</dt>
          <dd className={out.edge ? tone(out.edge.mean) : ""}>{out.edge ? pct(out.edge.mean) : "–"}{out.edge?.range && <span className="move">{pct(out.edge.range[0], 1)} to {pct(out.edge.range[1], 1)}</span>}</dd>
        </div>
        <div>
          <dt>After charges, a call</dt>
          <dd className={out.edge ? tone(out.edge.net) : ""}>{out.edge ? pct(out.edge.net) : "–"}{out.edge?.net != null && <span className="move">charges {pct(Math.abs(out.edge.mean - out.edge.net)).replace("+", "")} a call</span>}</dd>
        </div>
        <div><dt>Stated chances, Brier</dt><dd>{c ? c.brier.toFixed(3) : "–"}<span className="move">{c ? `coin toss ${c.coin.toFixed(3)}` : "none settled yet"}</span></dd></div>
      </dl>
    </>
  );
}

// Where each dot's "n calls" goes: right of it, else below, left or above,
// wherever it covers no dot and no other label. Widths are estimated from the
// 12px UI font.
function placeLabels(dots, width, height) {
  const boxes = dots.map((d) => ({ x: d.x - d.r, y: d.y - d.r, w: 2 * d.r, h: 2 * d.r }));
  const hits = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  return dots.map((d) => {
    const w = d.label.length * 7, h = 12;
    const spots = [
      { x: d.x + d.r + 4, y: d.y - h / 2 },
      { x: d.x - w / 2, y: d.y + d.r + 3 },
      { x: d.x - d.r - 4 - w, y: d.y - h / 2 },
      { x: d.x - w / 2, y: d.y - d.r - 3 - h },
    ].map((s) => ({ ...s, w, h }));
    const spot = spots.find((s) => s.x >= 0 && s.y >= 0 && s.x + w <= width && s.y + h <= height && !boxes.some((b) => hits(s, b))) ?? spots[0];
    boxes.push(spot);
    return { text: d.label, x: spot.x, y: spot.y + h - 2 };
  });
}

// Stated chance against how often the stock then beat its index, one dot per
// fifth of 0 to 100%, sized by its calls, beside the line where the two agree.
const RH = 240, RM = { l: 58, r: 16, t: 12, b: 36 };

function Reliability({ calibration, days }) {
  const [hover, setHover] = useState(null);
  const [ref, width] = useWidth(360);
  const bins = calibration?.bins.filter((b) => b.n) ?? [];
  if (!bins.length) return <p className="empty">No call with a stated chance has settled. This fills in as {span(days)} windows settle.</p>;
  const W = Math.max(260, Math.min(420, width));
  const x = (p) => RM.l + p * (W - RM.l - RM.r);
  const y = (p) => RM.t + (1 - p) * (RH - RM.t - RM.b);
  const most = Math.max(...bins.map((b) => b.n));
  const r = (n) => 4 + 5 * Math.sqrt(n / most);
  const h = hover == null ? null : bins[hover];
  const labels = placeLabels(bins.map((b) => ({ x: x(b.chance), y: y(b.beat), r: r(b.n), label: `${b.n} call${b.n === 1 ? "" : "s"}` })), W, RH);
  return (
    <figure className="chart">
      <div className="plot" ref={ref}>
        <svg viewBox={`0 0 ${W} ${RH}`} width={W} height={RH} role="img"
          aria-label={`Stated chance against how often the stock beat its index over ${span(days)}: ${bins.map((b) => `${share(b.chance)} stated, ${share(b.beat)} beat, ${b.n} calls`).join("; ")}`}>
          {[0, 0.5, 1].map((v) => (
            <g key={v} className="grid">
              <line x1={RM.l} x2={W - RM.r} y1={y(v)} y2={y(v)} />
              <text x={RM.l - 8} y={y(v) + 4} textAnchor="end">{share(v)}</text>
              <text className="axis" x={x(v)} y={RH - 18} textAnchor={v === 0 ? "start" : v === 1 ? "end" : "middle"}>{share(v)}</text>
            </g>
          ))}
          <text className="axis" x={(RM.l + W - RM.r) / 2} y={RH - 2} textAnchor="middle">stated chance of beating the index</text>
          <text className="axis" transform={`translate(12 ${(RM.t + RH - RM.b) / 2}) rotate(-90)`} textAnchor="middle">how often it did</text>
          <line className="agree" x1={x(0)} y1={y(0)} x2={x(1)} y2={y(1)} />
          <text className="direct muted" x={x(0.97)} y={y(0.97) + 16} textAnchor="end">as stated</text>
          {bins.map((b, i) => (
            <g key={b.from} onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)}>
              <circle className="end s2" cx={x(b.chance)} cy={y(b.beat)} r={r(b.n)} />
              <circle cx={x(b.chance)} cy={y(b.beat)} r="16" fill="transparent" />
            </g>
          ))}
          {labels.map((l, i) => <text key={bins[i].from} className="direct halo" x={l.x} y={l.y}>{l.text}</text>)}
        </svg>
        {h && (
          <div className="tip" style={{ left: `${(x(h.chance) / W) * 100}%`, top: `${Math.max(0, y(h.beat) - 70)}px` }}>
            <b>Stated {share(h.from)} to {share(h.to)}</b>
            <span>{h.n} call{h.n === 1 ? "" : "s"}, {share(h.chance)} stated on average</span>
            <span>{share(h.beat)} beat the index</span>
          </div>
        )}
      </div>
      <figcaption className="sub">Dots on the line mean the stated chances came true as often as stated. Below it, the desk was too sure of the stock; above it, not sure enough.</figcaption>
    </figure>
  );
}

// The edge from following the calls over each horizon: a dot at the mean
// with its 90% range, against no edge at all.
const EH = 240, EM = { l: 52, r: 16, t: 16, b: 44 };

function EdgeByHorizon({ record }) {
  const [hover, setHover] = useState(null);
  const [ref, width] = useWidth(360);
  const points = record.map((card) => ({ days: card.days, edge: card.out.edge, n: card.out.hit?.independent ?? 0 }));
  if (!points.some((p) => p.edge)) return <p className="empty">No out-of-sample call has settled yet.</p>;
  const W = Math.max(260, Math.min(420, width));
  const values = points.flatMap((p) => (p.edge ? [p.edge.mean, ...(p.edge.range ?? [])] : [])).concat(0);
  const reach = Math.max(0.01, ...values.map(Math.abs)) * 1.2;
  const y = (v) => EM.t + ((reach - v) * (EH - EM.t - EM.b)) / (2 * reach);
  const x = (i) => EM.l + ((i + 0.5) * (W - EM.l - EM.r)) / points.length;
  const h = hover == null ? null : points[hover];
  return (
    <figure className="chart">
      <div className="plot" ref={ref}>
        <svg viewBox={`0 0 ${W} ${EH}`} width={W} height={EH} role="img"
          aria-label={`Edge over the index from following the calls: ${points.map((p) => `${span(p.days)} ${p.edge ? pct(p.edge.mean) : "not settled"}`).join("; ")}`}>
          {ticks(-reach, reach, 4).map((v) => (
            <g key={v} className="grid">
              <line x1={EM.l} x2={W - EM.r} y1={y(v)} y2={y(v)} className={Math.abs(v) < 1e-12 ? "zero" : undefined} />
              <text x={EM.l - 8} y={y(v) + 4} textAnchor="end">{Math.abs(v) < 1e-12 ? "0%" : pct(v, 1)}</text>
            </g>
          ))}
          {points.map((p, i) => (
            <g key={p.days} onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)}>
              <text className="axis" x={x(i)} y={EH - 24} textAnchor="middle">{span(p.days)}</text>
              <text className="axis" x={x(i)} y={EH - 8} textAnchor="middle">{p.edge ? `${p.n} independent` : "not settled"}</text>
              {p.edge?.range && <path className="whisker" d={`M${x(i) - 6} ${y(p.edge.range[0])}H${x(i) + 6}M${x(i)} ${y(p.edge.range[0])}V${y(p.edge.range[1])}M${x(i) - 6} ${y(p.edge.range[1])}H${x(i) + 6}`} />}
              {p.edge && <circle className="end s2" cx={x(i)} cy={y(p.edge.mean)} r="5" />}
              {p.edge && <text className="direct halo" x={x(i)} y={(p.edge.range ? y(p.edge.range[1]) : y(p.edge.mean)) - 8} textAnchor="middle">{pct(p.edge.mean, 1)}</text>}
              <rect x={x(i) - 30} y={EM.t} width="60" height={EH - EM.t - EM.b} fill="transparent" />
            </g>
          ))}
        </svg>
        {h?.edge && (
          <div className="tip" style={{ left: `${(x(hover) / W) * 100}%` }}>
            <b>Over {span(h.days)}</b>
            <span>{pct(h.edge.mean)} a call over the index</span>
            <span>{h.edge.range ? `90% range ${pct(h.edge.range[0], 1)} to ${pct(h.edge.range[1], 1)}` : "too few calls for a range"}</span>
          </div>
        )}
      </div>
      <figcaption className="sub">Long the stock against the index for Buy and Overweight, short it for Underweight and Sell. A range that crosses zero has not shown an edge.</figcaption>
    </figure>
  );
}

function Numbers({ record }) {
  return (
    <details className="numbers">
      <summary>Show the numbers</summary>
      <div className="scroll">
        <table className="listing">
          <thead><tr><th>Horizon</th><th className="n">Settled</th><th className="n">Independent</th><th className="n">Direction right</th><th className="n">90% range</th><th className="n">Edge a call</th><th className="n">90% range</th><th className="n">Brier</th></tr></thead>
          <tbody>{record.map(({ days, out }) => (
            <tr key={days}>
              <td>{span(days)}</td><td className="n">{out.calls}</td><td className="n">{out.independent}</td>
              <td className="n">{share(out.hit?.rate)}</td><td className="n">{out.hit?.range ? `${share(out.hit.range[0])} to ${share(out.hit.range[1])}` : "–"}</td>
              <td className={`n ${out.edge ? tone(out.edge.mean) : ""}`}>{out.edge ? pct(out.edge.mean) : "–"}</td>
              <td className="n">{out.edge?.range ? `${pct(out.edge.range[0], 1)} to ${pct(out.edge.range[1], 1)}` : "–"}</td>
              <td className="n">{out.calibration ? out.calibration.brier.toFixed(3) : "–"}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </details>
  );
}

// The out-of-sample record of each pair of models, so a change of models is
// not read as a change in the desk.
function ByModels({ rows, days }) {
  if (rows.length < 2) return null;
  return (
    <div className="scroll">
      <table className="listing">
        <caption className="sub">Out of sample over {span(days)}, by the models that made the call (quick + deep)</caption>
        <thead><tr><th>Models</th><th className="n">Settled</th><th className="n">Independent</th><th className="n">Direction right</th><th className="n">90% range</th><th className="n">Edge a call</th></tr></thead>
        <tbody>
          {rows.map((m) => (
            <tr key={m.models}>
              <td>{m.models}</td><td className="n">{m.calls}</td><td className="n">{m.independent}</td>
              <td className="n">{share(m.hit?.rate)}</td><td className="n muted">{m.hit?.range ? `${share(m.hit.range[0])} to ${share(m.hit.range[1])}` : "–"}</td>
              <td className={`n ${m.edge ? tone(m.edge.mean, 1) : ""}`}>{m.edge ? pct(m.edge.mean, 1) : "–"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// The record's answer to "does it beat a coin toss?", in one line.
function verdictOf(hit, needed) {
  if (!hit) return "No call has settled out of sample yet, so there is no record to judge.";
  if (needed != null && hit.independent < needed) return `Not yet told apart from a coin toss, with ${hit.independent} of about ${needed} independent calls needed.`;
  if (hit.range && hit.range[0] > 0.5) return `Beats a coin toss on direction, over ${hit.independent} independent calls.`;
  return `Not told apart from a coin toss over ${hit.independent} independent calls.`;
}

// `level` is the chart titles' heading level under the section they sit in.
export function Record({ record, holdingDays, level = 3 }) {
  const Title = `h${level}`;
  const card = record.find((c) => c.days === holdingDays) ?? record[0];
  const aside = card.in.calls + card.unknown.calls;
  const left = card.left.blind + card.left.untraded;
  const { hit, needed, independent } = card.out;
  const rate = hit && hit.rate > 0.5 && hit.rate < 1 ? share(hit.rate) : "60%";
  return (
    <section className="record" aria-label="Track record">
      <p className="verdict">{verdictOf(hit, needed)}</p>
      <Figures card={card} />
      <p className="sub">{settledIn(card)} settled over {span(card.days)}, {card.pending} waiting.</p>
      <details className="method">
        <summary>How this is counted</summary>
        {card.out.baselines && <p className="sub">Rules with no model, before charges like the edge they match: long every stock {pct(card.out.baselines.alwaysLong, 1)}, short every one {pct(card.out.baselines.alwaysShort, 1)}{card.out.baselines.momentum != null && `, follow its lead ${pct(card.out.baselines.momentum, 1)}`}.</p>}
        <p className="sub">
        {independent ? `Of ${independent} independent calls, ${hit?.independent ?? 0} took a direction` : "None is independent yet"}{needed != null ? `; telling a ${rate} hit rate from a coin toss takes about ${needed}` : ""}.
        {aside > 0 && ` The record leaves out ${aside} settled call${aside === 1 ? "" : "s"} dated before the models' knowledge ends, or with no such date, since the models may remember what followed.`}
        {left > 0 && ` The record leaves out ${left}${aside > 0 ? " more" : ""}: ${[card.left.blind && `${card.left.blind} with an analyst that wrote its report from no data`, card.left.untraded && `${card.left.untraded} whose window starts or ends on a session the stock did not trade`].filter(Boolean).join(", and ")}.`}
        {" "}The record scores each call on the Portfolio Manager's view against the index, or on its rating if the call predates views.
        </p>
      </details>
      <div className="record-charts">
        <div><Title className="chart-h">Stated chance against what happened, {span(holdingDays)}</Title><Reliability calibration={card.out.calibration} days={holdingDays} /></div>
        <div><Title className="chart-h">Edge by horizon</Title><EdgeByHorizon record={record} /></div>
      </div>
      <ByModels rows={card.byModels} days={card.days} />
      <Numbers record={record} />
    </section>
  );
}
