import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { ASSETS, DURATIONS, generateActiveMarkets, type Asset, type DurationKey } from "@/lib/markets";
import { MarketCard } from "@/components/MarketCard";
import { usePrices } from "@/lib/price-feed";
import { formatPrice } from "@/lib/markets";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Markets — PolyPaper" },
      { name: "description", content: "Live UP/DOWN crypto markets for BTC, ETH, SOL and XRP — paper trade with real prices." },
    ],
  }),
  component: Markets,
});

const DURATION_TABS: DurationKey[] = ["5m", "1h", "1d"];

function Markets() {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const [duration, setDuration] = useState<DurationKey>("5m");
  const [asset, setAsset] = useState<Asset | "ALL">("ALL");

  const markets = useMemo(() => generateActiveMarkets(now), [Math.floor(now / 5000)]);
  const filtered = markets.filter((m) => m.duration === duration && (asset === "ALL" || m.asset === asset));
  // Sort: active first, then upcoming
  filtered.sort((a, b) => a.startMs - b.startMs);
  const prices = usePrices();

  return (
    <main className="mx-auto max-w-7xl px-4 py-6">
      <div className="mb-6">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">UP / DOWN Crypto Markets</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Will the price be higher or lower at the end of the window? Live prices from Binance.
        </p>
      </div>

      {/* Live prices ribbon */}
      <div className="mb-6 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {(Object.keys(ASSETS) as Asset[]).map((a) => {
          const tick = prices[a];
          const meta = ASSETS[a];
          return (
            <button
              key={a}
              onClick={() => setAsset(asset === a ? "ALL" : a)}
              className={`flex items-center justify-between rounded-lg border border-border bg-card px-3 py-2 text-left transition-colors ${
                asset === a ? "ring-1 ring-primary" : "hover:bg-card/80"
              }`}
            >
              <div className="flex items-center gap-2">
                <div className="h-7 w-7 rounded-md text-center text-xs font-bold leading-7 text-white" style={{ background: meta.color }}>
                  {a[0]}
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">{meta.name}</div>
                  <div className="num text-sm font-bold">{tick ? `$${formatPrice(tick.price)}` : "…"}</div>
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Duration tabs */}
      <div className="mb-4 inline-flex rounded-lg bg-secondary p-1">
        {DURATION_TABS.map((d) => (
          <button
            key={d}
            onClick={() => setDuration(d)}
            className={`rounded-md px-4 py-1.5 text-sm font-medium transition-colors ${
              duration === d ? "bg-card text-foreground shadow" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {DURATIONS[d].label}
          </button>
        ))}
        {asset !== "ALL" && (
          <button onClick={() => setAsset("ALL")} className="ml-2 rounded-md px-3 py-1.5 text-xs text-muted-foreground hover:text-foreground">
            Clear {asset} filter ✕
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {filtered.map((m) => (
          <MarketCard key={m.id} asset={m.asset} duration={m.duration} startMs={m.startMs} />
        ))}
      </div>
    </main>
  );
}
