// Paper trading (Phase 1): a decision becomes a simulated order that fills at
// the next session's open, in whole shares, with a cost per side. A retail
// cash account cannot hold an overnight short in India, so a bearish rating
// only trims or exits a long. No real order is ever placed.
//
// The book counts real shares at the prices quoted on each day. A split or
// bonus issue multiplies the shares held and divides their cost, a dividend
// pays cash on its ex-date, and both are kept in `ledger.actions`, so the
// equity curve replays fills and actions in the order they happened.

import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { addDays, formatINR, todayIST } from "./india.js";
import { withLock } from "./lock.js";

// The weight of equity a rating aims the position at, given the current weight.
const TARGET = {
  Buy: () => 0.1,
  Overweight: (w) => Math.min(w + 0.05, 0.1),
  Underweight: (w) => w / 2,
  Sell: () => 0,
};

// Tax on gains from listed shares held as delivery, as of Budget 2026:
// short-term (held under a year) at 20%, long-term at 12.5% above ₹1.25 lakh
// a financial year. Before surcharge and the 4% cess.
const TAX = { short: 0.2, long: 0.125, exempt: 125_000 };

// Each buy is a lot with its own date and price; a sale takes the oldest
// first, as the tax rules take shares out of a demat account, and a lot's
// gain is long-term once it was held more than 12 months. A position from
// before lots is one lot bought on its opening date.
const lotsOf = (p) => p.lots ?? (p.qty ? [{ date: p.opened ?? null, qty: p.qty, price: p.avgPrice }] : []);
const yearAfter = (date) => `${Number(date.slice(0, 4)) + 1}${date.slice(4)}`;
const averageOf = (lots) => lots.reduce((s, l) => s + l.qty * l.price, 0) / lots.reduce((s, l) => s + l.qty, 0);

function sellLots(lots, qty, price, fee, date) {
  const gains = { short: 0, long: 0 };
  let left = qty;
  const kept = [];
  for (const lot of lots) {
    const take = Math.min(lot.qty, left);
    left -= take;
    if (take > 0) gains[lot.date && date > yearAfter(lot.date) ? "long" : "short"] += take * (price - lot.price) - (fee * take) / qty;
    if (lot.qty - take > 0) kept.push({ ...lot, qty: lot.qty - take });
  }
  return { gains, lots: kept };
}

// Lots after a split. A fraction it leaves is not a share; it leaves the newest lot.
function splitLots(lots, ratio) {
  // The lots of whole shares can be fractions whose sum falls a hair short.
  const shares = Math.round(lots.reduce((s, l) => s + l.qty, 0));
  let excess = lots.reduce((s, l) => s + l.qty * ratio, 0) - Math.floor(shares * ratio);
  return lots.map((l) => ({ ...l, qty: l.qty * ratio, price: l.price / ratio })).reverse().map((l) => {
    const cut = Math.min(l.qty, excess);
    excess -= cut;
    return { ...l, qty: l.qty - cut };
  }).reverse().filter((l) => l.qty > 1e-9);
}

// Bars as quoted on each day, with the splits and dividends between them.
// A data source with closes only (a test's) has no corporate actions.
export async function quotedBars(data, symbol, from, to, cacheDir) {
  if (data.quoted) return data.quoted(symbol, from, to, cacheDir);
  return { bars: (await data.closes(symbol, from, to, cacheDir)) ?? [], splits: [], dividends: [] };
}

export async function loadLedger(path, capital) {
  const saved = await readFile(path, "utf8").then(JSON.parse, () => null);
  return saved ?? { capital, cash: capital, positions: {}, orders: [], actions: [], opened: todayIST() };
}

export async function saveLedger(path, ledger) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(`${path}.tmp`, `${JSON.stringify(ledger, null, 2)}\n`);
  await rename(`${path}.tmp`, path);
}

