import { useEffect, useRef, useState } from "react";
import { fetchPolymarketBook, type PolymarketBook } from "@/lib/polymarket-api";

const POLL_MS = 4_000;

export function usePolymarketBook(tokenId: string | null): {
  book: PolymarketBook | null;
  loading: boolean;
} {
  const [book, setBook] = useState<PolymarketBook | null>(null);
  const [loading, setLoading] = useState(true);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (!tokenId) { setLoading(false); return; }

    let cancelled = false;

    async function poll() {
      try {
        const data = await fetchPolymarketBook(tokenId!);
        if (!cancelled) { setBook(data); setLoading(false); }
      } catch {
        if (!cancelled) setLoading(false);
      }
    }

    poll();
    timerRef.current = setInterval(poll, POLL_MS);

    return () => {
      cancelled = true;
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [tokenId]);

  return { book, loading };
}
