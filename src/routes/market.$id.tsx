import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ArrowLeft, TrendingDown, TrendingUp } from "lucide-react";
import { ASSETS, DURATIONS, formatCountdown, formatPrice, parseMarketId } from "@/lib/markets";
import { liveUpCents, useStore, formatUsd } from "@/lib/store";
import { useHistory, usePrice } from "@/lib/price-feed";
import { PriceChart } from "@/components/PriceChart";
import { TradePanel } from "@/components/TradePanel";

export const Route = createFileRoute("/market/$id")({
  head: ({ params }) => ({
    meta: [{ title: `${params.id} — PolyPaper` }],
  }),
  component: MarketPage,
  notFoundComponent: () => (
    <div className="p-10 text-center text-muted-foreground">Market not found. <Link to="/" className="text-primary underline">Back</Link></div>
  ),
  errorComponent: ({ error }) => <div className="p-10 text-center text-destructive">{error.message}</div>,
  loader: ({ params }) => {
    const parsed = parseMarketId(params.id);
    if (!parsed) throw notFound();
    return parsed;
  },
});

function MarketPage() {
  const { id } = Route.useParams();
  const parsed = parseMarketId(id)!;
  const { asset, duration, startMs } = parsed;
  const endMs = startMs + DURATIONS[duration].ms;
  const meta = ASSETS[asset];
  const tick = usePrice(asset);
  const history = useHistory(id, tick);
  const store = useStore();
  const [, force] = useState(0);

  useEffect(() => {
    const t = setInterval(() => force((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);

  // Capture priceToBeat when window is active.
  useEffect(() => {
    if (Date.now() >= startMs && tick) store.ensureSnapshot(id, tick.price);
  }, [id, startMs, tick, store]);

  const snap = store.getSnapshot(id);
  const now = Date.now();
  const open = now >= startMs && now < endMs;
  const upcoming = now < startMs;
  const ended = now >= endMs;
  const upCents = tick ? liveUpCents({ asset, currentPrice: tick.price, priceToBeat: snap?.priceToBeat ?? null, endMs }) : 50;

  const countdown = formatCountdown(open ? endMs - now : upcoming ? startMs - now : 0);
  const ptb = snap?.priceToBeat ?? null;
  const diff = tick && ptb ? tick.price - ptb : null;
  const diffPct = tick && ptb ? ((tick.price - ptb) / ptb) * 100 : null;

  const myPositions = store.state.positions.filter((p) => p.marketId === id);
  const myHistory = store.state.history.filter((p) => p.marketId === id);

  return (
    <main className="mx-auto max-w-7xl px-4 py-6">
      <Link to="/" className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> All markets
      </Link>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2 flex flex-col gap-4">
          <div className="rounded-xl border border-border bg-card p-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex items-center gap-4">
                <div className="flex h-14 w-14 items-center justify-center rounded-xl text-xl font-bold text-white" style={{ background: meta.color }}>
                  {asset[0]}
                </div>
                <div>
                  <h1 className="text-2xl font-bold leading-tight">{meta.name} Up or Down</h1>
                  <div className="text-sm text-muted-foreground">
                    {new Date(startMs).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                    {" – "}
                    {new Date(endMs).toLocaleString([], { hour: "2-digit", minute: "2-digit" })}
                  </div>
                </div>
              </div>
              <div className="text-right">
                <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
                  {upcoming ? "Starts in" : open ? "Ends in" : "Resolved"}
                </div>
                <div className="num text-3xl font-bold text-primary">{ended ? "—" : countdown.total}</div>
              </div>
            </div>

            <div className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-4">
              <Stat label="Price to beat" value={ptb ? `$${formatPrice(ptb)}` : upcoming ? "Pending" : "…"} />
              <Stat
                label="Current price"
                value={tick ? `$${formatPrice(tick.price)}` : "…"}
                accent={diff == null ? undefined : diff >= 0 ? "up" : "down"}
                sub={diffPct != null ? `${diffPct >= 0 ? "▲" : "▼"} ${Math.abs(diffPct).toFixed(3)}%` : undefined}
              />
              <Stat label="Up" value={`${upCents}¢`} accent="up" />
              <Stat label="Down" value={`${100 - upCents}¢`} accent="down" />
            </div>

            <div className="mt-5">
              <PriceChart data={history} priceToBeat={ptb} startMs={startMs} endMs={endMs} color={meta.color} />
            </div>

            {snap?.outcome && (
              <div className={`mt-4 flex items-center justify-between rounded-lg p-3 text-sm font-semibold ${
                snap.outcome === "UP"
                  ? "bg-[color-mix(in_oklab,var(--up),transparent_85%)] text-[color:var(--up)]"
                  : "bg-[color-mix(in_oklab,var(--down),transparent_85%)] text-[color:var(--down)]"
              }`}>
                <span className="flex items-center gap-2">
                  {snap.outcome === "UP" ? <TrendingUp className="h-4 w-4" /> : <TrendingDown className="h-4 w-4" />}
                  Resolved {snap.outcome}
                </span>
                <span className="num">
                  Final ${formatPrice(snap.finalPrice!)} vs target ${formatPrice(snap.priceToBeat!)}
                </span>
              </div>
            )}
          </div>

          {(myPositions.length > 0 || myHistory.length > 0) && (
            <div className="rounded-xl border border-border bg-card p-5">
              <h2 className="mb-3 text-sm font-semibold">Your activity on this market</h2>
              <div className="space-y-2 text-sm">
                {myPositions.map((p) => (
                  <PositionRow key={p.id} side={p.side} shares={p.shares} cost={p.costCents} price={p.avgPriceCents}
                    currentUpCents={upCents} status="open" />
                ))}
                {myHistory.map((p) => (
                  <PositionRow key={p.id} side={p.side} shares={p.shares} cost={p.costCents} price={p.avgPriceCents}
                    currentUpCents={upCents} status={p.outcome === p.side ? "won" : "lost"} pnl={p.pnlCents} />
                ))}
              </div>
            </div>
          )}
        </div>

        <aside className="lg:sticky lg:top-20 lg:h-fit">
          <TradePanel marketId={id} upCents={upCents} marketOpen={open && tick != null && ptb != null} balanceCents={store.state.balanceCents} />
        </aside>
      </div>
    </main>
  );
}

function Stat({ label, value, sub, accent }: { label: string; value: string; sub?: string; accent?: "up" | "down" }) {
  return (
    <div>
      <div className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className={`num text-lg font-bold ${accent === "up" ? "text-[color:var(--up)]" : accent === "down" ? "text-[color:var(--down)]" : ""}`}>
        {value}
      </div>
      {sub && <div className={`num text-xs ${accent === "up" ? "text-[color:var(--up)]" : accent === "down" ? "text-[color:var(--down)]" : "text-muted-foreground"}`}>{sub}</div>}
    </div>
  );
}

function PositionRow({ side, shares, cost, price, currentUpCents, status, pnl }: {
  side: "UP" | "DOWN"; shares: number; cost: number; price: number;
  currentUpCents: number; status: "open" | "won" | "lost"; pnl?: number;
}) {
  const liveCents = side === "UP" ? currentUpCents : 100 - currentUpCents;
  const liveValue = shares * liveCents;
  const livePnl = status === "open" ? liveValue - cost : (pnl ?? 0);
  const positive = livePnl >= 0;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-secondary/50 px-3 py-2">
      <div className="flex items-center gap-2">
        <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${side === "UP" ? "bg-[color:var(--up)] text-[color:var(--up-foreground)]" : "bg-[color:var(--down)] text-[color:var(--down-foreground)]"}`}>
          {side}
        </span>
        <span className="num text-xs text-muted-foreground">{shares.toFixed(2)} × {price}¢ → {formatUsd(cost)}</span>
      </div>
      <div className="flex items-center gap-3 text-xs">
        <span className="text-muted-foreground">
          {status === "open" ? "Mark" : status === "won" ? "WON" : "LOST"}
        </span>
        <span className={`num font-semibold ${positive ? "text-[color:var(--up)]" : "text-[color:var(--down)]"}`}>
          {positive ? "+" : ""}{formatUsd(livePnl)}
        </span>
      </div>
    </div>
  );
}
