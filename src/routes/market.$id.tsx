import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ArrowLeft, TrendingDown, TrendingUp, RefreshCw, Play, Square, FastForward } from "lucide-react";
import { ASSETS, DURATIONS, formatCountdown, formatPrice, parseMarketId, type Asset } from "@/lib/markets";
import { liveUpCents, useStore, formatUsd } from "@/lib/store";
import { useHistory, usePrice } from "@/lib/price-feed";
import { PriceChart } from "@/components/PriceChart";
import { TradePanel } from "@/components/TradePanel";
import { OrderBook } from "@/components/OrderBook";
import { LiveActivity } from "@/components/LiveActivity";

export const Route = createFileRoute("/market/$id")({
  head: ({ params }) => ({
    meta: [{ title: `${params.id} — PolyPaper Terminal` }],
  }),
  component: MarketPage,
  notFoundComponent: () => (
    <div className="p-10 text-center text-muted-foreground bg-[#0c0e12] min-h-screen flex flex-col justify-center items-center gap-4">
      <span>Marché non trouvé.</span>
      <Link to="/" className="text-primary underline font-bold uppercase text-xs">Retourner à l'accueil</Link>
    </div>
  ),
  errorComponent: ({ error }) => (
    <div className="p-10 text-center text-destructive bg-[#0c0e12] min-h-screen flex justify-center items-center">
      {error.message}
    </div>
  ),
  loader: ({ params }) => {
    const parsed = parseMarketId(params.id);
    if (!parsed) throw notFound();
    return parsed;
  },
});

