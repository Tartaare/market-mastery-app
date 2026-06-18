export type Side = "BUY" | "SELL";
export type Outcome = "UP" | "DOWN";
export type OrderType = "LIMIT" | "MARKET";
export type TimeInForce = "GTC" | "GTD" | "FOK" | "FAK";
export type OrderStatus = "OPEN" | "PARTIALLY_FILLED" | "FILLED" | "CANCELLED" | "EXPIRED";
export type MarketStatus = "OPEN" | "RESOLVING" | "RESOLVED" | "REDEEMABLE" | "REDEEMED";

export interface AssetMeta {
  symbol: string;
  binance: string;
  coingecko: string;
  name: string;
  color: string;
  annualVol: number;
}

export interface Market {
  id: string; // ex: "BTC-5m-1718534400000"
  asset: string;
  duration: string;
  startMs: number;
  endMs: number;
  priceToBeat: number | null; // Prix initial capturé à startMs
  currentPrice: number | null;
  finalPrice: number | null;
  status: MarketStatus;
  outcome: Outcome | null;
  rules: string;
  resolutionSource: string;
  volume24h: number;
  liquidity: number;
}

export interface Order {
  id: string;
  marketId: string;
  outcome: Outcome; // UP ou DOWN
  side: Side; // BUY ou SELL
  type: OrderType;
  timeInForce: TimeInForce;
  priceCents: number; // Prix d'un share (1 à 99 cents)
  shares: number;
  remainingShares: number;
  postOnly: boolean;
  expirationMs?: number;
  createdAt: number;
  status: OrderStatus;
  reservedCollateralCents: number; // Montant de collateral réservé par cet ordre
}

export interface Fill {
  id: string;
  orderId: string;
  marketId: string;
  outcome: Outcome;
  side: Side;
  priceCents: number;
  shares: number;
  feeCents: number;
  timestamp: number;
}

export interface Position {
  marketId: string;
  outcome: Outcome;
  shares: number;
  avgPriceCents: number;
  totalCostCents: number;
  realizedPnlCents: number;
}

export interface Trade {
  id: string;
  marketId: string;
  outcome: Outcome;
  side: Side;
  priceCents: number;
  shares: number;
  totalCents: number;
  feeCents: number;
  timestamp: number;
}

export interface OrderBookLevel {
  priceCents: number;
  shares: number;
  orderCount: number;
}

export interface OrderBook {
  marketId: string;
  outcome: Outcome;
  bids: OrderBookLevel[];
  asks: OrderBookLevel[];
}

export interface FeeProfile {
  takerFeeRate: number; // ex: 0.001 pour 0.1%
  makerFeeRate: number; // ex: 0
}

export interface OrderBookSnapshot {
  timestamp: number;
  upBook: OrderBook;
  downBook: OrderBook;
}

export interface PriceHistoryPoint {
  time: number; // en secondes ou ms
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}
