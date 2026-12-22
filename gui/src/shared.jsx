import { useCallback, useEffect, useState } from "react";
import { indexFor, pct, ratingLabel, ratingTone, rupees, tone } from "./format.js";
import { quoteFor, useQuotes } from "./quotes.js";

export function useLoad(load, deps) {
  const [state, setState] = useState({ loading: true });
  const reload = useCallback(() => {
    setState((s) => ({ ...s, loading: true }));
    load().then((data) => setState({ data }), (error) => setState({ error }));
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(reload, [reload]);
  return { ...state, reload };
}

export function Rating({ rating, size }) {
  return <span className={`rating tone-${ratingTone(rating)}${size ? ` rating-${size}` : ""}`}>{ratingLabel(rating)}</span>;
}

export function Problem({ error, what }) {
  return <p className="problem" role="alert">Could not load {what}: {error.message}</p>;
}

const AGENTS = [["market", "Market"], ["sentiment", "Sentiment"], ["news", "News"], ["fundamentals", "Fundamentals"], ["kronos", "Kronos"]];

// The analysts that ran, by name, in the strip's order.
export const analystNames = (analysts = []) => AGENTS.filter(([key]) => analysts.includes(key)).map(([, label]) => label).join(", ") || "No analysts recorded";

// Five blocks, one per analyst in a fixed order, lit for the ones that ran.
export function AgentStrip({ analysts = [] }) {
  const ran = AGENTS.filter(([key]) => analysts.includes(key)).map(([, label]) => label);
  return (
    <span className="strip" role="img" aria-label={`Analysts: ${ran.join(", ") || "none recorded"}`} title={`Analysts: ${ran.join(", ") || "none recorded"}`}>
      {AGENTS.map(([key]) => <i key={key} className={analysts.includes(key) ? "on" : ""} />)}
    </span>
  );
}

// A stock's last price and day change in a table cell.
export function LastPrice({ symbol }) {
  const q = quoteFor(useQuotes(), symbol);
  if (!q) return <>–</>;
  return <>{rupees(q.price)} <span className={`move ${tone(q.changePct, 1)}`}>{pct(q.changePct, 1)}</span></>;
}

export function PlanLine({ plan, symbol, call }) {
  if (!plan) return null;
  const chance = call?.beatProbability;
  return (
    <dl className="summary plan">
      <div><dt>Action</dt><dd>{plan.action ?? "–"}</dd></div>
      {symbol && <div><dt>Last</dt><dd><LastPrice symbol={symbol} /></dd></div>}
      <div><dt>Entry</dt><dd>{rupees(plan.entry)}</dd></div>
      <div><dt>Stop</dt><dd>{rupees(plan.stop)}</dd></div>
      {plan.shortStop != null && <div><dt>Short stop</dt><dd>{rupees(plan.shortStop)}</dd></div>}
      <div><dt>Target</dt><dd>{rupees(plan.target)}</dd></div>
      {chance != null && <div className="span-2"><dt>Chance to beat {indexFor(call.symbol)}, {call.horizonDays} sessions</dt><dd>{Math.round(chance * 100)}%</dd></div>}
      <div className="wide"><dt>Time frame</dt><dd>{plan.timeFrame ?? "–"}</dd></div>
    </dl>
  );
}

export function PaperLine({ paper, compact }) {
  if (!paper) return null;
  const pending = paper.orders.filter((o) => o.status === "pending");
  return (
    <dl className={`summary${compact ? " compact" : ""}`}>
      <div><dt>Equity</dt><dd>{rupees(paper.equity)}</dd></div>
      <div><dt>Since opening</dt><dd className={tone(paper.equity / paper.capital - 1)}>{pct(paper.equity / paper.capital - 1)}</dd></div>
      <div><dt>Nifty 50, same capital</dt>{paper.benchmark == null ? <dd className="muted">from the first fill</dd> : <dd className={tone(paper.benchmark / paper.capital - 1)}>{pct(paper.benchmark / paper.capital - 1)}</dd>}</div>
      {paper.benchmark != null && <div><dt>Book against Nifty 50</dt><dd className={tone((paper.equity - paper.benchmark) / paper.capital, 2)}>{pct((paper.equity - paper.benchmark) / paper.capital).replace("%", " pts")}</dd></div>}
      <div><dt>Cash</dt><dd>{rupees(paper.cash)}</dd></div>
      <div><dt>Pending orders</dt><dd>{pending.length || "none"}</dd></div>
    </dl>
  );
}
