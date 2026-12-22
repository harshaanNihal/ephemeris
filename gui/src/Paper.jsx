import { api } from "./api.js";
import { EquityChart } from "./EquityChart.jsx";
import { asOf, pct, rupees, tone } from "./format.js";
import { PaperLine, Problem, Rating, useLoad } from "./shared.jsx";

// A waiting order's side, from the rating that made it: a bearish call trims or exits.
const sideOf = (o) => (/sell|underweight/i.test(o.rating) ? "sell" : "buy");

export function Paper() {
  const paper = useLoad(api.paper, []);
  if (paper.error) return <Problem error={paper.error} what="the paper book" />;
  const p = paper.data;
  if (!p) return <p className="empty">Valuing the book…</p>;
  // Orders that filled or wait to, newest first; the skipped ones keep the session and open they were checked against.
  const newest = [...p.orders].reverse();
  const orders = newest.filter((o) => o.status !== "skipped");
  const skipped = newest.filter((o) => o.status === "skipped");
  return (
    <div className="paper">
      <h2 className="band">Paper book <span className="sub">opened {asOf(p.opened)} with {rupees(p.capital, true)}{p.curve.length ? `, first fill ${asOf(p.curve[0].date)}` : ""}</span></h2>
      <PaperLine paper={p} />
      {p.curve.length ? <EquityChart curve={p.curve} base={p.capital} /> : <p className="empty">The chart starts at the first fill. Tick “Record a paper order” when you start a run.</p>}
      <h3 className="band">Positions</h3>
      {p.positions.length ? (
        <div className="scroll"><table className="listing">
          <thead><tr><th>Ticker</th><th className="n">Shares</th><th className="n">Average price</th><th className="n">Last close</th><th className="n">Value</th><th className="n">P&amp;L</th></tr></thead>
          <tbody>{p.positions.map((x) => <tr key={x.ticker}><td>{x.ticker}</td><td className="n">{x.qty}</td><td className="n">{rupees(x.avgPrice)}</td><td className="n">{rupees(x.close)}</td><td className="n">{rupees(x.value)}</td><td className={`n ${tone(x.pnl)}`}>{x.value > x.avgPrice * x.qty ? "+" : ""}{rupees(x.value - x.avgPrice * x.qty)} <span className="move">{pct(x.pnl)}</span></td></tr>)}</tbody>
        </table></div>
      ) : <p className="empty">No positions. The book is all cash.</p>}
      <h3 className="band">Paper orders</h3>
      {orders.length ? (
        <div className="scroll"><table className="listing">
          <thead><tr><th>Decided</th><th>Ticker</th><th>Rating</th><th>Status</th><th>Filled</th><th className="n">Price</th><th className="n">Shares</th><th className="n">Charges</th></tr></thead>
          <tbody>{orders.map((o) => (
            <tr key={o.id}><td className="when">{asOf(o.decidedOn)}</td><td>{o.ticker}</td><td><Rating rating={o.rating} /></td>
              <td>{o.status === "pending" ? `${sideOf(o)} waiting for a session it can fill in` : o.qty < 0 ? "sold on paper" : "bought on paper"}</td>
              <td className="when">{o.fillDate ? asOf(o.fillDate) : "–"}</td><td className="n">{o.fillPrice ? rupees(o.fillPrice) : "–"}</td>
              <td className="n" title={o.capped ? `wanted ${o.wanted}, capped at ${o.capped}` : undefined}>{o.qty == null ? "–" : Math.abs(o.qty)}{o.capped ? " (capped)" : ""}</td><td className="n">{o.fee ? rupees(o.fee) : "–"}</td></tr>
          ))}</tbody>
        </table></div>
      ) : <p className="empty">No order has filled yet.</p>}
      {skipped.length > 0 && (
        <details className="numbers">
          <summary>{skipped.length} skipped order{skipped.length === 1 ? "" : "s"}</summary>
          <div className="scroll"><table className="listing">
            <thead><tr><th>Decided</th><th>Ticker</th><th>Rating</th><th>Reason</th><th>Session</th><th className="n">Open</th></tr></thead>
            <tbody>{skipped.map((o) => (
              <tr key={o.id}><td className="when">{asOf(o.decidedOn)}</td><td>{o.ticker}</td><td><Rating rating={o.rating} /></td><td>{o.reason}</td>
                <td className="when">{o.fillDate ? asOf(o.fillDate) : "–"}</td><td className="n">{o.fillPrice ? rupees(o.fillPrice) : "–"}</td></tr>
            ))}</tbody>
          </table></div>
        </details>
      )}
      {p.actions?.length > 0 && <>
        <h3 className="band">Splits, bonuses and dividends</h3>
        <div className="scroll"><table className="listing">
          <thead><tr><th>Ex-date</th><th>Ticker</th><th>What</th><th className="n">Cash</th></tr></thead>
          <tbody>{[...p.actions].reverse().map((a) => (
            <tr key={`${a.ticker}-${a.date}-${a.kind}`}><td className="when">{asOf(a.date)}</td><td>{a.ticker}</td>
              <td>{a.kind === "split" ? `${a.ratio} for 1: ${a.qtyBefore} shares became ${a.qtyAfter}` : `dividend of ${rupees(a.amount)} a share on ${a.qty}`}</td>
              <td className="n">{a.kind === "dividend" ? rupees(a.cash) : "–"}</td></tr>
          ))}</tbody>
        </table></div>
      </>}
      {p.tax && <p className="fineprint">Realized in FY {p.tax.year}: {rupees(p.tax.shortGains)} short-term and {rupees(p.tax.longGains)} long-term. Tax on it would be about {rupees(p.tax.tax)} at 20% short-term and 12.5% long-term over ₹1.25 lakh, before cess.</p>}
      <p className="fineprint">Paper trading only. Charges are a flat estimate per side. An order takes at most a tenth of its session's traded shares, and a session locked at its price band does not fill. A retail cash account cannot short overnight, so bearish ratings trim or exit a long.</p>
    </div>
  );
}
