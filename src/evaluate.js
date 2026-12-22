// The paper's evaluation (arXiv:2412.20138, section 5 and appendix 8): each
// session's signal is executed and the portfolio is scored by cumulative
// return, annualized return, Sharpe ratio and maximum drawdown, beside five
// rule-based baselines. The paper leaves the execution rule, the baselines'
// parameters and the Sharpe ratio's frequency open; the choices here are the
// textbook ones and every report states them (PARAMS).

import { addDays } from "./india.js";
import { kdj, macd, rsi, sma } from "./indicators.js";

const SESSIONS_PER_YEAR = 252;

export const PARAMS = {
  execution: "a decision made after a session's close trades at the next session's open; fully invested or fully in cash",
  shorts: "none: an Indian cash account cannot hold an overnight short, so Underweight and Sell mean out of the stock",
  annualized: `N years = sessions / ${SESSIONS_PER_YEAR}`,
  sharpe: `daily returns, annualized by sqrt(${SESSIONS_PER_YEAR}), less the risk-free rate per session`,
  macd: "MACD(12, 26, 9): in while the MACD line is above its signal line",
  kdjRsi: "KDJ(9, 3, 3) and RSI(14): in when RSI < 30 or J < 0 (oversold), out when RSI > 70 or J > 100 (overbought)",
  zmr: "zero mean reversion: z = (close - SMA20) / SD20; in when z < -1, out once z >= 0",
  sma: "SMA(20) against SMA(50): in while the short average is above the long one",
};

// A rating as a position: in for Buy and Overweight, out for Underweight and
// Sell; Hold and an unread rating keep whatever is held.
export const POSITION = { Buy: 1, Overweight: 1, Underweight: 0, Sell: 0 };

// Plays `signals` (date -> 1 in, 0 out) over the sessions after `from`. A
// signal dated on a closed day takes effect after the next session's close.
export function simulate(bars, signals, { from, capital = 1, costBps = 0 }) {
  const cost = costBps / 1e4;
  const pending = [...signals].sort(([a], [b]) => (a < b ? -1 : 1));
  let next = 0;
  let cash = capital;
  let units = 0;
  let target = null;
  let trades = 0;
  const curve = [];
  for (const bar of bars) {
    if (bar.date > from) {
      if (target === 1 && units === 0) {
        units = cash / (bar.open * (1 + cost));
        cash = 0;
        trades++;
      } else if (target === 0 && units > 0) {
        cash = units * bar.open * (1 - cost);
        units = 0;
        trades++;
      }
      target = null;
      curve.push({ date: bar.date, value: cash + units * bar.close });
    }
    for (; next < pending.length && pending[next][0] <= bar.date; next++) {
      if (pending[next][0] >= from) target = pending[next][1];
    }
  }
  return { curve, trades };
}

const average = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

export function metrics(curve, capital, riskFree = 0) {
  const values = [capital, ...curve.map((p) => p.value)];
  const returns = values.slice(1).map((v, i) => v / values[i] - 1);
  const n = returns.length;
  const growth = values.at(-1) / capital;
  let peak = capital;
  let mdd = 0;
  for (const v of values) {
    peak = Math.max(peak, v);
    mdd = Math.max(mdd, (peak - v) / peak);
  }
  let sharpe = null;
  if (n > 1) {
    const mean = average(returns);
    const sd = Math.sqrt(returns.reduce((a, r) => a + (r - mean) ** 2, 0) / (n - 1));
    if (sd > 0) sharpe = ((mean - riskFree / SESSIONS_PER_YEAR) / sd) * Math.sqrt(SESSIONS_PER_YEAR);
  }
  return { cr: growth - 1, arr: n ? growth ** (SESSIONS_PER_YEAR / n) - 1 : 0, sharpe, mdd, sessions: n };
}

// Each baseline reads only bars up to the session it signals on.
function positions(bars, from, rule) {
  const out = new Map();
  let held = 0;
  bars.forEach((bar, i) => {
    held = rule(i, held);
    if (bar.date >= from) out.set(bar.date, held);
  });
  return out;
}

export function baselines(bars, from) {
  const close = bars.map((b) => b.close);
  const { macd: line, macds } = macd(bars);
  const r = rsi(bars);
  const { kdjj } = kdj(bars);
  const mid = sma(close, 20);
  const sd = close.map((_, i) => {
    const w = close.slice(Math.max(0, i - 19), i + 1);
    const m = average(w);
    return w.length > 1 ? Math.sqrt(w.reduce((a, x) => a + (x - m) ** 2, 0) / (w.length - 1)) : 0;
  });
  const fast = sma(close, 20);
  const slow = sma(close, 50);
  return {
    "Buy and hold": new Map([[from, 1]]),
    MACD: positions(bars, from, (i) => (line[i] > macds[i] ? 1 : 0)),
    "KDJ and RSI": positions(bars, from, (i, held) => (r[i] < 30 || kdjj[i] < 0 ? 1 : r[i] > 70 || kdjj[i] > 100 ? 0 : held)),
    ZMR: positions(bars, from, (i, held) => {
      const z = sd[i] > 0 ? (close[i] - mid[i]) / sd[i] : 0;
      return z < -1 ? 1 : z >= 0 ? 0 : held;
    }),
    SMA: positions(bars, from, (i) => (i >= 49 && fast[i] > slow[i] ? 1 : 0)),
  };
}

// One ticker's sweep scored the paper's way. `decisions` are the memory log's
// entries for it: { date, rating }.
export async function evaluate({ ticker, decisions, to, data, cacheDir, capital = 1, costBps = 0, riskFree = 0 }) {
  const dated = decisions.filter((d) => d.date <= to).sort((a, b) => (a.date < b.date ? -1 : 1));
  if (!dated.length) return null;
  const from = dated[0].date;
  const bars = (await data.closes(ticker, addDays(from, -120), to, cacheDir)) ?? [];
  const agents = new Map(dated.filter((d) => POSITION[d.rating] != null).map((d) => [d.date, POSITION[d.rating]]));
  const strategies = { "Ephemeris agents": agents, ...baselines(bars, from) };
  const results = Object.entries(strategies).map(([name, signals]) => {
    const { curve, trades } = simulate(bars, signals, { from, capital, costBps });
    return { name, trades, ...metrics(curve, capital, riskFree), curve };
  });
  return { ticker, from, to, decisions: dated.length, capital, costBps, riskFree, params: PARAMS, results };
}
