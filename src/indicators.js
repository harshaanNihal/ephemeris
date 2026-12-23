// Technical indicators with stockstats 0.6 semantics, the library the original
// computes them with (spec 05). Each takes an array of bars and returns one
// value per bar. NaN marks a value stockstats leaves empty.

const closes = (bars) => bars.map((b) => b.close);
const typical = (bars) => bars.map((b) => (b.high + b.low + b.close) / 3);

function rolling(xs, n, reduce) {
  return xs.map((_, i) => reduce(xs.slice(Math.max(0, i - n + 1), i + 1)));
}

const mean = (w) => w.reduce((a, b) => a + b, 0) / w.length;
const sum = (w) => w.reduce((a, b) => a + b, 0);

function sampleStd(w) {
  if (w.length < 2) return NaN;
  const m = mean(w);
  return Math.sqrt(w.reduce((a, x) => a + (x - m) ** 2, 0) / (w.length - 1));
}

export const sma = (xs, n) => rolling(xs, n, mean);

// pandas ewm(adjust=True): a weighted mean with weights (1 - alpha)^i.
function ewmAdjusted(xs, alpha) {
  let num = 0;
  let den = 0;
  return xs.map((x) => {
    num = x + (1 - alpha) * num;
    den = 1 + (1 - alpha) * den;
    return num / den;
  });
}

export const ema = (xs, n) => ewmAdjusted(xs, 2 / (n + 1));
export const smma = (xs, n) => ewmAdjusted(xs, 1 / n);

export function rsi(bars, n = 14) {
  const c = closes(bars);
  const diff = c.map((x, i) => (i === 0 ? 0 : x - c[i - 1]));
  const up = smma(diff.map((d) => (d > 0 ? d : 0)), n);
  const down = smma(diff.map((d) => (d < 0 ? -d : 0)), n);
  return up.map((u, i) => (i === 0 ? 50 : u + down[i] !== 0 ? (100 * u) / (u + down[i]) : 50));
}

export function macd(bars) {
  const c = closes(bars);
  const fast = ema(c, 12);
  const slow = ema(c, 26);
  const line = fast.map((f, i) => f - slow[i]);
  const signal = ema(line, 9);
  return { macd: line, macds: signal, macdh: line.map((m, i) => m - signal[i]) };
}

export function boll(bars, n = 20) {
  const c = closes(bars);
  const mid = sma(c, n);
  const std = rolling(c, n, sampleStd);
  return { boll: mid, boll_ub: mid.map((m, i) => m + 2 * std[i]), boll_lb: mid.map((m, i) => m - 2 * std[i]) };
}

export function atr(bars, n = 14) {
  const tr = bars.map((b, i) => {
    const prev = i === 0 ? b.close : bars[i - 1].close;
    return Math.max(b.high - b.low, Math.abs(b.high - prev), Math.abs(b.low - prev));
  });
  return smma(tr, n);
}

export function vwma(bars, n = 14) {
  const tpv = rolling(typical(bars).map((t, i) => t * bars[i].volume), n, sum);
  const vol = rolling(bars.map((b) => b.volume), n, sum);
  // A window with no volume, or none reported, has no average; 0 would read as a price.
  return tpv.map((x, i) => (vol[i] !== 0 ? x / vol[i] : NaN));
}

// On 0-100, the scale its description and every textbook use. stockstats
// returns a 0-1 fraction here while the original's description says ">80".
export function mfi(bars, n = 14) {
  const tp = typical(bars);
  const flow = tp.map((t, i) => t * bars[i].volume);
  const pos = rolling(flow.map((f, i) => (i > 0 && tp[i] > tp[i - 1] ? f : 0)), n, sum);
  const neg = rolling(flow.map((f, i) => (i > 0 && tp[i] < tp[i - 1] ? f : 0)), n, sum);
  return pos.map((p, i) => (i < n ? 50 : p + neg[i] > 0 ? (100 * p) / (p + neg[i]) : 50));
}

