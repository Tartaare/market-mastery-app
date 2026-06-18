import { ASSETS, type Asset } from "./markets";
import type { OrderBook, Outcome, OrderBookLevel, Order, Fill } from "./types";
import { computeUpProbability, DURATIONS, parseMarketId } from "./markets";

export interface PriceTick {
  price: number;
  timestamp: number;
}

// Enregistrement des historiques pour le replay
export interface MarketReplayFrame {
  timestamp: number;
  currentPrice: number;
  upBook: OrderBook;
  downBook: OrderBook;
  lastTradePriceCents: number | null;
}

class LiveEngine {
  private ws: WebSocket | null = null;
  private prices: Record<string, PriceTick> = {};
  private listeners = new Set<(prices: Record<string, PriceTick>) => void>();
  private reconnectTimeout: ReturnType<typeof setTimeout> | null = null;
  private isConnecting = false;

  // Replay state
  private isReplaying = false;
  private replayFrames: MarketReplayFrame[] = [];
  private replayIndex = 0;
  private replaySpeed = 1.0; // multiplier (0.5x, 1x, 2x, etc.)
  private replayTimer: ReturnType<typeof setTimeout> | null = null;
  private replayListener: ((frame: MarketReplayFrame) => void) | null = null;

  constructor() {
    // Ne pas démarrer le WebSocket côté serveur
    if (typeof window !== "undefined") {
      this.connectWebSocket();
    }
  }

  // Connexion WebSocket à Binance (CORS-free, temps réel instantané)
  private connectWebSocket() {
    if (this.ws || this.isConnecting || this.isReplaying) return;
    this.isConnecting = true;

    try {
      const streams = (Object.keys(ASSETS) as Asset[])
        .map((a) => `${ASSETS[a].binance.toLowerCase()}@ticker`)
        .join("/");
      
      this.ws = new WebSocket(`wss://stream.binance.com:9443/stream?streams=${streams}`);

      this.ws.onopen = () => {
        this.isConnecting = false;
        console.log("[Binance WS] Connected to price streams");
      };

      this.ws.onmessage = (event) => {
        if (this.isReplaying) return; // Ignorer les messages WS en mode replay
        try {
          const msg = JSON.parse(event.data);
          const stream = msg.stream;
          const data = msg.data;
          
          if (data && data.s) {
            // Trouver l'asset correspondant au symbole Binance (ex: BTCUSDT)
            const asset = (Object.keys(ASSETS) as Asset[]).find(
              (a) => ASSETS[a].binance === data.s
            );

            if (asset) {
              const prevPrice = this.prices[asset]?.price;
              const nextPrice = parseFloat(data.c); // current close price
              const timestamp = data.E; // Event time

              // Éviter les mises à jour redondantes si le prix n'a pas changé
              if (prevPrice !== nextPrice) {
                this.prices[asset] = { price: nextPrice, timestamp };
                this.notifyListeners();
              }
            }
          }
        } catch (e) {
          console.error("[Binance WS] Parse error", e);
        }
      };

      this.ws.onerror = (err) => {
        console.error("[Binance WS] WebSocket error", err);
        this.isConnecting = false;
      };

      this.ws.onclose = () => {
        this.ws = null;
        this.isConnecting = false;
        console.log("[Binance WS] Connection closed, reconnecting in 5s...");
        this.reconnectTimeout = setTimeout(() => this.connectWebSocket(), 5000);
      };
    } catch (e) {
      console.error("[Binance WS] Setup error", e);
      this.isConnecting = false;
      this.reconnectTimeout = setTimeout(() => this.connectWebSocket(), 5000);
    }
  }

  // Quitter le mode replay et restaurer le flux en direct
  public stopReplay() {
    this.isReplaying = false;
    if (this.replayTimer) {
      clearTimeout(this.replayTimer);
      this.replayTimer = null;
    }
    this.replayListener = null;
    this.replayFrames = [];
    this.connectWebSocket();
  }

  // Démarrer le replay tick-by-tick sur un ensemble de frames
  public startReplay(
    frames: MarketReplayFrame[],
    speed: number,
    onFrame: (frame: MarketReplayFrame) => void
  ) {
    // Déconnecter le WS pour ne pas interférer avec le replay
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    if (this.reconnectTimeout) {
      clearTimeout(this.reconnectTimeout);
      this.reconnectTimeout = null;
    }

    this.isReplaying = true;
    this.replayFrames = frames;
    this.replayIndex = 0;
    this.replaySpeed = speed;
    this.replayListener = onFrame;

    this.playNextReplayFrame();
  }

  public setReplaySpeed(speed: number) {
    this.replaySpeed = speed;
  }

  private playNextReplayFrame() {
    if (!this.isReplaying || this.replayIndex >= this.replayFrames.length) {
      this.stopReplay();
      return;
    }

    const frame = this.replayFrames[this.replayIndex];
    if (this.replayListener) {
      this.replayListener(frame);
    }

    // Calculer le délai jusqu'à la prochaine frame
    const nextFrame = this.replayFrames[this.replayIndex + 1];
    let delay = 1000; // Par défaut 1s
    if (nextFrame) {
      delay = (nextFrame.timestamp - frame.timestamp) / this.replaySpeed;
      // Clamper le délai pour éviter des freezes ou des accélérations folles
      delay = Math.min(5000, Math.max(50, delay));
    }

    this.replayIndex++;
    this.replayTimer = setTimeout(() => this.playNextReplayFrame(), delay);
  }

