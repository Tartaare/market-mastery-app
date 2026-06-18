import { useEffect, useState } from "react";
import { useStore, formatUsd } from "@/lib/store";
import type { Trade } from "@/lib/types";

interface Props {
  marketId: string;
}

export function LiveActivity({ marketId }: Props) {
  const { state } = useStore();
  const [localTrades, setLocalTrades] = useState<Trade[]>([]);

  // Filtrer les trades pour ce marché et ne garder que les 15 plus récents
  useEffect(() => {
    const filtered = state.trades
      .filter((t) => t.marketId === marketId)
      .slice(0, 15);
    setLocalTrades(filtered);
  }, [state.trades, marketId]);

  return (
    <div className="flex flex-col rounded-xl border border-border bg-[#0b0c10] p-4 text-xs font-mono h-[300px] justify-between">
      <div>
        <div className="mb-2 flex items-center justify-between border-b border-border/50 pb-1.5 font-sans font-semibold text-muted-foreground">
          <span>Transactions en Direct</span>
          <span className="flex h-2 w-2 relative">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-primary opacity-75"></span>
            <span className="relative inline-flex rounded-full h-2 w-2 bg-primary"></span>
          </span>
        </div>

        {/* Titres de colonnes */}
        <div className="grid grid-cols-4 text-muted-foreground pb-1 text-[10px] uppercase tracking-wider">
          <span>Heure</span>
          <span>Outcome</span>
          <span className="text-right">Prix</span>
          <span className="text-right">Taille</span>
        </div>

        {/* Flux de trades */}
        <div className="flex flex-col gap-1 overflow-y-auto max-h-[220px] scrollbar-thin">
          {localTrades.length === 0 ? (
            <div className="text-center text-muted-foreground/60 py-12 font-sans">
              En attente de transactions...
            </div>
          ) : (
            localTrades.map((t) => {
              const isUp = t.outcome === "UP";
              const timeString = new Date(t.timestamp).toLocaleTimeString([], {
                hour: "2-digit",
                minute: "2-digit",
                second: "2-digit",
              });

              return (
                <div
                  key={t.id}
                  className="grid grid-cols-4 py-1 border-b border-border/10 hover:bg-secondary/10 transition-colors animate-fade-in"
                >
                  <span className="text-muted-foreground/80">{timeString}</span>
                  <span
                    className={`font-semibold ${
                      isUp ? "text-[color:var(--up)]" : "text-[color:var(--down)]"
                    }`}
                  >
                    {t.outcome}
                  </span>
                  <span className="text-right font-bold">{t.priceCents}¢</span>
                  <span className="text-right text-muted-foreground">
                    {t.shares.toFixed(0)}
                  </span>
                </div>
              );
            })
          )}
        </div>
      </div>
      <div className="text-[9px] text-muted-foreground text-center border-t border-border/40 pt-1 font-sans">
        Affiche les transactions réelles et les transactions des bots en direct.
      </div>
    </div>
  );
}
