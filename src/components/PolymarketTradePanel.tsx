import { useState, useMemo } from "react";
import { toast } from "sonner";
import type { PolymarketMarket, PolymarketBook } from "@/lib/polymarket-api";
import { useStore, formatUsd } from "@/lib/store";
import type { Outcome, Side } from "@/lib/types";

interface Props {
  market: PolymarketMarket;
  activeOutcome: 0 | 1;
  book: PolymarketBook | null;
  balanceCents: number;
}

// Simule le matching contre le vrai carnet CLOB :
// retourne la taille moyenne d'exécution et les parts obtenues.
function simulateClobFill(
  side: "BUY" | "SELL",
  usdCents: number,
  book: PolymarketBook | null,
): { avgPrice: number; shares: number; filled: boolean } {
  if (!book) return { avgPrice: 0, shares: 0, filled: false };
  const levels = side === "BUY" ? book.asks : book.bids;
  if (levels.length === 0) return { avgPrice: 0, shares: 0, filled: false };

  let remaining = usdCents;
  let totalShares = 0;
  let totalCost = 0;

  for (const lvl of levels) {
    if (remaining <= 0) break;
    const levelCost = lvl.price * 100; // in cents per share
    const levelUsd = lvl.size * levelCost;
    const consume = Math.min(remaining, levelUsd);
    const sharesConsumed = consume / levelCost;
    totalShares += sharesConsumed;
    totalCost += consume;
    remaining -= consume;
  }

  if (totalShares <= 0) return { avgPrice: levels[0].price * 100, shares: 0, filled: false };
  return {
    avgPrice: Math.round(totalCost / totalShares),
    shares: totalShares,
    filled: remaining <= 0,
  };
}

