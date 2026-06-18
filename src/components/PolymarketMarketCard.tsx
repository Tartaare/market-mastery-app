import { Link } from "@tanstack/react-router";
import { TrendingUp, TrendingDown, Droplets, BarChart2 } from "lucide-react";
import type { PolymarketMarket } from "@/lib/polymarket-api";

function formatVolume(n: number): string {
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `$${(n / 1_000).toFixed(0)}k`;
  return `$${n.toFixed(0)}`;
}

function formatExpiry(iso: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  const now = Date.now();
  const diff = d.getTime() - now;
  if (diff <= 0) return "Expiré";
  const days = Math.floor(diff / 86_400_000);
  if (days > 0) return `dans ${days}j`;
  const hours = Math.floor(diff / 3_600_000);
  return `dans ${hours}h`;
}

export function PolymarketMarketCard({ market }: { market: PolymarketMarket }) {
  const yesPrice = market.outcomePrices[0];
  const noPrice = market.outcomePrices[1];
  const yesLabel = market.outcomes[0];
  const noLabel = market.outcomes[1];
  const spread = market.spread;

  // Bias: YES > 0.5 means YES is leading
  const yesLeading = yesPrice >= noPrice;

  return (
    <Link
      to="/pm-market/$conditionId"
      params={{ conditionId: market.conditionId }}
      className="group flex flex-col rounded-xl border border-border bg-[#0b0c10] hover:border-border/60 hover:bg-[#0d0f14] transition-all duration-200 overflow-hidden"
    >
      {/* Market image strip */}
      {market.image && (
        <div className="relative h-24 overflow-hidden">
          <img
            src={market.image}
            alt={market.question}
            className="w-full h-full object-cover opacity-60 group-hover:opacity-75 transition-opacity duration-300"
            onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }}
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#0b0c10] via-[#0b0c10]/50 to-transparent" />
          {/* Status badge */}
          <div className="absolute top-2 right-2">
            {market.acceptingOrders ? (
              <span className="rounded-full bg-emerald-500/20 border border-emerald-500/30 px-2 py-0.5 text-[9px] font-bold uppercase text-emerald-400">
                Live
              </span>
            ) : (
              <span className="rounded-full bg-muted/40 border border-border/40 px-2 py-0.5 text-[9px] font-bold uppercase text-muted-foreground">
                Fermé
              </span>
            )}
          </div>
        </div>
      )}

      <div className="flex flex-col gap-3 p-4">
        {/* Question */}
        <p className="text-xs font-semibold leading-snug text-foreground line-clamp-2">
          {market.question}
        </p>

        {/* YES / NO price bars */}
        <div className="flex gap-2">
          <div
            className={`flex-1 rounded-lg px-2 py-1.5 text-center transition-all ${
              yesLeading
                ? "bg-emerald-500/15 border border-emerald-500/25"
                : "bg-secondary/30 border border-border/40"
            }`}
          >
            <div className="text-[9px] uppercase font-bold text-muted-foreground">{yesLabel}</div>
            <div className={`num text-base font-extrabold ${yesLeading ? "text-emerald-400" : "text-foreground"}`}>
              {Math.round(yesPrice * 100)}¢
            </div>
          </div>
          <div
            className={`flex-1 rounded-lg px-2 py-1.5 text-center transition-all ${
              !yesLeading
                ? "bg-red-500/15 border border-red-500/25"
                : "bg-secondary/30 border border-border/40"
            }`}
          >
            <div className="text-[9px] uppercase font-bold text-muted-foreground">{noLabel}</div>
            <div className={`num text-base font-extrabold ${!yesLeading ? "text-red-400" : "text-foreground"}`}>
              {Math.round(noPrice * 100)}¢
            </div>
          </div>
        </div>

        {/* Probability bar */}
        <div className="h-1 w-full rounded-full bg-secondary/60 overflow-hidden">
          <div
            className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-emerald-400 transition-all duration-500"
            style={{ width: `${yesPrice * 100}%` }}
          />
        </div>

        {/* Meta row */}
        <div className="flex items-center justify-between text-[10px] text-muted-foreground">
          <span className="flex items-center gap-1">
            <BarChart2 className="h-3 w-3" />
            {formatVolume(market.volume24h)}/j
          </span>
          <span className="flex items-center gap-1">
            <Droplets className="h-3 w-3" />
            {formatVolume(market.liquidity)}
          </span>
          <span className="font-mono">
            {formatExpiry(market.endDate)}
          </span>
        </div>

        {/* Spread */}
        {spread > 0 && (
          <div className="flex items-center justify-between text-[10px]">
            <span className="text-muted-foreground/60">Spread</span>
            <span className={`font-mono font-bold ${spread > 0.05 ? "text-amber-500" : "text-muted-foreground"}`}>
              {Math.round(spread * 100)}¢
            </span>
          </div>
        )}
      </div>
    </Link>
  );
}
