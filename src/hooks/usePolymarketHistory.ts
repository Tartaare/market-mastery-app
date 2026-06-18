import { useEffect, useState } from "react";
import {
  fetchPolymarketPriceHistory,
  type PricePoint,
  type PriceHistoryInterval,
} from "@/lib/polymarket-api";

// Simple in-memory cache: tokenId+interval → points
const cache = new Map<string, PricePoint[]>();

export function usePolymarketHistory(
  tokenId: string | null,
  interval: PriceHistoryInterval = "1w",
): { history: PricePoint[]; loading: boolean } {
  const key = `${tokenId}-${interval}`;
  const [history, setHistory] = useState<PricePoint[]>(cache.get(key) ?? []);
  const [loading, setLoading] = useState(!cache.has(key));

  useEffect(() => {
    if (!tokenId) { setLoading(false); return; }
    const k = `${tokenId}-${interval}`;
    if (cache.has(k)) {
      setHistory(cache.get(k)!);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    fetchPolymarketPriceHistory(tokenId, interval)
      .then((pts) => {
        if (cancelled) return;
        cache.set(k, pts);
        setHistory(pts);
      })
      .catch(() => {})
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [tokenId, interval]);

  return { history, loading };
}
