import { useEffect, useRef, useState } from "react";
import { fetchPolymarketMarkets, type PolymarketMarket } from "@/lib/polymarket-api";

const POLL_MS = 30_000;

// In-memory cache shared across hook instances
let cached: PolymarketMarket[] = [];
let lastFetch = 0;
const listeners = new Set<() => void>();

async function refresh() {
  try {
    cached = await fetchPolymarketMarkets({ limit: 50, sortBy: "volume24hr" });
    lastFetch = Date.now();
    listeners.forEach((fn) => fn());
  } catch {
    // Silent — stale data stays
  }
}

// Global interval started once
let timer: ReturnType<typeof setInterval> | null = null;

function ensurePolling() {
  if (timer) return;
  timer = setInterval(refresh, POLL_MS);
}

export function usePolymarketMarkets(): {
  markets: PolymarketMarket[];
  loading: boolean;
  error: string | null;
  refresh: () => void;
} {
  const [markets, setMarkets] = useState<PolymarketMarket[]>(cached);
  const [loading, setLoading] = useState(cached.length === 0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const notify = () => {
      setMarkets([...cached]);
      setLoading(false);
    };
    listeners.add(notify);

    // Initial fetch if cache is stale or empty
    const stale = Date.now() - lastFetch > POLL_MS;
    if (cached.length === 0 || stale) {
      setLoading(true);
      fetchPolymarketMarkets({ limit: 50, sortBy: "volume24hr" })
        .then((m) => {
          cached = m;
          lastFetch = Date.now();
          setMarkets([...m]);
          setError(null);
        })
        .catch((e) => setError(String(e)))
        .finally(() => setLoading(false));
    }

    ensurePolling();
    return () => { listeners.delete(notify); };
  }, []);

  return { markets, loading, error, refresh };
}
