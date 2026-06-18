// Backtest engine + JS sandbox runner. Executes user strategies on historical klines.
// Strategy API exposed to user code (inside a Web Worker for safety):
//
//   exports.onInit = (ctx) => { ... }     // optional setup
//   exports.onBar  = (ctx) => { ... }     // called for each bar
//   exports.onEnd  = (ctx, results) => {} // optional cleanup
//
// ctx contains:
//   bar.open, bar.high, bar.low, bar.close, bar.volume, bar.time
//   closes, highs, lows, volumes (rolling arrays up to current bar)
//   ema(n), sma(n), rsi(n), atr(n), crossover(a,b), crossunder(a,b)
//   position { side: "flat"|"long"|"short", qty, avgPrice }
//   buy(qtyOrUsdcRatio), sell(qtyOrUsdcRatio), close()
//   log(...args)
//
// All trades use mark = bar.close (paper). Equity = cash + qty * close.

import type { Candle } from "./binance";

export interface BacktestParams {
  initialCash: number;
  feeBps?: number;       // per-fill fee in basis points
  slippageBps?: number;  // applied to fill price
  qtyMode?: "shares" | "usdcPct"; // how to interpret buy/sell numeric args (default shares)
}

export interface BacktestTrade {
  ts: number;
  side: "buy" | "sell" | "close";
  price: number;
  qty: number;
  cashAfter: number;
  posAfter: number;
}

export interface BacktestResult {
  trades: BacktestTrade[];
  equity: Array<{ t: number; v: number }>;
  finalEquity: number;
  totalReturn: number; // %
  maxDDPct: number;
  sharpe: number;
  sortino: number;
  profitFactor: number;
  winRate: number; // 0..1
  exposure: number; // 0..1
  trades_count: number;
  logs: string[];
  error?: string;
}

