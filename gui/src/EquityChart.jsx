import { useState } from "react";
import { asOf, pct, rupees, ticks, tone } from "./format.js";
import { useWidth } from "./useWidth.js";

// Two equity lines on one rupee axis: by default the paper book against the
// same capital held in the Nifty 50, from the first fill. The end labels give
// each line's move since `base`, or since its own first point without one.
const H = 260, M = { l: 64, r: 112, t: 16, b: 30 };
const short = (v, digits = 1) => (Math.abs(v) >= 1e7 ? `₹${(v / 1e7).toFixed(2)}Cr` : `₹${(v / 1e5).toFixed(digits)}L`);

const BOOK = { a: "Paper book", b: "Nifty 50, same capital", aShort: "Book", bShort: "Nifty" };

export function EquityChart({ curve, labels = BOOK, base }) {
  const [hover, setHover] = useState(null);
  const [ref, width] = useWidth(720);
  const W = Math.max(320, Math.min(900, width));
  const values = curve.flatMap((p) => [p.equity, p.benchmark]);
  let lo = Math.min(...values), hi = Math.max(...values);
  const pad = (hi - lo || hi * 0.02) * 0.15;
  lo -= pad; hi += pad;
  const x = (i) => M.l + (curve.length === 1 ? (W - M.l - M.r) / 2 : (i * (W - M.l - M.r)) / (curve.length - 1));
  const y = (v) => M.t + ((hi - v) * (H - M.t - M.b)) / (hi - lo);
  const line = (key) => curve.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(p[key]).toFixed(1)}`).join(" ");
  const last = curve.at(-1);
  let [ly1, ly2] = [y(last.equity), y(last.benchmark)];
  if (Math.abs(ly1 - ly2) < 16) [ly1, ly2] = ly1 <= ly2 ? [ly1 - 8, ly2 + 8] : [ly1 + 8, ly2 - 8];
  const moveA = last.equity / (base ?? curve[0].equity) - 1;
  const moveB = last.benchmark / (base ?? curve[0].benchmark) - 1;
  // Under a lakh of span, one decimal would print the same tick twice.
  const digits = hi - lo < 1e5 ? 2 : 1;
  const xTicks = [...new Set([0, Math.floor((curve.length - 1) / 2), curve.length - 1])];

  function move(e) {
    const box = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - box.left) / box.width) * W;
    const i = Math.round(((px - M.l) / (W - M.l - M.r)) * (curve.length - 1));
    setHover(Math.max(0, Math.min(curve.length - 1, i)));
  }
  const h = hover == null ? null : curve[hover];

  return (
    <figure className="chart">
      <ul className="legend">
        <li><i className="key s2" />{labels.a}</li>
        <li><i className="key s3" />{labels.b}</li>
      </ul>
      <div className="plot" ref={ref}>
        <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label={`${labels.a} ${rupees(last.equity, true)} against ${labels.b} ${rupees(last.benchmark, true)} on ${asOf(last.date)}`}
          onPointerMove={move} onPointerLeave={() => setHover(null)}>
          {ticks(lo, hi).map((v) => (
            <g key={v} className="grid">
              <line x1={M.l} x2={W - M.r} y1={y(v)} y2={y(v)} />
              <text x={M.l - 8} y={y(v) + 4} textAnchor="end">{short(v, digits)}</text>
            </g>
          ))}
          {xTicks.map((i) => <text key={i} className="axis" x={x(i)} y={H - 8} textAnchor={i === 0 ? "start" : i === curve.length - 1 ? "end" : "middle"}>{asOf(curve[i].date)}</text>)}
          <path className="series s3" d={line("benchmark")} />
          <path className="series s2" d={line("equity")} />
          <circle className="end s3" cx={x(curve.length - 1)} cy={y(last.benchmark)} r="4" />
          <circle className="end s2" cx={x(curve.length - 1)} cy={y(last.equity)} r="4" />
          <text className="direct" x={W - M.r + 10} y={ly1 + 4}>{labels.aShort} <tspan className={tone(moveA)}>{pct(moveA)}</tspan></text>
          <text className="direct" x={W - M.r + 10} y={ly2 + 4}>{labels.bShort} <tspan className={tone(moveB)}>{pct(moveB)}</tspan></text>
          {h && (
            <g className="cross">
              <line x1={x(hover)} x2={x(hover)} y1={M.t} y2={H - M.b} />
              <circle className="end s3" cx={x(hover)} cy={y(h.benchmark)} r="5" />
              <circle className="end s2" cx={x(hover)} cy={y(h.equity)} r="5" />
            </g>
          )}
          <rect x={M.l} y={M.t} width={W - M.l - M.r} height={H - M.t - M.b} fill="transparent" />
        </svg>
        {h && (
          <div className="tip" style={{ left: `${(x(hover) / W) * 100}%` }}>
            <b>{asOf(h.date)}</b>
            <span><i className="key s2" />{labels.aShort} {rupees(h.equity)}</span>
            <span><i className="key s3" />{labels.bShort} {rupees(h.benchmark)}</span>
          </div>
        )}
      </div>
      <details className="numbers">
        <summary>Show the numbers</summary>
        <div className="scroll">
          <table className="listing">
            <thead><tr><th>Session</th><th className="n">{labels.a}</th><th className="n">{labels.b}</th></tr></thead>
            <tbody>{curve.map((p) => <tr key={p.date}><td>{asOf(p.date)}</td><td className="n">{rupees(p.equity)}</td><td className="n">{rupees(p.benchmark)}</td></tr>)}</tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
