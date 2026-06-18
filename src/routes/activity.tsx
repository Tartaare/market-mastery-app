import { createFileRoute, Link } from "@tanstack/react-router";
import { formatUsd, useStore } from "@/lib/store";
import { ASSETS, DURATIONS, parseMarketId } from "@/lib/markets";
import type { Asset, DurationKey } from "@/lib/markets";

export const Route = createFileRoute("/activity")({
  head: () => ({ meta: [{ title: "Transactions & Activité — PolyPaper" }] }),
  component: ActivityPage,
});

function ActivityPage() {
  const { state } = useStore();

  // Fusionner les ordres et les exécutions pour en faire un flux d'activité global unifié
  const activities = [
    ...state.orders.map((o) => ({
      kind: "order" as const,
      id: `order-${o.id}`,
      ts: o.createdAt,
      data: o,
    })),
    ...state.fills.map((f) => ({
      kind: "fill" as const,
      id: `fill-${f.id}`,
      ts: f.timestamp,
      data: f,
    })),
  ].sort((a, b) => b.ts - a.ts);

  return (
    <main className="mx-auto max-w-4xl px-4 py-6 flex flex-col gap-5">
      <div>
        <h1 className="text-2xl font-black sm:text-3xl text-foreground">Historique d'Activité</h1>
        <p className="text-xs text-muted-foreground mt-0.5">
          Journal de tous vos ordres soumis, annulés et exécutés en carnet.
        </p>
      </div>

      {activities.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-[#0b0c10] p-12 text-center text-sm text-muted-foreground font-sans">
          Aucune activité enregistrée pour le moment.
          <div className="mt-3.5">
            <Link to="/" className="rounded bg-primary text-primary-foreground font-bold text-xs uppercase px-4 py-2 hover:brightness-110 transition-all">
              Commencer à trader →
            </Link>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-2.5 font-mono text-xs">
          {activities.map((act) => {
            if (act.kind === "order") {
              const o = act.data;
              const parsed = parseMarketId(o.marketId);
              if (!parsed) return null;
              const meta = ASSETS[parsed.asset];

              return (
                <div
                  key={act.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/60 bg-[#0c0e12]/80 p-3"
                >
                  <div className="flex items-center gap-3">
                    <span
                      className="h-8 w-8 rounded flex items-center justify-center text-[10px] font-bold text-white shadow-inner"
                      style={{ background: meta?.color ?? "#7d7d7d" }}
                    >
                      {parsed.asset[0]}
                    </span>
                    <div>
                      <div className="font-bold text-foreground">
                        Ordre Soumis : <span className={o.side === "BUY" ? "text-emerald-500" : "text-red-500"}>{o.side}</span> {o.outcome} · {o.type}
                      </div>
                      <div className="text-[10px] text-muted-foreground mt-0.5">
                        {o.shares.toFixed(0)} parts @ {o.priceCents}¢ · {parsed.asset} {DURATIONS[parsed.duration].label}
                      </div>
                      <div className="text-[9px] text-muted-foreground/80 mt-1 font-sans">
                        Soumis le {new Date(o.createdAt).toLocaleString()}
                      </div>
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-sans">Statut</div>
                    <div className={`font-bold mt-0.5 ${
                      o.status === "FILLED" 
                        ? "text-emerald-500" 
                        : o.status === "PARTIALLY_FILLED" 
                        ? "text-blue-400" 
                        : o.status === "CANCELLED" 
                        ? "text-muted-foreground" 
                        : o.status === "EXPIRED" 
                        ? "text-amber-500" 
                        : "text-foreground animate-pulse"
                    }`}>
                      {o.status}
                    </div>
                  </div>
                </div>
              );
            } else {
              const f = act.data;
              const parsed = parseMarketId(f.marketId);
              if (!parsed) return null;
              const meta = ASSETS[parsed.asset];
              const isBuy = f.side === "BUY";

              return (
                <div
                  key={act.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-500/20 bg-emerald-950/5 p-3"
                >
                  <div className="flex items-center gap-3">
                    <span
                      className="h-8 w-8 rounded flex items-center justify-center text-[10px] font-bold text-white shadow-inner"
                      style={{ background: meta?.color ?? "#7d7d7d" }}
                    >
                      {parsed.asset[0]}
                    </span>
                    <div>
                      <div className="font-bold text-foreground">
                        Exécution (Fill) : <span className={isBuy ? "text-emerald-500" : "text-red-500"}>{f.side === "BUY" ? "ACHAT" : "VENTE"}</span> {f.outcome}
                      </div>
                      <div className="text-[10px] text-muted-foreground mt-0.5">
                        {f.shares.toFixed(0)} parts matchées @ {f.priceCents}¢
                      </div>
                      <div className="text-[9px] text-muted-foreground/80 mt-1 font-sans">
                        Exécuté le {new Date(f.timestamp).toLocaleString()}
                      </div>
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-sans">Frais / Total</div>
                    <div className="font-bold text-foreground mt-0.5">
                      {formatUsd(Math.round(f.shares * f.priceCents))}
                    </div>
                    {f.feeCents > 0 && (
                      <div className="text-[9px] text-red-500">
                        Frais: {formatUsd(f.feeCents)}
                      </div>
                    )}
                  </div>
                </div>
              );
            }
          })}
        </div>
      )}
    </main>
  );
}
