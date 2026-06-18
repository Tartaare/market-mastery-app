import { matchOrder, buildOrderBook } from "./matching-engine";
import type { Order, Side, Outcome, OrderType, TimeInForce } from "./types";

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`[Assertion FAILED] ${message}`);
  }
}

function createMockOrder(args: Partial<Order>): Order {
  return {
    id: `order-${Math.random().toString(36).slice(2, 6)}`,
    marketId: "BTC-5m-1718534400000",
    outcome: "UP",
    side: "BUY",
    type: "LIMIT",
    timeInForce: "GTC",
    priceCents: 50,
    shares: 10,
    remainingShares: 10,
    postOnly: false,
    createdAt: Date.now(),
    status: "OPEN",
    reservedCollateralCents: 500,
    ...args,
  };
}

console.log("=== Lancement des tests du Moteur de Matching ===");

try {
  // Test 1: Matching simple et direct (Limit BUY croise Ask Maker existant)
  console.log("Test 1: Match direct (Limit BUY vs Ask Maker)...");
  const makerAsk = createMockOrder({
    id: "maker-ask",
    side: "SELL",
    priceCents: 45,
    shares: 10,
    remainingShares: 10,
  });

  const takerBuy = createMockOrder({
    id: "taker-buy",
    side: "BUY",
    priceCents: 50,
    shares: 10,
    remainingShares: 10,
  });

  const result1 = matchOrder(takerBuy, [makerAsk]);
  
  assert(result1.fills.length === 2, "Devrait générer 2 fills (un Taker, un Maker)");
  assert(result1.incomingOrder.status === "FILLED", "L'ordre entrant devrait être entièrement rempli");
  assert(result1.crossedOrders[0].status === "FILLED", "Le maker ask devrait être entièrement rempli");
  assert(result1.fills[0].priceCents === 45, "Le fill devrait se faire au prix du Maker (45¢)");
  assert(result1.fills[0].shares === 10, "Devrait avoir exécuté 10 parts");
  // Frais taker de 0.1% sur 10 * 45 = 450 cents -> 0.45 cent -> arrondi à 0 ou 1 cent ?
  // 450 * 0.001 = 0.45. Math.round(0.45) = 0 cent de frais.
  console.log("  ✓ Succès");

  // Test 2: Fills partiels
  console.log("Test 2: Fills partiels...");
  const makerAsk2 = createMockOrder({
    id: "maker-ask-2",
    side: "SELL",
    priceCents: 40,
    shares: 5,
    remainingShares: 5,
  });

  const takerBuy2 = createMockOrder({
    id: "taker-buy-2",
    side: "BUY",
    priceCents: 50,
    shares: 10,
    remainingShares: 10,
  });

  const result2 = matchOrder(takerBuy2, [makerAsk2]);
  
  assert(result2.fills.length === 2, "Devrait générer 2 fills");
  assert(result2.incomingOrder.status === "PARTIALLY_FILLED", "Le taker devrait être partiellement rempli");
  assert(result2.incomingOrder.remainingShares === 5, "Il devrait rester 5 parts à remplir");
  assert(result2.crossedOrders[0].status === "FILLED", "Le maker devrait être entièrement rempli");
  console.log("  ✓ Succès");

  // Test 3: Ordre FOK (Fill Or Kill) - Cas d'échec
  console.log("Test 3: FOK Kill si liquidité insuffisante...");
  const makerAsk3 = createMockOrder({
    id: "maker-ask-3",
    side: "SELL",
    priceCents: 45,
    shares: 5,
    remainingShares: 5,
  });

  const takerBuy3 = createMockOrder({
    id: "taker-buy-3",
    side: "BUY",
    timeInForce: "FOK",
    priceCents: 50,
    shares: 10,
    remainingShares: 10,
  });

  const result3 = matchOrder(takerBuy3, [makerAsk3]);
  assert(result3.fills.length === 0, "Aucun fill ne devrait être généré");
  assert(result3.incomingOrder.status === "CANCELLED", "L'ordre FOK devrait être annulé");
  console.log("  ✓ Succès");

  // Test 4: Ordre FOK (Fill Or Kill) - Cas de succès
  console.log("Test 4: FOK Fill si liquidité suffisante...");
  const makerAsk4 = createMockOrder({
    id: "maker-ask-4",
    side: "SELL",
    priceCents: 45,
    shares: 12,
    remainingShares: 12,
  });

  const takerBuy4 = createMockOrder({
    id: "taker-buy-4",
    side: "BUY",
    timeInForce: "FOK",
    priceCents: 50,
    shares: 10,
    remainingShares: 10,
  });

  const result4 = matchOrder(takerBuy4, [makerAsk4]);
  assert(result4.fills.length === 2, "Devrait générer 2 fills");
  assert(result4.incomingOrder.status === "FILLED", "L'ordre entrant devrait être rempli");
  assert(result4.crossedOrders[0].status === "PARTIALLY_FILLED", "Le maker devrait être partiellement rempli");
  console.log("  ✓ Succès");

  // Test 5: Post-Only
  console.log("Test 5: Post-Only annulé si croise immédiatement...");
  const makerAsk5 = createMockOrder({
    id: "maker-ask-5",
    side: "SELL",
    priceCents: 45,
    shares: 5,
    remainingShares: 5,
  });

  const takerBuy5 = createMockOrder({
    id: "taker-buy-5",
    side: "BUY",
    postOnly: true,
    priceCents: 50, // Croise à 45
    shares: 10,
    remainingShares: 10,
  });

  const result5 = matchOrder(takerBuy5, [makerAsk5]);
  assert(result5.fills.length === 0, "Aucun fill ne devrait être généré pour un Post-Only qui croise");
  assert(result5.incomingOrder.status === "CANCELLED", "L'ordre Post-Only devrait être annulé");
  console.log("  ✓ Succès");

  // Test 6: Calcul des frais (Taker Fee de 0.1%)
  console.log("Test 6: Calcul des frais taker...");
  const makerAsk6 = createMockOrder({
    id: "maker-ask-6",
    side: "SELL",
    priceCents: 50,
    shares: 200,
    remainingShares: 200,
  });

  const takerBuy6 = createMockOrder({
    id: "taker-buy-6",
    side: "BUY",
    priceCents: 50,
    shares: 100, // Volume = 100 * 50 = 5000 cents ($50.00)
    remainingShares: 100,
  });

  const result6 = matchOrder(takerBuy6, [makerAsk6]);
  // Frais de 0.1% sur 5000 cents -> 5 cents
  const takerFill = result6.fills.find(f => f.orderId === takerBuy6.id);
  assert(takerFill !== undefined, "Le fill du taker doit exister");
  assert(takerFill!.feeCents === 5, `Les frais de l'acheteur devraient être de 5¢, reçus : ${takerFill!.feeCents}¢`);
  
  const makerFill = result6.fills.find(f => f.orderId === makerAsk6.id);
  assert(makerFill !== undefined, "Le fill du maker doit exister");
  assert(makerFill!.feeCents === 0, "Le Maker ne doit payer aucun frais (0¢)");
  console.log("  ✓ Succès");

  console.log("\n=== TOUS LES TESTS DU MOTEUR DE MATCHING ONT RÉUSSI ! ===");
} catch (error) {
  console.error(error);
  process.exit(1);
}
