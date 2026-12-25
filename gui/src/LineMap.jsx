// A run's path through the firm drawn as a metro route. Four analyst lines fan
// in, Kronos's stops short because the debates do not read it, the route splits into the bull and bear tracks and rejoins at
// the Research Manager, runs on to the Trader, splits again into the three
// risk tracks and ends at the Portfolio Manager. Station state comes from the
// graph's finished-node events.

export const ANALYST_LINES = [
  { key: "market", node: "Market Analyst", label: "Market", y: 30 },
  { key: "sentiment", node: "Sentiment Analyst", label: "Sentiment", y: 77 },
  { key: "news", node: "News Analyst", label: "News", y: 124 },
  { key: "fundamentals", node: "Fundamentals Analyst", label: "Fundamentals", y: 171 },
  { key: "kronos", node: "Kronos Analyst", label: "Kronos", y: 218 },
];

export const TRUNK = [
  { key: "debate", nodes: ["Bull Researcher", "Bear Researcher"], label: "Bull and bear" },
  { key: "manager", nodes: ["Research Manager"], label: "Research Manager" },
  { key: "trader", nodes: ["Trader"], label: "Trader" },
  { key: "risk", nodes: ["Aggressive Analyst", "Conservative Analyst", "Neutral Analyst"], label: "Risk debate" },
  { key: "pm", nodes: ["Portfolio Manager"], label: "Portfolio Manager" },
];

// Each station is off, pending, running, done or failed.
export function stations({ done, analysts, status }) {
  const state = {};
  for (const line of ANALYST_LINES) {
    if (!analysts.includes(line.key)) state[line.key] = "off";
    else if (status === "done" || done.has(line.node)) state[line.key] = "done";
    else state[line.key] = status === "running" ? "running" : status === "failed" ? "failed" : "pending";
  }
  const analystsDone = ANALYST_LINES.every((l) => state[l.key] === "off" || state[l.key] === "done");
  let current = false;
  TRUNK.forEach((stage, i) => {
    const reached = status === "done" || TRUNK.slice(i + 1).some((later) => later.nodes.some((n) => done.has(n))) || (stage.nodes.length === 1 && done.has(stage.nodes[0]));
    if (reached) state[stage.key] = "done";
    else if (!current && analystsDone && (status === "running" || status === "failed")) {
      state[stage.key] = status;
      current = true;
    } else state[stage.key] = "pending";
  });
  return state;
}

// The route's two drawings, 45-degree bends only: across for a wide panel,
// down for a phone. Each lists the analyst lines, the stops past them, the
// stage segments, the fan-in junction and the terminus, with label places.
const MID = 124, JOIN = 280;
const across = (x0, x1, y) => {
  const dy = Math.abs(y - MID);
  return dy ? `M${x0} ${MID}L${x0 + dy} ${y}H${x1 - dy}L${x1} ${MID}` : `M${x0} ${MID}H${x1}`;
};
const ACROSS = {
  kind: "across", box: "0 0 940 250",
  analysts: ANALYST_LINES.map((l) => {
    const dy = Math.abs(l.y - MID);
    return { ...l, d: l.key === "kronos" ? `M24 ${l.y}H120` : dy ? `M24 ${l.y}H${JOIN - dy}L${JOIN} ${MID}` : `M24 ${MID}H${JOIN}`, x: 24, sy: l.y, lx: 40, ly: l.y - 10, anchor: "start" };
  }),
  stops: [
    { key: "bull", stage: "debate", label: "Bull researcher", x: 400, y: 74, lx: 400, ly: 60, anchor: "middle" },
    { key: "bear", stage: "debate", label: "Bear researcher", x: 400, y: 174, lx: 400, ly: 200, anchor: "middle" },
    { key: "manager", stage: "manager", label: "Research Manager", x: 535, y: MID, lx: 535, ly: 154, anchor: "middle" },
    { key: "trader", stage: "trader", label: "Trader", x: 596, y: MID, lx: 596, ly: 108, anchor: "middle" },
    { key: "aggressive", stage: "risk", label: "Aggressive", x: 740, y: 74, lx: 740, ly: 60, anchor: "middle" },
    { key: "neutral", stage: "risk", label: "Neutral", x: 740, y: MID, lx: 740, ly: 110, anchor: "middle" },
    { key: "conservative", stage: "risk", label: "Conservative", x: 740, y: 174, lx: 740, ly: 200, anchor: "middle" },
  ],
  segments: [
    { stage: "debate", line: "b", d: [across(JOIN, 470, 74), across(JOIN, 470, 174)] },
    { stage: "manager", line: "c", d: [`M470 ${MID}H566`] },
    { stage: "trader", line: "c", d: [`M566 ${MID}H640`] },
    { stage: "risk", line: "d", d: [across(640, 840, 74), across(640, 840, MID), across(640, 840, 174)] },
    { stage: "pm", line: "e", d: [`M840 ${MID}H880`] },
  ],
  junction: [JOIN, MID],
  terminus: { x: 892, y: MID, lines: [[892, 160, "middle", "Portfolio"], [892, 177, "middle", "Manager"]], verdict: [892, 100, "middle"] },
};

