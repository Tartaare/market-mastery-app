// Proxy: Polymarket CLOB prices-history for a token.
import { createFileRoute } from "@tanstack/react-router";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
} as const;

const cache = new Map<string, { ts: number; payload: unknown }>();
const TTL = 30_000;

export const Route = createFileRoute("/api/public/poly/history")({
  server: {
    handlers: {
      OPTIONS: async () => new Response(null, { status: 204, headers: CORS }),
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const market = url.searchParams.get("market");
        const interval = url.searchParams.get("interval") ?? "1h"; // 1m,1h,6h,1d,1w,max
        const fidelity = url.searchParams.get("fidelity") ?? "1";
        if (!market) {
          return Response.json({ error: "market token_id required" }, { status: 400, headers: { ...CORS, "Content-Type": "application/json" } });
        }
        const key = `${market}:${interval}:${fidelity}`;
        const cached = cache.get(key);
        if (cached && Date.now() - cached.ts < TTL) {
          return Response.json(cached.payload, { headers: { ...CORS, "Content-Type": "application/json" } });
        }
        try {
          const r = await fetch(
            `https://clob.polymarket.com/prices-history?market=${encodeURIComponent(market)}&interval=${interval}&fidelity=${fidelity}`,
            { headers: { Accept: "application/json" } },
          );
          if (!r.ok) {
            return Response.json({ error: `CLOB ${r.status}`, history: [] }, { status: 200, headers: { ...CORS, "Content-Type": "application/json" } });
          }
          const data = await r.json();
          cache.set(key, { ts: Date.now(), payload: data });
          if (cache.size > 200) {
            const oldest = [...cache.entries()].sort((a, b) => a[1].ts - b[1].ts)[0];
            if (oldest) cache.delete(oldest[0]);
          }
          return Response.json(data, { headers: { ...CORS, "Content-Type": "application/json" } });
        } catch (e) {
          return Response.json({ error: String(e), history: [] }, { status: 200, headers: { ...CORS, "Content-Type": "application/json" } });
        }
      },
    },
  },
});
