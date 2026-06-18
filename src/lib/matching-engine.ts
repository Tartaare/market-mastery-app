import type { Order, Fill, OrderBook, Side, Outcome, OrderBookLevel, OrderStatus } from "./types";

export interface MatchingResult {
  fills: Fill[];
  incomingOrder: Order;
  crossedOrders: Order[]; // Ordres existants modifiés ou remplis
}

/**
 * Moteur de matching déterministe pour un carnet d'ordres d'un outcome (UP ou DOWN).
 * Trie les ordres existants et apparie le nouvel ordre entrant.
 */
export function matchOrder(
  incoming: Order,
  openOrders: Order[]
): MatchingResult {
  const fills: Fill[] = [];
  const crossedOrders: Order[] = [];
  
  // 1. Validations préliminaires
  if (incoming.remainingShares <= 0) {
    return { fills, incomingOrder: incoming, crossedOrders };
  }

  // Filtrer les ordres ouverts du même marché et du même outcome, mais du côté opposé
  const oppositeSide: Side = incoming.side === "BUY" ? "SELL" : "BUY";
  const bookOrders = openOrders.filter(
    (o) =>
      o.marketId === incoming.marketId &&
      o.outcome === incoming.outcome &&
      o.side === oppositeSide &&
      o.status === "OPEN"
  );

  // Trier les ordres opposés :
  // - Si l'entrant est BUY, il veut acheter au prix le plus bas possible (asks triés par prix croissant, puis temps croissant)
  // - Si l'entrant est SELL, il veut vendre au prix le plus élevé possible (bids triés par prix décroissant, puis temps croissant)
  bookOrders.sort((a, b) => {
    if (incoming.side === "BUY") {
      if (a.priceCents !== b.priceCents) {
        return a.priceCents - b.priceCents; // Asks croissant
      }
    } else {
      if (a.priceCents !== b.priceCents) {
        return b.priceCents - a.priceCents; // Bids décroissant
      }
    }
    return a.createdAt - b.createdAt; // FIFO
  });

  // 2. Gestion des modes FOK (Fill Or Kill)
  if (incoming.timeInForce === "FOK") {
    // Calculer si l'ordre complet peut être rempli
    let tempRemaining = incoming.remainingShares;
    let executable = false;
    for (const opp of bookOrders) {
      const priceMatch =
        incoming.side === "BUY"
          ? incoming.priceCents >= opp.priceCents
          : incoming.priceCents <= opp.priceCents;

      if (!priceMatch) break;
      
      const matchShares = Math.min(tempRemaining, opp.remainingShares);
      tempRemaining -= matchShares;
      if (tempRemaining <= 0) {
        executable = true;
        break;
      }
    }

    if (!executable) {
      // Annuler immédiatement l'ordre entrant
      incoming.status = "CANCELLED";
      return { fills, incomingOrder: incoming, crossedOrders };
    }
  }

  // 3. Gestion de Post-Only
  // Si Post-Only est actif, l'ordre ne doit pas s'exécuter immédiatement (il doit être maker).
  // S'il croise le carnet, on l'annule.
  if (incoming.postOnly && bookOrders.length > 0) {
    const bestOppPrice = bookOrders[0].priceCents;
    const wouldCross =
      incoming.side === "BUY"
        ? incoming.priceCents >= bestOppPrice
        : incoming.priceCents <= bestOppPrice;

    if (wouldCross) {
      incoming.status = "CANCELLED";
      return { fills, incomingOrder: incoming, crossedOrders };
    }
  }

  // 4. Boucle de matching
  let hasMatched = false;
  for (const opp of bookOrders) {
    if (incoming.remainingShares <= 0) break;

    // Est-ce que les prix se croisent ?
    // Pour BUY, le prix max de l'acheteur doit être >= prix de vente du vendeur
    // Pour SELL, le prix min du vendeur doit être <= prix d'achat de l'acheteur
    const priceMatch =
      incoming.side === "BUY"
        ? incoming.priceCents >= opp.priceCents
        : incoming.priceCents <= opp.priceCents;

    if (!priceMatch) break; // Plus de croisement possible

    hasMatched = true;
    const matchPrice = opp.priceCents; // Le prix du Maker existant dans le carnet
    const matchShares = Math.min(incoming.remainingShares, opp.remainingShares);

    // Calculer les frais (taker fee uniquement pour l'entrant, le maker a 0% de frais)
    // Taker fee rate fixe par défaut de 0.1% (soit 0.001) appliqué sur le volume en cents
    // Arrondi réaliste au cent le plus proche, min 0 si volume très faible
    const tradeVolumeCents = matchShares * matchPrice;
    const takerFeeCents = Math.round(tradeVolumeCents * 0.001);

    // Créer le fill
    const fillTimestamp = Date.now();
    const fillId = `${incoming.id}-${opp.id}-${fillTimestamp}`;

    const fillIncoming: Fill = {
      id: `${fillId}-taker`,
      orderId: incoming.id,
      marketId: incoming.marketId,
      outcome: incoming.outcome,
      side: incoming.side,
      priceCents: matchPrice,
      shares: matchShares,
      feeCents: takerFeeCents,
      timestamp: fillTimestamp,
    };

    const fillOpposite: Fill = {
      id: `${fillId}-maker`,
      orderId: opp.id,
      marketId: opp.marketId,
      outcome: opp.outcome,
      side: opp.side,
      priceCents: matchPrice,
      shares: matchShares,
      feeCents: 0, // Maker fee est à 0
      timestamp: fillTimestamp,
    };

    fills.push(fillIncoming);
    fills.push(fillOpposite);

    // Mettre à jour l'ordre opposé (Maker)
    opp.remainingShares -= matchShares;
    if (opp.remainingShares <= 0) {
      opp.status = "FILLED";
    } else {
      opp.status = "PARTIALLY_FILLED";
    }
    crossedOrders.push(opp);

    // Mettre à jour l'ordre entrant (Taker)
    incoming.remainingShares -= matchShares;
  }

  // 5. Statut final de l'ordre entrant
  if (incoming.remainingShares <= 0) {
    incoming.status = "FILLED";
  } else {
    if (hasMatched) {
      incoming.status = "PARTIALLY_FILLED";
    }

    // Si c'est un ordre MARKET, ou un FAK (Immediate-Or-Cancel), la partie non remplie est annulée
    if (incoming.type === "MARKET" || incoming.timeInForce === "FAK") {
      incoming.status = "CANCELLED";
    }
  }

  return {
    fills,
    incomingOrder: incoming,
    crossedOrders,
  };
}