const SANDBOX_SOURCE = `
self.onmessage = async (ev) => {
  const { code, candles, params } = ev.data;
  try {
    const initialCash = params.initialCash ?? 10000;
    const feeBps = params.feeBps ?? 0;
    const slipBps = params.slippageBps ?? 0;
    const qtyMode = params.qtyMode ?? "shares";

    // ---- Indicators ----
    function sma(arr, n) {
      if (arr.length < n) return null;
      let s = 0; for (let i = arr.length - n; i < arr.length; i++) s += arr[i];
      return s / n;
    }
    function emaSeries(arr, n) {
      if (arr.length < n) return null;
      const k = 2 / (n + 1);
      let prev = 0;
      for (let i = 0; i < n; i++) prev += arr[i];
      prev /= n;
      for (let i = n; i < arr.length; i++) prev = arr[i] * k + prev * (1 - k);
      return prev;
    }
    function rsiVal(arr, n) {
      if (arr.length <= n) return null;
      let g = 0, l = 0;
      for (let i = arr.length - n; i < arr.length; i++) {
        const d = arr[i] - arr[i - 1];
        if (d >= 0) g += d; else l -= d;
      }
      g /= n; l /= n;
      return l === 0 ? 100 : 100 - 100 / (1 + g / l);
    }
    function atrVal(highs, lows, closes, n) {
      if (closes.length <= n) return null;
      let sum = 0;
      for (let i = closes.length - n; i < closes.length; i++) {
        const tr = Math.max(highs[i] - lows[i], Math.abs(highs[i] - closes[i - 1]), Math.abs(lows[i] - closes[i - 1]));
        sum += tr;
      }
      return sum / n;
    }
    function crossover(a, b) {
      if (a == null || b == null || prevA == null || prevB == null) return false;
      return prevA <= prevB && a > b;
    }
    function crossunder(a, b) {
      if (a == null || b == null || prevA == null || prevB == null) return false;
      return prevA >= prevB && a < b;
    }
    let prevA = null, prevB = null;

    // ---- State ----
    const closes = [];
    const highs = [];
    const lows = [];
    const volumes = [];
    const trades = [];
    const logs = [];
    const equity = [];
    let cash = initialCash;
    let pos = { side: "flat", qty: 0, avgPrice: 0 };
    let exposureBars = 0;

    function applyFill(side, price, qty) {
      const fee = (price * qty * feeBps) / 10000;
      if (side === "buy") {
        cash -= price * qty + fee;
        const totalQty = pos.qty + qty;
        const totalCost = pos.avgPrice * pos.qty + price * qty;
        pos = { side: totalQty > 0 ? "long" : "flat", qty: totalQty, avgPrice: totalQty > 0 ? totalCost / totalQty : 0 };
      } else {
        cash += price * qty - fee;
        const totalQty = pos.qty - qty;
        pos = { side: totalQty > 0 ? "long" : "flat", qty: totalQty, avgPrice: totalQty > 0 ? pos.avgPrice : 0 };
      }
    }

    const api = {
      bar: null,
      closes, highs, lows, volumes,
      ema: (n) => emaSeries(closes, n),
      sma: (n) => sma(closes, n),
      rsi: (n) => rsiVal(closes, n ?? 14),
      atr: (n) => atrVal(highs, lows, closes, n ?? 14),
      crossover, crossunder,
      get position() { return { ...pos }; },
      get cash() { return cash; },
      get equity() { return cash + pos.qty * (closes[closes.length - 1] || 0); },
      buy(qty) {
        const c = closes[closes.length - 1];
        if (!c) return;
        const slip = c * (1 + slipBps / 10000);
        const q = qtyMode === "usdcPct" ? (cash * Math.min(1, Math.max(0, qty))) / slip : Math.max(0, qty);
        if (q <= 0) return;
        const cost = slip * q * (1 + feeBps / 10000);
        if (cost > cash) return;
        applyFill("buy", slip, q);
        trades.push({ ts: api.bar.time * 1000, side: "buy", price: slip, qty: q, cashAfter: cash, posAfter: pos.qty });
      },
      sell(qty) {
        const c = closes[closes.length - 1];
        if (!c) return;
        const slip = c * (1 - slipBps / 10000);
        const q = Math.min(pos.qty, qtyMode === "usdcPct" ? (pos.qty * Math.min(1, qty)) : qty);
        if (q <= 0) return;
        applyFill("sell", slip, q);
        trades.push({ ts: api.bar.time * 1000, side: "sell", price: slip, qty: q, cashAfter: cash, posAfter: pos.qty });
      },
      closePosition() {
        if (pos.qty > 0) api.sell(pos.qty);
      },
      log: (...a) => { logs.push(a.map((x) => typeof x === "string" ? x : JSON.stringify(x)).join(" ")); if (logs.length > 500) logs.shift(); },
    };

    // Compile user code: it receives module-like 'exports' to set onInit/onBar/onEnd
    const exports = {};
    const fn = new Function("exports", "ctx", code);
    fn(exports, api);
    if (typeof exports.onInit === "function") exports.onInit(api);

    for (let i = 0; i < candles.length; i++) {
      const c = candles[i];
      closes.push(c.close); highs.push(c.high); lows.push(c.low); volumes.push(c.volume);
      api.bar = c;
      // Update cross prev BEFORE strategy call (user reads current vs previous indicators).
      prevA = api.ema(20);
      prevB = api.ema(50);
      if (typeof exports.onBar === "function") {
        try { exports.onBar(api); } catch (e) { logs.push("onBar error: " + (e && e.message ? e.message : String(e))); }
      }
      if (pos.qty > 0) exposureBars++;
      equity.push({ t: c.time * 1000, v: cash + pos.qty * c.close });
    }
    // Close at end for evaluation
    if (typeof exports.onEnd === "function") {
      try { exports.onEnd(api, { trades, equity }); } catch {}
    }

    // ---- Stats ----
    const rets = [];
    let wins = 0, losses = 0, gain = 0, lossSum = 0;
    for (let i = 1; i < equity.length; i++) {
      const r = (equity[i].v - equity[i - 1].v) / Math.max(equity[i - 1].v, 1);
      rets.push(r);
      if (r > 0) { wins++; gain += r; }
      else if (r < 0) { losses++; lossSum -= r; }
    }
    const meanR = rets.length ? rets.reduce((s, x) => s + x, 0) / rets.length : 0;
    const sd = rets.length ? Math.sqrt(rets.reduce((s, x) => s + (x - meanR) ** 2, 0) / rets.length) : 0;
    const downside = rets.filter((r) => r < 0);
    const dsd = downside.length ? Math.sqrt(downside.reduce((s, x) => s + x * x, 0) / downside.length) : 0;
    const sharpe = sd === 0 ? 0 : (meanR / sd) * Math.sqrt(365);
    const sortino = dsd === 0 ? 0 : (meanR / dsd) * Math.sqrt(365);
    let peak = equity[0]?.v || initialCash;
    let maxDD = 0;
    for (const p of equity) { peak = Math.max(peak, p.v); maxDD = Math.min(maxDD, (p.v - peak) / peak); }
    const finalEquity = equity.length ? equity[equity.length - 1].v : initialCash;
    const totalReturn = ((finalEquity - initialCash) / initialCash) * 100;
    const exposure = candles.length ? exposureBars / candles.length : 0;
    const winRate = wins + losses > 0 ? wins / (wins + losses) : 0;
    const profitFactor = lossSum > 0 ? gain / lossSum : gain > 0 ? Infinity : 0;

    self.postMessage({
      ok: true,
      result: {
        trades, equity, finalEquity, totalReturn, sharpe, sortino,
        maxDDPct: Math.abs(maxDD * 100), winRate, exposure,
        trades_count: trades.length, profitFactor, logs,
      },
    });
  } catch (e) {
    self.postMessage({ ok: false, error: e && e.message ? e.message : String(e) });
  }
};
`;

let workerInstance: Worker | null = null;

function getWorker(): Worker {
  if (workerInstance) return workerInstance;
  const blob = new Blob([SANDBOX_SOURCE], { type: "application/javascript" });
  workerInstance = new Worker(URL.createObjectURL(blob));
  return workerInstance;
}

