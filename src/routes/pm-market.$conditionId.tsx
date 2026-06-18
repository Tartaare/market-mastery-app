import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { useState, useEffect } from "react";
import { ArrowLeft, RefreshCw, ExternalLink, Droplets, BarChart2, Clock } from "lucide-react";
import { usePolymarketBook } from "@/hooks/usePolymarketBook";
import { usePolymarketHistory } from "@/hooks/usePolymarketHistory";
import { PolymarketOrderBook } from "@/components/PolymarketOrderBook";
import { PolymarketPriceChart } from "@/components/PolymarketPriceChart";
import { PolymarketTradePanel } from "@/components/PolymarketTradePanel";
import { fetchPolymarketMarkets, type PolymarketMarket, type PriceHistoryInterval } from "@/lib/polymarket-api";
import { useStore, formatUsd } from "@/lib/store";

export const Route = createFileRoute("/pm-market/$conditionId")({
  head: ({ params }) => ({
    meta: [{ title: `Market ${params.conditionId.slice(0, 8)}… — PolyPaper` }],
  }),
  component: PolymarketMarketPage,
  loader: async ({ params }) => {
    const markets = await fetchPolymarketMarkets({ limit: 100 });
    const market = markets.find((m) => m.conditionId === params.conditionId);
    if (!market) throw notFound();
    return market;
  },
});

const HISTORY_TABS: { key: PriceHistoryInterval; label: string }[] = [
  { key: "1d", label: "24h" },
  { key: "1w", label: "7j" },
  { key: "1m", label: "1M" },
  { key: "all", label: "Tout" },
];

function formatDate(iso: string): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatVolume(n: number): string {
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `$${(n / 1_000).toFixed(1)}k`;
  return `$${n.toFixed(0)}`;
}

function StatCard({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="flex flex-col gap-0.5 rounded-lg border border-border/40 bg-secondary/20 px-3 py-2">
      <div className="text-[9px] uppercase font-bold tracking-wider text-muted-foreground">{label}</div>
      <div className="num text-sm font-extrabold text-foreground">{value}</div>
      {sub && <div className="text-[10px] text-muted-foreground">{sub}</div>}
    </div>
  );
}

function PolymarketMarketPage() {
  const market: PolymarketMarket = Route.useLoaderData();
  const { conditionId } = Route.useParams();

  const [activeOutcome, setActiveOutcome] = useState<0 | 1>(0);
  const [histInterval, setHistInterval] = useState<PriceHistoryInterval>("1w");

  const tokenId = market.clobTokenIds[activeOutcome];
  const { book, loading: bookLoading } = usePolymarketBook(tokenId);
  const { history, loading: histLoading } = usePolymarketHistory(tokenId, histInterval);

  const store = useStore();
  const balanceCents = store.state.balanceCents;

  const outcomeColors = ["#10b981", "#ef4444"]; // YES=green, NO=red
  const currentPrice = market.outcomePrices[activeOutcome];

  return (
    <main className="mx-auto max-w-7xl px-4 py-6 flex flex-col gap-4">
      {/* Breadcrumb */}
      <div className="flex items-center gap-2">
        <Link
          to="/"
          search={{ tab: "polymarket" } as any}
          className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground transition-colors"
        >
          <ArrowLeft className="h-4 w-4" />
          Marchés Polymarket
        </Link>
        <span className="text-muted-foreground/40">/</span>
        <a
          href={`https://polymarket.com/event/${market.slug}`}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-1 text-xs text-muted-foreground hover:text-primary transition-colors"
        >
          Voir sur Polymarket <ExternalLink className="h-3 w-3" />
        </a>
      </div>

      {/* Header marché */}
      <div className="rounded-xl border border-border bg-[#0b0c10] overflow-hidden">
        {market.image && (
          <div className="relative h-32 overflow-hidden">
            <img
              src={market.image}
              alt={market.question}
              className="w-full h-full object-cover opacity-50"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#0b0c10] via-[#0b0c10]/60 to-transparent" />
          </div>
        )}
        <div className="p-5">
          <h1 className="text-lg font-bold text-foreground leading-snug mb-4">
            {market.question}
          </h1>

          {/* Stats */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
            <StatCard
              label="Volume 24h"
              value={formatVolume(market.volume24h)}
            />
            <StatCard
              label="Liquidité"
              value={formatVolume(market.liquidity)}
            />
            <StatCard
              label="Spread"
              value={`${Math.round(market.spread * 100)}¢`}
              sub={market.spread > 0.05 ? "élevé" : "normal"}
            />
            <StatCard
              label="Expiration"
              value={formatDate(market.endDate)}
            />
          </div>

          {/* Sélecteur d'outcome */}
          <div className="grid grid-cols-2 gap-3">
            {market.outcomes.map((label, i) => {
              const price = market.outcomePrices[i];
              const isActive = activeOutcome === i;
              const color = outcomeColors[i];
              return (
                <button
                  key={i}
                  onClick={() => setActiveOutcome(i as 0 | 1)}
                  className={`rounded-xl border py-3 px-4 text-left transition-all duration-200 ${
                    isActive
                      ? "border-transparent shadow-lg"
                      : "border-border bg-secondary/20 hover:bg-secondary/40"
                  }`}
                  style={
                    isActive
                      ? {
                          background: `color-mix(in oklab, ${color}, transparent 88%)`,
                          borderColor: `color-mix(in oklab, ${color}, transparent 60%)`,
                        }
                      : {}
                  }
                >
                  <div className="text-[10px] uppercase font-bold text-muted-foreground mb-1">
                    {label}
                  </div>
                  <div
                    className="num text-2xl font-extrabold"
                    style={{ color: isActive ? color : undefined }}
                  >
                    {Math.round(price * 100)}¢
                  </div>
                  {/* Probability bar */}
                  <div className="mt-2 h-1 w-full rounded-full bg-secondary/60 overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-500"
                      style={{
                        width: `${price * 100}%`,
                        background: color,
                      }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Corps principal */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* Colonne chart + carnet */}
        <div className="lg:col-span-2 flex flex-col gap-4">
          {/* Sélecteur intervalle */}
          <div className="flex items-center gap-2">
            <span className="text-[10px] uppercase font-bold text-muted-foreground">Historique</span>
            <div className="flex gap-1">
              {HISTORY_TABS.map((tab) => (
                <button
                  key={tab.key}
                  onClick={() => setHistInterval(tab.key)}
                  className={`rounded px-3 py-1 text-xs font-semibold transition-all ${
                    histInterval === tab.key
                      ? "bg-secondary text-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            {histLoading && (
              <RefreshCw className="h-3 w-3 text-muted-foreground animate-spin ml-1" />
            )}
          </div>

          {/* Chart prix */}
          <PolymarketPriceChart
            history={history}
            outcomeColor={outcomeColors[activeOutcome]}
            outcomeName={market.outcomes[activeOutcome]}
            currentPrice={currentPrice}
          />

          {/* Carnet d'ordres */}
          <PolymarketOrderBook
            book={book}
            loading={bookLoading}
            outcomeIndex={activeOutcome}
            outcomeName={market.outcomes[activeOutcome]}
          />
        </div>

        {/* Panneau latéral : Ticket de trade */}
        <aside className="flex flex-col gap-4">
          <PolymarketTradePanel
            market={market}
            activeOutcome={activeOutcome}
            book={book}
            balanceCents={balanceCents}
          />
        </aside>
      </div>
    </main>
  );
}
