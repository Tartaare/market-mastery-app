import { useState, useEffect } from "react";
import { toast } from "sonner";
import { ArrowDownRight, ArrowUpRight, HelpCircle } from "lucide-react";
import { useStore, formatUsd } from "@/lib/store";
import type { Side, Outcome, OrderType, TimeInForce } from "@/lib/types";
import { estimateMarketImpact } from "@/lib/matching-engine";

interface Props {
  marketId: string;
  upCents: number; // Prix théorique ou midpoint de UP
  marketOpen: boolean;
  balanceCents: number;
}

export function TradePanel({ marketId, upCents, marketOpen, balanceCents }: Props) {
  const { placeOrder, getMarketOrderBook } = useStore();

  const [side, setSide] = useState<Side>("BUY");
  const [outcome, setOutcome] = useState<Outcome>("UP");
  const [orderType, setOrderType] = useState<OrderType>("LIMIT");
  const [timeInForce, setTimeInForce] = useState<TimeInForce>("GTC");
  
  // Inputs
  const [priceInput, setPriceInput] = useState<string>("");
  const [sizeInput, setSizeInput] = useState<string>("100.00"); // en USD
  const [sharesInput, setSharesInput] = useState<string>(""); // en parts
  const [sizeMode, setSizeMode] = useState<"USD" | "SHARES">("USD");
  
  // Options
  const [postOnly, setPostOnly] = useState<boolean>(false);
  const [expirationMinutes, setExpirationMinutes] = useState<string>("60");
  const [isOneTap, setIsOneTap] = useState<boolean>(false);

  // Prix midpoint dynamique de l'outcome choisi
  const currentOutcomePrice = outcome === "UP" ? upCents : 100 - upCents;

  // Initialiser ou réajuster le prix limit par défaut
  useEffect(() => {
    if (orderType === "LIMIT" && !priceInput) {
      setPriceInput(currentOutcomePrice.toString());
    }
  }, [currentOutcomePrice, orderType]);

  // Récupérer le carnet d'ordres pour les estimations
  const book = getMarketOrderBook(marketId, outcome);

  // Convertir et calculer les valeurs
  const limitPriceCents = orderType === "LIMIT" ? Math.round(parseFloat(priceInput) || 0) : 99;
  
  let sizeUsdCents = 0;
  let sharesCount = 0;

  if (sizeMode === "USD") {
    sizeUsdCents = Math.round((parseFloat(sizeInput) || 0) * 100);
    // En mode LIMIT, shares = USD / prix. En mode MARKET, on estime contre le carnet.
    if (orderType === "LIMIT") {
      sharesCount = limitPriceCents > 0 ? sizeUsdCents / limitPriceCents : 0;
    } else {
      // Ordre Market : Estimation de l'impact
      const impact = estimateMarketImpact("BUY", sizeUsdCents, book);
      sharesCount = impact.sharesFilled;
    }
  } else {
    sharesCount = parseFloat(sharesInput) || 0;
    if (orderType === "LIMIT") {
      sizeUsdCents = Math.round(sharesCount * limitPriceCents);
    } else {
      const impact = estimateMarketImpact("SELL", sharesCount, book);
      sizeUsdCents = Math.round(sharesCount * (impact.avgPriceCents || currentOutcomePrice));
    }
  }

  // Calcul du Market Impact, Slippage et Frais en temps réel
  const orderSideForImpact: Side = side === "BUY" ? "BUY" : "SELL";
  const sizeForImpact = side === "BUY" ? sizeUsdCents : sharesCount;
  
  const impactEstimate = estimateMarketImpact(orderSideForImpact, sizeForImpact, book);
  
  const estimatedAvgPrice = orderType === "MARKET" ? impactEstimate.avgPriceCents : limitPriceCents;
  const estimatedFills = orderType === "MARKET" ? impactEstimate.sharesFilled : sharesCount;
  const estimatedFees = orderType === "LIMIT" ? Math.round(sizeUsdCents * 0.001) : impactEstimate.feeCents;
  const estimatedSlippage = orderType === "MARKET" ? impactEstimate.slippagePct : 0;

  const totalRequiredCents = side === "BUY" ? sizeUsdCents + estimatedFees : sizeUsdCents;

  function handleQuickPercent(pct: number) {
    if (side === "BUY") {
      const budget = Math.round(balanceCents * pct);
      setSizeInput((budget / 100).toFixed(2));
      setSizeMode("USD");
    } else {
      // Vente: Max en parts détenues
      toast.info("Ajustez vos parts manuellement depuis le portefeuille.");
    }
  }

  function submitOrder() {
    if (!marketOpen) {
      toast.error("Market is closed");
      return;
    }

    if (sharesCount <= 0) {
      toast.error("Quantity must be greater than zero");
      return;
    }

    if (side === "BUY" && totalRequiredCents > balanceCents) {
      toast.error("Insufficient balance");
      return;
    }

    const price = orderType === "LIMIT" ? limitPriceCents : (side === "BUY" ? 99 : 1);

    const res = placeOrder({
      marketId,
      outcome,
      side,
      type: orderType,
      priceCents: price,
      shares: sharesCount,
      postOnly: orderType === "LIMIT" ? postOnly : false,
      timeInForce: orderType === "LIMIT" ? timeInForce : "FAK",
      expirationMinutes: timeInForce === "GTD" ? parseInt(expirationMinutes) : undefined,
    });

    if (!res.ok) {
      toast.error(res.error);
    } else {
      toast.success(
        `${side === "BUY" ? "Acheté" : "Vendu"} ${res.order.shares.toFixed(2)} parts de ${outcome} @ ${
          orderType === "LIMIT" ? `${res.order.priceCents}¢ (LIMIT)` : "MARKET"
        }`
      );
      // Réinitialiser les champs au besoin
      if (sizeMode === "USD") {
        setSizeInput("10.00");
      } else {
        setSharesInput("");
      }
    }
  }

  return (
    <div className="flex flex-col gap-4 rounded-xl border border-border bg-[#0b0c10] p-4 text-sm font-sans">
      {/* Sélecteur de Side (BUY/SELL) */}
      <div className="grid grid-cols-2 gap-1 rounded-lg bg-secondary p-1">
        <button
          onClick={() => setSide("BUY")}
          className={`rounded-md py-1.5 text-xs font-bold transition-all ${
            side === "BUY" ? "bg-background text-foreground shadow" : "text-muted-foreground hover:text-foreground"
          }`}
        >
          Acheter
        </button>
        <button
          onClick={() => setSide("SELL")}
          className={`rounded-md py-1.5 text-xs font-bold transition-all ${
            side === "SELL" ? "bg-background text-foreground shadow" : "text-muted-foreground hover:text-foreground"
          }`}
        >
          Vendre
        </button>
      </div>

      {/* Sélecteur d'Outcome (UP/DOWN) */}
      <div className="grid grid-cols-2 gap-2">
        <button
          onClick={() => {
            setOutcome("UP");
            if (orderType === "LIMIT") setPriceInput(upCents.toString());
          }}
          className={`flex flex-col items-center justify-center rounded-lg border py-2.5 transition-all ${
            outcome === "UP"
              ? "border-[color:var(--up)] bg-[color-mix(in_oklab,var(--up),transparent_92%)] text-[color:var(--up)]"
              : "border-border bg-transparent text-muted-foreground hover:text-foreground"
          }`}
        >
          <span className="flex items-center gap-1 font-bold text-xs uppercase">
            <ArrowUpRight className="h-3.5 w-3.5" /> UP (YES)
          </span>
          <span className="num text-lg font-extrabold mt-0.5">{upCents}¢</span>
        </button>
        <button
          onClick={() => {
            setOutcome("DOWN");
            if (orderType === "LIMIT") setPriceInput((100 - upCents).toString());
          }}
          className={`flex flex-col items-center justify-center rounded-lg border py-2.5 transition-all ${
            outcome === "DOWN"
              ? "border-[color:var(--down)] bg-[color-mix(in_oklab,var(--down),transparent_92%)] text-[color:var(--down)]"
              : "border-border bg-transparent text-muted-foreground hover:text-foreground"
          }`}
        >
          <span className="flex items-center gap-1 font-bold text-xs uppercase">
            <ArrowDownRight className="h-3.5 w-3.5" /> DOWN (NO)
          </span>
          <span className="num text-lg font-extrabold mt-0.5">{100 - upCents}¢</span>
        </button>
      </div>

      {/* Sélecteur de Type d'Ordre */}
      <div className="flex gap-1.5 border-b border-border/50 pb-2">
        {(["LIMIT", "MARKET"] as OrderType[]).map((t) => (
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
        <div className="ml-auto flex items-center gap-1.5">
          <label className="text-[10px] uppercase text-muted-foreground font-semibold cursor-pointer" htmlFor="onetap">
            One-Tap
          </label>
          <input
            id="onetap"
            type="checkbox"
            checked={isOneTap}
            onChange={(e) => setIsOneTap(e.target.checked)}
            className="rounded border-input text-primary focus:ring-primary h-3.5 w-3.5 accent-primary cursor-pointer"
          />
        </div>
      </div>

      {/* Champs de Saisie */}
      <div className="flex flex-col gap-3">
        {/* Prix Limite (si LIMIT) */}
        {orderType === "LIMIT" && (
          <div>
            <div className="mb-1 flex items-center justify-between text-xs text-muted-foreground">
              <span>Prix Limite</span>
              <span>Midpoint: {currentOutcomePrice}¢</span>
            </div>
            <div className="flex items-center rounded-lg border border-border bg-background/50 px-3 py-2">
              <input
                type="number"
                min="1"
                max="99"
                value={priceInput}
                onChange={(e) => setPriceInput(e.target.value)}
                className="num w-full bg-transparent font-bold outline-none text-right pr-1"
                placeholder={currentOutcomePrice.toString()}
              />
              <span className="text-muted-foreground font-mono text-xs">¢</span>
            </div>
          </div>
        )}

        {/* Quantité USD ou SHARES */}
        <div>
          <div className="mb-1 flex items-center justify-between text-xs text-muted-foreground">
            <span>Saisie en</span>
            <div className="flex gap-2">
              <button
                onClick={() => setSizeMode("USD")}
                className={`font-semibold ${sizeMode === "USD" ? "text-primary" : "hover:text-foreground"}`}
              >
                USD ($)
              </button>
              <span>|</span>
              <button
                onClick={() => setSizeMode("SHARES")}
                className={`font-semibold ${sizeMode === "SHARES" ? "text-primary" : "hover:text-foreground"}`}
              >
                Parts (shares)
              </button>
            </div>
          </div>

          <div className="flex items-center rounded-lg border border-border bg-background/50 px-3 py-2 focus-within:border-primary">
            {sizeMode === "USD" ? (
              <>
                <span className="mr-1 text-muted-foreground font-mono text-xs">$</span>
                <input
                  type="number"
                  value={sizeInput}
                  onChange={(e) => setSizeInput(e.target.value)}
                  className="num w-full bg-transparent font-bold outline-none text-right"
                  placeholder="0.00"
                />
              </>
            ) : (
              <>
                <input
                  type="number"
                  value={sharesInput}
                  onChange={(e) => setSharesInput(e.target.value)}
                  className="num w-full bg-transparent font-bold outline-none text-right pr-1"
                  placeholder="0"
                />
                <span className="text-muted-foreground font-mono text-xs">parts</span>
              </>
            )}
          </div>

          {/* Boutons rapides de pourcentage */}
          {side === "BUY" && (
            <div className="mt-1.5 grid grid-cols-4 gap-1.5">
              {[0.1, 0.25, 0.5, 1.0].map((pct) => (
                <button
                  key={pct}
                  onClick={() => handleQuickPercent(pct)}
                  className="rounded bg-secondary/60 py-1 text-[10px] font-semibold hover:bg-secondary text-muted-foreground hover:text-foreground"
                >
                  {pct === 1.0 ? "MAX" : `${pct * 100}%`}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Options Avancées (uniquement pour LIMIT) */}
      {orderType === "LIMIT" && (
        <div className="rounded-lg bg-secondary/30 p-2.5 flex flex-col gap-2 border border-border/30">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-semibold uppercase text-muted-foreground">Time in Force</span>
            <select
              value={timeInForce}
              onChange={(e) => setTimeInForce(e.target.value as TimeInForce)}
              className="bg-background text-xs font-semibold rounded border border-border px-1.5 py-0.5 outline-none cursor-pointer text-foreground"
            >
              <option value="GTC">GTC (Valide jusqu'à annulation)</option>
              <option value="GTD">GTD (Expiration temporelle)</option>
              <option value="FOK">FOK (Exécution totale ou rien)</option>
              <option value="FAK">FAK (Exécution immédiate + reste annulé)</option>
            </select>
          </div>

          {timeInForce === "GTD" && (
            <div className="flex items-center justify-between border-t border-border/30 pt-1.5 mt-0.5">
              <span className="text-[10px] font-semibold uppercase text-muted-foreground">Expire dans (min)</span>
              <input
                type="number"
                value={expirationMinutes}
                onChange={(e) => setExpirationMinutes(e.target.value)}
                className="w-16 bg-background text-xs font-semibold rounded border border-border px-1.5 py-0.5 outline-none text-right"
              />
            </div>
          )}

          <div className="flex items-center justify-between border-t border-border/30 pt-1.5 mt-0.5">
            <span className="text-[10px] font-semibold uppercase text-muted-foreground flex items-center gap-1">
              Post-Only <HelpCircle className="h-3 w-3 text-muted-foreground" title="L'ordre sera uniquement placé comme Maker dans le carnet d'ordres, sinon annulé." />
            </span>
            <input
              type="checkbox"
              checked={postOnly}
              onChange={(e) => setPostOnly(e.target.checked)}
              className="rounded border-input text-primary focus:ring-primary h-3.5 w-3.5 accent-primary cursor-pointer"
            />
          </div>
        </div>
      )}

      {/* Résumé de l'Ordre */}
      <div className="space-y-1.5 rounded-lg bg-secondary/50 p-3 text-xs font-mono">
        <div className="flex justify-between border-b border-border/40 pb-1 mb-1 font-sans text-muted-foreground">
          <span>DÉTAILS</span>
          <span>VALEURS ESTIMÉES</span>
        </div>
        <div className="flex justify-between">
          <span className="text-muted-foreground">Prix Moyen</span>
          <span className="num font-semibold">
            {orderType === "MARKET" ? `${estimatedAvgPrice || "—"}¢` : `${limitPriceCents}¢`}
          </span>
        </div>
        <div className="flex justify-between">
          <span className="text-muted-foreground">Parts (shares)</span>
          <span className="num font-semibold">{sharesCount.toFixed(2)} parts</span>
        </div>
        <div className="flex justify-between">
          <span className="text-muted-foreground">Slippage & Impact</span>
          <span className={`num font-semibold ${estimatedSlippage > 1 ? "text-amber-500" : "text-muted-foreground"}`}>
            {estimatedSlippage > 0 ? `${estimatedSlippage}%` : "0.00%"}
          </span>
        </div>
        <div className="flex justify-between">
          <span className="text-muted-foreground">Frais Taker (0.1%)</span>
          <span className="num font-semibold">{formatUsd(estimatedFees)}</span>
        </div>
        <div className="flex justify-between border-t border-border/40 pt-1.5 mt-1 font-semibold text-foreground">
          <span>{side === "BUY" ? "Total Requis" : "Total Estimé"}</span>
          <span className="num text-primary">{formatUsd(totalRequiredCents)}</span>
        </div>
      </div>

      {/* Bouton d'Exécution */}
      <button
        onClick={submitOrder}
        disabled={
          !marketOpen ||
          sharesCount <= 0 ||
          (side === "BUY" && totalRequiredCents > balanceCents)
        }
        className={`w-full rounded-lg py-3 text-sm font-bold transition-all disabled:cursor-not-allowed disabled:opacity-40 uppercase tracking-wider ${
          outcome === "UP"
            ? "bg-[color:var(--up)] text-[color:var(--up-foreground)] hover:brightness-110"
            : "bg-[color:var(--down)] text-[color:var(--down-foreground)] hover:brightness-110"
        }`}
      >
        {!marketOpen
          ? "Marché fermé"
          : side === "BUY" && totalRequiredCents > balanceCents
          ? "Solde insuffisant"
          : `${isOneTap ? "One-Tap" : ""} ${side === "BUY" ? "Acheter" : "Vendre"} ${outcome} @ ${
              orderType === "LIMIT" ? `${limitPriceCents}¢` : "MARKET"
            }`}
      </button>

      <div className="flex justify-between items-center text-[10px] text-muted-foreground font-sans pt-1 border-t border-border/40">
        <span>Solde Libre: <strong className="text-foreground">{formatUsd(balanceCents)}</strong></span>
        <span>Simulé — Zéro Risque</span>
      </div>
    </div>
  );
}