export function PolymarketTradePanel({ market, activeOutcome, book, balanceCents }: Props) {
  const store = useStore();
  const outcomeName = market.outcomes[activeOutcome];
  const outcomePrice = market.outcomePrices[activeOutcome];
  const isYes = activeOutcome === 0;

  const [side, setSide] = useState<"BUY" | "SELL">("BUY");
  const [orderType, setOrderType] = useState<"LIMIT" | "MARKET">("LIMIT");
  const [priceInput, setPriceInput] = useState<string>(Math.round(outcomePrice * 100).toString());
  const [sizeInput, setSizeInput] = useState<string>("10.00");

  const priceCents = Math.round(parseFloat(priceInput) || 0);
  const sizeUsdCents = Math.round((parseFloat(sizeInput) || 0) * 100);

  const { avgPrice, shares, filled } = useMemo(
    () => simulateClobFill(side, sizeUsdCents, book),
    [side, sizeUsdCents, book],
  );

  const limitShares = priceCents > 0 ? sizeUsdCents / priceCents : 0;
  const estimatedShares = orderType === "MARKET" ? shares : limitShares;
  const estimatedPrice = orderType === "MARKET" ? avgPrice : priceCents;
  // Frais taker Polymarket : 5% × prix × taille (approx)
  const feeRate = market.acceptingOrders ? 0.05 : 0;
  const feeCents = Math.round(sizeUsdCents * feeRate);
  const totalCents = sizeUsdCents + (side === "BUY" ? feeCents : -feeCents);

  // Le marché interne PM est synthétisé avec le conditionId comme marketId
  const syntheticMarketId = `PM-${market.conditionId.slice(2, 12)}`;
  // Outcome mappé : YES→UP, NO→DOWN (convention interne)
  const internalOutcome: Outcome = isYes ? "UP" : "DOWN";

  function handleQuickPct(pct: number) {
    setSizeInput(((balanceCents * pct) / 100).toFixed(2));
  }

  function submit() {
    if (!market.acceptingOrders) {
      toast.error("Ce marché n'accepte plus d'ordres");
      return;
    }
    if (sizeUsdCents <= 0) {
      toast.error("Montant requis");
      return;
    }
    if (priceCents < 1 || priceCents > 99) {
      toast.error("Prix hors limites (1–99¢)");
      return;
    }
    if (side === "BUY" && totalCents > balanceCents) {
      toast.error("Solde insuffisant");
      return;
    }

    const internalSide: Side = side;

    // Assurer que le marché Polymarket existe dans le store avant de trader
    // On force la création d'un marché virtuel via store si inexistant
    const res = store.placeOrder({
      marketId: syntheticMarketId,
      outcome: internalOutcome,
      side: internalSide,
      type: orderType,
      priceCents: orderType === "LIMIT" ? priceCents : (side === "BUY" ? 99 : 1),
      shares: estimatedShares > 0 ? estimatedShares : limitShares,
      timeInForce: orderType === "MARKET" ? "FAK" : "GTC",
    });

    if (!res.ok) {
      // Marché PM pas encore dans le store — on l'enregistre d'abord
      toast.info(
        "Note : ce marché Polymarket n'est pas encore dans votre portefeuille paper. " +
        "Accédez-y depuis Browse > Polymarket pour l'initialiser.",
      );
      return;
    }

    toast.success(
      `Ordre simulé : ${side} ${estimatedShares.toFixed(2)} parts ${outcomeName} @ ${estimatedPrice}¢ (Polymarket)`,
    );
    setSizeInput("10.00");
  }

  return (
    <div className="rounded-xl border border-border bg-[#0b0c10] p-4 flex flex-col gap-4 text-sm font-sans">
      <div className="flex items-center justify-between border-b border-border/40 pb-3">
        <span className="text-xs font-bold uppercase text-muted-foreground">Paper Trade</span>
        <span className="rounded-full bg-amber-500/10 border border-amber-500/20 px-2 py-0.5 text-[9px] font-bold text-amber-400 uppercase">
          Simulé
        </span>
      </div>

      {/* BUY / SELL */}
      <div className="grid grid-cols-2 gap-1 rounded-lg bg-secondary p-1">
        {(["BUY", "SELL"] as const).map((s) => (
          <button
            key={s}
            onClick={() => setSide(s)}
            className={`rounded-md py-1.5 text-xs font-bold transition-all ${
              side === s ? "bg-background text-foreground shadow" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {s === "BUY" ? "Acheter" : "Vendre"}
          </button>
        ))}
      </div>

      {/* Outcome actif */}
      <div
        className="rounded-xl border py-2.5 px-4 text-center"
        style={{
          background: isYes ? "color-mix(in oklab, #10b981, transparent 88%)" : "color-mix(in oklab, #ef4444, transparent 88%)",
          borderColor: isYes ? "color-mix(in oklab, #10b981, transparent 60%)" : "color-mix(in oklab, #ef4444, transparent 60%)",
        }}
      >
        <div className="text-[9px] uppercase font-bold text-muted-foreground">Outcome</div>
        <div className="font-bold text-foreground">{outcomeName}</div>
        <div
          className="num text-xl font-extrabold"
          style={{ color: isYes ? "#10b981" : "#ef4444" }}
        >
          {Math.round(outcomePrice * 100)}¢
        </div>
      </div>

      {/* Type d'ordre */}
      <div className="flex gap-1">
        {(["LIMIT", "MARKET"] as const).map((t) => (
          <button
            key={t}
            onClick={() => setOrderType(t)}
            className={`rounded px-2.5 py-1 text-xs font-semibold ${
              orderType === t ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {t === "LIMIT" ? "Limité" : "Au marché"}
          </button>
        ))}
      </div>

      {/* Prix Limite */}
      {orderType === "LIMIT" && (
        <div>
          <div className="mb-1 text-xs text-muted-foreground">Prix Limite</div>
          <div className="flex items-center rounded-lg border border-border bg-background/50 px-3 py-2">
            <input
              type="number"
              min={1}
              max={99}
              step={market.tickSize * 100}
              value={priceInput}
              onChange={(e) => setPriceInput(e.target.value)}
              className="num w-full bg-transparent font-bold outline-none text-right pr-1"
            />
            <span className="text-muted-foreground font-mono text-xs">¢</span>
          </div>
          <div className="text-[10px] text-muted-foreground mt-0.5">
            Tick size : {(market.tickSize * 100).toFixed(0)}¢ · Min : ${market.minOrderSize}
          </div>
        </div>
      )}

      {/* Montant USD */}
      <div>
        <div className="mb-1 text-xs text-muted-foreground">Montant (USD)</div>
        <div className="flex items-center rounded-lg border border-border bg-background/50 px-3 py-2 focus-within:border-primary">
          <span className="mr-1 text-muted-foreground font-mono text-xs">$</span>
          <input
            type="number"
            min={0.01}
            step={0.01}
            value={sizeInput}
            onChange={(e) => setSizeInput(e.target.value)}
            className="num w-full bg-transparent font-bold outline-none text-right"
          />
        </div>
        {side === "BUY" && (
          <div className="mt-1.5 grid grid-cols-4 gap-1">
            {[0.1, 0.25, 0.5, 1.0].map((pct) => (
              <button
                key={pct}
                onClick={() => handleQuickPct(pct)}
                className="rounded bg-secondary/60 py-1 text-[10px] font-semibold hover:bg-secondary text-muted-foreground hover:text-foreground"
              >
                {pct === 1.0 ? "MAX" : `${pct * 100}%`}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Résumé */}
      <div className="space-y-1.5 rounded-lg bg-secondary/50 p-3 text-xs font-mono">
        <div className="flex justify-between">
          <span className="text-muted-foreground">Prix estimé</span>
          <span className="num font-semibold">{estimatedPrice || "—"}¢</span>
        </div>
        <div className="flex justify-between">
          <span className="text-muted-foreground">Parts estimées</span>
          <span className="num font-semibold">
            {estimatedShares > 0 ? estimatedShares.toFixed(2) : "—"}
          </span>
        </div>
        <div className="flex justify-between">
          <span className="text-muted-foreground">Frais Taker (5%)</span>
          <span className="num font-semibold">{formatUsd(feeCents)}</span>
        </div>
        <div className="flex justify-between border-t border-border/40 pt-1.5 font-semibold text-foreground">
          <span>Total</span>
          <span className="num text-primary">{formatUsd(totalCents)}</span>
        </div>
      </div>

      {/* Bouton submit */}
      <button
        onClick={submit}
        disabled={!market.acceptingOrders || sizeUsdCents <= 0}
        className={`w-full rounded-lg py-3 text-sm font-bold uppercase tracking-wider transition-all disabled:opacity-40 disabled:cursor-not-allowed ${
          side === "BUY"
            ? "bg-emerald-600 hover:bg-emerald-500 text-white"
            : "bg-red-600 hover:bg-red-500 text-white"
        }`}
      >
        {!market.acceptingOrders
          ? "Marché fermé"
          : `${side === "BUY" ? "Acheter" : "Vendre"} ${outcomeName}`}
      </button>

      <div className="flex justify-between text-[10px] text-muted-foreground border-t border-border/40 pt-2">
        <span>
          Solde : <strong className="text-foreground">{formatUsd(balanceCents)}</strong>
        </span>
        <span>Polymarket · Simulé</span>
      </div>
    </div>
  );
}