export async function runBacktest(code: string, candles: Candle[], params: BacktestParams): Promise<BacktestResult> {
  return new Promise((resolve) => {
    const w = getWorker();
    const onMessage = (ev: MessageEvent) => {
      w.removeEventListener("message", onMessage);
      if (ev.data?.ok) resolve(ev.data.result as BacktestResult);
      else resolve({
        trades: [], equity: [], finalEquity: params.initialCash, totalReturn: 0,
        maxDDPct: 0, sharpe: 0, sortino: 0, profitFactor: 0, winRate: 0, exposure: 0,
        trades_count: 0, logs: [], error: ev.data?.error ?? "Unknown error",
      });
    };
    w.addEventListener("message", onMessage);
    w.postMessage({ code, candles, params });
  });
}

/** Minimal Pine-like DSL → JS transpiler. Supports a subset:
 *  - input(name, default)
 *  - ema(len), sma(len), rsi(len)
 *  - crossover(a, b), crossunder(a, b)
 *  - strategy.entry("long"), strategy.close("long")
 *  - if/else
 *  - simple = expressions
 */
export function transpilePineToJs(pine: string): string {
  // Very forgiving: strip //version line, comments, and map a few names.
  const lines = pine.split("\n");
  const body: string[] = [];
  const init: string[] = ["const inputs = {};"];
  for (const raw of lines) {
    const line = raw.replace(/\/\/.*$/, "").trim();
    if (!line) continue;
    if (line.startsWith("//@version") || line.startsWith("strategy(") || line.startsWith("study(") || line.startsWith("indicator(")) continue;
    // input(name, default)
    const mInput = line.match(/^(\w+)\s*=\s*input\(\s*['"]?([^'",)]+)['"]?\s*(?:,\s*([\w\d.]+))?\s*\)/);
    if (mInput) {
      const [, varName, label, def] = mInput;
      init.push(`const ${varName} = ${def ?? label};`);
      continue;
    }
    // strategy.entry("long")  -> ctx.buy(inputs.qty ?? 1)
    if (/strategy\.entry/.test(line)) {
      body.push(`ctx.buy(1);`);
      continue;
    }
    if (/strategy\.close|strategy\.exit/.test(line)) {
      body.push(`ctx.closePosition();`);
      continue;
    }
    // ema(close, n) -> ctx.ema(n)
    const mapped = line
      .replace(/ema\(\s*close\s*,\s*(\w+)\s*\)/g, "ctx.ema($1)")
      .replace(/sma\(\s*close\s*,\s*(\w+)\s*\)/g, "ctx.sma($1)")
      .replace(/rsi\(\s*close\s*,\s*(\w+)\s*\)/g, "ctx.rsi($1)")
      .replace(/\bcrossover\(/g, "ctx.crossover(")
      .replace(/\bcrossunder\(/g, "ctx.crossunder(")
      .replace(/\bclose\b/g, "ctx.bar.close")
      .replace(/\bhigh\b/g, "ctx.bar.high")
      .replace(/\blow\b/g, "ctx.bar.low")
      .replace(/\bvolume\b/g, "ctx.bar.volume");
    body.push(mapped + (mapped.endsWith(";") || mapped.endsWith("{") || mapped.endsWith("}") ? "" : ";"));
  }
  return `${init.join("\n")}\nexports.onBar = (ctx) => {\n${body.join("\n")}\n};`;
}

export const DEFAULT_JS_STRATEGY = `// EMA crossover strategy.
// Buys when EMA(20) crosses above EMA(50), sells on opposite cross.
// 'ctx' provides bar data + indicators. See header comment in algo-engine.ts.

exports.onBar = (ctx) => {
  const fast = ctx.ema(20);
  const slow = ctx.ema(50);
  if (fast == null || slow == null) return;

  if (ctx.crossover(fast, slow) && ctx.position.qty === 0) {
    // Buy with 95% of cash.
    const qty = (ctx.cash * 0.95) / ctx.bar.close;
    ctx.buy(qty);
    ctx.log("BUY", ctx.bar.close.toFixed(2), "qty", qty.toFixed(4));
  }
  if (ctx.crossunder(fast, slow) && ctx.position.qty > 0) {
    ctx.sell(ctx.position.qty);
    ctx.log("SELL", ctx.bar.close.toFixed(2));
  }
};
`;

export const DEFAULT_PINE_STRATEGY = `//@version=5
strategy("EMA Cross")
fastLen = input(20)
slowLen = input(50)
fast = ema(close, fastLen)
slow = ema(close, slowLen)
if (crossover(fast, slow))
    strategy.entry("long")
if (crossunder(fast, slow))
    strategy.close("long")
`;

export const DEFAULT_PYTHON_STRATEGY = `# Pyodide-powered Python strategy (lazy-loaded ~10MB on first run).
# Same API surface as the JS version via ctx.

def on_bar(ctx):
    fast = ctx.ema(20)
    slow = ctx.ema(50)
    if fast is None or slow is None:
        return
    if ctx.crossover(fast, slow) and ctx.position['qty'] == 0:
        qty = (ctx.cash * 0.95) / ctx.bar['close']
        ctx.buy(qty)
    elif ctx.crossunder(fast, slow) and ctx.position['qty'] > 0:
        ctx.sell(ctx.position['qty'])
`;