const CX = 170, FAN = 216;
const down = (y0, y1, x) => {
  const dx = Math.abs(x - CX);
  return dx ? `M${CX} ${y0}L${x} ${y0 + dx}V${y1 - dx}L${CX} ${y1}` : `M${CX} ${y0}V${y1}`;
};
const DOWN = {
  kind: "down", box: "0 0 340 730",
  analysts: ANALYST_LINES.map((l, i) => {
    const x = 122 + 24 * i, sy = 24 + 28 * i, dx = Math.abs(x - CX);
    return { ...l, d: l.key === "kronos" ? `M${x} ${sy}V${sy + 30}` : dx ? `M${x} ${sy}V${FAN - dx}L${CX} ${FAN}` : `M${x} ${sy}V${FAN}`, x, sy, lx: x + 14, ly: sy + 5, anchor: "start" };
  }),
  stops: [
    { key: "bull", stage: "debate", label: "Bull researcher", x: 136, y: 284, lx: 122, ly: 289, anchor: "end" },
    { key: "bear", stage: "debate", label: "Bear researcher", x: 204, y: 284, lx: 218, ly: 289, anchor: "start" },
    { key: "manager", stage: "manager", label: "Research Manager", x: CX, y: 386, lx: 184, ly: 391, anchor: "start" },
    { key: "trader", stage: "trader", label: "Trader", x: CX, y: 436, lx: 184, ly: 441, anchor: "start" },
    { key: "aggressive", stage: "risk", label: "Aggressive", x: 100, y: 569, lx: 86, ly: 574, anchor: "end" },
    { key: "neutral", stage: "risk", label: "Neutral", x: CX, y: 569, lx: 182, ly: 574, anchor: "start" },
    { key: "conservative", stage: "risk", label: "Conservative", x: 240, y: 569, lx: 254, ly: 574, anchor: "start" },
  ],
  segments: [
    { stage: "debate", line: "b", d: [down(FAN, 352, 136), down(FAN, 352, 204)] },
    { stage: "manager", line: "c", d: [`M${CX} 352V412`] },
    { stage: "trader", line: "c", d: [`M${CX} 412V484`] },
    { stage: "risk", line: "d", d: [down(484, 654, 100), down(484, 654, CX), down(484, 654, 240)] },
    { stage: "pm", line: "e", d: [`M${CX} 654V692`] },
  ],
  junction: [CX, FAN],
  terminus: { x: CX, y: 704, lines: [[192, 709, "start", "Portfolio Manager"]], verdict: [148, 709, "end"] },
};

function Station({ label, state, onSelect, children }) {
  const props = onSelect && state !== "off" ? {
    role: "button", tabIndex: 0, "aria-label": `${label}: ${state}. Read this part of the report`,
    onClick: onSelect, onKeyDown: (e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onSelect()),
  } : { "aria-hidden": true };
  return <g className={`station is-${state}${onSelect ? " is-link" : ""}`} {...props}>{children}</g>;
}

function Route({ g, state, select, verdict, label }) {
  const stopLine = (stage) => (stage === "debate" ? "b" : stage === "risk" ? "d" : "c");
  const t = g.terminus;
  return (
    <svg className={`route-${g.kind}`} viewBox={g.box} role="img" aria-label={label}>
      {g.analysts.map((l) => <path key={l.key} className={`seg line-a is-${state[l.key]}`} d={l.d} />)}
      {g.segments.map((s) => s.d.map((d) => <path key={d} className={`seg line-${s.line} is-${state[s.stage]}`} d={d} />))}
      <circle className={`junction is-${state.debate === "pending" ? "pending" : "done"}`} cx={g.junction[0]} cy={g.junction[1]} r="5" />
      {g.analysts.map((l) => (
        <Station key={l.key} label={`${l.label} analyst`} state={state[l.key]} onSelect={select(l.key)}>
          <circle className="ring" cx={l.x} cy={l.sy} r="12" />
          <circle className="stop line-a" cx={l.x} cy={l.sy} r="7" />
          <text x={l.lx} y={l.ly} textAnchor={l.anchor}>{l.label}</text>
        </Station>
      ))}
      {g.stops.map((s) => (
        <Station key={s.key} label={s.label} state={state[s.stage]} onSelect={select(s.key)}>
          <circle className="ring" cx={s.x} cy={s.y} r="12" />
          <circle className={`stop line-${stopLine(s.stage)}`} cx={s.x} cy={s.y} r="7" />
          <text x={s.lx} y={s.ly} textAnchor={s.anchor}>{s.label}</text>
        </Station>
      ))}
      <Station label="Portfolio Manager" state={state.pm} onSelect={select("decision")}>
        <circle className="ring" cx={t.x} cy={t.y} r="18" />
        <circle className="terminus" cx={t.x} cy={t.y} r="13" />
        <circle className="core" cx={t.x} cy={t.y} r="5" />
        {t.lines.map(([x, y, anchor, text]) => <text key={text} x={x} y={y} textAnchor={anchor}>{text}</text>)}
        {verdict && <text className="verdict" x={t.verdict[0]} y={t.verdict[1]} textAnchor={t.verdict[2]}>{verdict}</text>}
      </Station>
    </svg>
  );
}

export function LineMap({ id, state, onSelect, caption, verdict }) {
  const done = Object.values(state).filter((s) => s === "done").length;
  const live = Object.values(state).filter((s) => s !== "off").length;
  const now = [...ANALYST_LINES, ...TRUNK].filter((s) => state[s.key] === "running").map((s) => s.label);
  const label = `Run progress: ${done} of ${live} stations called${now.length ? `; at ${now.join(", ")}` : ""}`;
  const select = (section) => onSelect && (() => onSelect(section));
  return (
    <figure className="linemap" id={id}>
      <Route g={ACROSS} state={state} select={select} verdict={verdict} label={label} />
      <Route g={DOWN} state={state} select={select} verdict={verdict} label={label} />
      {caption && <figcaption>{caption}</figcaption>}
    </figure>
  );
}
