import { Link } from "@tanstack/react-router";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { ASSETS, DURATIONS, formatCountdown, formatPrice, type Asset, type DurationKey } from "@/lib/markets";
import { liveUpCents, useStore } from "@/lib/store";
import { usePrices } from "@/lib/price-feed";
import { useEffect, useState } from "react";

interface Props {
  asset: Asset;
  duration: DurationKey;
  startMs: number;
}

export function MarketCard({ asset, duration, startMs }: Props) {
  const prices = usePrices();
  const tick = prices[asset];
  const meta = ASSETS[asset];
  const id = `${asset}-${duration}-${startMs}`;
  const endMs = startMs + DURATIONS[duration].ms;
  const { ensureSnapshot } = useStore();
  const [, force] = useState(0);

  // Capture price-to-beat if needed.
  useEffect(() => {
    if (Date.now() >= startMs && tick) ensureSnapshot(id, tick.price);
  }, [id, startMs, tick, ensureSnapshot]);

  // Re-render every second for countdown.
  useEffect(() => {
    const t = setInterval(() => force((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);

  const snap = useStore().getSnapshot(id);
  const upCents = tick
    ? liveUpCents({ asset, currentPrice: tick.price, priceToBeat: snap?.priceToBeat ?? null, endMs })
    : 50;
  const downCents = 100 - upCents;
  const now = Date.now();
  const live = now >= startMs && now < endMs;
  const countdown = formatCountdown(live ? endMs - now : startMs - now);
  const labelTime = live ? "Ends in" : "Starts in";

  return (
    <Link
      to="/market/$id"
      params={{ id }}
      className="group flex flex-col rounded-xl border border-border bg-card p-4 transition-all hover:border-primary/40 hover:bg-card/80"
    >
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <div
            className="flex h-10 w-10 items-center justify-center rounded-lg text-sm font-bold text-white"
            style={{ background: meta.color }}
          >
            {asset[0]}
          </div>
          <div>
            <div className="text-sm font-semibold leading-tight">{meta.name} Up or Down</div>
            <div className="text-xs text-muted-foreground">{DURATIONS[duration].label} window</div>
          </div>
        </div>
        <div className="text-right">
          <div className="text-[10px] uppercase tracking-wider text-muted-foreground">{labelTime}</div>
          <div className="num text-sm font-bold text-primary">{countdown.total}</div>
        </div>
      </div>

      <div className="mb-3 grid grid-cols-2 gap-3 text-xs">
        <div>
          <div className="text-[10px] uppercase tracking-wider text-muted-foreground">Price to beat</div>
          <div className="num font-semibold">{snap?.priceToBeat ? `$${formatPrice(snap.priceToBeat)}` : "—"}</div>
        </div>
        <div>
          <div className="text-[10px] uppercase tracking-wider text-muted-foreground">Current</div>
          <div className="num font-semibold text-primary">{tick ? `$${formatPrice(tick.price)}` : "…"}</div>
        </div>
      </div>

      <div className="mt-auto grid grid-cols-2 gap-2">
        <div className="flex items-center justify-between rounded-md bg-[color-mix(in_oklab,var(--up),transparent_80%)] px-3 py-2 text-sm font-semibold text-[color:var(--up)]">
          <span className="flex items-center gap-1"><ArrowUpRight className="h-4 w-4" />Up</span>
          <span className="num">{upCents}¢</span>
        </div>
        <div className="flex items-center justify-between rounded-md bg-[color-mix(in_oklab,var(--down),transparent_80%)] px-3 py-2 text-sm font-semibold text-[color:var(--down)]">
          <span className="flex items-center gap-1"><ArrowDownRight className="h-4 w-4" />Down</span>
          <span className="num">{downCents}¢</span>
        </div>
      </div>
    </Link>
  );
}