// Every change to the book happens here: read it, bring it up to date, apply
// `change`, save, all under the book's lock. A run reads the book when it
// starts and places its order when it ends, many minutes later; two runs
// finishing together must both keep their order. Fills fetch prices for as
// long as Yahoo takes; the lock stays fresh while they do (src/lock.js).
export function updateLedger(config, data, change = () => null) {
  const path = config.paperLedgerPath;
  return withLock(`${path}.lock`, 60_000, async () => {
    const ledger = await loadLedger(path, config.paperCapital);
    // An order that is skipped moves no cash, and is settled all the same.
    const waiting = () => ledger.orders.filter((o) => o.status === "pending").length;
    const before = waiting();
    const { filled, acted } = await fillPending(ledger, data, options(config));
    const settled = waiting() !== before;
    const result = change(ledger);
    if (settled || acted.length || result) await saveLedger(path, ledger);
    return { ledger, filled, acted, result };
  });
}

export const options = (config) => ({ costBps: config.paperCostBps, cacheDir: config.cacheDir, maxVolumeShare: config.paperMaxVolumeShare });

export function placeOrder(ledger, { ticker, decidedOn, rating }) {
  if (!TARGET[rating]) return null;
  if (ledger.orders.some((o) => o.ticker === ticker && o.decidedOn === decidedOn)) return null;
  const order = { id: `${ticker}@${decidedOn}`, ticker, decidedOn, rating, status: "pending" };
  ledger.orders.push(order);
  return order;
}

// The close as quoted on the last session on or before a date.
export async function lastClose(data, ticker, onOrBefore, cacheDir) {
  return (await quotedBars(data, ticker, addDays(onOrBefore, -10), onOrBefore, cacheDir)).bars.at(-1)?.close ?? null;
}

// The splits and dividends of every holding after its last update, up to and
// including `through`: a split on its ex-date applies before that day's open,
// and a dividend pays the shares held at the close before its ex-date. A
// holding is brought only as far as its last bar in the data, which can come
// days late; an event listed later than its bar is applyLate's.
async function applyActions(ledger, data, through, cacheDir) {
  const acted = [];
  for (const [ticker, p] of Object.entries(ledger.positions)) {
    // A position from before this date was kept starts at its last fill.
    const since = (p.through ??= ledger.orders.filter((o) => o.ticker === ticker && o.status === "filled").map((o) => o.fillDate).sort().at(-1) ?? p.opened ?? through);
    if (since >= through) continue;
    const { bars, splits, dividends } = await quotedBars(data, ticker, addDays(since, 1), through, cacheDir);
    const reached = bars.at(-1)?.date;
    if (!reached) continue;
    const events = [...splits.map((s) => ({ ...s, kind: "split" })), ...dividends.map((d) => ({ ...d, kind: "dividend" }))]
      .filter((e) => e.date <= reached)
      .sort((a, b) => (a.date === b.date ? (a.kind === "split" ? -1 : 1) : a.date < b.date ? -1 : 1));
    for (const e of events) {
      if (e.kind === "split") {
        const qtyBefore = p.qty;
        Object.assign(p, { lots: splitLots(lotsOf(p), e.ratio), qty: Math.floor(p.qty * e.ratio), avgPrice: p.avgPrice / e.ratio });
        acted.push({ ticker, date: e.date, kind: "split", ratio: e.ratio, qtyBefore, qtyAfter: p.qty });
      } else {
        const cash = p.qty * e.amount;
        ledger.cash += cash;
        acted.push({ ticker, date: e.date, kind: "dividend", amount: e.amount, qty: p.qty, cash });
      }
    }
    p.through = reached;
  }
  ledger.actions = [...(ledger.actions ?? []), ...acted];
  return acted;
}

// How many days back a split or dividend is looked for again.
const LATE_DAYS = 45;
// Yahoo can correct an ex-date or an amount it has listed. One of the same kind
// on the same date, or of the same size within days, is the one already
// applied, not a second.
const SAME_DAYS = 5;
const sizeOf = (e) => e.ratio ?? e.amount;
const sameEvent = (a, b) => a.kind === b.kind && (a.date === b.date
  || (Math.abs(Date.parse(a.date) - Date.parse(b.date)) <= SAME_DAYS * 864e5 && Math.abs(sizeOf(a) / sizeOf(b) - 1) < 0.01));

