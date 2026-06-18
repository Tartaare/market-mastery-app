import { createFileRoute, useParams, Link, notFound } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import {
  fetchPolymarketMarkets,
  fetchPolymarketBook,
  fetchPolymarketHistory,
  formatUsdc,
  type PolyMarket,
} from "@/lib/polymarket";
import { fetchKlines, subscribeTicker, type Candle, type Interval } from "@/lib/binance";
import { TVChart, IndicatorBar, RsiPanel, type IndicatorKey } from "@/components/TVChart";
import { OrderBook, DepthChart } from "@/components/OrderBook";
import { OrderTicket } from "@/components/OrderTicket";
import { useTrading, formatCents, unrealizedPnl } from "@/lib/trading-store";
import { Bell, BellOff, ArrowLeft, Star, StarOff } from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/m/$slug")({
  component: MarketDetail,
  errorComponent: ({ error }) => <div className="p-8 text-center text-rose-400">{error.message}</div>,
  notFoundComponent: () => <div className="p-8 text-center text-muted-foreground">Market not found.</div>,
  head: () => ({
    meta: [
      { title: "Trade — PolyPaper" },
      { name: "description", content: "Trade real Polymarket crypto markets with full order book and TradingView charts." },
    ],
  }),
});

const TFS: Array<{ k: Interval; label: string }> = [
  { k: "1m", label: "1m" },
  { k: "5m", label: "5m" },
  { k: "15m", label: "15m" },
  { k: "1h", label: "1h" },
  { k: "4h", label: "4h" },
  { k: "1d", label: "1D" },
];

function MarketDetail() {
  const { slug } = useParams({ from: "/m/$slug" });
  const { data: market, isLoading, error } = useQuery({
    queryKey: ["poly-market", slug],
    queryFn: async (): Promise<PolyMarket | null> => {
      const [active, closed] = await Promise.all([
        fetchPolymarketMarkets({ limit: 200, tag: "crypto" }),
        fetchPolymarketMarkets({ limit: 200, tag: "crypto", closed: true }),
      ]);
      const found = [...active, ...closed].find((m) => m.slug === slug);
      return found ?? null;
    },
    staleTime: 60_000,
  });

  if (error) throw error;
  if (isLoading) return <div className="p-8 text-center text-muted-foreground">Loading market…</div>;
  if (!market) throw notFound();
  return <MarketView market={market} />;
}