// KDJ (9, 3, 3) as stockstats computes it: RSV over a 9-session high-low range,
// K and D smoothed two thirds old and one third new from 50, J = 3K - 2D.
export function kdj(bars, n = 9) {
  const low = rolling(bars.map((b) => b.low), n, (w) => Math.min(...w));
  const high = rolling(bars.map((b) => b.high), n, (w) => Math.max(...w));
  const rsv = bars.map((b, i) => (high[i] > low[i] ? (100 * (b.close - low[i])) / (high[i] - low[i]) : 0));
  const smooth = (xs) => {
    let v = 50;
    return xs.map((x) => (v = (2 / 3) * v + x / 3));
  };
  const k = smooth(rsv);
  const d = smooth(k);
  return { kdjk: k, kdjd: d, kdjj: k.map((x, i) => 3 * x - 2 * d[i]) };
}

// The names the Market Analyst may ask for, with the descriptions it is shown.
export const INDICATORS = {
  close_50_sma: ["50 SMA: a medium-term trend indicator. Usage: trend direction and dynamic support/resistance. Tips: it lags price; combine with faster indicators.", (b) => sma(closes(b), 50)],
  close_200_sma: ["200 SMA: a long-term trend benchmark. Usage: confirm the overall trend and golden/death crosses. Tips: slow; for strategic confirmation, not frequent entries.", (b) => sma(closes(b), 200)],
  close_10_ema: ["10 EMA: a responsive short-term average. Usage: quick momentum shifts and entry points. Tips: noisy in choppy markets; filter with longer averages.", (b) => ema(closes(b), 10)],
  macd: ["MACD: EMA12 minus EMA26. Usage: crossovers and divergence as trend-change signals. Tips: confirm with other indicators in sideways markets.", (b) => macd(b).macd],
  macds: ["MACD Signal: EMA9 of the MACD line. Usage: crossovers with the MACD line trigger trades. Tips: part of a broader strategy, to avoid false positives.", (b) => macd(b).macds],
  macdh: ["MACD Histogram: MACD minus its signal. Usage: momentum strength and early divergence. Tips: volatile; add filters in fast markets.", (b) => macd(b).macdh],
  rsi: ["RSI (14): momentum, overbought/oversold. Usage: 70/30 thresholds and divergence. Tips: can stay extreme in strong trends; cross-check with trend.", (b) => rsi(b)],
  boll: ["Bollinger Middle: the 20 SMA under the bands. Usage: a dynamic benchmark for price. Tips: read with the bands for breakouts or reversals.", (b) => boll(b).boll],
  boll_ub: ["Bollinger Upper Band: 2 standard deviations above the middle. Usage: overbought and breakout zones. Tips: price can ride the band in strong trends.", (b) => boll(b).boll_ub],
  boll_lb: ["Bollinger Lower Band: 2 standard deviations below the middle. Usage: oversold conditions. Tips: confirm before calling a reversal.", (b) => boll(b).boll_lb],
  atr: ["ATR (14): average true range, in rupees. Usage: stop-loss distance and position size from current volatility. Tips: reactive; part of a wider risk plan.", (b) => atr(b)],
  vwma: ["VWMA (14): moving average weighted by volume. Usage: confirm trends with volume. Tips: volume spikes skew it.", (b) => vwma(b)],
  kdjk: ["KDJ K (9, 3, 3): the smoothed stochastic position of the close in its 9-session range. Usage: K/D crossovers; below 20 oversold, above 80 overbought. Tips: fast and noisy; confirm with trend.", (b) => kdj(b).kdjk],
  kdjd: ["KDJ D: the smoothed K line, the slower half of K/D crossovers. Usage: read with K. Tips: not a signal on its own.", (b) => kdj(b).kdjd],
  kdjj: ["KDJ J: 3K - 2D, the most sensitive line. Usage: below 0 deeply oversold, above 100 deeply overbought. Tips: extremes persist in strong trends.", (b) => kdj(b).kdjj],
  mfi: ["MFI (14), 0-100: price-and-volume momentum. Usage: overbought above 80, oversold below 20; divergence hints at reversals. Tips: confirm with RSI or MACD.", (b) => mfi(b)],
};

export const SNAPSHOT_INDICATORS = [
  "close_10_ema", "close_50_sma", "close_200_sma", "rsi", "boll", "boll_ub", "boll_lb", "macd", "macds", "macdh", "atr",
];
