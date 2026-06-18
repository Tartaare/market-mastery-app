// Order ticket: market / limit / stop, BUY/SELL YES or NO, one-tap quick buys.
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useTrading, formatUsdc, formatCents } from "@/lib/trading-store";
import { simulateMarketOrder, type NormalizedBook } from "@/lib/polymarket";
import type { PolyMarket } from "@/lib/polymarket";

interface Props {
  market: PolyMarket;
  book: NormalizedBook | null;
  outcome: "YES" | "NO";
  setOutcome: (o: "YES" | "NO") => void;
  prefillPrice?: number | null;
}

type OrderType = "market" | "limit" | "stop";
const QUICK = [5, 10, 25, 100];

export function OrderTicket({ market, book, outcome, setOutcome, prefillPrice }: Props) {
  const { state, placeMarketOrder, placeLimitOrder, placeStopOrder } = useTrading();
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [type, setType] = useState<OrderType>("market");
  const [usdc, setUsdc] = useState<string>("10");
  const [shares, setShares] = useState<string>("");
  const [limit, setLimit] = useState<string>("");
  const [stop, setStop] = useState<string>("");

  const tokenId = outcome === "YES" ? market.yesTokenId : market.noTokenId;
  const pos = state.positions.find((p) => p.tokenId === tokenId && !p.resolved);
  const sharesOwned = pos?.shares ?? 0;

  useEffect(() => {
    if (prefillPrice != null) setLimit(prefillPrice.toFixed(3));
  }, [prefillPrice]);

  useEffect(() => {
    if (book && !limit) setLimit((side === "buy" ? book.bestAsk : book.bestBid).toFixed(3));
  }, [book, side, limit]);

  const ref = side === "buy" ? book?.bestAsk ?? 0.5 : book?.bestBid ?? 0.5;

  const preview = useMemo(() => {
    if (!book) return null;
    if (type === "market") {
      const amount = side === "buy" ? parseFloat(usdc) || 0 : parseFloat(shares) || 0;
      if (amount <= 0) return null;
      const sim = simulateMarketOrder(book, side, amount, side === "buy" ? "usdc" : "shares");
      if (sim.filledShares <= 0) return null;
      const payout = sim.filledShares; // $1 per winning share
      const potentialPnl = side === "buy" ? payout - sim.spentUsdc : sim.spentUsdc - (pos ? pos.avgPrice * sim.filledShares : 0);
      return {
        shares: sim.filledShares,
        usdc: sim.spentUsdc,
        avg: sim.avgPrice,
        slippageBps: sim.slippageBps,
        payout,
        potentialPnl,
      };
    }
    const sh = parseFloat(shares) || 0;
    const px = type === "limit" ? parseFloat(limit) || 0 : parseFloat(stop) || 0;
    if (sh <= 0 || px <= 0) return null;
    return {
      shares: sh,
      usdc: sh * px,
      avg: px,
      slippageBps: 0,
      payout: sh,
      potentialPnl: side === "buy" ? sh - sh * px : sh * px - (pos ? pos.avgPrice * sh : 0),
    };
  }, [book, type, side, usdc, shares, limit, stop, pos]);

  const submit = () => {
    if (!tokenId) { toast.error("Token not available"); return; }
    if (!book) { toast.error("Order book unavailable"); return; }
    const ctx = {
      marketId: market.conditionId,
      marketSlug: market.slug,
      marketQuestion: market.question,
      endMs: market.endMs,
      outcome,
      tokenId,
    };
    if (type === "market") {
      const amount = side === "buy" ? parseFloat(usdc) || 0 : parseFloat(shares) || 0;
      const res = placeMarketOrder({ ...ctx, side, amount, amountMode: side === "buy" ? "usdc" : "shares" }, book);
      if (!res.ok) toast.error(res.error);
      else toast.success(`Filled ${res.fills[0].shares.toFixed(2)} @ ${formatCents(res.fills[0].price)}`);
    } else if (type === "limit") {
      const res = placeLimitOrder({ ...ctx, side, shares: parseFloat(shares) || 0, limitPrice: parseFloat(limit) || 0 });
      if (!res.ok) toast.error(res.error); else toast.success("Limit order placed");
    } else {
      const res = placeStopOrder({ ...ctx, side, shares: parseFloat(shares) || 0, stopPrice: parseFloat(stop) || 0 });
      if (!res.ok) toast.error(res.error); else toast.success("Stop order placed");
    }
  };

  const oneTap = (amt: number) => {
    if (!tokenId || !book) return;
    const res = placeMarketOrder(
      {
        marketId: market.conditionId,
        marketSlug: market.slug,
        marketQuestion: market.question,
        endMs: market.endMs,
        outcome,
        tokenId,
        side: "buy",
        amount: amt,
        amountMode: "usdc",
      },
      book,
    );
    if (!res.ok) toast.error(res.error);
    else toast.success(`One-tap: ${res.fills[0].shares.toFixed(2)} ${outcome} @ ${formatCents(res.fills[0].price)}`);
  };

  return (
    <div className="rounded-md border border-border bg-card">
      <div className="flex border-b border-border">
        {(["YES", "NO"] as const).map((o) => (
          <button
            key={o}
            type="button"
            onClick={() => setOutcome(o)}
            className={`flex-1 px-3 py-2 text-sm font-semibold transition-colors ${
              outcome === o
                ? o === "YES"
                  ? "bg-emerald-500/20 text-emerald-300"
                  : "bg-rose-500/20 text-rose-300"
                : "text-muted-foreground hover:bg-accent/40"
            }`}
          >
            {o} {formatCents(o === "YES" ? (book?.mid ?? market.yesPrice) : 1 - (book?.mid ?? market.yesPrice))}
          </button>
        ))}
      </div>

      <div className="space-y-3 p-3">
        <div className="grid grid-cols-2 gap-1 rounded bg-muted/40 p-1 text-xs font-medium">
          {(["buy", "sell"] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setSide(s)}
              className={`rounded px-2 py-1 transition-colors ${
                side === s
                  ? s === "buy"
                    ? "bg-emerald-500 text-emerald-950"
                    : "bg-rose-500 text-rose-950"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {s.toUpperCase()}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-3 gap-1 text-xs">
          {(["market", "limit", "stop"] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setType(t)}
              className={`rounded px-2 py-1 ${type === t ? "bg-accent text-foreground" : "text-muted-foreground hover:bg-accent/40"}`}
            >
              {t}
            </button>
          ))}
        </div>

        {/* One-tap (only when BUY market) */}
        {type === "market" && side === "buy" && (
          <div>
            <div className="mb-1 text-[10px] uppercase tracking-wider text-muted-foreground">One-tap</div>
            <div className="grid grid-cols-4 gap-1">
              {QUICK.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => oneTap(q)}
                  className="rounded bg-muted px-1 py-1.5 text-xs font-semibold hover:bg-accent"
                >
                  ${q}
                </button>
              ))}
            </div>
          </div>
        )}

        {type === "market" ? (
          side === "buy" ? (
            <Field label="Amount (USDC)" value={usdc} onChange={setUsdc} suffix={`Bal ${formatUsdc(state.balanceUsdc)}`} />
          ) : (
            <Field label="Shares to sell" value={shares} onChange={setShares} suffix={`Owned ${sharesOwned.toFixed(2)}`} />
          )
        ) : (
          <>
            <Field label="Shares" value={shares} onChange={setShares} suffix={side === "sell" ? `Owned ${sharesOwned.toFixed(2)}` : ""} />
            {type === "limit" && <Field label="Limit price (¢)" value={limit} onChange={setLimit} suffix={`Best ${formatCents(ref)}`} />}
            {type === "stop" && <Field label="Stop price (¢)" value={stop} onChange={setStop} suffix={`Best ${formatCents(ref)}`} />}
          </>
        )}

        {preview && (
          <div className="space-y-1 rounded bg-muted/40 p-2 text-[11px]">
            <PreviewRow label="Shares" value={preview.shares.toFixed(2)} />
            <PreviewRow label="Avg price" value={formatCents(preview.avg)} />
            <PreviewRow label="USDC" value={formatUsdc(preview.usdc)} />
            {type === "market" && preview.slippageBps !== 0 && (
              <PreviewRow label="Slippage" value={`${preview.slippageBps} bps`} muted={preview.slippageBps > 50} />
            )}
            <PreviewRow label="Max payout" value={formatUsdc(preview.payout)} />
            <PreviewRow label="Potential PnL" value={formatUsdc(preview.potentialPnl)} positive={preview.potentialPnl > 0} />
          </div>
        )}

        <button
          type="button"
          onClick={submit}
          className={`w-full rounded-md px-4 py-2.5 text-sm font-bold transition-colors ${
            side === "buy"
              ? outcome === "YES"
                ? "bg-emerald-500 text-emerald-950 hover:bg-emerald-400"
                : "bg-rose-500 text-rose-950 hover:bg-rose-400"
              : "bg-muted text-foreground hover:bg-accent"
          }`}
        >
          {side === "buy" ? "Buy" : "Sell"} {outcome} {type !== "market" ? ` (${type})` : ""}
        </button>
      </div>
    </div>
  );
}

function Field({ label, value, onChange, suffix }: { label: string; value: string; onChange: (v: string) => void; suffix?: string }) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-[10px] uppercase tracking-wider text-muted-foreground">
        <span>{label}</span>
        {suffix && <span className="num normal-case tracking-normal">{suffix}</span>}
      </div>
      <input
        type="number"
        inputMode="decimal"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="num w-full rounded border border-border bg-background px-2 py-1.5 text-sm focus:border-primary focus:outline-none"
      />
    </div>
  );
}

function PreviewRow({ label, value, positive, muted }: { label: string; value: string; positive?: boolean; muted?: boolean }) {
  return (
    <div className="flex justify-between">
      <span className="text-muted-foreground">{label}</span>
      <span className={`num font-medium ${positive ? "text-emerald-400" : muted ? "text-amber-400" : "text-foreground"}`}>{value}</span>
    </div>
  );
}
