import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { fetchPolymarketMarkets, type PolyMarket, formatUsdc } from "@/lib/polymarket";
import { useTrading, formatCents } from "@/lib/trading-store";
import { Star, StarOff, TrendingUp } from "lucide-react";

export const Route = createFileRoute("/")({
  component: HomePage,
  head: () => ({
    meta: [
      { title: "Polymarket Markets — PolyPaper" },
      { name: "description", content: "Browse real Polymarket UP/DOWN crypto markets with live orderbooks and paper trade them risk-free." },
    ],
  }),
});

const CATEGORIES = [
  { tag: "crypto", label: "All Crypto" },
  { tag: "crypto-prices", label: "Price Targets" },
  { tag: "bitcoin", label: "Bitcoin" },
  { tag: "ethereum", label: "Ethereum" },
];

function HomePage() {
  const [tag, setTag] = useState("crypto");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "watch" | "ending">("all");
  const { state, toggleWatch } = useTrading();

  const { data, isLoading, isFetching, error } = useQuery({
    queryKey: ["poly-markets", tag],
    queryFn: () => fetchPolymarketMarkets({ tag, limit: 200 }),
    refetchInterval: 60_000,
    staleTime: 30_000,
  });

  const markets = useMemo(() => {
    let list = data ?? [];
    if (search) {
      const q = search.toLowerCase();
      list = list.filter((m) => m.question.toLowerCase().includes(q));
    }
    if (filter === "watch") list = list.filter((m) => state.watchlist.includes(m.conditionId));
    if (filter === "ending") list = list.filter((m) => m.endMs - Date.now() < 7 * 86400_000);
    return list.sort((a, b) => b.volume24h - a.volume24h);
  }, [data, search, filter, state.watchlist]);

  return (
    <main className="mx-auto max-w-7xl px-4 py-6">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Polymarket Crypto</h1>
          <p className="text-sm text-muted-foreground">
            Live markets pulled from Polymarket. Paper-trade with realistic order books.
          </p>
        </div>
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search markets…"
          className="w-64 rounded-md border border-border bg-card px-3 py-1.5 text-sm focus:border-primary focus:outline-none"
        />
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        {CATEGORIES.map((c) => (
          <button
            key={c.tag}
            type="button"
            onClick={() => setTag(c.tag)}
            className={`rounded-md px-3 py-1.5 text-xs font-medium ${
              tag === c.tag ? "bg-primary text-primary-foreground" : "bg-card text-muted-foreground hover:bg-accent"
            }`}
          >
            {c.label}
          </button>
        ))}
        <div className="ml-auto flex gap-1 text-xs">
          {(["all", "watch", "ending"] as const).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFilter(f)}
              className={`rounded px-2.5 py-1 ${filter === f ? "bg-accent text-foreground" : "text-muted-foreground hover:bg-accent/40"}`}
            >
              {f === "all" ? "All" : f === "watch" ? "Watchlist" : "Ending <7d"}
            </button>
          ))}
        </div>
      </div>

      {error && <div className="mb-4 rounded border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-300">Failed to load markets.</div>}
      {isLoading ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 9 }).map((_, i) => (
            <div key={i} className="h-32 animate-pulse rounded-md border border-border bg-card" />
          ))}
        </div>
      ) : markets.length === 0 ? (
        <div className="rounded-md border border-border bg-card p-8 text-center text-sm text-muted-foreground">
          No markets found{search ? ` for "${search}"` : ""}.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {markets.map((m) => (
            <MarketCard key={m.conditionId} m={m} watched={state.watchlist.includes(m.conditionId)} onToggleWatch={() => toggleWatch(m.conditionId)} />
          ))}
        </div>
      )}

      {isFetching && !isLoading && (
        <div className="fixed bottom-4 right-4 rounded-full border border-border bg-card px-3 py-1.5 text-xs text-muted-foreground shadow-lg">
          Refreshing…
        </div>
      )}
    </main>
  );
}

function MarketCard({ m, watched, onToggleWatch }: { m: PolyMarket; watched: boolean; onToggleWatch: () => void }) {
  const yesPct = (m.yesPrice * 100).toFixed(0);
  const noPct = (m.noPrice * 100).toFixed(0);
  const timeLeft = m.endMs - Date.now();
  const days = Math.floor(timeLeft / 86400_000);
  const hours = Math.floor((timeLeft % 86400_000) / 3600_000);
  return (
    <Link
      to="/m/$slug"
      params={{ slug: m.slug }}
      className="group flex flex-col gap-3 rounded-md border border-border bg-card p-4 transition-colors hover:border-primary/50"
    >
      <div className="flex items-start gap-3">
        {m.image ? (
          <img src={m.image} alt="" className="h-10 w-10 flex-shrink-0 rounded object-cover" />
        ) : (
          <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded bg-muted text-muted-foreground">
            <TrendingUp className="h-5 w-5" />
          </div>
        )}
        <div className="min-w-0 flex-1">
          <div className="line-clamp-2 text-sm font-semibold leading-snug">{m.question}</div>
          {m.asset && (
            <div className="mt-1 flex items-center gap-2 text-[10px] text-muted-foreground">
              <span className="rounded bg-muted px-1.5 py-0.5 font-medium">{m.asset}</span>
              {m.targetPrice != null && <span className="num">${m.targetPrice.toLocaleString()}</span>}
              {m.direction && <span className="uppercase">{m.direction}</span>}
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={(e) => { e.preventDefault(); onToggleWatch(); }}
          className="text-muted-foreground hover:text-primary"
        >
          {watched ? <Star className="h-4 w-4 fill-primary text-primary" /> : <StarOff className="h-4 w-4" />}
        </button>
      </div>

      <div className="grid grid-cols-2 gap-1.5">
        <div className="rounded bg-emerald-500/10 p-2 text-center">
          <div className="text-[10px] uppercase tracking-wider text-emerald-300">YES</div>
          <div className="num text-base font-bold text-emerald-300">{yesPct}¢</div>
        </div>
        <div className="rounded bg-rose-500/10 p-2 text-center">
          <div className="text-[10px] uppercase tracking-wider text-rose-300">NO</div>
          <div className="num text-base font-bold text-rose-300">{noPct}¢</div>
        </div>
      </div>

      <div className="flex items-center justify-between text-[11px] text-muted-foreground">
        <span>Vol 24h <span className="num text-foreground">{formatUsdc(m.volume24h)}</span></span>
        <span>{timeLeft > 0 ? (days > 0 ? `${days}d ${hours}h` : `${hours}h`) : "ended"}</span>
      </div>
    </Link>
  );
}
