import { useStore, formatUsd } from "@/lib/store";
import type { Outcome } from "@/lib/types";

interface Props {
  marketId: string;
  outcome: Outcome;
  lastTradePriceCents: number | null;
}

export function OrderBook({ marketId, outcome, lastTradePriceCents }: Props) {
  const { getMarketOrderBook } = useStore();
  const book = getMarketOrderBook(marketId, outcome);

  const bids = book.bids || [];
  const asks = book.asks || [];

  // Prendre les 6 meilleurs niveaux de chaque côté
  const displayedBids = bids.slice(0, 6);
  const displayedAsks = [...asks].slice(0, 6).reverse(); // On inverse pour avoir l'ask le plus bas (best ask) proche du spread en bas de la pile

  // Calcul du spread
  const bestBid = bids.length > 0 ? bids[0].priceCents : null;
  const bestAsk = asks.length > 0 ? asks[0].priceCents : null;
  const spread = bestBid !== null && bestAsk !== null ? bestAsk - bestBid : null;
  const midpoint = bestBid !== null && bestAsk !== null ? (bestBid + bestAsk) / 2 : null;

  // Calcul cumulé pour la jauge visuelle
  let bidCumulative = 0;
  const bidsWithCum = displayedBids.map(b => {
    bidCumulative += b.shares;
    return { ...b, cumulative: bidCumulative };
  });
  const maxBidCum = bidCumulative || 1;

  let askCumulative = 0;
  // Inverser pour calculer le cumul à partir du best ask (le plus bas)
  const asksWithCum = [...asks].slice(0, 6).map(a => {
    askCumulative += a.shares;
    return { ...a, cumulative: askCumulative };
  });
  // Ré-inverser pour l'affichage (asks les plus élevés en haut)
  const displayedAsksWithCum = [...asksWithCum].reverse();
  const maxAskCum = askCumulative || 1;

  return (
    <div className="flex flex-col rounded-xl border border-border bg-[#0b0c10] p-4 text-xs font-mono h-[380px] justify-between">
      <div>
        <div className="mb-2 flex items-center justify-between border-b border-border/50 pb-1.5 font-sans font-semibold text-muted-foreground">
          <span>Carnet d'ordres ({outcome})</span>
          <span className="num">Spread: {spread !== null ? `${spread}¢` : "—"}</span>
        </div>

        {/* Titres de colonnes */}
        <div className="grid grid-cols-3 text-muted-foreground pb-1 text-[10px] uppercase tracking-wider">
          <span>Prix (¢)</span>
          <span className="text-right">Taille (parts)</span>
          <span className="text-right">Total</span>
        </div>

        {/* Liste des ASKS (vendeurs) en rouge */}
        <div className="flex flex-col gap-[1px] min-h-[120px] justify-end">
          {displayedAsksWithCum.length === 0 ? (
            <div className="text-center text-muted-foreground/60 py-8 font-sans">Aucun ask</div>
          ) : (
            displayedAsksWithCum.map((a, i) => {
              const pct = (a.cumulative / maxAskCum) * 100;
              return (
                <div
                  key={`ask-${i}-${a.priceCents}`}
                  className="group relative grid grid-cols-3 py-0.5 hover:bg-secondary/20"
                >
                  {/* Jauge visuelle d'ask (rouge) */}
                  <div
                    className="absolute right-0 top-0 bottom-0 bg-red-950/20 transition-all duration-300"
                    style={{ width: `${pct}%`, zIndex: 0 }}
                  />
                  <span className="text-red-500 font-bold z-10">{a.priceCents}¢</span>
                  <span className="text-right text-muted-foreground z-10">{a.shares.toLocaleString()}</span>
                  <span className="text-right text-muted-foreground/80 z-10">{(a.shares * a.priceCents / 100).toFixed(0)}$</span>
                </div>
              );
            })
          )}
        </div>

        {/* Barre centrale du spread / midpoint */}
        <div className="my-2 flex items-center justify-between border-y border-border/50 bg-secondary/30 px-2 py-1.5 font-sans font-semibold">
          <span className="flex items-center gap-1.5">
            <span className="text-[10px] text-muted-foreground uppercase">Midpoint :</span>
            <span className="num text-foreground">{midpoint !== null ? `${midpoint.toFixed(1)}¢` : "—"}</span>
          </span>
          {lastTradePriceCents !== null && (
            <span className="flex items-center gap-1.5">
              <span className="text-[10px] text-muted-foreground uppercase">Dernier :</span>
              <span className="num text-primary">{lastTradePriceCents}¢</span>
            </span>
          )}
        </div>

        {/* Liste des BIDS (acheteurs) en vert */}
        <div className="flex flex-col gap-[1px] min-h-[120px]">
          {bidsWithCum.length === 0 ? (
            <div className="text-center text-muted-foreground/60 py-8 font-sans">Aucun bid</div>
          ) : (
            bidsWithCum.map((b, i) => {
              const pct = (b.cumulative / maxBidCum) * 100;
              return (
                <div
                  key={`bid-${i}-${b.priceCents}`}
                  className="group relative grid grid-cols-3 py-0.5 hover:bg-secondary/20"
                >
                  {/* Jauge visuelle de bid (vert) */}
                  <div
                    className="absolute right-0 top-0 bottom-0 bg-emerald-950/20 transition-all duration-300"
                    style={{ width: `${pct}%`, zIndex: 0 }}
                  />
                  <span className="text-emerald-500 font-bold z-10">{b.priceCents}¢</span>
                  <span className="text-right text-muted-foreground z-10">{b.shares.toLocaleString()}</span>
                  <span className="text-right text-muted-foreground/80 z-10">{(b.shares * b.priceCents / 100).toFixed(0)}$</span>
                </div>
              );
            })
          )}
        </div>
      </div>
      <div className="text-[10px] text-muted-foreground text-center border-t border-border/40 pt-1.5 font-sans">
        * Les jauges horizontales représentent la profondeur cumulée.
      </div>
    </div>
  );
}