// One stock's fills and actions replayed from its first: the lots it leaves,
// each sale's gain and each action's shares. Null when they do not add up.
function replay(fills, actions) {
  const steps = [...actions.map((a) => ({ date: a.date, action: a })), ...fills.map((o) => ({ date: o.fillDate, order: o }))]
    .sort((a, b) => (a.date !== b.date ? (a.date < b.date ? -1 : 1) : a.order ? (b.order ? 0 : 1) : b.order ? -1 : a.action.kind === "split" ? -1 : 1));
  let lots = [];
  let qty = 0;
  const out = { sales: [], actions: [] };
  for (const { date, order, action } of steps) {
    if (order?.qty > 0) lots = [...lots, { date, qty: order.qty, price: order.fillPrice }];
    else if (order) {
      if (-order.qty > qty) return null;
      const sold = sellLots(lots, -order.qty, order.fillPrice, order.fee ?? 0, date);
      lots = sold.lots;
      out.sales.push([order, sold.gains]);
    } else if (action.kind === "split") {
      const qtyAfter = Math.floor(qty * action.ratio);
      lots = splitLots(lots, action.ratio);
      out.actions.push({ ...action, qtyBefore: qty, qtyAfter });
      qty = qtyAfter;
    } else out.actions.push({ ...action, qty, cash: qty * action.amount });
    qty += order?.qty ?? 0;
  }
  return { ...out, lots, qty };
}

// Yahoo can list a split or dividend after its session's bar, when the book
// is already past that date. Each stock held, or sold lately, is looked at
// again for one the book lacks, and its history is replayed with it: the
// shares held then, and what later fills and dividends did, follow from that.
async function applyLate(ledger, data, today, cacheDir) {
  const added = [];
  const filled = Map.groupBy(ledger.orders.filter((o) => o.status === "filled"), (o) => o.ticker);
  for (const [ticker, fills] of filled) {
    const position = ledger.positions[ticker];
    const upTo = position ? position.through : fills.map((o) => o.fillDate).sort().at(-1);
    const from = addDays(today, -LATE_DAYS);
    if (!upTo || upTo < from) continue;
    const mine = (ledger.actions ?? []).filter((a) => a.ticker === ticker);
    // Two fills on one date can stand in the order they were placed or decided.
    const inOrder = [fills, fills.toSorted((a, b) => (a.decidedOn < b.decidedOn ? -1 : a.decidedOn > b.decidedOn ? 1 : 0))].find((f) => replay(f, mine));
    const before = inOrder && replay(inOrder, mine);
    // A book whose fills do not give its shares cannot be replayed.
    if (!before || before.qty !== (position?.qty ?? 0)) continue;
    // No prices for a stock already sold must not stop the rest of the book.
    const quoted = await quotedBars(data, ticker, from, upTo, cacheDir).catch(() => null);
    if (!quoted) continue;
    const { splits, dividends } = quoted;
    const listed = [...splits.map((e) => ({ ticker, date: e.date, kind: "split", ratio: e.ratio })), ...dividends.map((e) => ({ ticker, date: e.date, kind: "dividend", amount: e.amount }))];
    // An applied event Yahoo no longer lists has been moved or restated, so a
    // new one of its kind is taken as that one: better one missed than paid twice.
    const restated = (kind) => mine.some((a) => a.kind === kind && a.date >= from && a.date <= upTo && !listed.some((e) => sameEvent(a, e)));
    const late = listed.filter((e) => !mine.some((a) => sameEvent(a, e)) && !restated(e.kind));
    if (!late.length) continue;
    const after = replay(inOrder, [...mine, ...late]);
    if (!after) continue;
    // One from a day the stock was not held changes nothing and is not kept.
    const kept = after.actions.filter((a) => (a.kind === "split" ? a.qtyBefore : a.qty) > 0);
    const news = kept.filter((a) => late.some((e) => e.kind === a.kind && e.date === a.date));
    if (!news.length) continue;
    const paid = (actions) => actions.reduce((s, a) => s + (a.cash ?? 0), 0);
    ledger.cash += paid(kept) - paid(mine);
    // Sales before the first of them stand as they were recorded.
    const first = news.map((a) => a.date).sort()[0];
    for (const [order, gains] of after.sales.filter(([o]) => o.fillDate >= first)) Object.assign(order, { realized: gains.short + gains.long, gains });
    ledger.actions = [...(ledger.actions ?? []).filter((a) => a.ticker !== ticker), ...kept];
    if (after.qty) ledger.positions[ticker] = { ...position, qty: after.qty, avgPrice: averageOf(after.lots), opened: position?.opened ?? after.lots[0].date, lots: after.lots, through: upTo };
    else delete ledger.positions[ticker];
    added.push(...news);
  }
  return added;
}

