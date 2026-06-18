// Technical indicators (pure functions, no deps). Used by TVChart + algo lab.
import type { Candle } from "./binance";

export const sma = (data: number[], period: number): Array<number | null> => {
  const out: Array<number | null> = new Array(data.length).fill(null);
  let sum = 0;
  for (let i = 0; i < data.length; i++) {
    sum += data[i];
    if (i >= period) sum -= data[i - period];
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
};

export const ema = (data: number[], period: number): Array<number | null> => {
  const out: Array<number | null> = new Array(data.length).fill(null);
  const k = 2 / (period + 1);
  let prev: number | null = null;
  let seedSum = 0;
  for (let i = 0; i < data.length; i++) {
    if (i < period - 1) { seedSum += data[i]; continue; }
    if (prev == null) { seedSum += data[i]; prev = seedSum / period; out[i] = prev; continue; }
    prev = data[i] * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
};

export const rsi = (data: number[], period = 14): Array<number | null> => {
  const out: Array<number | null> = new Array(data.length).fill(null);
  if (data.length <= period) return out;
  let avgG = 0, avgL = 0;
  for (let i = 1; i <= period; i++) {
    const d = data[i] - data[i - 1];
    if (d >= 0) avgG += d; else avgL -= d;
  }
  avgG /= period; avgL /= period;
  out[period] = avgL === 0 ? 100 : 100 - 100 / (1 + avgG / avgL);
  for (let i = period + 1; i < data.length; i++) {
    const d = data[i] - data[i - 1];
    const g = d > 0 ? d : 0;
    const l = d < 0 ? -d : 0;
    avgG = (avgG * (period - 1) + g) / period;
    avgL = (avgL * (period - 1) + l) / period;
    out[i] = avgL === 0 ? 100 : 100 - 100 / (1 + avgG / avgL);
  }
  return out;
};

export const macd = (data: number[], fast = 12, slow = 26, signal = 9) => {
  const efast = ema(data, fast);
  const eslow = ema(data, slow);
  const macdLine = data.map((_, i) =>
    efast[i] != null && eslow[i] != null ? (efast[i] as number) - (eslow[i] as number) : null,
  );
  const valid = macdLine.map((v) => v ?? 0);
  const signalLine = ema(valid, signal).map((v, i) => (macdLine[i] == null ? null : v));
  const hist = macdLine.map((v, i) =>
    v != null && signalLine[i] != null ? v - (signalLine[i] as number) : null,
  );
  return { macd: macdLine, signal: signalLine, hist };
};

export const bbands = (data: number[], period = 20, mult = 2) => {
  const mid = sma(data, period);
  const upper: Array<number | null> = new Array(data.length).fill(null);
  const lower: Array<number | null> = new Array(data.length).fill(null);
  for (let i = period - 1; i < data.length; i++) {
    let s2 = 0;
    const m = mid[i] as number;
    for (let j = i - period + 1; j <= i; j++) s2 += (data[j] - m) ** 2;
    const sd = Math.sqrt(s2 / period);
    upper[i] = m + mult * sd;
    lower[i] = m - mult * sd;
  }
  return { upper, mid, lower };
};

export const atr = (candles: Candle[], period = 14): Array<number | null> => {
  const out: Array<number | null> = new Array(candles.length).fill(null);
  if (candles.length === 0) return out;
  const tr: number[] = [candles[0].high - candles[0].low];
  for (let i = 1; i < candles.length; i++) {
    const c = candles[i];
    const p = candles[i - 1];
    tr.push(Math.max(c.high - c.low, Math.abs(c.high - p.close), Math.abs(c.low - p.close)));
  }
  let sum = 0;
  for (let i = 0; i < candles.length; i++) {
    sum += tr[i];
    if (i === period - 1) out[i] = sum / period;
    else if (i >= period) {
      out[i] = ((out[i - 1] as number) * (period - 1) + tr[i]) / period;
    }
  }
  return out;
};

export const vwap = (candles: Candle[]): Array<number | null> => {
  const out: Array<number | null> = [];
  let pv = 0, vv = 0;
  let day = -1;
  for (const c of candles) {
    const d = Math.floor(c.time / 86400);
    if (d !== day) { pv = 0; vv = 0; day = d; }
    const typical = (c.high + c.low + c.close) / 3;
    pv += typical * c.volume;
    vv += c.volume;
    out.push(vv > 0 ? pv / vv : null);
  }
  return out;
};

export const crossover = (a: Array<number | null>, b: Array<number | null>, i: number): boolean => {
  if (i < 1) return false;
  const a0 = a[i - 1], a1 = a[i], b0 = b[i - 1], b1 = b[i];
  if (a0 == null || a1 == null || b0 == null || b1 == null) return false;
  return a0 <= b0 && a1 > b1;
};

export const crossunder = (a: Array<number | null>, b: Array<number | null>, i: number): boolean => {
  if (i < 1) return false;
  const a0 = a[i - 1], a1 = a[i], b0 = b[i - 1], b1 = b[i];
  if (a0 == null || a1 == null || b0 == null || b1 == null) return false;
  return a0 >= b0 && a1 < b1;
};