/**
 * Calcule un instantané de carnet d'ordres (OrderBook) à partir d'une liste d'ordres ouverts.
 */
export function buildOrderBook(
  marketId: string,
  outcome: Outcome,
  openOrders: Order[]
): OrderBook {
  const marketOrders = openOrders.filter(
    (o) =>
      o.marketId === marketId &&
      o.outcome === outcome &&
      o.status === "OPEN"
  );

  const bidsMap = new Map<number, { shares: number; count: number }>();
  const asksMap = new Map<number, { shares: number; count: number }>();

  for (const o of marketOrders) {
    const targetMap = o.side === "BUY" ? bidsMap : asksMap;
    const current = targetMap.get(o.priceCents) ?? { shares: 0, count: 0 };
    targetMap.set(o.priceCents, {
      shares: current.shares + o.remainingShares,
      count: current.count + 1,
    });
  }

  const bids: OrderBookLevel[] = Array.from(bidsMap.entries())
    .map(([priceCents, data]) => ({
      priceCents,
      shares: data.shares,
      orderCount: data.count,
    }))
    .sort((a, b) => b.priceCents - a.priceCents); // Tri décroissant

  const asks: OrderBookLevel[] = Array.from(asksMap.entries())
    .map(([priceCents, data]) => ({
      priceCents,
      shares: data.shares,
      orderCount: data.count,
    }))
    .sort((a, b) => a.priceCents - b.priceCents); // Tri croissant

  return {
    marketId,
    outcome,
    bids,
    asks,
  };
}

/**
 * Estime le slippage et l'impact de marché pour un ordre MARKET virtuel.
 * Indique combien de shares et à quel prix moyen nous pourrions acheter/vendre.
 */
export function estimateMarketImpact(
  side: Side,
  sizeCents: number, // Budget en USD cents (pour BUY) ou quantité en parts (pour SELL)
  orderBook: OrderBook
): { avgPriceCents: number; sharesFilled: number; feeCents: number; slippagePct: number } {
  const levels = side === "BUY" ? orderBook.asks : orderBook.bids;
  
  if (levels.length === 0) {
    return { avgPriceCents: 0, sharesFilled: 0, feeCents: 0, slippagePct: 0 };
  }

  const bestPrice = levels[0].priceCents;
  let remainingBudget = sizeCents;
  let totalShares = 0;
  let totalCost = 0;

  if (side === "BUY") {
    // On consomme les asks du carnet
    for (const lvl of levels) {
      if (remainingBudget <= 0) break;
      const levelMaxCost = lvl.shares * lvl.priceCents;
      if (remainingBudget >= levelMaxCost) {
        totalShares += lvl.shares;
        totalCost += levelMaxCost;
        remainingBudget -= levelMaxCost;
      } else {
        // Remplissage partiel de ce niveau
        const partialShares = remainingBudget / lvl.priceCents;
        totalShares += partialShares;
        totalCost += remainingBudget;
        remainingBudget = 0;
      }
    }
  } else {
    // Vente : sizeCents représente les shares à vendre, on consomme les bids
    let remainingShares = sizeCents;
    for (const lvl of levels) {
      if (remainingShares <= 0) break;
      const matchShares = Math.min(remainingShares, lvl.shares);
      totalShares += matchShares;
      totalCost += matchShares * lvl.priceCents;
      remainingShares -= matchShares;
    }
  }

  const avgPrice = totalShares > 0 ? totalCost / totalShares : 0;
  const takerFee = Math.round(totalCost * 0.001);
  const slippage = bestPrice > 0 ? Math.max(0, Math.abs(avgPrice - bestPrice) / bestPrice) * 100 : 0;

  return {
    avgPriceCents: Math.round(avgPrice),
    sharesFilled: totalShares,
    feeCents: takerFee,
    slippagePct: parseFloat(slippage.toFixed(2)),
  };
}