  subscribe(listener: (prices: Record<string, PriceTick>) => void): () => void {
    this.listeners.add(listener);
    // Notifier immédiatement avec les données courantes
    listener(this.prices);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notifyListeners() {
    this.listeners.forEach((l) => l(this.prices));
  }

  public getPrice(asset: Asset): PriceTick | undefined {
    return this.prices[asset];
  }
}

export const liveEngine = new LiveEngine();

/**
 * Génère un carnet d'ordres synthétique fluide et réaliste
 * basé sur la probabilité courante calculée par rapport au priceToBeat.
 */
export function generateSyntheticOrderBook(
  marketId: string,
  outcome: Outcome,
  currentPrice: number | null,
  priceToBeat: number | null,
  endMs: number,
  assetVol: number,
  userOpenOrders: Order[] = []
): OrderBook {
  const defaultProb = 0.5;
  let upProb = defaultProb;

  if (currentPrice !== null && priceToBeat !== null) {
    const secondsLeft = Math.max(0, (endMs - Date.now()) / 1000);
    upProb = computeUpProbability({
      currentPrice,
      priceToBeat,
      secondsLeft,
      annualVol: assetVol,
    });
  }

  // Ajuster la probabilité pour l'outcome demandé
  const targetProb = outcome === "UP" ? upProb : 1 - upProb;
  // Clamper le prix du midpoint entre 2¢ et 98¢
  const midpointCents = Math.min(98, Math.max(2, Math.round(targetProb * 100)));

  const bids: OrderBookLevel[] = [];
  const asks: OrderBookLevel[] = [];

  // Création du spread : meilleur bid = midpoint - 1, meilleur ask = midpoint + 1
  // (spread minimal de 2 cents, parfois 1 cent si les décimales s'alignent)
  const bestBid = midpointCents - 1;
  const bestAsk = midpointCents + 1;

  // Teneur de marché automatique (Market Maker) avec profondeur
  // Génère 5 niveaux de prix de chaque côté
  for (let i = 0; i < 6; i++) {
    const bidPrice = bestBid - i;
    if (bidPrice >= 1) {
      // Le volume est plus élevé sur les prix éloignés du spread
      // Utilisation d'un générateur pseudo-aléatoire déterministe pour stabiliser l'orderbook
      const seed = Math.sin(bidPrice + marketId.charCodeAt(0)) * 10000;
      const volumeMultiplier = 1 + Math.abs(seed - Math.floor(seed)) * 3;
      const baseShares = (5 - i) * 800 + 500;
      bids.push({
        priceCents: bidPrice,
        shares: Math.round(baseShares * volumeMultiplier),
        orderCount: Math.round(volumeMultiplier) + 1,
      });
    }

    const askPrice = bestAsk + i;
    if (askPrice <= 99) {
      const seed = Math.sin(askPrice + marketId.charCodeAt(1)) * 10000;
      const volumeMultiplier = 1 + Math.abs(seed - Math.floor(seed)) * 3;
      const baseShares = (5 - i) * 800 + 500;
      asks.push({
        priceCents: askPrice,
        shares: Math.round(baseShares * volumeMultiplier),
        orderCount: Math.round(volumeMultiplier) + 1,
      });
    }
  }

  // Injecter les ordres ouverts réels de l'utilisateur dans le carnet !
  // Cela permet à l'utilisateur de voir ses propres ordres dans le carnet d'ordres.
  const userMarketOrders = userOpenOrders.filter(
    (o) => o.marketId === marketId && o.outcome === outcome && o.status === "OPEN"
  );

  for (const o of userMarketOrders) {
    const list = o.side === "BUY" ? bids : asks;
    const existingLevel = list.find((l) => l.priceCents === o.priceCents);
    if (existingLevel) {
      existingLevel.shares += o.remainingShares;
      existingLevel.orderCount += 1;
    } else {
      list.push({
        priceCents: o.priceCents,
        shares: o.remainingShares,
        orderCount: 1,
      });
    }
  }

  // Trier les bids par prix décroissant et les asks par prix croissant
  bids.sort((a, b) => b.priceCents - a.priceCents);
  asks.sort((a, b) => a.priceCents - b.priceCents);

  return {
    marketId,
    outcome,
    bids,
    asks,
  };
}

/**
 * Enregistre les snapshots d'un marché pour simuler une base de données historique réutilisable
 */
const recordedMarketSessions = new Map<string, MarketReplayFrame[]>();

export function recordMarketFrame(marketId: string, frame: MarketReplayFrame) {
  const session = recordedMarketSessions.get(marketId) ?? [];
  // Éviter d'enregistrer deux fois le même timestamp
  if (session.length > 0 && session[session.length - 1].timestamp === frame.timestamp) {
    return;
  }
  session.push(frame);
  // Limite de 1000 points d'historique de carnet par marché pour ne pas saturer la RAM
  if (session.length > 1000) {
    session.shift();
  }
  recordedMarketSessions.set(marketId, session);
}

export function getRecordedMarketFrames(marketId: string): MarketReplayFrame[] {
  return recordedMarketSessions.get(marketId) ?? [];
}