async function equityAt(ledger, data, date, cacheDir) {
  let value = ledger.cash;
  for (const [ticker, p] of Object.entries(ledger.positions)) {
    value += p.qty * ((await lastClose(data, ticker, date, cacheDir)) ?? p.avgPrice);
  }
  return value;
}

// A session that cannot fill: one that traded at a single price all day,
// which is a stock locked at its price band.
export const locked = (bar) => bar.high != null && bar.high === bar.low;
// A session the stock did not trade in; its close repeats the last one. A bar
// with no volume reported is not known to be one.
export const untraded = (bar) => bar.volume === 0;

// Brings the book up to date: fills every pending order whose next tradable
// session has traded, and applies every split, bonus and dividend up to
// today, in the order they happened. An order that comes late is skipped when the
// book already has a later fill, split or dividend of that stock, held or sold
// since: those were worked out on the shares it had without this order. An order takes at most `maxVolumeShare`
// of its session's volume. Returns what it filled and what it applied.
export async function fillPending(ledger, data, { costBps, cacheDir, maxVolumeShare = 0.1, today = todayIST() }) {
  const filled = [];
  const acted = await applyLate(ledger, data, today, cacheDir);
  // Fills go in the order they happened, not the order they were decided: an
  // order held at its band for days fills after later decisions do, and the
  // actions between are applied to the book as it stood.
  const due = [];
  for (const order of ledger.orders.filter((o) => o.status === "pending")) {
    const { bars } = await quotedBars(data, order.ticker, addDays(order.decidedOn, 1), addDays(order.decidedOn, 15), cacheDir);
    const next = bars.find((b) => !locked(b));
    if (next) due.push({ order, next });
    else if (bars.length && addDays(order.decidedOn, 15) < today) Object.assign(order, { status: "skipped", reason: "locked at its price band for every session in 15 days" });
  }
  const ordered = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  due.sort((a, b) => ordered(a.next.date, b.next.date) || ordered(a.order.decidedOn, b.order.decidedOn));
  for (const { order, next } of due) {
    acted.push(...await applyActions(ledger, data, next.date, cacheDir));
    const later = ledger.orders.filter((o) => o.status === "filled").map((o) => ({ ticker: o.ticker, date: o.fillDate, kind: "fill" }))
      .concat(ledger.actions ?? [], acted).find((e) => e.ticker === order.ticker && e.date > next.date);
    if (later) {
      Object.assign(order, { status: "skipped", reason: `its session, ${next.date}, had already passed: the book has this stock's ${later.kind} of ${later.date}` });
      continue;
    }
    const price = next.open;
    const held = ledger.positions[order.ticker]?.qty ?? 0;
    const equity = await equityAt(ledger, data, next.date, cacheDir);
    const target = Math.floor((TARGET[order.rating]((held * price) / equity) * equity) / price);
    const cost = costBps / 1e4;
    let qty = target - held;
    let reason = target === held ? "already at target" : "no cash";
    if (qty > 0) qty = Math.min(qty, Math.floor(ledger.cash / (price * (1 + cost))));
    const most = next.volume ? Math.floor(next.volume * maxVolumeShare) : Infinity;
    if (Math.abs(qty) > most) {
      Object.assign(order, { wanted: qty, capped: `${Math.round(maxVolumeShare * 100)}% of the ${next.volume} shares traded that session` });
      qty = Math.sign(qty) * most;
      reason = "no volume";
    }
    Object.assign(order, { fillDate: next.date, fillPrice: price });
    if (qty === 0) {
      Object.assign(order, { status: "skipped", reason });
      continue;
    }
    const fee = Math.abs(qty) * price * cost;
    ledger.cash -= qty * price + fee;
    const position = ledger.positions[order.ticker] ?? { qty: 0, avgPrice: 0, opened: next.date };
    if (qty < 0) {
      const { gains, lots } = sellLots(lotsOf(position), -qty, price, fee, next.date);
      Object.assign(order, { realized: gains.short + gains.long, gains });
      position.lots = lots;
    } else position.lots = [...lotsOf(position), { date: next.date, qty, price }];
    position.qty += qty;
    if (position.lots.length) position.avgPrice = averageOf(position.lots);
    position.through = next.date;
    if (position.qty === 0) delete ledger.positions[order.ticker];
    else ledger.positions[order.ticker] = position;
    Object.assign(order, { status: "filled", qty, fee });
    filled.push(order);
  }
  acted.push(...await applyActions(ledger, data, today, cacheDir));
  return { filled, acted };
}

