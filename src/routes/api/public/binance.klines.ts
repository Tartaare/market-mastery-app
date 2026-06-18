// Proxy: Binance klines (OHLCV). Server-side to avoid client rate limits + CORS.
import { createFileRoute } from "@tanstack/react-router";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
} as const;

const cache = new Map<string, { ts: number; payload: unknown }>();
const TTL = 5_000;

export const Route = createFileRoute("/api/public/binance/klines")({
  server: {
    handlers: {
      OPTIONS: async () => new Response(null, { status: 204, headers: CORS }),
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const symbol = (url.searchParams.get("symbol") ?? "BTCUSDT").toUpperCase();
        const interval = url.searchParams.get("interval") ?? "1m";
        const limit = Math.min(parseInt(url.searchParams.get("limit") ?? "500", 10) || 500, 1500);
        const startTime = url.searchParams.get("startTime");
        const endTime = url.searchParams.get("endTime");
        const key = `${symbol}:${interval}:${limit}:${startTime ?? ""}:${endTime ?? ""}`;
        const cached = cache.get(key);
        if (cached && Date.now() - cached.ts < TTL) {
          return Response.json(cached.payload, { headers: { ...CORS, "Content-Type": "application/json" } });
        }
        try {
          const qs = new URLSearchParams({ symbol, interval, limit: String(limit) });
          if (startTime) qs.set("startTime", startTime);
          if (endTime) qs.set("endTime", endTime);
          const r = await fetch(`https://api.binance.com/api/v3/klines?${qs.toString()}`, {
            headers: { Accept: "application/json" },
          });
          if (!r.ok) {
            return Response.json({ error: `Binance ${r.status}`, klines: [] }, { status: 200, headers: { ...CORS, "Content-Type": "application/json" } });
          }
          const data = (await r.json()) as Array<Array<string | number>>;
          // Map to typed shape.
          const klines = data.map((k) => ({
            openTime: Number(k[0]),
            open: parseFloat(String(k[1])),
            high: parseFloat(String(k[2])),
            low: parseFloat(String(k[3])),
            close: parseFloat(String(k[4])),
            volume: parseFloat(String(k[5])),
            closeTime: Number(k[6]),
            trades: Number(k[8]),
          }));
          const payload = { symbol, interval, klines };
          cache.set(key, { ts: Date.now(), payload });
          if (cache.size > 300) {
            const oldest = [...cache.entries()].sort((a, b) => a[1].ts - b[1].ts)[0];
            if (oldest) cache.delete(oldest[0]);
          }
          return Response.json(payload, { headers: { ...CORS, "Content-Type": "application/json" } });
        } catch (e) {
          return Response.json({ error: String(e), klines: [] }, { status: 200, headers: { ...CORS, "Content-Type": "application/json" } });
        }
      },
    },
  },
});
