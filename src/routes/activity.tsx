import { createFileRoute, Link } from "@tanstack/react-router";
import { useTrading, formatUsdc, formatCents } from "@/lib/trading-store";

export const Route = createFileRoute("/activity")({
  component: ActivityPage,
  head: () => ({ meta: [
    { title: "Activity — PolyPaper" },
    { name: "description", content: "Full log of fills, orders, alerts and settlements." },
  ]}),
});

function ActivityPage() {
  const { state } = useTrading();
  return (
    <main className="mx-auto max-w-7xl px-4 py-6">
      <h1 className="mb-3 text-2xl font-bold tracking-tight">Activity</h1>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section>
          <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">Fills ({state.fills.length})</h2>
          <div className="rounded border border-border bg-card">
            {state.fills.length === 0 ? (
              <div className="p-4 text-center text-sm text-muted-foreground">No fills yet.</div>
            ) : (
              <ul className="divide-y divide-border max-h-[70vh] overflow-auto">
                {state.fills.map((f) => (
                  <li key={f.id} className="grid grid-cols-[1fr_auto] gap-3 p-3 text-xs">
                    <div className="min-w-0">
                      <Link to="/m/$slug" params={{ slug: state.positions.find((p) => p.marketId === f.marketId)?.marketSlug ?? "" }} className="line-clamp-1 font-medium hover:text-primary">{f.marketQuestion}</Link>
                      <div className="text-[10px] text-muted-foreground">{new Date(f.ts).toLocaleString()} {f.botId && <span className="ml-1 rounded bg-primary/20 px-1 text-primary">bot</span>}</div>
                    </div>
                    <div className="text-right">
                      <div className={`font-medium ${f.side === "buy" ? "text-emerald-400" : "text-rose-400"}`}>{f.side.toUpperCase()} {f.outcome}</div>
                      <div className="num text-[11px] text-muted-foreground">{f.shares.toFixed(2)} @ {formatCents(f.price)} · {formatUsdc(f.usdc)}</div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
        <section>
          <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">Orders ({state.orders.length})</h2>
          <div className="rounded border border-border bg-card">
            {state.orders.length === 0 ? (
              <div className="p-4 text-center text-sm text-muted-foreground">No orders yet.</div>
            ) : (
              <ul className="divide-y divide-border max-h-[70vh] overflow-auto">
                {state.orders.map((o) => (
                  <li key={o.id} className="grid grid-cols-[1fr_auto] gap-3 p-3 text-xs">
                    <div className="min-w-0">
                      <div className="line-clamp-1 font-medium">{o.marketQuestion}</div>
                      <div className="text-[10px] text-muted-foreground">
                        {new Date(o.createdAt).toLocaleString()} · <span className="uppercase">{o.type}</span> · <span className={o.side === "buy" ? "text-emerald-400" : "text-rose-400"}>{o.side} {o.outcome}</span>
                      </div>
                    </div>
                    <div className="text-right">
                      <div className={`font-medium ${o.status === "filled" ? "text-emerald-400" : o.status === "cancelled" || o.status === "rejected" ? "text-rose-400" : "text-amber-400"}`}>
                        {o.status}
                      </div>
                      <div className="num text-[11px] text-muted-foreground">
                        {o.filledShares.toFixed(1)}/{o.sizeShares.toFixed(1)} @ {formatCents(o.avgFillPrice || o.limitPrice || o.stopPrice || 0)}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>
    </main>
  );
}