// Realized gains in the Indian financial year (April to March) that holds
// `today`, and the tax they would owe at the rates above.
export function taxSummary(ledger, today = todayIST()) {
  const start = `${Number(today.slice(0, 4)) - (today.slice(5) < "04-01" ? 1 : 0)}-04-01`;
  const sold = ledger.orders.filter((o) => o.status === "filled" && o.realized != null && o.fillDate >= start && o.fillDate <= today);
  // An order from before lots carries one term for its whole gain.
  const sum = (term) => sold.reduce((s, o) => s + (o.gains ? o.gains[term] : o.term === term ? o.realized : 0), 0);
  const [short, long] = [sum("short"), sum("long")];
  // A short-term loss can be set off against long-term gains too.
  const longAfter = long + Math.min(0, short);
  const tax = Math.max(0, short) * TAX.short + Math.max(0, longAfter - TAX.exempt) * TAX.long;
  return { year: `${start.slice(0, 4)}-${String(Number(start.slice(2, 4)) + 1).padStart(2, "0")}`, shortGains: short, longGains: long, tax };
}

// The book's value at each Nifty session from the first fill to `today`,
// replaying fills and corporate actions from the opening capital, beside the
// same capital held in the Nifty 50 instead.
export async function equityCurve(ledger, data, { cacheDir, today = todayIST() }) {
  const fills = ledger.orders.filter((o) => o.status === "filled").map((o) => ({ ...o, date: o.fillDate, kind: "fill" }));
  if (!fills.length) return [];
  // On one date an action comes first: it applies to the shares held before that open.
  const events = [...(ledger.actions ?? []), ...fills].sort((a, b) => (a.date === b.date ? (a.kind === "fill" ? 1 : -1) : a.date < b.date ? -1 : 1));
  const first = fills.map((f) => f.date).sort()[0];
  const series = async (ticker) => (await quotedBars(data, ticker, addDays(first, -10), today, cacheDir)).bars;
  const nifty = (await series("^NSEI")).filter((b) => b.date >= first);
  if (!nifty.length) return [];
  const closes = {};
  for (const t of new Set(fills.map((o) => o.ticker))) closes[t] = await series(t);
  const closeOn = (t, date, fallback) => closes[t].filter((b) => b.date <= date).at(-1)?.close ?? fallback;
  let cash = ledger.capital;
  const held = {};
  let next = 0;
  return nifty.map((bar) => {
    for (; next < events.length && events[next].date <= bar.date; next++) {
      const e = events[next];
      if (e.kind === "fill") {
        cash -= e.qty * e.fillPrice + (e.fee ?? 0);
        held[e.ticker] = { qty: (held[e.ticker]?.qty ?? 0) + e.qty, last: e.fillPrice };
      } else if (e.kind === "split" && held[e.ticker]) held[e.ticker] = { qty: e.qtyAfter, last: held[e.ticker].last / e.ratio };
      else if (e.kind === "dividend") cash += e.cash;
    }
    const equity = cash + Object.entries(held).reduce((sum, [t, h]) => sum + h.qty * closeOn(t, bar.date, h.last), 0);
    return { date: bar.date, equity, benchmark: (ledger.capital * bar.close) / nifty[0].close };
  });
}

