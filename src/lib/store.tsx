import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Order, Fill, Position, Trade, Market, Side, Outcome, OrderType, TimeInForce, OrderStatus, MarketStatus } from "./types";
import { ASSETS, DURATIONS, parseMarketId, computeUpProbability, type Asset, type DurationKey } from "./markets";
import { liveEngine, generateSyntheticOrderBook, type MarketReplayFrame, recordMarketFrame, getRecordedMarketFrames } from "./live-engine";
import { matchOrder, buildOrderBook, estimateMarketImpact } from "./matching-engine";
import { liveBotRunner } from "./bot-runner";
import { toast } from "sonner";

export interface State {
  balanceCents: number;
  reservedCollateralCents: number; // Collateral bloqué dans des ordres ouverts BUY
  orders: Order[];
  fills: Fill[];
  positions: Position[];
  trades: Trade[];
  markets: Record<string, Market>;
}

export interface StoreApi {
  state: State;
  placeOrder: (args: {
    marketId: string;
    outcome: Outcome;
    side: Side;
    type: OrderType;
    priceCents: number; // Requis pour LIMIT, optionnel ou estimé pour MARKET
    shares: number;
    postOnly?: boolean;
    timeInForce?: TimeInForce;
    expirationMinutes?: number;
  }) => { ok: true; order: Order } | { ok: false; error: string };
  cancelOrder: (orderId: string) => { ok: boolean; error?: string };
  cancelAllOrders: (marketId?: string) => void;
  redeemMarket: (marketId: string) => { ok: boolean; payoutCents: number; error?: string };
  resetAccount: () => void;
  getMarketOrderBook: (marketId: string, outcome: Outcome) => any;
  startReplayMode: (marketId: string, speed: number) => void;
  stopReplayMode: () => void;
  isReplaying: boolean;
  replayFrame: MarketReplayFrame | null;
}

const STORAGE_KEY = "polypaper:v2";
const INITIAL_BALANCE = 1000_00; // $1000.00 USD

function defaults(): State {
  return {
    balanceCents: INITIAL_BALANCE,
    reservedCollateralCents: 0,
    orders: [],
    fills: [],
    positions: [],
    trades: [],
    markets: {},
  };
}

function loadState(): State {
  if (typeof window === "undefined") return defaults();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults();
    const parsed = JSON.parse(raw) as State;
    return { ...defaults(), ...parsed };
  } catch {
    return defaults();
  }
}

function saveState(s: State) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
  } catch {}
}

const Ctx = createContext<StoreApi | null>(null);

