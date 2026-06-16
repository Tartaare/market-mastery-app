import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { formatUsd, liveUpCents, useStore } from "@/lib/store";
import { usePrices } from "@/lib/price-feed";
import { ASSETS, DURATIONS, formatCountdown, formatPrice } from "@/lib/markets";

export const Route = createFileRoute("/portfolio")({
  head: () => ({ meta: [{ title: "Portfolio — PolyPaper" }] }),
  component: PortfolioPage,
});

function PortfolioPage() {
  const { state, resetAccount } = useStore();
  const prices = usePrices();
  const [, force] = useState(0);
  useEffect(() => { const t = setInterval(() => force((n) => n + 1), 1000); return () => clearInterval(t); }, []);

  const openValue = state.positions.reduce((sum, p) => {
    const tick = prices[p.asset];
    if (!tick) return sum + p.costCents;
    const snap = state.snapshots[p.marketId];
    const up = liveUpCents({ asset: p.asset, currentPrice: tick.price, priceToBeat: snap?.priceToBeat ?? null, endMs: p.endMs });
    const cents = p.side === "UP" ? up : 100 - up;
    return sum + p.shares * cents;
  }, 0);
  const openCost = state.positions.reduce((s, p) => s + p.costCents, 0);
  const unrealized = openValue - openCost;
  const realized = state.history.reduce((s, t) => s + t.pnlCents, 0);
  const totalEquity = state.balanceCents + openValue;
  const wins = state.history.filter((t) => t.pnlCents > 0).length;
  const losses = state.history.filter((t) => t.pnlCents <= 0).length;
  const winRate = wins + losses > 0 ? (wins / (wins + losses)) * 100 : 0;

  return (
    <main className="mx-auto max-w-7xl px-4 py-6">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold sm:text-3xl">Portfolio</h1>
          <p className="text-sm text-muted-foreground">Paper trading account · Reset anytime.</p>
        </div>
        <button
          onClick={() => { if (confirm("Reset balance to $1000 and clear all positions/history?")) resetAccount(); }}
          className="rounded-md border border-border bg-card px-3 py-1.5 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          Reset account
        </button>
      </div>

      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Card label="Total equity" value={formatUsd(totalEquity)} accent="brand" />
        <Card label="Cash" value={formatUsd(state.balanceCents)} />
        <Card label="Open P&L" value={(unrealized >= 0 ? "+" : "") + formatUsd(unrealized)} accent={unrealized >= 0 ? "up" : "down"} />
        <Card label="Realized P&L" value={(realized >= 0 ? "+" : "") + formatUsd(realized)} accent={realized >= 0 ? "up" : "down"} sub={`${wins}W · ${losses}L · ${winRate.toFixed(0)}%`} />
      </div>

      <section className="mb-8">
        <h2 className="mb-3 text-lg font-semibold">Open positions ({state.positions.length})</h2>
        {state.positions.length === 0 ? (
          <EmptyState text="No open positions." cta />
        ) : (
          <div className="overflow-hidden rounded-xl border border-border">
            <table className="w-full text-sm">
              <thead className="bg-secondary text-xs uppercase tracking-wider text-muted-foreground">
                <tr>
                  <Th>Market</Th><Th>Side</Th><Th>Shares</Th><Th>Avg</Th><Th>Cost</Th><Th>Mark</Th><Th>P&L</Th><Th>Ends</Th>
                </tr>
              </thead>
              <tbody>
                {state.positions.map((p) => {
                  const tick = prices[p.asset];
                  const snap = state.snapshots[p.marketId];
                  const up = tick ? liveUpCents({ asset: p.asset, currentPrice: tick.price, priceToBeat: snap?.priceToBeat ?? null, endMs: p.endMs }) : 50;
                  const mark = p.side === "UP" ? up : 100 - up;
                  const value = p.shares * mark;
                  const pnl = value - p.costCents;
                  const left = formatCountdown(Math.max(0, p.endMs - Date.now()));
                  const meta = ASSETS[p.asset];
                  return (
                    <tr key={p.id} className="border-t border-border hover:bg-card/50">
                      <Td>
                        <Link to="/market/$id" params={{ id: p.marketId }} className="flex items-center gap-2 hover:underline">
                          <span className="h-6 w-6 rounded text-center text-[10px] font-bold leading-6 text-white" style={{ background: meta.color }}>{p.asset[0]}</span>
                          {p.asset} {DURATIONS[p.duration].label}
                        </Link>
                      </Td>
                      <Td><SideBadge side={p.side} /></Td>
                      <Td className="num">{p.shares.toFixed(2)}</Td>
                      <Td className="num">{p.avgPriceCents}¢</Td>
                      <Td className="num">{formatUsd(p.costCents)}</Td>
                      <Td className="num">{mark}¢ <span className="text-muted-foreground">({formatUsd(value)})</span></Td>
                      <Td className={`num font-semibold ${pnl >= 0 ? "text-[color:var(--up)]" : "text-[color:var(--down)]"}`}>
                        {pnl >= 0 ? "+" : ""}{formatUsd(pnl)}
                      </Td>
                      <Td className="num text-muted-foreground">{left.total}</Td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section>
        <h2 className="mb-3 text-lg font-semibold">Recent settlements</h2>
        {state.history.length === 0 ? (
          <EmptyState text="No resolved trades yet." />
        ) : (
          <div className="overflow-hidden rounded-xl border border-border">
            <table className="w-full text-sm">
              <thead className="bg-secondary text-xs uppercase tracking-wider text-muted-foreground">
                <tr><Th>Market</Th><Th>Side</Th><Th>Outcome</Th><Th>Final</Th><Th>Cost</Th><Th>Payout</Th><Th>P&L</Th><Th>Settled</Th></tr>
              </thead>
              <tbody>
                {state.history.slice(0, 50).map((t) => {
                  const meta = ASSETS[t.asset];
                  return (
                    <tr key={t.id} className="border-t border-border">
                      <Td>
                        <span className="flex items-center gap-2">
                          <span className="h-6 w-6 rounded text-center text-[10px] font-bold leading-6 text-white" style={{ background: meta.color }}>{t.asset[0]}</span>
                          {t.asset} {DURATIONS[t.duration].label}
                        </span>
                      </Td>
                      <Td><SideBadge side={t.side} /></Td>
                      <Td><SideBadge side={t.outcome} /></Td>
                      <Td className="num">${formatPrice(t.finalPrice)} <span className="text-muted-foreground">vs ${formatPrice(t.priceToBeat)}</span></Td>
                      <Td className="num">{formatUsd(t.costCents)}</Td>
                      <Td className="num">{formatUsd(t.payoutCents)}</Td>
                      <Td className={`num font-semibold ${t.pnlCents >= 0 ? "text-[color:var(--up)]" : "text-[color:var(--down)]"}`}>
                        {t.pnlCents >= 0 ? "+" : ""}{formatUsd(t.pnlCents)}
                      </Td>
                      <Td className="num text-xs text-muted-foreground">{new Date(t.resolvedAt).toLocaleTimeString()}</Td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}

function Card({ label, value, sub, accent }: { label: string; value: string; sub?: string; accent?: "up" | "down" | "brand" }) {
  const color = accent === "up" ? "text-[color:var(--up)]" : accent === "down" ? "text-[color:var(--down)]" : accent === "brand" ? "text-primary" : "";
  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <div className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className={`num mt-1 text-2xl font-bold ${color}`}>{value}</div>
      {sub && <div className="num mt-0.5 text-xs text-muted-foreground">{sub}</div>}
    </div>
  );
}
function Th({ children }: { children: React.ReactNode }) { return <th className="px-3 py-2 text-left font-medium">{children}</th>; }
function Td({ children, className }: { children: React.ReactNode; className?: string }) { return <td className={`px-3 py-2 ${className ?? ""}`}>{children}</td>; }
function SideBadge({ side }: { side: "UP" | "DOWN" }) {
  return (
    <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
      side === "UP" ? "bg-[color:var(--up)] text-[color:var(--up-foreground)]" : "bg-[color:var(--down)] text-[color:var(--down-foreground)]"
    }`}>{side}</span>
  );
}
function EmptyState({ text, cta }: { text: string; cta?: boolean }) {
  return (
    <div className="rounded-xl border border-dashed border-border bg-card/50 p-10 text-center text-sm text-muted-foreground">
      {text}
      {cta && <div className="mt-3"><Link to="/" className="text-primary hover:underline">Browse markets →</Link></div>}
    </div>
  );
}
