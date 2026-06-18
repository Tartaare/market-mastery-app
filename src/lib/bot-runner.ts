import type { Order, Fill, Position, Trade, Market, Side, Outcome, OrderType } from "./types";
import { ASSETS, DURATIONS } from "./markets";
import { computeUpProbability } from "./markets";
import { matchOrder, buildOrderBook } from "./matching-engine";

export interface BotAccount {
  id: string;
  name: string;
  strategyName: string;
  balanceCents: number;
  positions: Position[];
  orders: Order[];
  trades: Trade[];
  equityHistory: number[]; // Historique de la valeur totale du compte (cents)
}

export interface BotContext {
  market: Market;
  currentPrice: number;
  priceToBeat: number;
  balanceCents: number;
  positions: Position[];
  orders: Order[];
  recentPrices: number[];
}

export type OrderAction = 
  | { type: "PLACE_LIMIT"; outcome: Outcome; side: Side; priceCents: number; shares: number }
  | { type: "PLACE_MARKET"; outcome: Outcome; side: Side; shares: number }
  | { type: "CANCEL_ALL" };

export interface Strategy {
  name: string;
  description: string;
  onTick: (ctx: BotContext) => OrderAction[];
}

// 1. Définition des Stratégies
export const STRATEGIES: Record<string, Strategy> = {
  "Trend Follower (EMA)": {
    name: "Trend Follower (EMA)",
    description: "Achète UP quand le prix croise à la hausse sa moyenne mobile exponentielle rapide, et DOWN sinon.",
    onTick: (ctx) => {
      const prices = ctx.recentPrices;
      if (prices.length < 5) return [];

      // Calcul EMA rapide (3 ticks) et lente (8 ticks)
      const emaFast = computeEMA(prices, 3);
      const emaSlow = computeEMA(prices, 8);

      const actionSide: Outcome = emaFast > emaSlow ? "UP" : "DOWN";
      
      // Vérifier si on a déjà une position du même côté
      const currentPos = ctx.positions.find(p => p.marketId === ctx.market.id);
      if (currentPos && currentPos.outcome === actionSide) {
        return []; // Déjà positionné du bon côté
      }

      const actions: OrderAction[] = [{ type: "CANCEL_ALL" }];
      
      // Investir 10% du capital disponible
      const budget = Math.round(ctx.balanceCents * 0.1);
      if (budget > 100) {
        // Envoi d'un ordre market
        // Le prix estimé est approximatif, l'ordre market s'exécute contre la liquidité dispo
        const shares = budget / 50; 
        actions.push({
          type: "PLACE_MARKET",
          outcome: actionSide,
          side: "BUY",
          shares: Math.round(shares),
        });
      }
      return actions;
    }
  },
  "RSI Mean Reverter": {
    name: "RSI Mean Reverter",
    description: "Achète UP si le RSI < 30 (surchargé à la baisse), et achète DOWN si le RSI > 70 (surchargé à la hausse).",
    onTick: (ctx) => {
      const prices = ctx.recentPrices;
      if (prices.length < 14) return [];

      const rsi = computeRSI(prices, 14);

      const actions: OrderAction[] = [];
      const currentPos = ctx.positions.find(p => p.marketId === ctx.market.id);

      if (rsi < 30 && (!currentPos || currentPos.outcome !== "UP")) {
        actions.push({ type: "CANCEL_ALL" });
        const budget = Math.round(ctx.balanceCents * 0.15);
        if (budget > 100) {
          actions.push({
            type: "PLACE_MARKET",
            outcome: "UP",
            side: "BUY",
            shares: Math.round(budget / 50),
          });
        }
      } else if (rsi > 70 && (!currentPos || currentPos.outcome !== "DOWN")) {
        actions.push({ type: "CANCEL_ALL" });
        const budget = Math.round(ctx.balanceCents * 0.15);
        if (budget > 100) {
          actions.push({
            type: "PLACE_MARKET",
            outcome: "DOWN",
            side: "BUY",
            shares: Math.round(budget / 50),
          });
        }
      }
      return actions;
    }
  },
  "Arbitrageur": {
    name: "Arbitrageur",
    description: "Exploite les inefficacités du carnet d'ordres lorsque la somme des prix UP et DOWN diverge de 100¢.",
    onTick: (ctx) => {
      // Pour simuler l'arbitrage, on compare la probabilité théorique au carnet d'ordres.
      // S'il y a un décalage de plus de 3¢, on achète le token sous-évalué.
      const secondsLeft = Math.max(0, (ctx.market.endMs - Date.now()) / 1000);
      const upProb = computeUpProbability({
        currentPrice: ctx.currentPrice,
        priceToBeat: ctx.priceToBeat,
        secondsLeft,
        annualVol: ASSETS[ctx.market.asset as keyof typeof ASSETS]?.annualVol ?? 0.7,
      });

      const upTargetCents = Math.round(upProb * 100);
      const downTargetCents = 100 - upTargetCents;

      const actions: OrderAction[] = [];
      const budget = Math.round(ctx.balanceCents * 0.2); // Investir 20% du capital
      if (budget < 100) return [];

      // Dans un carnet d'ordres réel, nous aurions regardé le spread.
      // Ici, si la probabilité dévie fortement des 50¢ médians au début de la fenêtre, l'arbitrageur intervient.
      // Arbitrageur se positionne si écart > 5¢
      const currentPos = ctx.positions.find(p => p.marketId === ctx.market.id);

      if (upTargetCents > 55 && (!currentPos || currentPos.outcome !== "UP")) {
        actions.push({ type: "CANCEL_ALL" });
        actions.push({
          type: "PLACE_LIMIT",
          outcome: "UP",
          side: "BUY",
          priceCents: upTargetCents - 2, // Placer un ordre limit sous le prix cible
          shares: Math.round(budget / (upTargetCents - 2)),
        });
      } else if (downTargetCents > 55 && (!currentPos || currentPos.outcome !== "DOWN")) {
        actions.push({ type: "CANCEL_ALL" });
        actions.push({
          type: "PLACE_LIMIT",
          outcome: "DOWN",
          side: "BUY",
          priceCents: downTargetCents - 2,
          shares: Math.round(budget / (downTargetCents - 2)),
        });
      }
      return actions;
    }
  }
};

