import { createFileRoute, useSearch } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { ASSETS, DURATIONS, type Asset, type DurationKey } from "@/lib/markets";
import { MarketCard } from "@/components/MarketCard";
import { useStore } from "@/lib/store";
import { usePrices } from "@/lib/price-feed";
import { formatPrice } from "@/lib/markets";
import { BotRunnerUI } from "@/components/BotRunnerUI";
import { Search, RefreshCw } from "lucide-react";
import { PolymarketMarketCard } from "@/components/PolymarketMarketCard";
import { usePolymarketMarkets } from "@/hooks/usePolymarketMarkets";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Browse Markets — PolyPaper" },
      { name: "description", content: "Simulateur de marchés en temps réel avec carnet d'ordres, backtest d'algorithmes et leaderboard de bots." },
    ],
  }),
  component: Markets,
  validateSearch: (s: Record<string, unknown>) => ({
    tab: (s.tab as string) === "polymarket" ? "polymarket" : "synth",
  }),
});

const DURATION_TABS: { key: DurationKey | "ALL"; label: string }[] = [
  { key: "ALL", label: "Toutes périodes" },
  { key: "5m", label: "5 min" },
  { key: "15m", label: "15 min" },
  { key: "1h", label: "1 heure" },
  { key: "1d", label: "1 jour" },
];

