// Proxy: Polymarket Gamma API — list crypto UP/DOWN markets (active + closed).
import { createFileRoute } from "@tanstack/react-router";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Cache-Control": "public, max-age=20",
} as const;

// In-memory cache (per worker instance).
let cache: { ts: number; payload: unknown; key: string } | null = null;
const TTL = 25_000;

export const Route = createFileRoute("/api/public/poly/markets")({
  server: {
    handlers: {
      OPTIONS: async () => new Response(null, { status: 204, headers: CORS }),
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const closed = url.searchParams.get("closed") === "true";
        const limit = Math.min(parseInt(url.searchParams.get("limit") ?? "200", 10) || 200, 500);
        const tag = url.searchParams.get("tag") ?? "crypto-prices";
        const key = `${closed}:${limit}:${tag}`;

        if (cache && cache.key === key && Date.now() - cache.ts < TTL) {
          return Response.json(cache.payload, { headers: { ...CORS, "Content-Type": "application/json" } });
        }

        try {
          // Gamma markets endpoint — supports tag_slug filter for crypto.
          const params = new URLSearchParams({
            limit: String(limit),
            active: closed ? "false" : "true",
            closed: closed ? "true" : "false",
            order: closed ? "endDate" : "endDate",
            ascending: "false",
            tag_slug: tag,
          });
          const r = await fetch(`https://gamma-api.polymarket.com/markets?${params.toString()}`, {
            headers: { Accept: "application/json" },
          });
          if (!r.ok) {
            return Response.json({ error: `Polymarket ${r.status}`, markets: [] }, { status: 200, headers: { ...CORS, "Content-Type": "application/json" } });
          }
          const data = await r.json();
          const payload = { markets: data, fetchedAt: Date.now() };
          cache = { ts: Date.now(), payload, key };
          return Response.json(payload, { headers: { ...CORS, "Content-Type": "application/json" } });
        } catch (e) {
          return Response.json({ error: String(e), markets: [] }, { status: 200, headers: { ...CORS, "Content-Type": "application/json" } });
        }
      },
    },
  },
});
