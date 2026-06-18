// Proxy: Polymarket CLOB orderbook for a given token_id.
import { createFileRoute } from "@tanstack/react-router";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
} as const;

const cache = new Map<string, { ts: number; payload: unknown }>();
const TTL = 1500;

export const Route = createFileRoute("/api/public/poly/book")({
  server: {
    handlers: {
      OPTIONS: async () => new Response(null, { status: 204, headers: CORS }),
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const tokenId = url.searchParams.get("token_id");
        if (!tokenId) {
          return Response.json({ error: "token_id required" }, { status: 400, headers: { ...CORS, "Content-Type": "application/json" } });
        }
        const cached = cache.get(tokenId);
        if (cached && Date.now() - cached.ts < TTL) {
          return Response.json(cached.payload, { headers: { ...CORS, "Content-Type": "application/json" } });
        }
        try {
          const r = await fetch(`https://clob.polymarket.com/book?token_id=${encodeURIComponent(tokenId)}`, {
            headers: { Accept: "application/json" },
          });
          if (!r.ok) {
            return Response.json({ error: `CLOB ${r.status}`, bids: [], asks: [] }, { status: 200, headers: { ...CORS, "Content-Type": "application/json" } });
          }
          const data = await r.json();
          cache.set(tokenId, { ts: Date.now(), payload: data });
          if (cache.size > 100) {
            const oldest = [...cache.entries()].sort((a, b) => a[1].ts - b[1].ts)[0];
            if (oldest) cache.delete(oldest[0]);
          }
          return Response.json(data, { headers: { ...CORS, "Content-Type": "application/json" } });
        } catch (e) {
          return Response.json({ error: String(e), bids: [], asks: [] }, { status: 200, headers: { ...CORS, "Content-Type": "application/json" } });
        }
      },
    },
  },
});
