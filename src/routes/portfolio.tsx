import { createFileRoute } from "@tanstack/react-router";
import { useMemo } from "react";
import { useTrading, computeEquity, unrealizedPnl, formatUsdc, formatCents } from "@/lib/trading-store";
import { Link } from "@tanstack/react-router";

export const Route = createFileRoute("/portfolio")({
  component: PortfolioPage,
  head: () => ({ meta: [
    { title: "Portfolio — PolyPaper" },
    { name: "description", content: "Live equity curve, positions, realized & unrealized PnL, Sharpe ratio." },
  ]}),
});

function PortfolioPage() {
  const { state, resetAccount, cancelOrder } = useTrading();
  const equity = computeEquity(state);
  const realized = state.fills.length === 0 ? 0 : state.positions.reduce((s, p) => s + p.realizedPnl, 0);
  const unreal = state.positions.reduce((s, p) => s + unrealizedPnl(p), 0);
  const allTimePnL = equity - 10_000;
  const allTimePct = (allTimePnL / 10_000) * 100;

  const stats = useMemo(() => computeStats(state.equityCurve), [state.equityCurve]);

  const exportCsv = () => {
    const rows = ["id,ts,market,outcome,side,price,shares,usdc,slippage_bps"];
    for (const f of state.fills) {
      rows.push([f.id, new Date(f.ts).toISOString(), JSON.stringify(f.marketQuestion), f.outcome, f.side, f.price, f.shares, f.usdc, f.slippageBps].join(","));
    }
    const blob = new Blob([rows.join("\n")], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `polypaper-fills-${Date.now()}.csv`; a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <main className="mx-auto max-w-7xl px-4 py-6">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h1 className="text-2xl font-bold tracking-tight">Portfolio</h1>
        <div className="flex gap-2">
          <button onClick={exportCsv} type="button" className="rounded border border-border bg-card px-3 py-1.5 text-xs hover:bg-accent">Export CSV</button>
          <button
            type="button"
            onClick={() => { if (confirm("Reset account to $10,000 and clear all data?")) resetAccount(); }}
            className="rounded border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs text-rose-300 hover:bg-rose-500/20"
          >
            Reset
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Equity" value={formatUsdc(equity)} />
        <Stat label="Cash" value={formatUsdc(state.balanceUsdc)} />
        <Stat label="Unrealized" value={formatUsdc(unreal)} tone={unreal >= 0 ? "up" : "down"} />
        <Stat label="All-time PnL" value={`${formatUsdc(allTimePnL)} (${allTimePct.toFixed(2)}%)`} tone={allTimePnL >= 0 ? "up" : "down"} />
        <Stat label="Sharpe" value={stats.sharpe.toFixed(2)} />
        <Stat label="Max DD" value={`${stats.maxDDPct.toFixed(2)}%`} tone="down" />
        <Stat label="Trades" value={String(state.fills.length)} />
        <Stat label="Win rate" value={`${stats.winRatePct.toFixed(1)}%`} />
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2 rounded border border-border bg-card p-3">
          <div className="mb-2 text-xs font-semibold text-muted-foreground">Equity Curve</div>
          <EquitySpark points={state.equityCurve} />
        </div>
        <div className="rounded border border-border bg-card p-3">
          <div className="mb-2 text-xs font-semibold text-muted-foreground">Open Orders ({state.orders.filter(o => o.status === "open" || o.status === "partial").length})</div>
          <div className="max-h-64 overflow-auto text-xs">
            {state.orders.filter(o => o.status === "open" || o.status === "partial").length === 0 ? (
              <div className="text-muted-foreground">None.</div>
            ) : state.orders.filter(o => o.status === "open" || o.status === "partial").map(o => (
              <div key={o.id} className="flex items-center justify-between border-b border-border/40 py-1">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[11px]">{o.marketQuestion}</div>
                  <div className="text-[10px] text-muted-foreground">{o.type} · {o.side} {o.outcome} · {formatCents(o.limitPrice ?? o.stopPrice ?? 0)} · {o.filledShares.toFixed(1)}/{o.sizeShares.toFixed(1)}</div>
                </div>
                <button type="button" onClick={() => cancelOrder(o.id)} className="ml-2 text-[10px] text-muted-foreground hover:text-rose-400">cancel</button>
              </div>
            ))}
          </div>
        </div>
      </div>

      <h2 className="mt-6 mb-2 text-sm font-bold uppercase tracking-wider text-muted-foreground">Positions ({state.positions.length})</h2>
      <div className="overflow-auto rounded border border-border bg-card">
        <table className="w-full text-xs">
          <thead className="text-[10px] uppercase tracking-wider text-muted-foreground">
            <tr className="border-b border-border">
              <th className="px-3 py-2 text-left">Market</th>
              <th className="px-3 py-2 text-left">Outcome</th>
              <th className="px-3 py-2 text-right">Shares</th>
              <th className="px-3 py-2 text-right">Avg</th>
              <th className="px-3 py-2 text-right">Mark</th>
              <th className="px-3 py-2 text-right">Cost</th>
              <th className="px-3 py-2 text-right">Value</th>
              <th className="px-3 py-2 text-right">uPnL</th>
              <th className="px-3 py-2 text-right">rPnL</th>
            </tr>
          </thead>
          <tbody>
            {state.positions.length === 0 && (
              <tr><td colSpan={9} className="px-3 py-6 text-center text-muted-foreground">No positions.</td></tr>
            )}
            {state.positions.map((p) => {
              const mark = p.markPrice ?? p.avgPrice;
              const u = unrealizedPnl(p);
              return (
                <tr key={p.tokenId} className="border-b border-border/40">
                  <td className="px-3 py-2"><Link to="/m/$slug" params={{ slug: p.marketSlug }} className="hover:text-primary">{p.marketQuestion.slice(0, 60)}</Link></td>
                  <td className={`px-3 py-2 font-medium ${p.outcome === "YES" ? "text-emerald-400" : "text-rose-400"}`}>{p.outcome}{p.resolved ? ` · ${p.resolved.outcome}` : ""}</td>
                  <td className="num px-3 py-2 text-right">{p.shares.toFixed(2)}</td>
                  <td className="num px-3 py-2 text-right">{formatCents(p.avgPrice)}</td>
                  <td className="num px-3 py-2 text-right">{formatCents(mark)}</td>
                  <td className="num px-3 py-2 text-right">{formatUsdc(p.avgPrice * p.shares)}</td>
                  <td className="num px-3 py-2 text-right">{formatUsdc(mark * p.shares)}</td>
                  <td className={`num px-3 py-2 text-right ${u >= 0 ? "text-emerald-400" : "text-rose-400"}`}>{formatUsdc(u)}</td>
                  <td className={`num px-3 py-2 text-right ${p.realizedPnl >= 0 ? "text-emerald-400" : "text-rose-400"}`}>{formatUsdc(p.realizedPnl)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </main>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "up" | "down" }) {
  return (
    <div className="rounded border border-border bg-card p-3">
      <div className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className={`num mt-0.5 text-lg font-bold ${tone === "up" ? "text-emerald-400" : tone === "down" ? "text-rose-400" : ""}`}>{value}</div>
    </div>
  );
}

function EquitySpark({ points }: { points: Array<{ t: number; v: number }> }) {
  if (points.length < 2) return <div className="text-xs text-muted-foreground">Not enough data yet.</div>;
  const min = Math.min(...points.map((p) => p.v));
  const max = Math.max(...points.map((p) => p.v));
  const range = max - min || 1;
  const W = 800, H = 160;
  const xs = points.length - 1;
  const pathD = points.map((p, i) => `${i === 0 ? "M" : "L"}${(i / xs) * W},${H - ((p.v - min) / range) * H}`).join(" ");
  const last = points[points.length - 1].v;
  const first = points[0].v;
  const up = last >= first;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-40 w-full">
      <path d={`${pathD} L${W},${H} L0,${H} Z`} fill={up ? "rgba(0,200,150,0.15)" : "rgba(255,77,109,0.15)"} />
      <path d={pathD} fill="none" stroke={up ? "#00C896" : "#FF4D6D"} strokeWidth="1.5" />
    </svg>
  );
}

function computeStats(eq: Array<{ t: number; v: number }>): { sharpe: number; maxDDPct: number; winRatePct: number } {
  if (eq.length < 2) return { sharpe: 0, maxDDPct: 0, winRatePct: 0 };
  const rets: number[] = [];
  let peak = eq[0].v, maxDD = 0;
  let wins = 0;
  for (let i = 1; i < eq.length; i++) {
    const r = (eq[i].v - eq[i - 1].v) / Math.max(eq[i - 1].v, 1);
    rets.push(r);
    if (r > 0) wins++;
    peak = Math.max(peak, eq[i].v);
    const dd = (eq[i].v - peak) / peak;
    if (dd < maxDD) maxDD = dd;
  }
  const mean = rets.reduce((s, x) => s + x, 0) / rets.length;
  const sd = Math.sqrt(rets.reduce((s, x) => s + (x - mean) ** 2, 0) / rets.length);
  const sharpe = sd === 0 ? 0 : (mean / sd) * Math.sqrt(365 * 24 * 60 / 0.5); // annualize from 30s samples (approx)
  return { sharpe, maxDDPct: Math.abs(maxDD * 100), winRatePct: (wins / rets.length) * 100 };
}
