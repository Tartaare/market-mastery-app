// OrderBook + depth chart for a Polymarket token.
import { useMemo } from "react";
import type { NormalizedBook } from "@/lib/polymarket";
import { formatCents } from "@/lib/trading-store";

interface Props {
  book: NormalizedBook | null;
  levels?: number;
  outcome: "YES" | "NO";
  onClickPrice?: (price: number) => void;
}

export function OrderBook({ book, levels = 12, outcome, onClickPrice }: Props) {
  if (!book) {
    return (
      <div className="rounded-md border border-border bg-card p-4 text-sm text-muted-foreground">
        Loading order book…
      </div>
    );
  }
  const asks = book.asks.slice(0, levels).reverse();
  const bids = book.bids.slice(0, levels);
  const maxTotal = Math.max(
    book.asks[Math.min(levels - 1, book.asks.length - 1)]?.total ?? 0,
    book.bids[Math.min(levels - 1, book.bids.length - 1)]?.total ?? 0,
    1,
  );

  return (
    <div className="rounded-md border border-border bg-card">
      <div className="flex items-center justify-between border-b border-border px-3 py-2">
        <div className="text-xs font-semibold text-muted-foreground">
          {outcome} Order Book
        </div>
        <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
          <span>Spread: <span className="num text-foreground">{formatCents(book.spread)}</span></span>
          <span>Mid: <span className="num text-foreground">{formatCents(book.mid)}</span></span>
        </div>
      </div>
      <div className="grid grid-cols-3 px-3 py-1.5 text-[10px] uppercase tracking-wider text-muted-foreground">
        <span>Price</span>
        <span className="text-right">Size</span>
        <span className="text-right">Total</span>
      </div>
      <div className="px-1">
        {asks.map((l, i) => (
          <button
            key={`a${i}`}
            type="button"
            onClick={() => onClickPrice?.(l.price)}
            className="relative grid w-full grid-cols-3 items-center px-2 py-0.5 text-xs hover:bg-accent/40"
          >
            <span className="absolute inset-y-0 right-0 bg-rose-500/10" style={{ width: `${(l.total / maxTotal) * 100}%` }} />
            <span className="relative num font-medium text-rose-400">{formatCents(l.price)}</span>
            <span className="relative num text-right text-muted-foreground">{l.size.toFixed(0)}</span>
            <span className="relative num text-right text-muted-foreground">{l.total.toFixed(0)}</span>
          </button>
        ))}
      </div>
      <div className="border-y border-border bg-muted/30 px-3 py-1.5 text-center text-[11px] font-semibold">
        <span className="num text-foreground">{formatCents(book.mid)}</span>
        <span className="ml-2 text-muted-foreground">mid</span>
      </div>
      <div className="px-1 pb-2">
        {bids.map((l, i) => (
          <button
            key={`b${i}`}
            type="button"
            onClick={() => onClickPrice?.(l.price)}
            className="relative grid w-full grid-cols-3 items-center px-2 py-0.5 text-xs hover:bg-accent/40"
          >
            <span className="absolute inset-y-0 right-0 bg-emerald-500/10" style={{ width: `${(l.total / maxTotal) * 100}%` }} />
            <span className="relative num font-medium text-emerald-400">{formatCents(l.price)}</span>
            <span className="relative num text-right text-muted-foreground">{l.size.toFixed(0)}</span>
            <span className="relative num text-right text-muted-foreground">{l.total.toFixed(0)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

export function DepthChart({ book, height = 120 }: { book: NormalizedBook | null; height?: number }) {
  const path = useMemo(() => {
    if (!book) return { bids: "", asks: "", maxTotal: 0, minP: 0, maxP: 1 };
    const allPrices = [...book.bids.map((l) => l.price), ...book.asks.map((l) => l.price)];
    if (allPrices.length === 0) return { bids: "", asks: "", maxTotal: 0, minP: 0, maxP: 1 };
    const minP = Math.max(0, Math.min(...allPrices) - 0.01);
    const maxP = Math.min(1, Math.max(...allPrices) + 0.01);
    const range = maxP - minP || 1;
    const maxTotal = Math.max(
      book.bids[book.bids.length - 1]?.total ?? 0,
      book.asks[book.asks.length - 1]?.total ?? 0,
      1,
    );
    const W = 100, H = 100;
    const xp = (p: number) => ((p - minP) / range) * W;
    const yt = (t: number) => H - (t / maxTotal) * H;
    const bids = book.bids.length
      ? `M${xp(book.bids[0].price)},${H} ` +
        book.bids.map((l) => `L${xp(l.price)},${yt(l.total)}`).join(" ") +
        ` L${xp(book.bids[book.bids.length - 1].price)},${H} Z`
      : "";
    const asks = book.asks.length
      ? `M${xp(book.asks[0].price)},${H} ` +
        book.asks.map((l) => `L${xp(l.price)},${yt(l.total)}`).join(" ") +
        ` L${xp(book.asks[book.asks.length - 1].price)},${H} Z`
      : "";
    return { bids, asks, maxTotal, minP, maxP };
  }, [book]);
  return (
    <div className="rounded-md border border-border bg-card p-2">
      <div className="mb-1 flex items-center justify-between px-1 text-[10px] uppercase tracking-wider text-muted-foreground">
        <span>Depth</span>
        <span className="num text-foreground">{book ? path.maxTotal.toFixed(0) : "—"}</span>
      </div>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" style={{ width: "100%", height }}>
        <path d={path.bids} fill="rgba(0,200,150,0.25)" stroke="#00C896" strokeWidth="0.5" />
        <path d={path.asks} fill="rgba(255,77,109,0.25)" stroke="#FF4D6D" strokeWidth="0.5" />
      </svg>
      <div className="mt-1 flex justify-between px-1 text-[10px] num text-muted-foreground">
        <span>{(path.minP * 100).toFixed(0)}¢</span>
        <span>{(path.maxP * 100).toFixed(0)}¢</span>
      </div>
    </div>
  );
}