function MarketView({ market }: { market: PolyMarket }) {
  const [outcome, setOutcome] = useState<"YES" | "NO">("YES");
  const [tf, setTf] = useState<Interval>("1h");
  const [indicators, setIndicators] = useState<IndicatorKey[]>(["ema20", "ema50"]);
  const [showRsi, setShowRsi] = useState(false);
  const [prefillPrice, setPrefillPrice] = useState<number | null>(null);
  const { state, addAlert, removeAlert, toggleWatch, cancelOrder, settleMarket } = useTrading();

  const tokenId = outcome === "YES" ? market.yesTokenId : market.noTokenId;
  const watched = state.watchlist.includes(market.conditionId);

  // Live order book.
  const { data: book } = useQuery({
    queryKey: ["poly-book", tokenId],
    queryFn: () => (tokenId ? fetchPolymarketBook(tokenId) : Promise.resolve(null)),
    refetchInterval: 2500,
    enabled: !!tokenId,
  });

  // YES history (for overlay).
  const { data: yesHistory } = useQuery({
    queryKey: ["poly-history", market.yesTokenId, "1d"],
    queryFn: () => (market.yesTokenId ? fetchPolymarketHistory(market.yesTokenId, "1d") : Promise.resolve([])),
    refetchInterval: 60_000,
    enabled: !!market.yesTokenId,
  });

  // Underlying crypto OHLC if asset detected.
  const binanceSymbol = useMemo(() => {
    if (!market.asset) return null;
    return `${market.asset}USDT`;
  }, [market.asset]);

  const { data: candlesRaw } = useQuery({
    queryKey: ["binance-klines", binanceSymbol, tf],
    queryFn: () => (binanceSymbol ? fetchKlines(binanceSymbol, tf, 500) : Promise.resolve([] as Candle[])),
    refetchInterval: 30_000,
    enabled: !!binanceSymbol,
  });
  const candles = candlesRaw ?? [];

  // Live last candle update via WSS trade stream.
  const [liveCandle, setLiveCandle] = useState<Candle | undefined>();
  useEffect(() => {
    if (!binanceSymbol || candles.length === 0) return;
    setLiveCandle(undefined);
    let last = candles[candles.length - 1];
    const tfSecs = tfToSeconds(tf);
    const unsub = subscribeTicker([binanceSymbol], (_s, price, ts) => {
      const bucket = Math.floor(ts / 1000 / tfSecs) * tfSecs;
      if (bucket > last.time) {
        last = { time: bucket, open: price, high: price, low: price, close: price, volume: 0 };
      } else {
        last = {
          ...last,
          high: Math.max(last.high, price),
          low: Math.min(last.low, price),
          close: price,
        };
      }
      setLiveCandle({ ...last });
    });
    return unsub;
  }, [binanceSymbol, tf, candles.length]); // eslint-disable-line react-hooks/exhaustive-deps

  // Polymarket history mapped onto same time axis as candles.
  const overlayYes = useMemo(() => {
    if (!yesHistory || yesHistory.length === 0) return undefined;
    return yesHistory.map((h) => ({ t: h.t, p: h.p }));
  }, [yesHistory]);

  // Position / orders on this market.
  const positions = state.positions.filter((p) => p.marketId === market.conditionId);
  const openOrders = state.orders.filter((o) => o.marketId === market.conditionId && (o.status === "open" || o.status === "partial"));
  const recentFills = state.fills.filter((f) => f.marketId === market.conditionId).slice(0, 10);

  const timeLeft = market.endMs - Date.now();
  const closed = market.closed || timeLeft <= 0;

  return (
    <main className="mx-auto max-w-[1600px] px-4 py-4">
      <div className="mb-3 flex items-center gap-3">
        <Link to="/" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-3.5 w-3.5" /> Markets
        </Link>
        <button
          type="button"
          onClick={() => toggleWatch(market.conditionId)}
          className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
        >
          {watched ? <><Star className="h-3.5 w-3.5 fill-primary text-primary" /> Watching</> : <><StarOff className="h-3.5 w-3.5" /> Watch</>}
        </button>
        {closed && (
          <span className="rounded bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold uppercase text-amber-300">Closed</span>
        )}
      </div>

      <div className="mb-4 flex items-start gap-4">
        {market.image && <img src={market.image} alt="" className="h-14 w-14 rounded-md object-cover" />}
        <div className="flex-1">
          <h1 className="text-lg font-bold leading-tight">{market.question}</h1>
          <div className="mt-1 flex flex-wrap gap-3 text-xs text-muted-foreground">
            <span>End: <span className="text-foreground">{new Date(market.endMs).toLocaleString()}</span></span>
            <span>Vol: <span className="num text-foreground">{formatUsdc(market.volume)}</span></span>
            <span>Liquidity: <span className="num text-foreground">{formatUsdc(market.liquidity)}</span></span>
            {market.asset && <span>Asset: <span className="text-foreground">{market.asset}</span></span>}
            {market.targetPrice != null && <span>Target: <span className="num text-foreground">${market.targetPrice.toLocaleString()}</span></span>}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-12 gap-4">
        {/* Left: Chart + tape */}
        <section className="col-span-12 lg:col-span-8">
          <div className="rounded-md border border-border bg-card">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2">
              <div className="flex items-center gap-1">
                {TFS.map((t) => (
                  <button
                    key={t.k}
                    type="button"
                    onClick={() => setTf(t.k)}
                    className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                      tf === t.k ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-accent/40"
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <IndicatorBar value={indicators} onChange={setIndicators} />
              <button
                type="button"
                onClick={() => setShowRsi((s) => !s)}
                className={`rounded px-2 py-0.5 text-[11px] font-medium ${showRsi ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}
              >
                RSI
              </button>
            </div>
            {binanceSymbol ? (
              <>
                <TVChart
                  candles={candles}
                  target={market.targetPrice}
                  indicators={indicators}
                  yesHistory={overlayYes}
                  liveCandle={liveCandle}
                  height={420}
                />
                {showRsi && <RsiPanel candles={candles} />}
              </>
            ) : (
              <div className="p-8 text-center text-sm text-muted-foreground">
                No underlying spot chart for this market.
              </div>
            )}
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="rounded-md border border-border bg-card">
              <div className="border-b border-border px-3 py-2 text-xs font-semibold text-muted-foreground">Recent Fills (paper)</div>
              <div className="max-h-48 overflow-auto">
                {recentFills.length === 0 ? (
                  <div className="p-3 text-center text-xs text-muted-foreground">No fills yet.</div>
                ) : (
                  <table className="w-full text-xs">
                    <thead className="text-[10px] uppercase tracking-wider text-muted-foreground">
                      <tr className="border-b border-border">
                        <th className="px-3 py-1.5 text-left">Time</th>
                        <th className="px-3 py-1.5 text-left">Side</th>
                        <th className="px-3 py-1.5 text-right">Px</th>
                        <th className="px-3 py-1.5 text-right">Size</th>
                        <th className="px-3 py-1.5 text-right">USDC</th>
                      </tr>
                    </thead>
                    <tbody>
                      {recentFills.map((f) => (
                        <tr key={f.id} className="border-b border-border/40">
                          <td className="px-3 py-1 text-muted-foreground">{new Date(f.ts).toLocaleTimeString()}</td>
                          <td className={`px-3 py-1 font-medium ${f.side === "buy" ? "text-emerald-400" : "text-rose-400"}`}>{f.side.toUpperCase()} {f.outcome}</td>
                          <td className="num px-3 py-1 text-right">{formatCents(f.price)}</td>
                          <td className="num px-3 py-1 text-right">{f.shares.toFixed(2)}</td>
                          <td className="num px-3 py-1 text-right">{formatUsdc(f.usdc)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
            <div className="rounded-md border border-border bg-card">
              <div className="border-b border-border px-3 py-2 text-xs font-semibold text-muted-foreground">Open Orders</div>
              <div className="max-h-48 overflow-auto">
                {openOrders.length === 0 ? (
                  <div className="p-3 text-center text-xs text-muted-foreground">No open orders.</div>
                ) : (
                  <table className="w-full text-xs">
                    <thead className="text-[10px] uppercase tracking-wider text-muted-foreground">
                      <tr className="border-b border-border">
                        <th className="px-3 py-1.5 text-left">Type</th>
                        <th className="px-3 py-1.5 text-left">Side</th>
                        <th className="px-3 py-1.5 text-right">Px</th>
                        <th className="px-3 py-1.5 text-right">Size</th>
                        <th className="px-3 py-1.5"></th>
                      </tr>
                    </thead>
                    <tbody>
                      {openOrders.map((o) => (
                        <tr key={o.id} className="border-b border-border/40">
                          <td className="px-3 py-1">{o.type}</td>
                          <td className={`px-3 py-1 font-medium ${o.side === "buy" ? "text-emerald-400" : "text-rose-400"}`}>{o.side.toUpperCase()} {o.outcome}</td>
                          <td className="num px-3 py-1 text-right">{formatCents(o.limitPrice ?? o.stopPrice ?? 0)}</td>
                          <td className="num px-3 py-1 text-right">{o.filledShares.toFixed(1)}/{o.sizeShares.toFixed(1)}</td>
                          <td className="px-3 py-1 text-right">
                            <button type="button" onClick={() => cancelOrder(o.id)} className="text-[10px] text-muted-foreground hover:text-rose-400">×</button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          </div>

          {positions.length > 0 && (
            <div className="mt-4 rounded-md border border-border bg-card">
              <div className="border-b border-border px-3 py-2 text-xs font-semibold text-muted-foreground">Position on this market</div>
              <table className="w-full text-xs">
                <thead className="text-[10px] uppercase tracking-wider text-muted-foreground">
                  <tr className="border-b border-border">
                    <th className="px-3 py-1.5 text-left">Outcome</th>
                    <th className="px-3 py-1.5 text-right">Shares</th>
                    <th className="px-3 py-1.5 text-right">Avg</th>
                    <th className="px-3 py-1.5 text-right">Mark</th>
                    <th className="px-3 py-1.5 text-right">uPnL</th>
                  </tr>
                </thead>
                <tbody>
                  {positions.map((p) => {
                    const u = unrealizedPnl(p);
                    return (
                      <tr key={p.tokenId} className="border-b border-border/40">
                        <td className={`px-3 py-1 font-medium ${p.outcome === "YES" ? "text-emerald-400" : "text-rose-400"}`}>{p.outcome}</td>
                        <td className="num px-3 py-1 text-right">{p.shares.toFixed(2)}</td>
                        <td className="num px-3 py-1 text-right">{formatCents(p.avgPrice)}</td>
                        <td className="num px-3 py-1 text-right">{formatCents(p.markPrice ?? p.avgPrice)}</td>
                        <td className={`num px-3 py-1 text-right ${u >= 0 ? "text-emerald-400" : "text-rose-400"}`}>{formatUsdc(u)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {closed && positions.some((p) => !p.resolved) && (
                <div className="flex items-center justify-between gap-2 border-t border-border bg-muted/30 px-3 py-2 text-xs">
                  <span className="text-muted-foreground">Market closed. Settle manually if not yet resolved:</span>
                  <div className="flex gap-2">
                    <button type="button" onClick={() => { settleMarket(market.conditionId, "YES"); toast.success("Settled YES"); }} className="rounded bg-emerald-500/20 px-2 py-1 text-emerald-300 hover:bg-emerald-500/30">YES wins</button>
                    <button type="button" onClick={() => { settleMarket(market.conditionId, "NO"); toast.success("Settled NO"); }} className="rounded bg-rose-500/20 px-2 py-1 text-rose-300 hover:bg-rose-500/30">NO wins</button>
                  </div>
                </div>
              )}
            </div>
          )}
        </section>

        {/* Right: Trade panel + order book + depth */}
        <aside className="col-span-12 space-y-4 lg:col-span-4">
          <OrderTicket market={market} book={book ?? null} outcome={outcome} setOutcome={setOutcome} prefillPrice={prefillPrice} />
          <DepthChart book={book ?? null} />
          <OrderBook book={book ?? null} outcome={outcome} onClickPrice={(p) => setPrefillPrice(p)} />
          <AlertsPanel
            tokenId={tokenId}
            marketId={market.conditionId}
            question={market.question}
            existing={state.alerts.filter((a) => a.marketId === market.conditionId)}
            onAdd={(t, threshold) => addAlert({ marketId: market.conditionId, tokenId: tokenId ?? "", marketQuestion: market.question, type: t, threshold })}
            onRemove={removeAlert}
          />
        </aside>
      </div>
    </main>
  );
}

function tfToSeconds(tf: Interval): number {
  switch (tf) {
    case "1m": return 60;
    case "3m": return 180;
    case "5m": return 300;
    case "15m": return 900;
    case "30m": return 1800;
    case "1h": return 3600;
    case "2h": return 7200;
    case "4h": return 14400;
    case "6h": return 21600;
    case "12h": return 43200;
    case "1d": return 86400;
  }
}

function AlertsPanel({
  tokenId, marketId, question, existing, onAdd, onRemove,
}: {
  tokenId: string | null;
  marketId: string;
  question: string;
  existing: Array<{ id: string; type: "price_above" | "price_below"; threshold: number; fired?: number }>;
  onAdd: (type: "price_above" | "price_below", threshold: number) => void;
  onRemove: (id: string) => void;
}) {
  const [px, setPx] = useState("50");
  const [type, setType] = useState<"price_above" | "price_below">("price_above");
  return (
    <div className="rounded-md border border-border bg-card">
      <div className="flex items-center justify-between border-b border-border px-3 py-2">
        <span className="text-xs font-semibold text-muted-foreground">Alerts</span>
        <Bell className="h-3.5 w-3.5 text-muted-foreground" />
      </div>
      <div className="space-y-2 p-3">
        <div className="flex gap-1.5">
          <select value={type} onChange={(e) => setType(e.target.value as "price_above" | "price_below")} className="flex-1 rounded border border-border bg-background px-2 py-1 text-xs">
            <option value="price_above">Price above</option>
            <option value="price_below">Price below</option>
          </select>
          <input
            type="number"
            value={px}
            onChange={(e) => setPx(e.target.value)}
            className="w-20 rounded border border-border bg-background px-2 py-1 text-xs num"
            placeholder="¢"
          />
          <button
            type="button"
            onClick={() => { if (!tokenId) return; const t = parseFloat(px) / 100; if (t > 0 && t < 1) onAdd(type, t); }}
            className="rounded bg-primary px-3 py-1 text-xs font-medium text-primary-foreground"
          >
            Add
          </button>
        </div>
        {existing.length > 0 && (
          <ul className="space-y-1">
            {existing.map((a) => (
              <li key={a.id} className="flex items-center justify-between rounded bg-muted/40 px-2 py-1 text-xs">
                <span>
                  {a.type === "price_above" ? "≥" : "≤"} <span className="num">{(a.threshold * 100).toFixed(1)}¢</span>
                  {a.fired && <span className="ml-2 text-amber-400">fired</span>}
                </span>
                <button type="button" onClick={() => onRemove(a.id)} className="text-muted-foreground hover:text-rose-400">×</button>
              </li>
            ))}
          </ul>
        )}
        {!tokenId && <p className="text-[10px] text-muted-foreground">No outcome token to alert on.</p>}
      </div>
    </div>
  );
}