function Markets() {
  const store = useStore();
  const prices = usePrices();
  const { tab } = Route.useSearch();
  const [activeTab, setActiveTab] = useState<"synth" | "polymarket">(tab as "synth" | "polymarket" ?? "synth");

  // Polymarket live
  const { markets: pmMarkets, loading: pmLoading, refresh: pmRefresh } = usePolymarketMarkets();
  const [pmSearch, setPmSearch] = useState("");
  const [pmSort, setPmSort] = useState<"volume" | "liquidity" | "expiry">("volume");

  const filteredPmMarkets = useMemo(() => {
    let list = pmMarkets;
    if (pmSearch) {
      const q = pmSearch.toLowerCase();
      list = list.filter((m) => m.question.toLowerCase().includes(q));
    }
    if (pmSort === "volume") list = [...list].sort((a, b) => b.volume24h - a.volume24h);
    else if (pmSort === "liquidity") list = [...list].sort((a, b) => b.liquidity - a.liquidity);
    else list = [...list].sort((a, b) => new Date(a.endDate).getTime() - new Date(b.endDate).getTime());
    return list;
  }, [pmMarkets, pmSearch, pmSort]);

  // Filtres
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedAsset, setSelectedAsset] = useState<Asset | "ALL">("ALL");
  const [selectedDuration, setSelectedDuration] = useState<DurationKey | "ALL">("ALL");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "OPEN" | "RESOLVED">("OPEN");
  const [sortBy, setSortBy] = useState<"ENDING_SOON" | "VOLUME" | "LIQUIDITY">("ENDING_SOON");

  // Récupérer tous les marchés du store
  const rawMarkets = Object.values(store.state.markets);

  const filteredMarkets = useMemo(() => {
    return rawMarkets
      .filter((m) => {
        // Filtre de recherche
        const assetMeta = ASSETS[m.asset as Asset];
        const matchesSearch =
          m.asset.toLowerCase().includes(searchTerm.toLowerCase()) ||
          (assetMeta && assetMeta.name.toLowerCase().includes(searchTerm.toLowerCase()));

        // Filtre d'actif
        const matchesAsset = selectedAsset === "ALL" || m.asset === selectedAsset;

        // Filtre de durée
        const matchesDuration = selectedDuration === "ALL" || m.duration === selectedDuration;

        // Filtre de statut
        let matchesStatus = true;
        if (statusFilter === "OPEN") {
          matchesStatus = m.status === "OPEN";
        } else if (statusFilter === "RESOLVED") {
          matchesStatus = m.status !== "OPEN";
        }

        return matchesSearch && matchesAsset && matchesDuration && matchesStatus;
      })
      .sort((a, b) => {
        // Tris
        if (sortBy === "VOLUME") {
          return b.volume24h - a.volume24h;
        }
        if (sortBy === "LIQUIDITY") {
          return b.liquidity - a.liquidity;
        }
        // Échéance imminente (par défaut)
        return a.endMs - b.endMs;
      });
  }, [rawMarkets, searchTerm, selectedAsset, selectedDuration, statusFilter, sortBy]);

  return (
    <main className="mx-auto max-w-7xl px-4 py-6 flex flex-col gap-6">
      {/* Hero section */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl text-foreground">
            Browse Prediction Markets
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Marchés synthétiques Binance ou vrais marchés Polymarket live — paper-trade sans risque.
          </p>
        </div>
        {/* Tab switcher */}
        <div className="flex rounded-xl border border-border bg-secondary/30 p-1 gap-1 self-start sm:self-auto">
          <button
            onClick={() => setActiveTab("synth")}
            className={`rounded-lg px-4 py-2 text-xs font-bold uppercase tracking-wider transition-all ${
              activeTab === "synth"
                ? "bg-background text-foreground shadow"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Synthétique
          </button>
          <button
            onClick={() => setActiveTab("polymarket")}
            className={`rounded-lg px-4 py-2 text-xs font-bold uppercase tracking-wider transition-all ${
              activeTab === "polymarket"
                ? "bg-primary text-primary-foreground shadow"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Polymarket Live
          </button>
        </div>
      </div>

      {/* ─── Vue Synthétique ─── */}
      {activeTab === "synth" && (
        <>
          {/* Ruban des prix en direct */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {(Object.keys(ASSETS) as Asset[]).map((a) => {
              const tick = prices[a];
              const meta = ASSETS[a];
              const isSelected = selectedAsset === a;
              return (
                <button
                  key={a}
                  onClick={() => setSelectedAsset(isSelected ? "ALL" : a)}
                  className={`flex items-center justify-between rounded-xl border p-3 text-left transition-all duration-300 ${
                    isSelected
                      ? "border-primary bg-primary/5 shadow-md shadow-primary/5"
                      : "border-border bg-[#0b0c10] hover:border-border/80 hover:bg-[#0c0e14]"
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <div
                      className="h-8 w-8 rounded-lg flex items-center justify-center text-xs font-bold text-white shadow-inner"
                      style={{ background: meta.color }}
                    >
                      {a[0]}
                    </div>
                    <div>
                      <div className="text-[10px] uppercase font-bold text-muted-foreground">{meta.name}</div>
                      <div className="num text-sm font-extrabold text-foreground mt-0.5">
                        {tick ? `$${formatPrice(tick.price)}` : "…"}
                      </div>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Barre de Recherche et Filtres */}
          <div className="flex flex-col md:flex-row gap-3 bg-[#0b0c10] border border-border p-4 rounded-xl">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
              <input
                type="text"
                placeholder="Rechercher un actif (ex: BTC, Bitcoin)..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full bg-background border border-border rounded-lg pl-9 pr-4 py-2 text-sm text-foreground placeholder-muted-foreground outline-none focus:border-primary transition-colors"
              />
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex bg-secondary p-1 rounded-lg">
                {DURATION_TABS.map((d) => (
                  <button
                    key={d.key}
                    onClick={() => setSelectedDuration(d.key)}
                    className={`rounded-md px-3 py-1 text-xs font-semibold transition-all ${
                      selectedDuration === d.key
                        ? "bg-background text-foreground shadow"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {d.label}
                  </button>
                ))}
              </div>
              <div className="h-5 w-px bg-border/60" />
              <select
                value={statusFilter}
                onChange={(e: any) => setStatusFilter(e.target.value)}
                className="bg-background border border-border rounded-lg px-3 py-2 text-xs font-semibold text-foreground outline-none cursor-pointer hover:border-border/80"
              >
                <option value="OPEN">Marchés Ouverts</option>
                <option value="RESOLVED">Marchés Résolus</option>
                <option value="ALL">Tous les statuts</option>
              </select>
              <select
                value={sortBy}
                onChange={(e: any) => setSortBy(e.target.value)}
                className="bg-background border border-border rounded-lg px-3 py-2 text-xs font-semibold text-foreground outline-none cursor-pointer hover:border-border/80"
              >
                <option value="ENDING_SOON">Échéance Proche</option>
                <option value="VOLUME">Volume (24h)</option>
                <option value="LIQUIDITY">Liquidité</option>
              </select>
            </div>
          </div>

          {/* Grille de Marchés Synthétiques */}
          <div>
            <div className="mb-3 flex items-center justify-between text-xs font-semibold text-muted-foreground px-1">
              <span>{filteredMarkets.length} marchés correspondants</span>
              {selectedAsset !== "ALL" && (
                <button
                  onClick={() => setSelectedAsset("ALL")}
                  className="text-primary hover:underline text-[10px] uppercase font-bold"
                >
                  Effacer le filtre {selectedAsset} ✕
                </button>
              )}
            </div>
            {filteredMarkets.length === 0 ? (
              <div className="text-center text-muted-foreground/60 py-20 border border-dashed border-border/40 rounded-xl bg-[#0b0c10]">
                Aucun marché actif ne correspond aux critères de filtres actuels.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {filteredMarkets.map((m) => (
                  <MarketCard key={m.id} marketId={m.id} />
                ))}
              </div>
            )}
          </div>
        </>
      )}

      {/* ─── Vue Polymarket Live ─── */}
      {activeTab === "polymarket" && (
        <div className="flex flex-col gap-4">
          {/* Barre recherche + tri */}
          <div className="flex flex-col md:flex-row gap-3 bg-[#0b0c10] border border-border p-4 rounded-xl">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
              <input
                type="text"
                placeholder="Rechercher un marché Polymarket…"
                value={pmSearch}
                onChange={(e) => setPmSearch(e.target.value)}
                className="w-full bg-background border border-border rounded-lg pl-9 pr-4 py-2 text-sm text-foreground placeholder-muted-foreground outline-none focus:border-primary transition-colors"
              />
            </div>
            <div className="flex items-center gap-2">
              <select
                value={pmSort}
                onChange={(e: any) => setPmSort(e.target.value)}
                className="bg-background border border-border rounded-lg px-3 py-2 text-xs font-semibold text-foreground outline-none cursor-pointer"
              >
                <option value="volume">Volume 24h</option>
                <option value="liquidity">Liquidité</option>
                <option value="expiry">Expiration</option>
              </select>
              <button
                onClick={pmRefresh}
                className="rounded-lg border border-border bg-background p-2 hover:bg-secondary transition-colors"
                title="Rafraîchir"
              >
                <RefreshCw className={`h-4 w-4 text-muted-foreground ${pmLoading ? "animate-spin" : ""}`} />
              </button>
            </div>
          </div>

          {/* Compteur */}
          <div className="text-xs font-semibold text-muted-foreground px-1">
            {pmLoading && filteredPmMarkets.length === 0
              ? "Chargement des marchés Polymarket…"
              : `${filteredPmMarkets.length} marchés Polymarket actifs`
            }
          </div>

          {/* Skeletons pendant le chargement */}
          {pmLoading && filteredPmMarkets.length === 0 && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {Array.from({ length: 8 }).map((_, i) => (
                <div key={i} className="rounded-xl border border-border bg-[#0b0c10] overflow-hidden animate-pulse">
                  <div className="h-24 bg-secondary/40" />
                  <div className="p-4 flex flex-col gap-3">
                    <div className="h-8 rounded bg-secondary/40" />
                    <div className="grid grid-cols-2 gap-2">
                      <div className="h-14 rounded-lg bg-secondary/30" />
                      <div className="h-14 rounded-lg bg-secondary/30" />
                    </div>
                    <div className="h-4 rounded bg-secondary/20" />
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Grille marchés Polymarket */}
          {!pmLoading || filteredPmMarkets.length > 0 ? (
            filteredPmMarkets.length === 0 ? (
              <div className="text-center text-muted-foreground/60 py-20 border border-dashed border-border/40 rounded-xl bg-[#0b0c10]">
                Aucun marché Polymarket ne correspond à la recherche.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {filteredPmMarkets.map((m) => (
                  <PolymarketMarketCard key={m.id} market={m} />
                ))}
              </div>
            )
          ) : null}
        </div>
      )}

      {/* ─── Vue Synthétique (cachée quand Polymarket actif) ─── */}
      {activeTab === "synth" && (
        <>
          {/* Leaderboard & Backtesting Panel */}
          <div className="mt-4">
            <BotRunnerUI />
          </div>
        </>
      )}
    </main>
  );
}
