import { useMemo } from "react";
import type { PolymarketBook } from "@/lib/polymarket-api";

interface Props {
  book: PolymarketBook | null;
  loading: boolean;
  /** Index 0 or 1 — which outcome token to display */
  outcomeIndex: 0 | 1;
  outcomeName: string;
}

function Bar({ pct, side }: { pct: number; side: "bid" | "ask" }) {
  return (
    <div className="absolute inset-y-0 right-0" style={{ width: `${pct}%` }}>
      <div
        className={`h-full opacity-10 rounded-sm ${side === "bid" ? "bg-emerald-500" : "bg-red-500"}`}
      />
    </div>
  );
}

function Row({
  price,
  size,
  maxSize,
  side,
  highlight,
}: {
  price: number;
  size: number;
  maxSize: number;
  side: "bid" | "ask";
  highlight?: boolean;
}) {
  const pct = maxSize > 0 ? (size / maxSize) * 100 : 0;
  return (
    <div
      className={`relative flex items-center justify-between px-3 py-[3px] font-mono text-[11px] transition-colors ${
        highlight ? "bg-white/5" : "hover:bg-white/[0.03]"
      }`}
    >
      <Bar pct={pct} side={side} />
      <span className={side === "bid" ? "text-emerald-400 font-bold" : "text-red-400 font-bold"}>
        {(price * 100).toFixed(0)}¢
      </span>
      <span className="text-muted-foreground">{size.toLocaleString("en-US", { maximumFractionDigits: 0 })}</span>
    </div>
  );
}

export function PolymarketOrderBook({ book, loading, outcomeIndex, outcomeName }: Props) {
  const DEPTH = 8;

  const { bids, asks, spread } = useMemo(() => {
    if (!book) return { bids: [], asks: [], spread: null };
    const b = book.bids.slice(0, DEPTH);
    const a = book.asks.slice(0, DEPTH);
    const bestBid = b[0]?.price ?? 0;
    const bestAsk = a[0]?.price ?? 0;
    const spread = bestAsk > 0 && bestBid > 0 ? bestAsk - bestBid : null;
    return { bids: b, asks: a, spread };
  }, [book]);

  const maxBidSize = useMemo(() => Math.max(...bids.map((l) => l.size), 1), [bids]);
  const maxAskSize = useMemo(() => Math.max(...asks.map((l) => l.size), 1), [asks]);

  if (loading && !book) {
    return (
      <div className="rounded-xl border border-border bg-[#0b0c10] p-4">
        <div className="text-[10px] uppercase font-bold text-muted-foreground mb-2">Carnet — {outcomeName}</div>
        <div className="space-y-1">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-5 rounded bg-secondary/30 animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-border bg-[#0b0c10] overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-2 border-b border-border/40">
        <span className="text-[10px] uppercase font-bold text-muted-foreground">
          Carnet — {outcomeName}
        </span>
        {book && (
          <span className="text-[10px] font-mono text-muted-foreground">
            Last: <span className="text-foreground font-bold">{Math.round(book.lastTradePrice * 100)}¢</span>
          </span>
        )}
      </div>

      {/* Column headers */}
      <div className="flex items-center justify-between px-3 py-1 text-[9px] uppercase font-bold text-muted-foreground/60 border-b border-border/20">
        <span>Prix</span>
        <span>Taille ($)</span>
      </div>

      {/* Asks (reversed — highest first shown at top, lowest near mid) */}
      <div className="flex flex-col-reverse">
        {asks.map((lvl, i) => (
          <Row
            key={`ask-${lvl.price}-${i}`}
            price={lvl.price}
            size={lvl.size}
            maxSize={maxAskSize}
            side="ask"
            highlight={i === 0}
          />
        ))}
      </div>

      {/* Spread indicator */}
      {spread !== null && (
        <div className="flex items-center justify-center py-1 border-y border-border/20 bg-secondary/10">
          <span className="text-[9px] font-mono text-muted-foreground/60">
            spread {(spread * 100).toFixed(0)}¢
          </span>
        </div>
      )}

      {/* Bids */}
      <div className="flex flex-col">
        {bids.map((lvl, i) => (
          <Row
            key={`bid-${lvl.price}-${i}`}
            price={lvl.price}
            size={lvl.size}
            maxSize={maxBidSize}
            side="bid"
            highlight={i === 0}
          />
        ))}
      </div>

      {/* Tick size */}
      {book && (
        <div className="px-3 py-1.5 border-t border-border/20 text-[9px] text-muted-foreground/40 font-mono">
          tick {book.tickSize} · mis à jour {new Date(book.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
        </div>
      )}
    </div>
  );
}