// 2. Fonctions utilitaires d'indicateurs techniques
function computeEMA(prices: number[], period: number): number {
  let k = 2 / (period + 1);
  let ema = prices[0];
  for (let i = 1; i < prices.length; i++) {
    ema = prices[i] * k + ema * (1 - k);
  }
  return ema;
}

function computeRSI(prices: number[], period: number): number {
  if (prices.length < period + 1) return 50;
  
  let gains = 0;
  let losses = 0;

  for (let i = prices.length - period; i < prices.length; i++) {
    const diff = prices[i] - prices[i - 1];
    if (diff > 0) {
      gains += diff;
    } else {
      losses -= diff;
    }
  }

  if (losses === 0) return 100;
  const rs = (gains / period) / (losses / period);
  return 100 - (100 / (1 + rs));
}

// 3. Moteur de Backtesting
export interface BacktestResult {
  strategyName: string;
  asset: string;
  initialBalance: number;
  finalBalance: number;
  totalReturnPct: number;
  sharpeRatio: number;
  maxDrawdownPct: number;
  totalTrades: number;
  winRatePct: number;
  equityCurve: { timestamp: number; balance: number; value: number }[];
  tradesLog: Trade[];
}

/**
 * Lance un backtest sur un historique de prix donné.
 */
export function runBacktest(
  strategyName: string,
  asset: string,
  priceHistory: { timestamp: number; price: number }[],
  durationKey: "5m" | "15m" = "5m",
  initialBalanceCents = 1000_00 // $1000.00
): BacktestResult {
  const strategy = STRATEGIES[strategyName];
  if (!strategy) throw new Error(`Strategy ${strategyName} not found`);

  const durationMs = durationKey === "5m" ? 5 * 60 * 1000 : 15 * 60 * 1000;
  let balanceCents = initialBalanceCents;
  const positions: Position[] = [];
  const trades: Trade[] = [];
  const openOrders: Order[] = [];
  const equityCurve: { timestamp: number; balance: number; value: number }[] = [];
  
  const recentPrices: number[] = [];
  const priceToBeat = priceHistory.length > 0 ? priceHistory[0].price : 100;
  const marketStartMs = priceHistory.length > 0 ? priceHistory[0].timestamp : Date.now();
  const marketEndMs = marketStartMs + durationMs;

  const mockMarket: Market = {
    id: `${asset}-${durationKey}-backtest`,
    asset,
    duration: durationKey,
    startMs: marketStartMs,
    endMs: marketEndMs,
    priceToBeat,
    currentPrice: priceToBeat,
    finalPrice: null,
    status: "OPEN",
    outcome: null,
    rules: "",
    resolutionSource: "",
    volume24h: 100000,
    liquidity: 50000,
  };

  // Simulation pas à pas
  for (let i = 0; i < priceHistory.length; i++) {
    const frame = priceHistory[i];
    recentPrices.push(frame.price);
    if (recentPrices.length > 50) recentPrices.shift();

    mockMarket.currentPrice = frame.price;

    // Calculer la valeur actuelle du portefeuille
    const currentUpProb = computeUpProbability({
      currentPrice: frame.price,
      priceToBeat,
      secondsLeft: Math.max(0, (marketEndMs - frame.timestamp) / 1000),
      annualVol: ASSETS[asset as keyof typeof ASSETS]?.annualVol ?? 0.7,
    });

    const upPriceCents = Math.round(currentUpProb * 100);
    const downPriceCents = 100 - upPriceCents;

    let positionValue = 0;
    for (const pos of positions) {
      const livePrice = pos.outcome === "UP" ? upPriceCents : downPriceCents;
      positionValue += Math.round(pos.shares * livePrice);
    }

    equityCurve.push({
      timestamp: frame.timestamp,
      balance: balanceCents,
      value: balanceCents + positionValue,
    });

    // Évaluer la stratégie
    const ctx: BotContext = {
      market: mockMarket,
      currentPrice: frame.price,
      priceToBeat,
      balanceCents,
      positions,
      orders: openOrders.filter(o => o.status === "OPEN"),
      recentPrices,
    };

    const actions = strategy.onTick(ctx);

    for (const act of actions) {
      if (act.type === "CANCEL_ALL") {
        // Annuler tous les ordres ouverts
        for (const o of openOrders) {
          if (o.status === "OPEN") {
            o.status = "CANCELLED";
            if (o.side === "BUY") {
              balanceCents += o.reservedCollateralCents;
            }
          }
        }
      } else if (act.type === "PLACE_MARKET") {
        // Exécuter un ordre Market instantané contre un prix midpoint simulé
        const entryPrice = act.outcome === "UP" ? upPriceCents : downPriceCents;
        const totalCost = Math.round(act.shares * entryPrice);
        const fee = Math.round(totalCost * 0.001); // 0.1% fee

        if (act.side === "BUY" && balanceCents >= totalCost + fee) {
          balanceCents -= (totalCost + fee);
          
          // Mettre à jour la position
          const posIdx = positions.findIndex(p => p.outcome === act.outcome);
          if (posIdx >= 0) {
            const pos = positions[posIdx];
            const prevShares = pos.shares;
            pos.shares += act.shares;
            pos.avgPriceCents = Math.round((pos.avgPriceCents * prevShares + entryPrice * act.shares) / pos.shares);
            pos.totalCostCents += totalCost + fee;
          } else {
            positions.push({
              marketId: mockMarket.id,
              outcome: act.outcome,
              shares: act.shares,
              avgPriceCents: entryPrice,
              totalCostCents: totalCost + fee,
              realizedPnlCents: 0,
            });
          }

          trades.push({
            id: `bt-trade-${i}`,
            marketId: mockMarket.id,
            outcome: act.outcome,
            side: "BUY",
            priceCents: entryPrice,
            shares: act.shares,
            totalCents: totalCost,
            feeCents: fee,
            timestamp: frame.timestamp,
          });
        }
      } else if (act.type === "PLACE_LIMIT") {
        // Simuler le placement d'ordre limit
        const entryPrice = act.priceCents;
        const totalCost = Math.round(act.shares * entryPrice);
        
        if (act.side === "BUY" && balanceCents >= totalCost) {
          balanceCents -= totalCost;
          
          const newLimitOrder: Order = {
            id: `bt-limit-${i}`,
            marketId: mockMarket.id,
            outcome: act.outcome,
            side: "BUY",
            type: "LIMIT",
            timeInForce: "GTC",
            priceCents: entryPrice,
            shares: act.shares,
            remainingShares: act.shares,
            postOnly: false,
            createdAt: frame.timestamp,
            status: "OPEN",
            reservedCollateralCents: totalCost,
          };

          // Pour le backtest simplifié, on tente de matcher l'ordre limit immédiatement
          // si le prix actuel traverse son prix de limite
          const livePrice = act.outcome === "UP" ? upPriceCents : downPriceCents;
          if (livePrice <= entryPrice) {
            // Rempli immédiatement
            newLimitOrder.status = "FILLED";
            newLimitOrder.remainingShares = 0;
            const fee = Math.round(totalCost * 0.001);
            balanceCents -= fee; // Appliquer les frais

            const posIdx = positions.findIndex(p => p.outcome === act.outcome);
            if (posIdx >= 0) {
              const pos = positions[posIdx];
              const prevShares = pos.shares;
              pos.shares += act.shares;
              pos.avgPriceCents = Math.round((pos.avgPriceCents * prevShares + entryPrice * act.shares) / pos.shares);
              pos.totalCostCents += totalCost + fee;
            } else {
              positions.push({
                marketId: mockMarket.id,
                outcome: act.outcome,
                shares: act.shares,
                avgPriceCents: entryPrice,
                totalCostCents: totalCost + fee,
                realizedPnlCents: 0,
              });
            }

            trades.push({
              id: `bt-trade-${i}`,
              marketId: mockMarket.id,
              outcome: act.outcome,
              side: "BUY",
              priceCents: entryPrice,
              shares: act.shares,
              totalCents: totalCost,
              feeCents: fee,
              timestamp: frame.timestamp,
            });
          } else {
            // Reste ouvert
            openOrders.push(newLimitOrder);
          }
        }
      }
    }
  }

  // Résolution finale du marché à la fin du backtest
  const finalPrice = priceHistory[priceHistory.length - 1].price;
  const outcome: Outcome = finalPrice > priceToBeat ? "UP" : "DOWN";

  // Liquider les positions ouvertes selon la résolution
  for (const pos of positions) {
    if (pos.outcome === outcome) {
      balanceCents += Math.round(pos.shares * 100); // gagnant
    }
  }

  const finalReturn = balanceCents - initialBalanceCents;
  const returnPct = (finalReturn / initialBalanceCents) * 100;

  // Calcul Sharpe Ratio (simplifié) et Max Drawdown
  let maxDrawdown = 0;
  let peak = initialBalanceCents;
  const dailyReturns: number[] = [];

  for (let j = 0; j < equityCurve.length; j++) {
    const totalVal = equityCurve[j].value;
    if (totalVal > peak) {
      peak = totalVal;
    }
    const dd = (peak - totalVal) / peak;
    if (dd > maxDrawdown) {
      maxDrawdown = dd;
    }
    if (j > 0) {
      const prevVal = equityCurve[j - 1].value;
      const dailyRet = prevVal > 0 ? (totalVal - prevVal) / prevVal : 0;
      dailyReturns.push(dailyRet);
    }
  }

  // Sharpe Ratio = (moyenne des rendements) / (écart-type des rendements)
  let sharpe = 0;
  if (dailyReturns.length > 0) {
    const avgReturn = dailyReturns.reduce((sum, val) => sum + val, 0) / dailyReturns.length;
    const variance = dailyReturns.reduce((sum, val) => sum + Math.pow(val - avgReturn, 2), 0) / dailyReturns.length;
    const stdDev = Math.sqrt(variance);
    // Sharpe annualisé (en supposant des ticks de 2s, env. 15.7M ticks/an)
    sharpe = stdDev > 0 ? (avgReturn / stdDev) * Math.sqrt(15770000) : 0;
    // Clamper le Sharpe Ratio pour le rendu propre
    sharpe = Math.min(10, Math.max(-10, sharpe));
  }

  // Taux de réussite (Win Rate) sur les trades
  // Un trade gagnant est un trade dont le profit (soit par revente, soit par résolution finale) est positif
  let winningTrades = 0;
  for (const t of trades) {
    if (t.side === "BUY") {
      // Pour le backtest, si l'outcome de résolution correspond à l'outcome acheté, c'est gagnant
      if (t.outcome === outcome) {
        winningTrades++;
      }
    }
  }
  const winRate = trades.length > 0 ? (winningTrades / trades.length) * 100 : 0;

  return {
    strategyName,
    asset,
    initialBalance: initialBalanceCents / 100,
    finalBalance: balanceCents / 100,
    totalReturnPct: returnPct,
    sharpeRatio: parseFloat(sharpe.toFixed(2)),
    maxDrawdownPct: maxDrawdown * 100,
    totalTrades: trades.length,
    winRatePct: parseFloat(winRate.toFixed(1)),
    equityCurve,
    tradesLog: trades,
  };
}

