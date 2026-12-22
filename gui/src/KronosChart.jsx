import { memo, useState } from "react";
import { asOf, rupees, ticks } from "./format.js";
import { useWidth } from "./useWidth.js";

// A run's Kronos forecast (docs/kronos.md) on one rupee axis: the last
// sessions as candles, then the twenty sampled paths fanning from the last
// close, their 10th to 90th percentile band, and the median at double weight.
// The forecast days get 40% of the plot, a wider scale than the past
// sessions, so the paths own the field; the axis says so.
const FORECAST_SHARE = 0.4;
const short = (v) => rupees(v, true);

export const KronosChart = memo(function KronosChart({ forecast: f }) {
  const [hover, setHover] = useState(null);
  const [ref, width] = useWidth(820);
  const narrow = width < 560;
  const W = Math.max(300, width), H = narrow ? 240 : 300;
  const M = narrow ? { l: 52, r: 104, t: 20, b: 28 } : { l: 70, r: 140, t: 20, b: 30 };
  const past = f.history.slice(narrow ? -10 : -20);
  const steps = f.steps;
  const paths = f.paths ?? [];
  const n = past.length + steps.length;
  const plotW = W - M.l - M.r;
  const split = M.l + plotW * (1 - FORECAST_SHARE);
  const slot = (split - M.l) / past.length;
  const step = (plotW * FORECAST_SHARE) / steps.length;
  const values = [...past.flatMap((c) => [c.high, c.low]), ...steps.flatMap((s) => [s.p10, s.p90]), ...paths.flat()];
  let lo = Math.min(...values), hi = Math.max(...values);
  const pad = (hi - lo || hi * 0.02) * 0.08;
  lo -= pad; hi += pad;
  const x = (i) => (i < past.length ? M.l + slot * (i + 0.5) : split + step * (i - past.length + 0.5));
  const y = (v) => M.t + ((hi - v) * (H - M.t - M.b)) / (hi - lo);
  const last = past.length - 1;
  const at = (j) => x(past.length + j);
  const trace = (closes) => [[x(last), f.lastClose], ...closes.map((v, j) => [at(j), v])]
    .map(([a, v], k) => `${k ? "L" : "M"}${a.toFixed(1)} ${y(v).toFixed(1)}`).join(" ");
  const band = [[x(last), f.lastClose], ...steps.map((s, j) => [at(j), s.p90]), ...steps.map((s, j) => [at(j), s.p10]).reverse()]
    .map(([a, v]) => `${a.toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const body = Math.max(2, Math.min(9, slot * 0.56));
  const end = steps.at(-1);
  let [y90, yMid, y10] = [y(end.p90), y(end.close), y(end.p10)];
  if (yMid - y90 < 18) y90 = yMid - 18;
  if (y10 - yMid < 18) y10 = yMid + 18;
  const dates = narrow ? [[0, past[0].date], [n - 1, end.date]] : [[0, past[0].date], [Math.floor(last / 2), past[Math.floor(last / 2)].date], [n - 1, end.date]];

  function move(e) {
    const box = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - box.left) / box.width) * W;
    const i = px < split ? Math.floor((px - M.l) / slot) : past.length + Math.floor((px - split) / step);
    setHover(Math.max(0, Math.min(n - 1, i)));
  }
  const tip = hover == null ? null : hover < past.length ? { i: hover, c: past[hover] } : { i: hover, s: steps[hover - past.length], j: hover - past.length };
  const up = tip?.s ? paths.filter((p) => p[tip.j] > f.lastClose).length : 0;

  return (
    <figure className="chart kronos-chart">
      <ul className="legend">
        <li><i className="key candle-key" />Last {past.length} sessions</li>
        <li><i className="key path-key" />{paths.length} sampled paths</li>
        <li><i className="key median-key" />Median</li>
        <li><i className="key band-key" />10th to 90th percentile</li>
      </ul>
      <div className="plot" ref={ref}>
        <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" onPointerMove={move} onPointerLeave={() => setHover(null)}
          aria-label={`${f.direction}: median close ${rupees(end.close)} on ${asOf(end.date)}, ${rupees(end.p10)} to ${rupees(end.p90)}, from ${rupees(f.lastClose)} on ${asOf(f.asOf)}`}>
          {ticks(lo, hi).map((v) => (
            <g key={v} className="grid">
              <line x1={M.l} x2={W - M.r} y1={y(v)} y2={y(v)} />
              <text x={M.l - 8} y={y(v) + 4} textAnchor="end">{short(v)}</text>
            </g>
          ))}
          {dates.map(([i, d]) => <text key={i} className="axis" x={x(i)} y={H - 8} textAnchor={i === 0 ? "start" : i === n - 1 ? "end" : "middle"}>{asOf(d)}</text>)}
          <line className="split" x1={split} x2={split} y1={M.t} y2={H - M.b} />
          <text className="axis" x={split + 6} y={M.t + 10}>{narrow ? `next ${steps.length}, wider` : `next ${steps.length} sessions, wider scale`}</text>
          {past.map((c, i) => {
            const top = y(Math.max(c.open, c.close));
            return (
              <g key={c.date} className={`candle${c.close < c.open ? " down" : ""}`}>
                <line x1={x(i)} x2={x(i)} y1={y(c.high)} y2={y(c.low)} />
                <rect x={x(i) - body / 2} y={top} width={body} height={Math.max(1, y(Math.min(c.open, c.close)) - top)} />
              </g>
            );
          })}
          <polygon className="range" points={band} />
          <g className="paths">{paths.map((p, k) => <path key={k} d={trace(p)} pathLength="1" style={{ "--k": k }} />)}</g>
          <path className="median" d={trace(steps.map((s) => s.close))} />
          {steps.map((s) => <circle key={s.date} className="median-dot" cx={at(steps.indexOf(s))} cy={y(s.close)} r="3.5" />)}
          <text className="direct muted" x={W - M.r + 12} y={y90 + 4}>90th {short(end.p90)}</text>
          <text className="direct" x={W - M.r + 12} y={yMid + 4}>Median {short(end.close)}</text>
          <text className="direct muted" x={W - M.r + 12} y={y10 + 4}>10th {short(end.p10)}</text>
          {tip && <line className="cross" x1={x(tip.i)} x2={x(tip.i)} y1={M.t} y2={H - M.b} />}
          <rect x={M.l} y={M.t} width={W - M.l - M.r} height={H - M.t - M.b} fill="transparent" />
        </svg>
        {tip && (
          <div className="tip" style={{ left: `${(x(tip.i) / W) * 100}%` }}>
            {tip.c ? (
              <><b>{asOf(tip.c.date)}</b><span>Open {rupees(tip.c.open)}</span><span>High {rupees(tip.c.high)}</span><span>Low {rupees(tip.c.low)}</span><span>Close {rupees(tip.c.close)}</span></>
            ) : (
              <><b>{asOf(tip.s.date)}, day {tip.j + 1}</b><span>Median {rupees(tip.s.close)}</span><span>10th to 90th {rupees(tip.s.p10)} to {rupees(tip.s.p90)}</span><span>{up} of {paths.length} paths above {rupees(f.lastClose)}</span></>
            )}
          </div>
        )}
      </div>
      <details className="numbers">
        <summary>Show the numbers</summary>
        <div className="scroll">
          <table className="listing">
            <thead><tr><th>Day</th><th>Date</th><th className="n">Median close</th><th className="n">10th percentile</th><th className="n">90th percentile</th></tr></thead>
            <tbody>{steps.map((s, j) => <tr key={s.date}><td>{j + 1}</td><td>{asOf(s.date)}</td><td className="n">{rupees(s.close)}</td><td className="n">{rupees(s.p10)}</td><td className="n">{rupees(s.p90)}</td></tr>)}</tbody>
          </table>
        </div>
      </details>
    </figure>
  );
});
