import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { fetchPolymarketMarkets, fetchPolymarketHistory, formatUsdc, type PolyMarket } from "@/lib/polymarket";
import { TVChart } from "@/components/TVChart";
import { fetchKlines, type Candle, type Interval } from "@/lib/binance";

export const Route = createFileRoute("/history")({
  component: HistoryPage,
  head: () => ({ meta: [
    { title: "Resolved markets — PolyPaper" },
    { name: "description", content: "Browse resolved Polymarket crypto markets with full price history, target lines and outcome." },
  ]}),
});

function HistoryPage() {
  const { data, isLoading } = useQuery({
    queryKey: ["poly-history-list"],
    queryFn: () => fetchPolymarketMarkets({ closed: true, limit: 200, tag: "crypto" }),
    staleTime: 5 * 60_000,
  });
  const [selected, setSelected] = useState<PolyMarket | null>(null);
  const list = data ?? [];

  return (
    <main className="mx-auto grid max-w-[1500px] grid-cols-12 gap-4 px-4 py-6">
      <aside className="col-span-12 md:col-span-4 lg:col-span-3">
        <h1 className="mb-2 text-lg font-bold">Resolved Markets</h1>
        <p className="mb-3 text-xs text-muted-foreground">{list.length} markets</p>
        <div className="max-h-[80vh] overflow-auto rounded border border-border bg-card">
          {isLoading ? (
            <div className="p-4 text-xs text-muted-foreground">Loading…</div>
          ) : (
            list.map((m) => (
              <button
                key={m.conditionId}
                type="button"
                onClick={() => setSelected(m)}
                className={`block w-full border-b border-border/50 p-2 text-left text-xs hover:bg-accent/40 ${selected?.conditionId === m.conditionId ? "bg-accent/60" : ""}`}
              >
                <div className="line-clamp-2 font-medium">{m.question}</div>
                <div className="mt-1 flex justify-between text-[10px] text-muted-foreground">
                  <span>{new Date(m.endMs).toLocaleDateString()}</span>
                  <span className="num">{formatUsdc(m.volume)}</span>
                </div>
              </button>
            ))
          )}
        </div>
      </aside>
      <section className="col-span-12 md:col-span-8 lg:col-span-9">
        {selected ? (
          <ResolvedView m={selected} />
        ) : (
          <div className="rounded border border-border bg-card p-10 text-center text-sm text-muted-foreground">
            Select a resolved market to inspect its history.
          </div>
        )}
      </section>
    </main>
  );
}

function ResolvedView({ m }: { m: PolyMarket }) {
  const [tf, setTf] = useState<Interval>("1h");
  const sym = m.asset ? `${m.asset}USDT` : null;
  const { data: candles } = useQuery({
    queryKey: ["history-klines", sym, tf, m.endMs],
    queryFn: async (): Promise<Candle[]> => {
      if (!sym) return [];
      return await fetchKlines(sym, tf, 1000);
    },
    enabled: !!sym,
    staleTime: 5 * 60_000,
  });
  const { data: yes } = useQuery({
    queryKey: ["history-yes", m.yesTokenId],
    queryFn: () => (m.yesTokenId ? fetchPolymarketHistory(m.yesTokenId, "1d") : Promise.resolve([])),
    enabled: !!m.yesTokenId,
    staleTime: 5 * 60_000,
  });
  const yesOverlay = useMemo(() => yes?.map((h) => ({ t: h.t, p: h.p })), [yes]);
  const finalPrice = candles && candles.length > 0 ? candles[candles.length - 1].close : null;
  const outcomeYes = m.outcomePrices[0] >= 0.5;
  return (
    <div className="space-y-4">
      <div className="flex items-start gap-3">
        {m.image && <img src={m.image} alt="" className="h-12 w-12 rounded" />}
        <div className="flex-1">
          <h2 className="text-base font-bold">{m.question}</h2>
          <div className="mt-1 flex flex-wrap gap-3 text-xs text-muted-foreground">
            <span>Closed: <span className="text-foreground">{new Date(m.endMs).toLocaleString()}</span></span>
            <span>Vol: <span className="num text-foreground">{formatUsdc(m.volume)}</span></span>
            <span>Resolved: <span className={outcomeYes ? "text-emerald-400" : "text-rose-400"}>{outcomeYes ? "YES" : "NO"}</span></span>
            {finalPrice != null && m.asset && <span>Last {m.asset}: <span className="num text-foreground">${finalPrice.toLocaleString()}</span></span>}
          </div>
        </div>
        <Link to="/m/$slug" params={{ slug: m.slug }} className="rounded bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground">Open</Link>
      </div>
      <div className="rounded border border-border bg-card">
        <div className="flex gap-1 border-b border-border p-2">
          {(["15m", "1h", "4h", "1d"] as Interval[]).map((k) => (
            <button key={k} type="button" onClick={() => setTf(k)} className={`rounded px-2 py-0.5 text-[11px] ${tf === k ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-accent/40"}`}>{k}</button>
          ))}
        </div>
        {sym ? (
          <TVChart candles={candles ?? []} target={m.targetPrice} indicators={["ema20", "ema50"]} yesHistory={yesOverlay} height={460} />
        ) : (
          <div className="p-8 text-center text-sm text-muted-foreground">No underlying chart available.</div>
        )}
      </div>
    </div>
  );
}