export function PaperTradingProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>(defaults);
  const [isLoaded, setIsLoaded] = useState(false);
  const [isReplaying, setIsReplaying] = useState(false);
  const [replayFrame, setReplayFrame] = useState<MarketReplayFrame | null>(null);

  const stateRef = useRef(state);
  stateRef.current = state;

  // Charger l'état depuis localStorage au premier montage client
  useEffect(() => {
    setState(loadState());
    setIsLoaded(true);
  }, []);

  // Persister l'état uniquement après le chargement initial
  useEffect(() => {
    if (isLoaded) {
      saveState(state);
    }
  }, [state, isLoaded]);

  // Synchronisation et résolution automatique des marchés via les prix en temps réel
  useEffect(() => {
    if (isReplaying) return; // Ne pas utiliser le flux Binance WS si on est en replay

    const unsub = liveEngine.subscribe((priceMap) => {
      if (!isLoaded) return;
      setState((prev) => {
        let changed = false;
        const markets = { ...prev.markets };
        let balanceCents = prev.balanceCents;
        let reservedCollateralCents = prev.reservedCollateralCents;
        let orders = [...prev.orders];
        const now = Date.now();

        // 1. Découverte et initialisation des marchés
        const activeList = generateActiveMarketsLocal(now);
        for (const m of activeList) {
          if (!markets[m.id]) {
            markets[m.id] = m;
            changed = true;
          }
        }

        // 2. Mise à jour des prix courants et capture du priceToBeat
        for (const id of Object.keys(markets)) {
          const m = markets[id];
          const tick = priceMap[m.asset as Asset];
          if (!tick) continue;

          // Mettre à jour le prix courant
          if (m.currentPrice !== tick.price) {
            m.currentPrice = tick.price;
            changed = true;
          }

          // Capturer le priceToBeat (au début de la fenêtre ou premier tick sur/après startMs)
          if (m.priceToBeat === null && now >= m.startMs) {
            m.priceToBeat = tick.price;
            changed = true;
          }
        }

        // 3. Expiration des ordres GTD
        for (const o of orders) {
          if (o.status === "OPEN" || o.status === "PARTIALLY_FILLED") {
            if (o.expirationMs && now >= o.expirationMs) {
              o.status = "EXPIRED";
              changed = true;
              // Rembourser le collateral réservé pour les BUY
              if (o.side === "BUY") {
                const refund = Math.round(o.remainingShares * o.priceCents);
                reservedCollateralCents = Math.max(0, reservedCollateralCents - refund);
                balanceCents += refund;
              }
            }
          }
        }

        // 4. Résolution automatique des marchés expirés
        for (const id of Object.keys(markets)) {
          const m = markets[id];
          if (m.status !== "OPEN") continue;

          if (now >= m.endMs) {
            // Le marché a expiré, déterminer l'outcome
            const tick = priceMap[m.asset as Asset];
            const finalPrice = tick ? tick.price : (m.currentPrice ?? m.priceToBeat ?? 0);
            const targetPrice = m.priceToBeat ?? finalPrice;
            
            m.finalPrice = finalPrice;
            m.outcome = finalPrice > targetPrice ? "UP" : "DOWN";
            m.status = "REDEEMABLE"; // Devient réclamable par l'utilisateur
            changed = true;

            // Résoudre les positions des bots
            liveBotRunner.resolveBotPositions(id, m.outcome);

            // Annuler tous les ordres ouverts sur ce marché expiré
            for (const o of orders) {
              if (o.marketId === id && (o.status === "OPEN" || o.status === "PARTIALLY_FILLED")) {
                o.status = "CANCELLED";
                if (o.side === "BUY") {
                  const refund = Math.round(o.remainingShares * o.priceCents);
                  reservedCollateralCents = Math.max(0, reservedCollateralCents - refund);
                  balanceCents += refund;
                }
              }
            }
          }
        }

        // 5. Enregistrement d'historique de carnet (frame de replay) pour chaque marché actif
        for (const id of Object.keys(markets)) {
          const m = markets[id];
          if (m.status === "OPEN" && m.currentPrice !== null && m.priceToBeat !== null) {
            const upBook = generateSyntheticOrderBook(id, "UP", m.currentPrice, m.priceToBeat, m.endMs, ASSETS[m.asset as Asset].annualVol, orders);
            const downBook = generateSyntheticOrderBook(id, "DOWN", m.currentPrice, m.priceToBeat, m.endMs, ASSETS[m.asset as Asset].annualVol, orders);
            
            const lastTrades = prev.trades.filter((t) => t.marketId === id);
            const lastTradePrice = lastTrades.length > 0 ? lastTrades[0].priceCents : null;

            recordMarketFrame(id, {
              timestamp: now,
              currentPrice: m.currentPrice,
              upBook,
              downBook,
              lastTradePriceCents: lastTradePrice,
            });
          }
        }

        if (!changed) return prev;
        return {
          ...prev,
          markets,
          balanceCents,
          reservedCollateralCents,
          orders,
        };
      });

      // Exécuter les bots à chaque tick de prix en direct
      liveBotRunner.onMarketTick(stateRef.current.markets, priceMap);
    });

    return unsub;
  }, [isReplaying]);

  // Générer des marchés par défaut
  function generateActiveMarketsLocal(now: number): Market[] {
    const assets: Asset[] = ["BTC", "ETH", "SOL", "XRP"];
    const list: Market[] = [];
    for (const asset of assets) {
      for (const dk of ["5m", "15m", "1h", "1d"] as DurationKey[]) {
        const dur = DURATIONS[dk].ms;
        const start = Math.floor(now / dur) * dur;
        // Créer la fenêtre courante et la prochaine
        for (let i = 0; i < 2; i++) {
          const s = start + i * dur;
          const id = `${asset}-${dk}-${s}`;
          list.push({
            id,
            asset,
            duration: dk,
            startMs: s,
            endMs: s + dur,
            priceToBeat: null,
            currentPrice: null,
            finalPrice: null,
            status: "OPEN",
            outcome: null,
            rules: `Résolution basée sur le prix du ${asset} sur Binance à la fin de la fenêtre. Si le prix final est supérieur au prix cible de départ, le token UP gagne et vaut $1.00 (100¢). Sinon, le token DOWN gagne et vaut $1.00 (100¢).`,
            resolutionSource: `Binance ${ASSETS[asset].binance} API`,
            volume24h: 124500 + Math.floor(Math.sin(s) * 50000),
            liquidity: 45000 + Math.floor(Math.cos(s) * 20000),
          });
        }
      }
    }
    return list;
  }

  // Obtenir le carnet d'ordres complet (synthétique fusionné avec les ordres réels)
  const getMarketOrderBook = (marketId: string, outcome: Outcome) => {
    if (isReplaying && replayFrame) {
      return outcome === "UP" ? replayFrame.upBook : replayFrame.downBook;
    }

    const m = state.markets[marketId];
    if (!m) return { marketId, outcome, bids: [], asks: [] };

    // Construire le carnet d'ordres en filtrant les ordres de l'utilisateur
    return generateSyntheticOrderBook(
      marketId,
      outcome,
      m.currentPrice,
      m.priceToBeat,
      m.endMs,
      ASSETS[m.asset as Asset]?.annualVol ?? 0.7,
      state.orders
    );
  };

  // Placer un ordre (Limit ou Market)
  const placeOrder = (args: {
    marketId: string;
    outcome: Outcome;
    side: Side;
    type: OrderType;
    priceCents: number;
    shares: number;
    postOnly?: boolean;
    timeInForce?: TimeInForce;
    expirationMinutes?: number;
  }) => {
    const { marketId, outcome, side, type, priceCents, shares, postOnly = false, timeInForce = "GTC", expirationMinutes } = args;

    const m = stateRef.current.markets[marketId];
    if (!m) return { ok: false, error: "Market not found" };
    if (m.status !== "OPEN") return { ok: false, error: "Trading is closed on this market" };

    if (shares <= 0) return { ok: false, error: "Shares must be greater than zero" };
    if (priceCents < 1 || priceCents > 99) return { ok: false, error: "Price must be between 1¢ and 99¢" };

    const orderCostCents = Math.round(shares * priceCents);

    // 1. Validation de la balance / positions pour le collatéral
    if (side === "BUY") {
      const availableBalance = stateRef.current.balanceCents;
      if (orderCostCents > availableBalance) {
        return { ok: false, error: `Insufficient balance. Required: $${(orderCostCents / 100).toFixed(2)}, Available: $${(availableBalance / 100).toFixed(2)}` };
      }
    } else {
      // Vendre : Vérifier si l'utilisateur possède bien les parts requises
      const pos = stateRef.current.positions.find(
        (p) => p.marketId === marketId && p.outcome === outcome
      );
      if (!pos || pos.shares < shares) {
        return { ok: false, error: `Insufficient shares. Required: ${shares.toFixed(2)}, Owned: ${pos ? pos.shares.toFixed(2) : "0.00"}` };
      }

      // Vérifier si ces parts ne sont pas déjà bloquées dans d'autres ordres SELL ouverts
      const reservedShares = stateRef.current.orders
        .filter((o) => o.marketId === marketId && o.outcome === outcome && o.side === "SELL" && (o.status === "OPEN" || o.status === "PARTIALLY_FILLED"))
        .reduce((sum, o) => sum + o.remainingShares, 0);

      if (pos.shares - reservedShares < shares) {
        return { ok: false, error: `Shares already reserved in other open sell orders` };
      }
    }

    // 2. Création de l'entité Order
    const now = Date.now();
    const expirationMs = expirationMinutes ? now + expirationMinutes * 60 * 1000 : undefined;
    const orderId = `${now}-${Math.random().toString(36).substring(2, 8)}`;

    const newOrder: Order = {
      id: orderId,
      marketId,
      outcome,
      side,
      type,
      timeInForce: type === "MARKET" ? "FAK" : timeInForce, // FAK par défaut pour les ordres market
      priceCents: type === "MARKET" ? (side === "BUY" ? 99 : 1) : priceCents,
      shares,
      remainingShares: shares,
      postOnly: type === "MARKET" ? false : postOnly,
      expirationMs,
      createdAt: now,
      status: "OPEN",
      reservedCollateralCents: side === "BUY" ? orderCostCents : 0,
    };

    // 3. Simuler l'Orderbook existant pour y confronter le Matching Engine
    // On génère le carnet synthétique sans nos propres ordres ouverts (pour éviter l'auto-matching)
    const book = generateSyntheticOrderBook(
      marketId,
      outcome,
      m.currentPrice,
      m.priceToBeat,
      m.endMs,
      ASSETS[m.asset as Asset]?.annualVol ?? 0.7,
      stateRef.current.orders.filter((o) => o.id !== orderId)
    );

    // Convertir les niveaux du carnet d'ordres en ordres "robot" fictifs pour le matching engine
    const oppSide: Side = side === "BUY" ? "SELL" : "BUY";
    const oppLevels = oppSide === "BUY" ? book.bids : book.asks;
    const robotOrders: Order[] = oppLevels.map((lvl, index) => ({
      id: `robot-${oppSide.toLowerCase()}-${lvl.priceCents}-${index}`,
      marketId,
      outcome,
      side: oppSide,
      type: "LIMIT",
      timeInForce: "GTC",
      priceCents: lvl.priceCents,
      shares: lvl.shares,
      remainingShares: lvl.shares,
      postOnly: false,
      createdAt: now - 1000,
      status: "OPEN",
      reservedCollateralCents: 0,
    }));

    // Confronter notre ordre contre les ordres robots + nos autres ordres limites réels opposés
    const realOppOrders = stateRef.current.orders.filter(
      (o) => o.marketId === marketId && o.outcome === outcome && o.side === oppSide && (o.status === "OPEN" || o.status === "PARTIALLY_FILLED")
    );

    const matchPool = [...robotOrders, ...realOppOrders];
    const matchResult = matchOrder(newOrder, matchPool);

    // 4. Appliquer les résultats du Matching Engine
    setState((prev) => {
      let balanceCents = prev.balanceCents;
      let reservedCollateralCents = prev.reservedCollateralCents;
      const orders = [...prev.orders];
      const fills = [...prev.fills];
      const positions = [...prev.positions];
      const trades = [...prev.trades];

      const processedOrder = matchResult.incomingOrder;
      const matchedFills = matchResult.fills;

      // Ajouter l'ordre de l'utilisateur
      orders.push(processedOrder);

      // Bloquer le collateral initial si l'ordre BUY est ouvert (ou partiellement rempli)
      if (side === "BUY") {
        balanceCents -= orderCostCents;
        reservedCollateralCents += orderCostCents;
      }

      // Appliquer les exécutions (Fills)
      for (const f of matchedFills) {
        // Ignorer les fills fictifs des robots
        if (f.orderId.startsWith("robot")) continue;

        // Enregistrer le fill
        fills.push(f);

        // Enregistrer dans le flux de trades
        trades.unshift({
          id: f.id,
          marketId: f.marketId,
          outcome: f.outcome,
          side: f.side,
          priceCents: f.priceCents,
          shares: f.shares,
          totalCents: Math.round(f.shares * f.priceCents),
          feeCents: f.feeCents,
          timestamp: f.timestamp,
        });

        // Gérer les positions
        const posIdx = positions.findIndex(
          (p) => p.marketId === f.marketId && p.outcome === f.outcome
        );

        if (f.side === "BUY") {
          // Achat de parts
          const cost = Math.round(f.shares * f.priceCents) + f.feeCents;
          
          if (posIdx >= 0) {
            const pos = positions[posIdx];
            const prevShares = pos.shares;
            const newShares = prevShares + f.shares;
            const newAvgPrice = (pos.avgPriceCents * prevShares + f.priceCents * f.shares) / newShares;
            
            positions[posIdx] = {
              ...pos,
              shares: newShares,
              avgPriceCents: Math.round(newAvgPrice),
              totalCostCents: pos.totalCostCents + cost,
            };
          } else {
            positions.push({
              marketId: f.marketId,
              outcome: f.outcome,
              shares: f.shares,
              avgPriceCents: f.priceCents,
              totalCostCents: cost,
              realizedPnlCents: 0,
            });
          }

          // Ajustement du collateral bloqué :
          // Le prix max estimé était priceCents. L'exécution réelle est f.priceCents.
          // Différence restituée à la balance.
          const initialCollateralReserved = Math.round(f.shares * processedOrder.priceCents);
          const actualCollateralSpent = Math.round(f.shares * f.priceCents);
          const savings = initialCollateralReserved - actualCollateralSpent;

          // Déduire le collateral consommé et les frais de transaction
          reservedCollateralCents = Math.max(0, reservedCollateralCents - initialCollateralReserved);
          balanceCents = balanceCents + savings - f.feeCents;
        } else {
          // Vente de parts
          if (posIdx >= 0) {
            const pos = positions[posIdx];
            const prevShares = pos.shares;
            const newShares = Math.max(0, prevShares - f.shares);
            const proceeds = Math.round(f.shares * f.priceCents) - f.feeCents;
            
            // Calcul du PnL réalisé : (prix de vente - prix moyen) * parts vendues - frais
            const realizedPnl = Math.round((f.priceCents - pos.avgPriceCents) * f.shares) - f.feeCents;
            
            // Ajuster proportionnellement le coût restant
            const newCost = prevShares > 0 ? pos.totalCostCents * (newShares / prevShares) : 0;

            if (newShares === 0) {
              // Position fermée
              positions.splice(posIdx, 1);
            } else {
              positions[posIdx] = {
                ...pos,
                shares: newShares,
                totalCostCents: Math.round(newCost),
                realizedPnlCents: pos.realizedPnlCents + realizedPnl,
              };
            }

            // Ajouter le produit de la vente à la balance libre
            balanceCents += proceeds;
          }
        }
      }

      // Si l'ordre est déjà finalisé (FILLED ou CANCELLED suite à FOK/FAK)
      if (processedOrder.status === "FILLED" || processedOrder.status === "CANCELLED") {
        if (side === "BUY") {
          // Rendre le collateral réservé restant qui n'a pas été consommé
          const unusedShares = processedOrder.remainingShares;
          const refund = Math.round(unusedShares * processedOrder.priceCents);
          reservedCollateralCents = Math.max(0, reservedCollateralCents - refund);
          balanceCents += refund;
        }
      }

      // Mettre à jour également les vrais ordres croisés de l'utilisateur s'il y en avait
      for (const cro of matchResult.crossedOrders) {
        if (cro.id.startsWith("robot")) continue;
        const oIdx = orders.findIndex((o) => o.id === cro.id);
        if (oIdx >= 0) {
          orders[oIdx] = { ...cro };
        }
      }

      return {
        ...prev,
        orders,
        fills,
        positions,
        trades,
        balanceCents,
        reservedCollateralCents,
      };
    });

    return { ok: true, order: newOrder };
  };

  // Annuler un ordre ouvert
  const cancelOrder = (orderId: string) => {
    let ok = false;
    setState((prev) => {
      const orders = [...prev.orders];
      const oIdx = orders.findIndex((o) => o.id === orderId);

      if (oIdx >= 0 && (orders[oIdx].status === "OPEN" || orders[oIdx].status === "PARTIALLY_FILLED")) {
        const o = { ...orders[oIdx] };
        o.status = "CANCELLED";
        orders[oIdx] = o;
        ok = true;

        let balanceCents = prev.balanceCents;
        let reservedCollateralCents = prev.reservedCollateralCents;

        // Si c'était un ordre BUY, restituer le collateral non utilisé
        if (o.side === "BUY") {
          const refund = Math.round(o.remainingShares * o.priceCents);
          reservedCollateralCents = Math.max(0, reservedCollateralCents - refund);
          balanceCents += refund;
        }

        return {
          ...prev,
          orders,
          balanceCents,
          reservedCollateralCents,
        };
      }
      return prev;
    });

    return ok ? { ok: true } : { ok: false, error: "Order not active or not found" };
  };

  // Annuler tous les ordres (ou filtrer par marché)
  const cancelAllOrders = (marketId?: string) => {
    setState((prev) => {
      let balanceCents = prev.balanceCents;
      let reservedCollateralCents = prev.reservedCollateralCents;
      const orders = prev.orders.map((o) => {
        const match = !marketId || o.marketId === marketId;
        if (match && (o.status === "OPEN" || o.status === "PARTIALLY_FILLED")) {
          const cancelled = { ...o, status: "CANCELLED" as OrderStatus };
          if (o.side === "BUY") {
            const refund = Math.round(o.remainingShares * o.priceCents);
            reservedCollateralCents = Math.max(0, reservedCollateralCents - refund);
            balanceCents += refund;
          }
          return cancelled;
        }
        return o;
      });

      return {
        ...prev,
        orders,
        balanceCents,
        reservedCollateralCents,
      };
    });
    toast.success("All open orders cancelled");
  };

  // Redeem des tokens gagnants d'un marché résolu
  const redeemMarket = (marketId: string) => {
    const m = stateRef.current.markets[marketId];
    if (!m) return { ok: false, payoutCents: 0, error: "Market not found" };
    if (m.status !== "REDEEMABLE" && m.status !== "RESOLVED") {
      return { ok: false, payoutCents: 0, error: "Market is not resolved yet" };
    }

    let payoutCents = 0;
    let ok = false;

    setState((prev) => {
      const positions = [...prev.positions];
      const markets = { ...prev.markets };
      let balanceCents = prev.balanceCents;

      const posIdx = positions.findIndex(
        (p) => p.marketId === marketId && p.outcome === m.outcome
      );

      // S'il y a une position gagnante
      if (posIdx >= 0) {
        const pos = positions[posIdx];
        payoutCents = Math.round(pos.shares * 100); // 1 share = $1.00 (100¢)
        balanceCents += payoutCents;
        ok = true;

        // Retirer la position du tableau
        positions.splice(posIdx, 1);
      }

      // Nettoyer également les positions perdantes sur ce marché
      const losePosIdx = positions.findIndex(
        (p) => p.marketId === marketId && p.outcome !== m.outcome
      );
      if (losePosIdx >= 0) {
        positions.splice(losePosIdx, 1);
        ok = true;
      }

      // Marquer le marché comme REDEEMED
      markets[marketId] = {
        ...m,
        status: "REDEEMED",
      };

      return {
        ...prev,
        positions,
        markets,
        balanceCents,
      };
    });

    if (ok || payoutCents > 0) {
      toast.success(`Redeemed! Received $${(payoutCents / 100).toFixed(2)} USD`);
      return { ok: true, payoutCents };
    } else {
      // Pas de positions détenues sur ce marché
      setState((prev) => ({
        ...prev,
        markets: {
          ...prev.markets,
          [marketId]: { ...m, status: "REDEEMED" },
        },
      }));
      return { ok: true, payoutCents: 0 };
    }
  };

  // Replay historique
  const startReplayMode = (marketId: string, speed: number) => {
    const frames = getRecordedMarketFrames(marketId);
    if (frames.length === 0) {
      toast.error("No historical data recorded for this market yet.");
      return;
    }

    setIsReplaying(true);
    setReplayFrame(frames[0]);

    liveEngine.startReplay(frames, speed, (frame) => {
      setReplayFrame(frame);
      // Synchroniser le prix courant du marché dans le store pendant le replay
      setState((prev) => {
        const markets = { ...prev.markets };
        if (markets[marketId]) {
          markets[marketId] = {
            ...markets[marketId],
            currentPrice: frame.currentPrice,
          };
        }
        return { ...prev, markets };
      });
    });

    toast.info(`Started replay mode (${speed}x speed)`);
  };

  const stopReplayMode = () => {
    setIsReplaying(false);
    setReplayFrame(null);
    liveEngine.stopReplay();
    toast.info("Replay stopped. Restored live feed.");
  };

  // Remise à zéro
  const resetAccount = () => {
    setState(defaults());
    toast.success("Account reset successfully");
  };

  const api: StoreApi = useMemo(
    () => ({
      state,
      placeOrder,
      cancelOrder,
      cancelAllOrders,
      redeemMarket,
      resetAccount,
      getMarketOrderBook,
      startReplayMode,
      stopReplayMode,
      isReplaying,
      replayFrame,
    }),
    [state, isReplaying, replayFrame]
  );

  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}

export function useStore(): StoreApi {
  const s = useContext(Ctx);
  if (!s) throw new Error("useStore must be used inside PaperTradingProvider");
  return s;
}

export function liveUpCents(args: {
  asset: Asset;
  currentPrice: number;
  priceToBeat: number | null;
  endMs: number;
}): number {
  const { asset, currentPrice, priceToBeat, endMs } = args;
  if (priceToBeat == null) return 50;
  const secondsLeft = Math.max(0, (endMs - Date.now()) / 1000);
  const p = computeUpProbability({
    currentPrice,
    priceToBeat,
    secondsLeft,
    annualVol: ASSETS[asset]?.annualVol ?? 0.7,
  });
  return Math.min(99, Math.max(1, Math.round(p * 100)));
}

export function formatUsd(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const v = Math.abs(cents) / 100;
  return `${sign}$${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