function MarketPage() {
  const { id } = Route.useParams();
  const parsed = parseMarketId(id)!;
  const { asset, duration, startMs } = parsed;
  const endMs = startMs + DURATIONS[duration].ms;
  const meta = ASSETS[asset];

  // Flux de prix temps réel Binance
  const tick = usePrice(asset);
  const history = useHistory(id, tick);

  const store = useStore();
  const [, force] = useState(0);

  // Replay speed configuration
  const [replaySpeed, setReplaySpeed] = useState<number>(1.0);

  useEffect(() => {
    const t = setInterval(() => force((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);

  // S'assurer que le marché est capturé par le store
  useEffect(() => {
    if (!store.isReplaying && Date.now() >= startMs && tick) {
      // appeler ensureSnapshot pour capturer le prix cible
      // Notre store réécrit gère cela automatiquement dans le subscribe.
    }
  }, [id, startMs, tick, store]);

  const m = store.state.markets[id];
  const now = Date.now();

  const open = m ? m.status === "OPEN" : now >= startMs && now < endMs;
  const upcoming = now < startMs;
  const ended = m ? m.status !== "OPEN" : now >= endMs;

  const currentPrice = store.isReplaying && store.replayFrame
    ? store.replayFrame.currentPrice
    : m?.currentPrice ?? tick?.price ?? null;

  const priceToBeat = m?.priceToBeat ?? null;
  const upCents = currentPrice && priceToBeat !== null
    ? liveUpCents({ asset, currentPrice, priceToBeat, endMs })
    : m?.outcome === "UP" ? 100 : m?.outcome === "DOWN" ? 0 : 50;

  const countdown = formatCountdown(open ? endMs - now : upcoming ? startMs - now : 0);
  const diff = currentPrice && priceToBeat ? currentPrice - priceToBeat : null;
  const diffPct = currentPrice && priceToBeat ? ((currentPrice - priceToBeat) / priceToBeat) * 100 : null;

  const myPositions = store.state.positions.filter((p) => p.marketId === id);
  
  // Dans le nouveau store, les ordres passés ou fermés sont stockés dans orders
  const myOrders = store.state.orders.filter(
    (o) => o.marketId === id && (o.status === "OPEN" || o.status === "PARTIALLY_FILLED")
  );
  
  const myTrades = store.state.trades.filter((t) => t.marketId === id);

  // Obtenir le dernier prix traité
  const recentTrades = store.state.trades.filter((t) => t.marketId === id);
  const lastTradePrice = recentTrades.length > 0 ? recentTrades[0].priceCents : null;

  // Fonctions de Replay
  function handleToggleReplay() {
    if (store.isReplaying) {
      store.stopReplayMode();
    } else {
      store.startReplayMode(id, replaySpeed);
    }
  }

  function handleSpeedChange(speed: number) {
    setReplaySpeed(speed);
    if (store.isReplaying) {
      store.startReplayMode(id, speed);
    }
  }

  return (
    <main className="mx-auto max-w-7xl px-4 py-6 flex flex-col gap-4">
      {/* Navigation et Badge Replay */}
      <div className="flex items-center justify-between">
        <Link to="/" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground transition-colors">
          <ArrowLeft className="h-4 w-4" /> Parcourir les marchés
        </Link>
        {store.isReplaying && (
          <div className="flex items-center gap-1.5 rounded-full bg-amber-500/10 border border-amber-500/20 px-3 py-1 text-xs font-bold text-amber-500 animate-pulse">
            <span className="h-2 w-2 rounded-full bg-amber-500" />
            MODE REPLAY HISTORIQUE
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* Colonne Principale (Graphique & Infos) */}
        <div className="lg:col-span-2 flex flex-col gap-4">
          <div className="rounded-xl border border-border bg-[#0b0c10] p-5">
            {/* Titre et compte à rebours */}
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border/40 pb-4">
              <div className="flex items-center gap-3">
                <div
                  className="flex h-12 w-12 items-center justify-center rounded-xl text-lg font-black text-white"
                  style={{ background: meta.color }}
                >
                  {asset[0]}
                </div>
                <div>
                  <h1 className="text-xl font-bold leading-tight text-foreground">{meta.name} Up or Down</h1>
                  <div className="text-xs text-muted-foreground mt-0.5">
                    {new Date(startMs).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                    {" – "}
                    {new Date(endMs).toLocaleString([], { hour: "2-digit", minute: "2-digit" })}
                  </div>
                </div>
              </div>
              <div className="text-right">
                <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-mono">
                  {upcoming ? "Débute dans" : open ? "Ferme dans" : "Résolu"}
                </div>
                <div className="num text-2xl font-extrabold text-primary">
                  {ended ? "——" : countdown.total}
                </div>
              </div>
            </div>

            {/* Statistiques clés */}
            <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4 border-b border-border/40 pb-4">
              <Stat label="Prix cible (to beat)" value={priceToBeat ? `$${formatPrice(priceToBeat)}` : upcoming ? "En attente" : "…"} />
              <Stat
                label="Prix actuel"
                value={currentPrice ? `$${formatPrice(currentPrice)}` : "…"}
                accent={diff == null ? undefined : diff >= 0 ? "up" : "down"}
                sub={diffPct != null ? `${diffPct >= 0 ? "▲" : "▼"} ${Math.abs(diffPct).toFixed(3)}%` : undefined}
              />
              <Stat label="Achat UP" value={`${upCents}¢`} accent="up" />
              <Stat label="Achat DOWN" value={`${100 - upCents}¢`} accent="down" />
            </div>

            {/* Zone de Replay Historique */}
            <div className="mt-3 bg-secondary/20 border border-border/30 rounded-lg p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2">
                <button
                  onClick={handleToggleReplay}
                  className={`flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-bold transition-all ${
                    store.isReplaying
                      ? "bg-red-500 text-white hover:bg-red-600"
                      : "bg-primary text-primary-foreground hover:brightness-110"
                  }`}
                >
                  {store.isReplaying ? (
                    <>
                      <Square className="h-3.5 w-3.5 fill-current" /> Arrêter le Replay
                    </>
                  ) : (
                    <>
                      <Play className="h-3.5 w-3.5 fill-current" /> Rejouer ce marché
                    </>
                  )}
                </button>
                <span className="text-muted-foreground/80 font-sans">
                  {store.isReplaying ? "Lecture des données enregistrées..." : "Permet de rejouer tick-by-tick le carnet."}
                </span>
              </div>

              {/* Vitesse du replay */}
              <div className="flex items-center gap-1">
                <span className="text-[10px] uppercase font-bold text-muted-foreground mr-1.5 flex items-center gap-1">
                  <FastForward className="h-3.5 w-3.5" /> Vitesse
                </span>
                {[0.5, 1.0, 2.0, 5.0, 10.0].map((spd) => (
                  <button
                    key={spd}
                    onClick={() => handleSpeedChange(spd)}
                    className={`rounded px-2 py-1 text-xs font-mono font-bold transition-all ${
                      replaySpeed === spd ? "bg-secondary text-foreground border border-border" : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {spd}x
                  </button>
                ))}
              </div>
            </div>

            {/* Graphique principal */}
            <div className="mt-4">
              <PriceChart data={history} priceToBeat={priceToBeat} startMs={startMs} endMs={endMs} color={meta.color} />
            </div>

            {/* Indicateur de Résolution */}
            {m?.status !== "OPEN" && m?.outcome && (
              <div className={`mt-4 flex items-center justify-between rounded-xl p-4 text-sm font-semibold border ${
                m.outcome === "UP"
                  ? "bg-emerald-950/10 border-emerald-500/20 text-emerald-500"
                  : "bg-red-950/10 border-red-500/20 text-red-500"
              }`}>
                <span className="flex items-center gap-2">
                  {m.outcome === "UP" ? <TrendingUp className="h-4 w-4" /> : <TrendingDown className="h-4 w-4" />}
                  MARCHÉ RÉSOLU : {m.outcome}
                </span>
                <span className="num font-mono text-xs text-muted-foreground">
                  Final ${formatPrice(m.finalPrice!)} vs cible ${formatPrice(m.priceToBeat!)}
                </span>
              </div>
            )}
          </div>

          {/* Vos Activités et Ordres Ouverts */}
          {(myPositions.length > 0 || myOrders.length > 0 || myTrades.length > 0) && (
            <div className="rounded-xl border border-border bg-[#0b0c10] p-5 flex flex-col gap-4 text-xs font-sans">
              <h2 className="text-sm font-bold border-b border-border/50 pb-2 text-foreground">
                Votre Activité sur ce Marché
              </h2>

              {/* Positions Actives */}
              {myPositions.length > 0 && (
                <div>
                  <h3 className="text-[10px] uppercase font-bold text-muted-foreground mb-2">Positions Actives</h3>
                  <div className="flex flex-col gap-2">
                    {myPositions.map((p) => {
                      const livePrice = p.outcome === "UP" ? upCents : 100 - upCents;
                      const value = Math.round(p.shares * livePrice);
                      const pnl = value - p.totalCostCents;
                      const isPositive = pnl >= 0;

                      return (
                        <div key={p.outcome} className="flex items-center justify-between rounded-lg bg-secondary/30 border border-border/40 px-3 py-2.5 font-mono">
                          <div className="flex items-center gap-2">
                            <span className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                              p.outcome === "UP" 
                                ? "bg-[color:var(--up)] text-[color:var(--up-foreground)]" 
                                : "bg-[color:var(--down)] text-[color:var(--down-foreground)]"
                            }`}>
                              {p.outcome}
                            </span>
                            <span className="text-muted-foreground">
                              {p.shares.toFixed(2)} parts × {p.avgPriceCents}¢ (Coût: {formatUsd(p.totalCostCents)})
                            </span>
                          </div>
                          <div className="flex items-center gap-3 text-right">
                            <div className="flex flex-col">
                              <span className="text-foreground font-bold">{formatUsd(value)}</span>
                              <span className={`text-[10px] font-bold ${isPositive ? "text-emerald-500" : "text-red-500"}`}>
                                {isPositive ? "+" : ""}{formatUsd(pnl)} ({((pnl / p.totalCostCents) * 100).toFixed(1)}%)
                              </span>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Ordres Ouverts (Limit) */}
              {myOrders.length > 0 && (
                <div>
                  <h3 className="text-[10px] uppercase font-bold text-muted-foreground mb-2">Ordres Ouverts</h3>
                  <div className="flex flex-col gap-2">
                    {myOrders.map((o) => (
                      <div key={o.id} className="flex items-center justify-between rounded-lg bg-secondary/20 border border-border/30 px-3 py-2 font-mono">
                        <div className="flex items-center gap-2">
                          <span className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                            o.side === "BUY" ? "bg-emerald-950/20 text-emerald-500" : "bg-red-950/20 text-red-500"
                          }`}>
                            {o.side}
                          </span>
                          <span className="font-bold text-foreground">{o.outcome}</span>
                          <span className="text-muted-foreground">
                            {o.remainingShares.toFixed(0)}/{o.shares.toFixed(0)} parts @ {o.priceCents}¢
                          </span>
                        </div>
                        <button
                          onClick={() => store.cancelOrder(o.id)}
                          className="rounded bg-red-500/10 border border-red-500/20 hover:bg-red-500 hover:text-white transition-all px-2.5 py-1 text-[10px] font-bold text-red-500 uppercase font-sans"
                        >
                          Annuler
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Panneaux Latéraux (Ticket, Carnet & Activité) */}
        <aside className="flex flex-col gap-4">
          {/* Ticket d'ordre */}
          <TradePanel
            marketId={id}
            upCents={upCents}
            marketOpen={open && currentPrice !== null && priceToBeat !== null}
            balanceCents={store.state.balanceCents}
          />

          {/* Carnet d'ordres */}
          <OrderBook
            marketId={id}
            outcome="UP" // On affiche le carnet pour l'outcome UP (DOWN est le miroir exact)
            lastTradePriceCents={lastTradePrice}
          />

          {/* Activité live */}
          <LiveActivity marketId={id} />
        </aside>
      </div>
    </main>
  );
}

function Stat({ label, value, sub, accent }: { label: string; value: string; sub?: string; accent?: "up" | "down" }) {
  return (
    <div className="flex flex-col gap-1 font-mono">
      <div className="text-[9px] uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className={`text-base font-extrabold ${
        accent === "up" ? "text-[color:var(--up)]" : accent === "down" ? "text-[color:var(--down)]" : "text-foreground"
      }`}>
        {value}
      </div>
      {sub && (
        <div className={`text-[10px] font-bold ${
          accent === "up" ? "text-[color:var(--up)]" : accent === "down" ? "text-[color:var(--down)]" : "text-muted-foreground"
        }`}>
          {sub}
        </div>
      )}
    </div>
  );
}
