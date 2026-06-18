import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import Editor from "@monaco-editor/react";
import { fetchKlines, type Candle, type Interval } from "@/lib/binance";
import {
  runBacktest,
  transpilePineToJs,
  DEFAULT_JS_STRATEGY,
  DEFAULT_PINE_STRATEGY,
  DEFAULT_PYTHON_STRATEGY,
  type BacktestResult,
} from "@/lib/algo-engine";
import { useTrading, formatUsdc } from "@/lib/trading-store";
import { toast } from "sonner";
import { Play, Save, Trash2, Trophy } from "lucide-react";

export const Route = createFileRoute("/lab")({
  component: LabPage,
  head: () => ({ meta: [
    { title: "Algo Lab — PolyPaper" },
    { name: "description", content: "Code, backtest and live paper-trade strategies in JavaScript, Pine and Python." },
  ]}),
});

type Language = "javascript" | "pine" | "python";

const SYMBOLS = ["BTCUSDT", "ETHUSDT", "SOLUSDT", "XRPUSDT", "DOGEUSDT"];
const TFS: Interval[] = ["5m", "15m", "1h", "4h", "1d"];

function LabPage() {
  const { state, saveBot, deleteBot } = useTrading();
  const [lang, setLang] = useState<Language>("javascript");
  const [name, setName] = useState("My EMA Strategy");
  const [symbol, setSymbol] = useState("BTCUSDT");
  const [tf, setTf] = useState<Interval>("1h");
  const [limit, setLimit] = useState(500);
  const [cash, setCash] = useState(10_000);
  const [feeBps, setFeeBps] = useState(0);
  const [slipBps, setSlipBps] = useState(5);
  const [codeJs, setCodeJs] = useState(DEFAULT_JS_STRATEGY);
  const [codePine, setCodePine] = useState(DEFAULT_PINE_STRATEGY);
  const [codePython, setCodePython] = useState(DEFAULT_PYTHON_STRATEGY);
  const [result, setResult] = useState<BacktestResult | null>(null);
  const [running, setRunning] = useState(false);
  const [activeBotId, setActiveBotId] = useState<string | null>(null);

  const code = lang === "javascript" ? codeJs : lang === "pine" ? codePine : codePython;
  const setCode = (v: string) => {
    if (lang === "javascript") setCodeJs(v);
    else if (lang === "pine") setCodePine(v);
    else setCodePython(v);
  };

  const runBt = async () => {
    setRunning(true);
    setResult(null);
    try {
      const candles = await fetchKlines(symbol, tf, limit);
      if (candles.length === 0) {
        toast.error("No candle data");
        return;
      }
      let jsCode = codeJs;
      if (lang === "pine") {
        try { jsCode = transpilePineToJs(codePine); }
        catch (e) { toast.error("Pine parse error: " + (e as Error).message); return; }
      } else if (lang === "python") {
        toast.error("Python (Pyodide) runtime loads on first run — coming next release. Use the JS or Pine tab for now.");
        return;
      }
      const res = await runBacktest(jsCode, candles, { initialCash: cash, feeBps, slippageBps: slipBps });
      setResult(res);
      if (res.error) toast.error(res.error);
      else toast.success(`Backtest done · ${res.trades_count} trades · ${res.totalReturn.toFixed(2)}%`);
    } finally {
      setRunning(false);
    }
  };

  const saveCurrent = () => {
    const bot = saveBot({
      id: activeBotId ?? undefined,
      name,
      language: lang,
      code,
      enabled: false,
      stats: result ? {
        runs: 1, signals: result.trades_count, pnl: result.finalEquity - cash,
        winRate: result.winRate, sharpe: result.sharpe, maxDrawdown: result.maxDDPct, trades: result.trades_count,
      } : undefined,
    });
    setActiveBotId(bot.id);
    toast.success("Strategy saved");
  };

  const loadBot = (id: string) => {
    const b = state.bots.find((x) => x.id === id);
    if (!b) return;
    setActiveBotId(b.id);
    setName(b.name);
    setLang(b.language);
    if (b.language === "javascript") setCodeJs(b.code);
    else if (b.language === "pine") setCodePine(b.code);
    else setCodePython(b.code);
    toast.success(`Loaded ${b.name}`);
  };

  return (
    <main className="mx-auto max-w-[1700px] px-4 py-4">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Algo Lab</h1>
          <p className="text-xs text-muted-foreground">
            Write a strategy, backtest on historical candles, save it to your leaderboard.
          </p>
        </div>
        <div className="flex gap-2">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="rounded border border-border bg-card px-3 py-1.5 text-sm"
            placeholder="Strategy name"
          />
          <button type="button" onClick={saveCurrent} className="inline-flex items-center gap-1 rounded bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground">
            <Save className="h-3.5 w-3.5" /> Save
          </button>
        </div>
      </div>

      <div className="grid grid-cols-12 gap-4">
        <section className="col-span-12 lg:col-span-8">
          <div className="rounded border border-border bg-card">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2">
              <div className="flex gap-1">
                {(["javascript", "pine", "python"] as Language[]).map((l) => (
                  <button key={l} type="button" onClick={() => setLang(l)} className={`rounded px-2 py-0.5 text-[11px] font-medium ${lang === l ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}>{l}</button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                <select value={symbol} onChange={(e) => setSymbol(e.target.value)} className="rounded border border-border bg-background px-2 py-1">
                  {SYMBOLS.map((s) => <option key={s}>{s}</option>)}
                </select>
                <select value={tf} onChange={(e) => setTf(e.target.value as Interval)} className="rounded border border-border bg-background px-2 py-1">
                  {TFS.map((t) => <option key={t}>{t}</option>)}
                </select>
                <label className="flex items-center gap-1">Bars <input type="number" value={limit} onChange={(e) => setLimit(parseInt(e.target.value) || 500)} className="num w-16 rounded border border-border bg-background px-2 py-1" /></label>
                <label className="flex items-center gap-1">Cash $ <input type="number" value={cash} onChange={(e) => setCash(parseFloat(e.target.value) || 0)} className="num w-20 rounded border border-border bg-background px-2 py-1" /></label>
                <label className="flex items-center gap-1">Fee bps <input type="number" value={feeBps} onChange={(e) => setFeeBps(parseFloat(e.target.value) || 0)} className="num w-14 rounded border border-border bg-background px-2 py-1" /></label>
                <label className="flex items-center gap-1">Slip bps <input type="number" value={slipBps} onChange={(e) => setSlipBps(parseFloat(e.target.value) || 0)} className="num w-14 rounded border border-border bg-background px-2 py-1" /></label>
                <button type="button" onClick={runBt} disabled={running} className="inline-flex items-center gap-1 rounded bg-emerald-500 px-3 py-1 font-semibold text-emerald-950 disabled:opacity-50">
                  <Play className="h-3 w-3" /> {running ? "Running…" : "Run"}
                </button>
              </div>
            </div>
            <Editor
              height="58vh"
              theme="vs-dark"
              language={lang === "javascript" ? "javascript" : lang === "python" ? "python" : "plaintext"}
              value={code}
              onChange={(v) => setCode(v ?? "")}
              options={{
                minimap: { enabled: false },
                fontSize: 13,
                fontFamily: "JetBrains Mono, ui-monospace, monospace",
                tabSize: 2,
                scrollBeyondLastLine: false,
                automaticLayout: true,
              }}
            />
          </div>

          {result && <BacktestPanel r={result} initialCash={cash} />}
        </section>

        <aside className="col-span-12 lg:col-span-4">
          <div className="rounded border border-border bg-card">
            <div className="flex items-center justify-between border-b border-border px-3 py-2">
              <div className="flex items-center gap-1 text-sm font-semibold"><Trophy className="h-4 w-4 text-primary" /> Leaderboard</div>
              <span className="text-[10px] text-muted-foreground">{state.bots.length} bots</span>
            </div>
            <div className="max-h-[80vh] overflow-auto">
              {state.bots.length === 0 ? (
                <div className="p-4 text-center text-xs text-muted-foreground">No saved strategies yet.</div>
              ) : (
                [...state.bots].sort((a, b) => b.stats.sharpe - a.stats.sharpe).map((b, idx) => (
                  <div key={b.id} className={`flex items-center justify-between border-b border-border/50 p-2 text-xs hover:bg-accent/40 ${activeBotId === b.id ? "bg-accent/60" : ""}`}>
                    <button type="button" onClick={() => loadBot(b.id)} className="min-w-0 flex-1 text-left">
                      <div className="flex items-center gap-1">
                        <span className="num text-[10px] text-muted-foreground">#{idx + 1}</span>
                        <span className="truncate font-medium">{b.name}</span>
                      </div>
                      <div className="text-[10px] text-muted-foreground">
                        <span className="uppercase">{b.language}</span> · {b.stats.trades} trades · Sharpe <span className="num text-foreground">{b.stats.sharpe.toFixed(2)}</span> · PnL <span className={`num ${b.stats.pnl >= 0 ? "text-emerald-400" : "text-rose-400"}`}>{formatUsdc(b.stats.pnl)}</span>
                      </div>
                    </button>
                    <button type="button" onClick={() => { deleteBot(b.id); if (activeBotId === b.id) setActiveBotId(null); }} className="text-muted-foreground hover:text-rose-400">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="mt-3 rounded border border-border bg-card p-3 text-[11px] text-muted-foreground">
            <p className="mb-1 font-semibold text-foreground">Strategy API</p>
            <pre className="overflow-auto whitespace-pre-wrap font-mono text-[10px]">{`exports.onBar = (ctx) => {
  ctx.bar.close      // current close
  ctx.ema(20)        // indicators
  ctx.sma(50)
  ctx.rsi(14)
  ctx.atr(14)
  ctx.crossover(a,b)
  ctx.position.qty   // shares held
  ctx.cash           // USDC cash
  ctx.equity         // mark-to-market
  ctx.buy(qty)       // buy 'qty' shares
  ctx.sell(qty)
  ctx.closePosition()
  ctx.log("hello")
};`}</pre>
          </div>
        </aside>
      </div>
    </main>
  );
}

function BacktestPanel({ r, initialCash }: { r: BacktestResult; initialCash: number }) {
  const min = r.equity.length ? Math.min(...r.equity.map((p) => p.v)) : initialCash;
  const max = r.equity.length ? Math.max(...r.equity.map((p) => p.v)) : initialCash;
  const range = max - min || 1;
  const W = 1000, H = 200;
  const xs = r.equity.length - 1 || 1;
  const path = r.equity.map((p, i) => `${i === 0 ? "M" : "L"}${(i / xs) * W},${H - ((p.v - min) / range) * H}`).join(" ");
  return (
    <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
      <div className="md:col-span-2 rounded border border-border bg-card p-3">
        <div className="mb-2 text-xs font-semibold text-muted-foreground">Equity Curve · {r.equity.length} bars</div>
        {r.equity.length > 1 ? (
          <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-48 w-full">
            <path d={`${path} L${W},${H} L0,${H} Z`} fill={r.totalReturn >= 0 ? "rgba(0,200,150,0.15)" : "rgba(255,77,109,0.15)"} />
            <path d={path} fill="none" stroke={r.totalReturn >= 0 ? "#00C896" : "#FF4D6D"} strokeWidth="1.5" />
            <line x1="0" x2={W} y1={H - ((initialCash - min) / range) * H} y2={H - ((initialCash - min) / range) * H} stroke="rgba(255,255,255,0.2)" strokeDasharray="4" />
          </svg>
        ) : (
          <div className="text-xs text-muted-foreground">No equity data.</div>
        )}
        <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-6 text-xs">
          <Mini label="Return" value={`${r.totalReturn.toFixed(2)}%`} tone={r.totalReturn >= 0 ? "up" : "down"} />
          <Mini label="Sharpe" value={r.sharpe.toFixed(2)} />
          <Mini label="Sortino" value={r.sortino.toFixed(2)} />
          <Mini label="Max DD" value={`${r.maxDDPct.toFixed(2)}%`} tone="down" />
          <Mini label="Win %" value={`${(r.winRate * 100).toFixed(1)}%`} />
          <Mini label="PF" value={Number.isFinite(r.profitFactor) ? r.profitFactor.toFixed(2) : "∞"} />
          <Mini label="Trades" value={String(r.trades_count)} />
          <Mini label="Exposure" value={`${(r.exposure * 100).toFixed(0)}%`} />
          <Mini label="Final" value={formatUsdc(r.finalEquity)} />
        </div>
      </div>
      <div className="rounded border border-border bg-card">
        <div className="border-b border-border px-3 py-2 text-xs font-semibold text-muted-foreground">Logs</div>
        <pre className="max-h-64 overflow-auto whitespace-pre-wrap p-2 font-mono text-[10px] text-muted-foreground">{r.logs.join("\n") || "—"}</pre>
      </div>
      <div className="md:col-span-3 rounded border border-border bg-card">
        <div className="border-b border-border px-3 py-2 text-xs font-semibold text-muted-foreground">Trades ({r.trades.length})</div>
        <div className="max-h-64 overflow-auto">
          <table className="w-full text-xs">
            <thead className="text-[10px] uppercase tracking-wider text-muted-foreground">
              <tr className="border-b border-border">
                <th className="px-2 py-1 text-left">Time</th>
                <th className="px-2 py-1 text-left">Side</th>
                <th className="px-2 py-1 text-right">Price</th>
                <th className="px-2 py-1 text-right">Qty</th>
                <th className="px-2 py-1 text-right">Cash</th>
                <th className="px-2 py-1 text-right">Position</th>
              </tr>
            </thead>
            <tbody>
              {r.trades.slice(0, 200).map((t, i) => (
                <tr key={i} className="border-b border-border/40">
                  <td className="px-2 py-0.5">{new Date(t.ts).toLocaleString()}</td>
                  <td className={`px-2 py-0.5 font-medium ${t.side === "buy" ? "text-emerald-400" : "text-rose-400"}`}>{t.side.toUpperCase()}</td>
                  <td className="num px-2 py-0.5 text-right">{t.price.toFixed(2)}</td>
                  <td className="num px-2 py-0.5 text-right">{t.qty.toFixed(4)}</td>
                  <td className="num px-2 py-0.5 text-right">{t.cashAfter.toFixed(2)}</td>
                  <td className="num px-2 py-0.5 text-right">{t.posAfter.toFixed(4)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function Mini({ label, value, tone }: { label: string; value: string; tone?: "up" | "down" }) {
  return (
    <div className="rounded bg-muted/40 p-2">
      <div className="text-[9px] uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className={`num text-sm font-bold ${tone === "up" ? "text-emerald-400" : tone === "down" ? "text-rose-400" : ""}`}>{value}</div>
    </div>
  );
}