// 4. Gestionnaire de Bots en direct (Live Bot Runner)
class LiveBotRunner {
  private bots: BotAccount[] = [];
  private recentPriceCache: Record<string, number[]> = {};
  private listeners = new Set<(bots: BotAccount[]) => void>();

  constructor() {
    this.initializeBots();
  }

  private initializeBots() {
    const strats = Object.keys(STRATEGIES);
    // Créer un bot pour chaque stratégie et chaque asset
    let index = 0;
    for (const stratName of strats) {
      for (const asset of ["BTC", "ETH", "SOL"] as const) {
        this.bots.push({
          id: `bot-${index++}`,
          name: `AlgoBot-${asset}-${stratName.split(" ")[0]}`,
          strategyName: stratName,
          balanceCents: 1000_00, // $1000 initial
          positions: [],
          orders: [],
          trades: [],
          equityHistory: [1000_00],
        });
      }
    }
  }

  public getBots(): BotAccount[] {
    return this.bots;
  }

  public subscribe(listener: (bots: BotAccount[]) => void): () => void {
    this.listeners.add(listener);
    listener(this.bots);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * Appelé par le store général ou le price feed à chaque tick de prix en direct
   */
  public onMarketTick(markets: Record<string, Market>, priceMap: Record<string, { price: number; timestamp: number }>) {
    let changed = false;

    for (const bot of this.bots) {
      // Trouver un marché actif pour ce bot
      const asset = bot.name.split("-")[1];
      const activeMarket = Object.values(markets).find(
        (m) => m.asset === asset && m.status === "OPEN" && m.priceToBeat !== null
      );

      if (!activeMarket) continue;

      const tick = priceMap[asset];
      if (!tick) continue;

      // Mettre en cache les prix récents pour les indicateurs techniques
      const cacheKey = `${activeMarket.id}`;
      if (!this.recentPriceCache[cacheKey]) {
        this.recentPriceCache[cacheKey] = [];
      }
      const prices = this.recentPriceCache[cacheKey];
      if (prices.length === 0 || prices[prices.length - 1] !== tick.price) {
        prices.push(tick.price);
        if (prices.length > 50) prices.shift();
      }

      // Contexte pour le bot
      const ctx: BotContext = {
        market: activeMarket,
        currentPrice: tick.price,
        priceToBeat: activeMarket.priceToBeat!,
        balanceCents: bot.balanceCents,
        positions: bot.positions,
        orders: bot.orders.filter((o) => o.status === "OPEN"),
        recentPrices: prices,
      };

      const strategy = STRATEGIES[bot.strategyName];
      if (!strategy) continue;

      const actions = strategy.onTick(ctx);
      if (actions.length === 0) continue;

      changed = true;

      // Traiter les actions du bot
      for (const act of actions) {
        if (act.type === "CANCEL_ALL") {
          // Annuler les ordres ouverts du bot
          for (const o of bot.orders) {
            if (o.status === "OPEN" || o.status === "PARTIALLY_FILLED") {
              o.status = "CANCELLED";
              if (o.side === "BUY") {
                bot.balanceCents += o.reservedCollateralCents;
              }
            }
          }
        } else {
          // Placer un ordre simulé (market)
          const secondsLeft = Math.max(0, (activeMarket.endMs - Date.now()) / 1000);
          const upProb = computeUpProbability({
            currentPrice: tick.price,
            priceToBeat: activeMarket.priceToBeat!,
            secondsLeft,
            annualVol: ASSETS[asset as keyof typeof ASSETS]?.annualVol ?? 0.7,
          });

          const upPriceCents = Math.round(upProb * 100);
          const downPriceCents = 100 - upPriceCents;
          const price = act.outcome === "UP" ? upPriceCents : downPriceCents;

          const totalCost = Math.round(act.shares * price);
          const fee = Math.round(totalCost * 0.001);

          if (bot.balanceCents >= totalCost + fee) {
            bot.balanceCents -= (totalCost + fee);

            // Gérer la position du bot
            const posIdx = bot.positions.findIndex(
              (p) => p.marketId === activeMarket.id && p.outcome === act.outcome
            );

            if (posIdx >= 0) {
              const pos = bot.positions[posIdx];
              const prevShares = pos.shares;
              pos.shares += act.shares;
              pos.avgPriceCents = Math.round((pos.avgPriceCents * prevShares + price * act.shares) / pos.shares);
              pos.totalCostCents += totalCost + fee;
            } else {
              bot.positions.push({
                marketId: activeMarket.id,
                outcome: act.outcome,
                shares: act.shares,
                avgPriceCents: price,
                totalCostCents: totalCost + fee,
                realizedPnlCents: 0,
              });
            }

            // Enregistrer le trade du bot
            bot.trades.unshift({
              id: `bot-trade-${Date.now()}-${Math.random()}`,
              marketId: activeMarket.id,
              outcome: act.outcome,
              side: "BUY",
              priceCents: price,
              shares: act.shares,
              totalCents: totalCost,
              feeCents: fee,
              timestamp: Date.now(),
            });
          }
        }
      }

      // Mettre à jour l'historique d'équité du bot
      const upProb = computeUpProbability({
        currentPrice: tick.price,
        priceToBeat: activeMarket.priceToBeat!,
        secondsLeft: Math.max(0, (activeMarket.endMs - Date.now()) / 1000),
        annualVol: ASSETS[asset as keyof typeof ASSETS]?.annualVol ?? 0.7,
      });

      const upPriceCents = Math.round(upProb * 100);
      const downPriceCents = 100 - upPriceCents;

      let positionValue = 0;
      for (const pos of bot.positions) {
        const livePrice = pos.outcome === "UP" ? upPriceCents : downPriceCents;
        positionValue += Math.round(pos.shares * livePrice);
      }

      bot.equityHistory.push(bot.balanceCents + positionValue);
      if (bot.equityHistory.length > 100) bot.equityHistory.shift();
    }

    if (changed) {
      this.listeners.forEach((l) => l([...this.bots]));
    }
  }

  /**
   * Résout les positions des bots à l'échéance d'un marché
   */
  public resolveBotPositions(marketId: string, outcome: Outcome) {
    for (const bot of this.bots) {
      const posIdx = bot.positions.findIndex(
        (p) => p.marketId === marketId && p.outcome === outcome
      );

      if (posIdx >= 0) {
        const pos = bot.positions[posIdx];
        const winnings = Math.round(pos.shares * 100);
        bot.balanceCents += winnings;
      }

      // Nettoyer les positions de ce marché expiré
      bot.positions = bot.positions.filter((p) => p.marketId !== marketId);
      
      // Annuler les ordres ouverts sur ce marché expiré
      bot.orders = bot.orders.filter((o) => o.marketId !== marketId);
    }
    this.listeners.forEach((l) => l([...this.bots]));
  }
}

export const liveBotRunner = new LiveBotRunner();
