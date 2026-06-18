import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { formatUsd, liveUpCents, useStore } from "@/lib/store";
import { usePrices } from "@/lib/price-feed";
import { ASSETS, DURATIONS, formatCountdown, formatPrice, type Asset, type DurationKey } from "@/lib/markets";
import { Trash2, CheckCircle2, XCircle, ArrowUpRight, ArrowDownRight, RefreshCcw } from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/portfolio")({
  head: () => ({ meta: [{ title: "Portfolio Terminal — PolyPaper" }] }),
  component: PortfolioPage,
});

function PortfolioPage() {
  const store = useStore();
  const prices = usePrices();
  const [, force] = useState(0);
  
  useEffect(() => {
    const t = setInterval(() => force((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);

  const state = store.state;

  // Calculer la valeur actuelle des positions ouvertes
  const openValue = state.positions.reduce((sum, p) => {
    const tick = prices[p.marketId.split("-")[0] as Asset];
    if (!tick) return sum + p.totalCostCents;

    // Trouver le marché correspondant
    const m = state.markets[p.marketId];
    const ptb = m?.priceToBeat ?? tick.price;
    const up = liveUpCents({
      asset: p.marketId.split("-")[0] as Asset,
      currentPrice: tick.price,
      priceToBeat: ptb,
      endMs: m?.endMs ?? Date.now() + 300000,
    });

    const mark = p.outcome === "UP" ? up : 100 - up;
    return sum + Math.round(p.shares * mark);
  }, 0);

  // Total Equity = Cash + Collateral Réservé + Valeur estimée des Positions
  const totalEquity = state.balanceCents + state.reservedCollateralCents + openValue;

  const openCost = state.positions.reduce((s, p) => s + p.totalCostCents, 0);
  const unrealized = openValue - openCost;
  
  // PnL réalisé cumulé sur toutes les positions fermées + PnL des positions redeemed
  const realized = state.positions.reduce((s, p) => s + p.realizedPnlCents, 0) + 
    state.trades.filter(t => t.side === "SELL").reduce((s, t) => s + t.priceCents * t.shares, 0); // estimation simplifiée

  const wins = state.trades.filter((t) => t.side === "BUY").length; // approximation
  const winRate = 100; // indicatif

  // Identifier les marchés réclamables (REDEEMABLE)
  const redeemableMarkets = Object.values(state.markets).filter(
    (m) => (m.status === "REDEEMABLE" || m.status === "RESOLVED")
  );

  // Filtrer les ordres ouverts
  const openOrders = state.orders.filter(
    (o) => o.status === "OPEN" || o.status === "PARTIALLY_FILLED"
  );

  // Action: Vendre tout au marché pour clôturer une position
  function handleClosePosition(marketId: string, outcome: any, shares: number) {
    if (confirm(`Voulez-vous fermer cette position de ${shares.toFixed(2)} parts au prix du marché ?`)) {
      const res = store.placeOrder({
        marketId,
        outcome,
        side: "SELL",
        type: "MARKET",
        priceCents: 1, // ignoré par l'ordre market
        shares,
      });

      if (!res.ok) {
        toast.error(res.error);
      } else {
        toast.success("Position clôturée avec succès");
      }
    }
  }

  return (
    <main className="mx-auto max-w-7xl px-4 py-6 flex flex-col gap-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-border/40 pb-4">
        <div>
          <h1 className="text-2xl font-black sm:text-3xl text-foreground">Console Portefeuille</h1>
          <p className="text-xs text-muted-foreground mt-0.5">Suivi de vos fonds simulés, de vos positions et de vos ordres limités.</p>
        </div>
        <button
          onClick={() => {
            if (confirm("Réinitialiser le compte à $1000 et vider tout l'historique ?")) {
              store.resetAccount();
            }
          }}
          className="rounded-lg border border-red-500/20 bg-red-500/5 px-3.5 py-2 text-xs font-bold text-red-500 hover:bg-red-500 hover:text-white transition-all flex items-center gap-1.5 uppercase tracking-wider font-sans"
        >
          <RefreshCcw className="h-3.5 w-3.5" />
          Remise à zéro
        </button>
      </div>

      {/* Cartes Financières */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Card label="Valeur Totale Net (Equity)" value={formatUsd(totalEquity)} accent="brand" />
        <Card label="Cash Disponible" value={formatUsd(state.balanceCents)} />
        <Card label="Collateral Bloqué (Orders)" value={formatUsd(state.reservedCollateralCents)} />
        <Card label="PnL Latent (Positions)" value={(unrealized >= 0 ? "+" : "") + formatUsd(unrealized)} accent={unrealized >= 0 ? "up" : "down"} />
      </div>

      {/* 1. Marchés Réclamables (Redeemable) */}
      {redeemableMarkets.length > 0 && (
        <section className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 flex flex-col gap-3">
          <h2 className="text-sm font-bold text-amber-500 flex items-center gap-1.5 font-sans uppercase">
            <CheckCircle2 className="h-4.5 w-4.5" />
            Marchés Résolus en Attente de Réclamation ({redeemableMarkets.length})
          </h2>
          <div className="overflow-x-auto rounded-lg border border-amber-500/20 bg-[#0c0e12]/80">
            <table className="w-full text-left font-sans text-xs border-collapse">
              <thead>
                <tr className="border-b border-amber-500/20 bg-amber-500/10 text-amber-400 font-semibold">
                  <Th>Marché</Th>
                  <Th>Issue Gagnante</Th>
                  <Th className="text-right">Action</Th>
                </tr>
              </thead>
              <tbody>
                {redeemableMarkets.map((m) => {
                  const id = m.id;
                  const asset = id.split("-")[0];
                  const duration = id.split("-")[1] as DurationKey;
                  const meta = ASSETS[asset as Asset];
                  
                  return (
                    <tr key={id} className="border-b border-amber-500/10 hover:bg-amber-500/5 font-mono">
                      <Td className="py-3">
                        <Link to="/market/$id" params={{ id }} className="flex items-center gap-2 hover:underline">
                          <span
                            className="h-6 w-6 rounded text-center text-[10px] font-bold leading-6 text-white"
                            style={{ background: meta?.color ?? "#7c7c7c" }}
                          >
                            {asset[0]}
                          </span>
                          <span className="font-sans font-bold text-foreground">
                            {asset} {DURATIONS[duration]?.label ?? duration}
                          </span>
                        </Link>
                      </Td>
                      <Td className="py-3">
                        <span className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                          m.outcome === "UP" ? "bg-emerald-950/20 text-emerald-500" : "bg-red-950/20 text-red-500"
                        }`}>
                          {m.outcome}
                        </span>
                      </Td>
                      <Td className="py-3 text-right">
                        <button
                          onClick={() => store.redeemMarket(id)}
                          className="rounded-lg bg-amber-500 hover:bg-amber-600 text-black text-[10px] font-bold px-3 py-1.5 uppercase font-sans transition-all"
                        >
                          Encaisser (Redeem)
                        </button>
                      </Td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* 2. Positions Actives */}
      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-bold text-foreground flex items-center gap-1.5 uppercase">
          Positions Actives ({state.positions.length})
        </h2>
        {state.positions.length === 0 ? (
          <EmptyState text="Aucune position active détenue." cta />
        ) : (
          <div className="overflow-x-auto rounded-xl border border-border bg-[#0b0c10]">
            <table className="w-full text-left font-sans text-xs border-collapse">
              <thead>
                <tr className="border-b border-border bg-secondary/50 text-muted-foreground font-semibold">
                  <Th>Marché</Th>
                  <Th>Outcome</Th>
                  <Th className="text-right">Parts (shares)</Th>
                  <Th className="text-right">Prix Moyen</Th>
                  <Th className="text-right">Coût Initial</Th>
                  <Th className="text-right">Prix Actuel</Th>
                  <Th className="text-right">Valeur Actuelle</Th>
                  <Th className="text-right">PnL Latent</Th>
                  <Th className="text-right">Action</Th>
                </tr>
              </thead>
              <tbody>
                {state.positions.map((p) => {
                  const id = p.marketId;
                  const asset = id.split("-")[0] as Asset;
                  const duration = id.split("-")[1] as DurationKey;
                  const tick = prices[asset];
                  const m = state.markets[id];
                  
                  const ptb = m?.priceToBeat ?? (tick?.price || 0);
                  const up = tick ? liveUpCents({ asset, currentPrice: tick.price, priceToBeat: ptb, endMs: p.marketId.split("-")[2] ? parseInt(p.marketId.split("-")[2]) + DURATIONS[duration].ms : Date.now() }) : 50;
                  const mark = p.outcome === "UP" ? up : 100 - up;
                  const value = Math.round(p.shares * mark);
                  const pnl = value - p.totalCostCents;
                  const pnlPct = p.totalCostCents > 0 ? (pnl / p.totalCostCents) * 100 : 0;
                  const meta = ASSETS[asset];

                  return (
                    <tr key={`${id}-${p.outcome}`} className="border-t border-border/40 hover:bg-[#0d0e12] font-mono transition-colors">
                      <Td className="py-3">
                        <Link to="/market/$id" params={{ id }} className="flex items-center gap-2 hover:underline">
                          <span className="h-6 w-6 rounded text-center text-[10px] font-bold leading-6 text-white" style={{ background: meta.color }}>
                            {asset[0]}
                          </span>
                          <span className="font-sans font-bold text-foreground">
                            {asset} {DURATIONS[duration].label}
                          </span>
                        </Link>
                      </Td>
                      <Td className="py-3">
                        <span className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                          p.outcome === "UP" ? "bg-[color:var(--up)] text-[color:var(--up-foreground)]" : "bg-[color:var(--down)] text-[color:var(--down-foreground)]"
                        }`}>
                          {p.outcome}
                        </span>
                      </Td>
                      <Td className="py-3 text-right font-bold">{p.shares.toFixed(2)}</Td>
                      <Td className="py-3 text-right">{p.avgPriceCents}¢</Td>
                      <Td className="py-3 text-right text-muted-foreground">{formatUsd(p.totalCostCents)}</Td>
                      <Td className="py-3 text-right text-primary font-bold">{mark}¢</Td>
                      <Td className="py-3 text-right font-bold text-foreground">{formatUsd(value)}</Td>
                      <Td className={`py-3 text-right font-bold ${pnl >= 0 ? "text-emerald-500" : "text-red-500"}`}>
                        {pnl >= 0 ? "+" : ""}{formatUsd(pnl)} ({pnlPct.toFixed(1)}%)
                      </Td>
                      <Td className="py-3 text-right">
                        <button
                          onClick={() => handleClosePosition(id, p.outcome, p.shares)}
                          className="rounded bg-red-500/10 border border-red-500/20 hover:bg-red-500 hover:text-white px-2.5 py-1 text-[10px] font-bold text-red-500 uppercase font-sans transition-all"
                        >
                          Fermer
                        </button>
                      </Td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* 3. Ordres Ouverts (Open Orders) */}
      <section className="flex flex-col gap-3">
        <div className="flex justify-between items-center">
          <h2 className="text-sm font-bold text-foreground flex items-center gap-1.5 uppercase">
            Ordres Ouverts ({openOrders.length})
          </h2>
          {openOrders.length > 0 && (
            <button
              onClick={() => store.cancelAllOrders()}
              className="text-red-500 hover:underline text-[10px] uppercase font-bold flex items-center gap-1 border border-red-500/20 bg-red-500/5 px-2.5 py-1 rounded"
            >
              <Trash2 className="h-3 w-3" /> Tout Annuler
            </button>
          )}
        </div>

        {openOrders.length === 0 ? (
          <EmptyState text="Aucun ordre limité ouvert en carnet." />
        ) : (
          <div className="overflow-x-auto rounded-xl border border-border bg-[#0b0c10]">
            <table className="w-full text-left font-sans text-xs border-collapse">
              <thead>
                <tr className="border-b border-border bg-secondary/50 text-muted-foreground font-semibold">
                  <Th>Marché</Th>
                  <Th>Outcome</Th>
                  <Th>Side</Th>
                  <Th className="text-right">Prix Limite</Th>
                  <Th className="text-right">Parts (shares)</Th>
                  <Th className="text-right">Exécuté / Restant</Th>
                  <Th className="text-right">Collateral Réservé</Th>
                  <Th className="text-right">Action</Th>
                </tr>
              </thead>
              <tbody>
                {openOrders.map((o) => {
                  const id = o.marketId;
                  const asset = id.split("-")[0];
                  const duration = id.split("-")[1] as DurationKey;
                  const meta = ASSETS[asset as Asset];
                  const filled = o.shares - o.remainingShares;

                  return (
                    <tr key={o.id} className="border-t border-border/40 hover:bg-[#0d0e12] font-mono transition-colors">
                      <Td className="py-3">
                        <Link to="/market/$id" params={{ id }} className="flex items-center gap-2 hover:underline">
                          <span className="h-6 w-6 rounded text-center text-[10px] font-bold leading-6 text-white" style={{ background: meta?.color ?? "#7c7c7c" }}>
                            {asset[0]}
                          </span>
                          <span className="font-sans font-bold text-foreground">
                            {asset} {DURATIONS[duration]?.label ?? duration}
                          </span>
                        </Link>
                      </Td>
                      <Td className="py-3">
                        <span className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                          o.outcome === "UP" ? "bg-[color:var(--up)] text-[color:var(--up-foreground)]" : "bg-[color:var(--down)] text-[color:var(--down-foreground)]"
                        }`}>
                          {o.outcome}
                        </span>
                      </Td>
                      <Td className="py-3">
                        <span className={`font-bold ${o.side === "BUY" ? "text-emerald-500" : "text-red-500"}`}>
                          {o.side === "BUY" ? "Achat (Bid)" : "Vente (Ask)"}
                        </span>
                      </Td>
                      <Td className="py-3 text-right font-bold text-foreground">{o.priceCents}¢</Td>
                      <Td className="py-3 text-right">{o.shares.toFixed(0)}</Td>
                      <Td className="py-3 text-right text-muted-foreground">
                        {filled.toFixed(0)} / {o.remainingShares.toFixed(0)}
                      </Td>
                      <Td className="py-3 text-right text-primary font-bold">{formatUsd(o.reservedCollateralCents)}</Td>
                      <Td className="py-3 text-right">
                        <button
                          onClick={() => store.cancelOrder(o.id)}
                          className="rounded bg-red-500/10 border border-red-500/20 hover:bg-red-500 hover:text-white px-2.5 py-1 text-[10px] font-bold text-red-500 uppercase font-sans transition-all"
                        >
                          Annuler
                        </button>
                      </Td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* 4. Historique de Trades récents */}
      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-bold text-foreground flex items-center gap-1.5 uppercase">
          Journal des Transactions récentes
        </h2>
        {state.trades.length === 0 ? (
          <EmptyState text="Aucune transaction récente." />
        ) : (
          <div className="overflow-x-auto rounded-xl border border-border bg-[#0b0c10]">
            <table className="w-full text-left font-sans text-xs border-collapse">
              <thead>
                <tr className="border-b border-border bg-secondary/50 text-muted-foreground font-semibold">
                  <Th>Marché</Th>
                  <Th>Side</Th>
                  <Th>Outcome</Th>
                  <Th className="text-right">Prix Matché</Th>
                  <Th className="text-right">Parts (shares)</Th>
                  <Th className="text-right">Total ($)</Th>
                  <Th className="text-right">Frais</Th>
                  <Th className="text-right">Horodatage</Th>
                </tr>
              </thead>
              <tbody>
                {state.trades.slice(0, 50).map((t) => {
                  const id = t.marketId;
                  const asset = id.split("-")[0];
                  const duration = id.split("-")[1] as DurationKey;
                  const meta = ASSETS[asset as Asset];
                  
                  return (
                    <tr key={t.id} className="border-t border-border/40 hover:bg-[#0d0e12] font-mono transition-colors">
                      <Td className="py-2.5">
                        <span className="flex items-center gap-2">
                          <span className="h-5 w-5 rounded text-center text-[9px] font-bold leading-5 text-white" style={{ background: meta?.color ?? "#7c7c7c" }}>{asset[0]}</span>
                          <span className="font-sans text-foreground">{asset} {DURATIONS[duration]?.label ?? duration}</span>
                        </span>
                      </Td>
                      <Td className="py-2.5">
                        <span className={`font-bold ${t.side === "BUY" ? "text-emerald-500" : "text-red-500"}`}>
                          {t.side === "BUY" ? "ACHAT" : "VENTE"}
                        </span>
                      </Td>
                      <Td className="py-2.5">
                        <span className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                          t.outcome === "UP" ? "bg-[color:var(--up)] text-[color:var(--up-foreground)]" : "bg-[color:var(--down)] text-[color:var(--down-foreground)]"
                        }`}>{t.outcome}</span>
                      </Td>
                      <Td className="py-2.5 text-right font-bold text-foreground">{t.priceCents}¢</Td>
                      <Td className="py-2.5 text-right">{t.shares.toFixed(0)}</Td>
                      <Td className="py-2.5 text-right font-bold text-foreground">{formatUsd(t.totalCents)}</Td>
                      <Td className="py-2.5 text-right text-muted-foreground">{formatUsd(t.feeCents)}</Td>
                      <Td className="py-2.5 text-right text-muted-foreground/80 text-[10px] font-sans">
                        {new Date(t.timestamp).toLocaleString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
                      </Td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}

function Card({ label, value, sub, accent }: { label: string; value: string; sub?: string; accent?: "up" | "down" | "brand" }) {
  const color = accent === "up" ? "text-emerald-500" : accent === "down" ? "text-red-500" : accent === "brand" ? "text-primary" : "text-foreground";
  return (
    <div className="rounded-xl border border-border bg-[#0b0c10] p-4 flex flex-col gap-0.5 font-mono shadow-md">
      <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-sans font-semibold">{label}</div>
      <div className={`text-2xl font-extrabold ${color}`}>{value}</div>
      {sub && <div className="text-[10px] text-muted-foreground font-sans mt-0.5">{sub}</div>}
    </div>
  );
}

function Th({ children, className }: { children: React.ReactNode; className?: string }) { 
  return <th className={`px-3 py-2 text-[10px] uppercase tracking-wider font-semibold ${className ?? ""}`}>{children}</th>; 
}

function Td({ children, className }: { children: React.ReactNode; className?: string }) { 
  return <td className={`px-3 py-2.5 align-middle ${className ?? ""}`}>{children}</td>; 
}

function EmptyState({ text, cta }: { text: string; cta?: boolean }) {
  return (
    <div className="rounded-xl border border-dashed border-border bg-[#0b0c10] p-12 text-center text-sm text-muted-foreground font-sans">
      {text}
      {cta && (
        <div className="mt-3.5">
          <Link to="/" className="rounded bg-primary text-primary-foreground font-bold text-xs uppercase px-4 py-2 hover:brightness-110 transition-all">
            Parcourir les marchés →
          </Link>
        </div>
      )}
    </div>
  );
}
