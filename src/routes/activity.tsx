import { createFileRoute, Link } from "@tanstack/react-router";
import { formatUsd, useStore } from "@/lib/store";
import { ASSETS, DURATIONS, formatPrice } from "@/lib/markets";

export const Route = createFileRoute("/activity")({
  head: () => ({ meta: [{ title: "Activity — PolyPaper" }] }),
  component: ActivityPage,
});

function ActivityPage() {
  const { state } = useStore();
  const all = [
    ...state.positions.map((p) => ({ kind: "open" as const, ts: p.createdAt, p })),
    ...state.history.map((t) => ({ kind: "settled" as const, ts: t.resolvedAt, t })),
  ].sort((a, b) => b.ts - a.ts);

  return (
    <main className="mx-auto max-w-4xl px-4 py-6">
      <h1 className="mb-1 text-2xl font-bold sm:text-3xl">Activity</h1>
      <p className="mb-6 text-sm text-muted-foreground">All your trades and settlements.</p>

      {all.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-card/50 p-10 text-center text-sm text-muted-foreground">
          No activity yet. <Link to="/" className="text-primary hover:underline">Start trading →</Link>
        </div>
      ) : (
        <ul className="space-y-2">
          {all.map((row) => {
            if (row.kind === "open") {
              const p = row.p;
              const meta = ASSETS[p.asset];
              return (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card p-3">
                  <div className="flex items-center gap-3">
                    <span className="h-8 w-8 rounded-md text-center text-xs font-bold leading-8 text-white" style={{ background: meta.color }}>{p.asset[0]}</span>
                    <div>
                      <div className="text-sm font-semibold">
                        Bought <span className={p.side === "UP" ? "text-[color:var(--up)]" : "text-[color:var(--down)]"}>{p.side}</span> · {p.asset} {DURATIONS[p.duration].label}
                      </div>
                      <div className="num text-xs text-muted-foreground">
                        {p.shares.toFixed(2)} shares @ {p.avgPriceCents}¢ · {new Date(p.createdAt).toLocaleString()}
                      </div>
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-[10px] uppercase text-muted-foreground">Cost</div>
                    <div className="num font-semibold">{formatUsd(p.costCents)}</div>
                  </div>
                </li>
              );
            }
            const t = row.t;
            const meta = ASSETS[t.asset];
            const won = t.pnlCents > 0;
            return (
              <li key={t.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card p-3">
                <div className="flex items-center gap-3">
                  <span className="h-8 w-8 rounded-md text-center text-xs font-bold leading-8 text-white" style={{ background: meta.color }}>{t.asset[0]}</span>
                  <div>
                    <div className="text-sm font-semibold">
                      {won ? "Won" : "Lost"} <span className={t.side === "UP" ? "text-[color:var(--up)]" : "text-[color:var(--down)]"}>{t.side}</span> · {t.asset} {DURATIONS[t.duration].label}
                    </div>
                    <div className="num text-xs text-muted-foreground">
                      Final ${formatPrice(t.finalPrice)} vs target ${formatPrice(t.priceToBeat)} · {new Date(t.resolvedAt).toLocaleString()}
                    </div>
                  </div>
                </div>
                <div className={`num text-right font-bold ${won ? "text-[color:var(--up)]" : "text-[color:var(--down)]"}`}>
                  {won ? "+" : ""}{formatUsd(t.pnlCents)}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </main>
  );
}