// The book as the Trader, risk team and Portfolio Manager read it.
export function portfolioContext(ledger, ticker) {
  const held = ledger.positions[ticker];
  const lines = [held
    ? `- Current position in ${ticker}: ${held.qty} shares, average price ${formatINR(held.avgPrice)}`
    : `- No current position in ${ticker}`];
  lines.push(`- Cash available: ${formatINR(ledger.cash)} (paper account)`);
  const others = Object.entries(ledger.positions).filter(([t]) => t !== ticker);
  if (others.length) lines.push(`- Other positions: ${others.map(([t, p]) => `${t} ${p.qty}`).join(", ")}`);
  return `Portfolio at the analysis date (paper account; no real orders):\n${lines.join("\n")}`;
}

export async function statement(ledger, data, { cacheDir }) {
  const today = todayIST();
  const rows = [];
  let value = ledger.cash;
  for (const [ticker, p] of Object.entries(ledger.positions)) {
    const close = (await lastClose(data, ticker, today, cacheDir)) ?? p.avgPrice;
    value += p.qty * close;
    rows.push(`| ${ticker} | ${p.qty} | ${formatINR(p.avgPrice)} | ${formatINR(close)} | ${formatINR(p.qty * close)} | ${(((close - p.avgPrice) / p.avgPrice) * 100).toFixed(2)}% |`);
  }
  const firstFill = ledger.orders.filter((o) => o.status === "filled").map((o) => o.fillDate).sort()[0];
  let vsNifty = "";
  if (firstFill) {
    const nifty = await data.closes("^NSEI", addDays(firstFill, -10), today, cacheDir);
    const start = nifty.filter((b) => b.date <= firstFill).at(-1)?.close;
    if (start) vsNifty = ` · Nifty 50 since first fill (${firstFill}): ${(((nifty.at(-1).close - start) / start) * 100).toFixed(2)}%`;
  }
  const pending = ledger.orders.filter((o) => o.status === "pending");
  const tax = taxSummary(ledger, today);
  const actions = ledger.actions ?? [];
  return [
    `Paper account opened ${ledger.opened} with ${formatINR(ledger.capital)}`,
    `Equity ${formatINR(value)} (${(((value - ledger.capital) / ledger.capital) * 100).toFixed(2)}%)${vsNifty} · cash ${formatINR(ledger.cash)}`,
    `Realized in FY ${tax.year}: ${formatINR(tax.shortGains)} short-term, ${formatINR(tax.longGains)} long-term; tax on it about ${formatINR(tax.tax)} at 20% and 12.5% over ₹1.25 lakh, before cess`,
    "", "| Ticker | Shares | Avg price | Last close | Value | P&L |", "|---|---:|---:|---:|---:|---:|", ...rows,
    ...(actions.length ? ["", `Corporate actions: ${actions.map((a) => (a.kind === "split" ? `${a.ticker} ${a.ratio}-for-1 on ${a.date}` : `${a.ticker} dividend ${formatINR(a.cash)} on ${a.date}`)).join(", ")}`] : []),
    ...(pending.length ? ["", `Pending (fill at the next session's open): ${pending.map((o) => `${o.ticker} ${o.rating} from ${o.decidedOn}`).join(", ")}`] : []),
  ].join("\n");
}
