import { Link } from "@tanstack/react-router";
import { ArrowDownRight, ArrowUpRight, CheckCircle2, TrendingUp, TrendingDown } from "lucide-react";
import { ASSETS, DURATIONS, formatCountdown, formatPrice, type Asset, type DurationKey } from "@/lib/markets";
import { liveUpCents, useStore } from "@/lib/store";
import { usePrices } from "@/lib/price-feed";
import { useEffect, useState } from "react";

interface Props {
  marketId: string;
}

export function MarketCard({ marketId }: Props) {
  const prices = usePrices();
  const store = useStore();
  const m = store.state.markets[marketId];
  
  const [, force] = useState(0);

  // Re-render toutes les secondes pour le countdown
  useEffect(() => {
    const t = setInterval(() => force((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);

  if (!m) return null;

  const asset = m.asset as Asset;
  const duration = m.duration as DurationKey;
  const startMs = m.startMs;
  const endMs = m.endMs;
  
  const tick = prices[asset];
  const meta = ASSETS[asset];
  
  const upCents = tick && m.status === "OPEN"
    ? liveUpCents({ asset, currentPrice: tick.price, priceToBeat: m.priceToBeat, endMs })
    : m.outcome === "UP" ? 100 : m.outcome === "DOWN" ? 0 : 50;

  const downCents = 100 - upCents;
  
  const now = Date.now();
  const isOpen = m.status === "OPEN" && now >= startMs && now < endMs;
  const isUpcoming = now < startMs;
  const isEnded = now >= endMs || m.status !== "OPEN";
  
  const countdown = formatCountdown(isOpen ? endMs - now : isUpcoming ? startMs - now : 0);
  const labelTime = isOpen ? "Ferme dans" : isUpcoming ? "Débute dans" : "Expiré";

  return (
    <Link
      to="/market/$id"
      params={{ id: marketId }}
      className={`group flex flex-col rounded-xl border p-4 transition-all duration-300 ${
        isEnded 
          ? "border-border/60 bg-[#0d0e12]/60 hover:bg-[#0d0e12]/80 opacity-90" 
          : "border-border bg-[#0b0c10] hover:border-primary/40 hover:bg-[#0c0e14] shadow-lg hover:shadow-primary/5"
      }`}
    >
      {/* Header */}
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div
            className="flex h-9 w-9 items-center justify-center rounded-lg text-xs font-extrabold text-white"
            style={{ background: meta.color }}
          >
            {asset[0]}
          </div>
          <div>
            <div className="text-xs font-bold leading-tight text-foreground group-hover:text-primary transition-colors">
              {meta.name} Up or Down
            </div>
            <div className="text-[10px] text-muted-foreground mt-0.5">
              Fenêtre {DURATIONS[duration].label}
            </div>
          </div>
        </div>
        <div className="text-right font-mono">
          <div className="text-[9px] uppercase tracking-wider text-muted-foreground">{labelTime}</div>
          <div className={`text-xs font-bold ${isOpen ? "text-primary animate-pulse" : "text-muted-foreground/80"}`}>
            {isEnded ? "——" : countdown.total}
          </div>
        </div>
      </div>

      {/* Target & Current Prices */}
      <div className="mb-3 grid grid-cols-2 gap-3 text-[11px] border-t border-border/30 pt-2 font-mono">
        <div>
          <div className="text-[9px] uppercase tracking-wider text-muted-foreground">Prix cible</div>
          <div className="font-bold text-foreground">
            {m.priceToBeat ? `$${formatPrice(m.priceToBeat)}` : "En attente"}
          </div>
        </div>
        <div>
          <div className="text-[9px] uppercase tracking-wider text-muted-foreground">
            {isEnded ? "Prix Final" : "Prix Actuel"}
          </div>
          <div className={`font-bold ${isEnded ? "text-muted-foreground/90" : "text-primary"}`}>
            {isEnded 
              ? m.finalPrice ? `$${formatPrice(m.finalPrice)}` : "—"
              : tick ? `$${formatPrice(tick.price)}` : "…"
            }
          </div>
        </div>
      </div>

      {/* Outcome Probabilities / Win Indicator */}
      <div className="mt-auto border-t border-border/20 pt-3 flex flex-col gap-2">
        {m.status === "OPEN" ? (
          <div className="grid grid-cols-2 gap-2">
            <div className="flex items-center justify-between rounded bg-[color-mix(in_oklab,var(--up),transparent_92%)] border border-[color-mix(in_oklab,var(--up),transparent_80%)] px-2.5 py-1.5 text-xs font-semibold text-[color:var(--up)]">
              <span className="flex items-center gap-1"><ArrowUpRight className="h-3.5 w-3.5" />UP</span>
              <span className="num font-bold">{upCents}¢</span>
            </div>
            <div className="flex items-center justify-between rounded bg-[color-mix(in_oklab,var(--down),transparent_92%)] border border-[color-mix(in_oklab,var(--down),transparent_80%)] px-2.5 py-1.5 text-xs font-semibold text-[color:var(--down)]">
              <span className="flex items-center gap-1"><ArrowDownRight className="h-3.5 w-3.5" />DOWN</span>
              <span className="num font-bold">{downCents}¢</span>
            </div>
          </div>
        ) : (
          <div className={`flex items-center justify-between rounded-lg px-3 py-2 text-xs font-bold ${
            m.outcome === "UP"
              ? "bg-[color-mix(in_oklab,var(--up),transparent_90%)] text-[color:var(--up)] border border-[color:var(--up)]/20"
              : "bg-[color-mix(in_oklab,var(--down),transparent_90%)] text-[color:var(--down)] border border-[color:var(--down)]/20"
          }`}>
            <span className="flex items-center gap-1">
              <CheckCircle2 className="h-4 w-4" />
              RÉSOLU : {m.outcome}
            </span>
            <span className="font-mono text-[10px]">
              {m.status === "REDEEMABLE" ? "RÉCLAMABLE" : "RÉCLAMÉ"}
            </span>
          </div>
        )}

        {/* Volume & Liquidity */}
        <div className="flex justify-between text-[9px] text-muted-foreground/70 font-mono mt-1">
          <span>Vol: ${(m.volume24h / 100).toFixed(0)}K</span>
          <span>Liq: ${(m.liquidity / 100).toFixed(0)}K</span>
        </div>
      </div>
    </Link>
  );
}
