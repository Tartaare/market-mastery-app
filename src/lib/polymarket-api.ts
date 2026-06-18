// Polymarket public REST APIs — no auth needed for read operations.
// Gamma API: market metadata, prices, volumes
// CLOB API: live order book, price history
//
// ponytail: no WS — polling at call-site. Upgrade path: wss://ws-subscriptions-clob.polymarket.com/ws/market

const GAMMA = "https://gamma-api.polymarket.com";
const CLOB = "https://clob.polymarket.com";

// ─── Types ────────────────────────────────────────────────────────────────────

export interface PolymarketMarket {
  id: string;
  conditionId: string;
  question: string;
  slug: string;
  image: string;
  /** [outcomeA_tokenId, outcomeB_tokenId] */
  clobTokenIds: [string, string];
  /** ["Yes","No"] or ["Candidate A","Candidate B"] etc. */
  outcomes: [string, string];
  /** Price in [0,1] for each outcome. Index matches outcomes/clobTokenIds. */
  outcomePrices: [number, number];
  bestBid: number;
  bestAsk: number;
  lastTradePrice: number;
  spread: number;
  volume24h: number;
  liquidity: number;
  endDate: string; // ISO
  acceptingOrders: boolean;
  tickSize: number;
  minOrderSize: number;
}

export interface CLOBLevel {
  price: number;
  size: number;
}

export interface PolymarketBook {
  tokenId: string;
  bids: CLOBLevel[];
  asks: CLOBLevel[];
  lastTradePrice: number;
  tickSize: number;
  timestamp: number;
}

export interface PricePoint {
  t: number; // unix seconds
  p: number; // price [0,1]
}

// ─── Gamma API ────────────────────────────────────────────────────────────────

interface GammaMarketRaw {
  id: string;
  conditionId: string;
  question: string;
  slug: string;
  image: string;
  clobTokenIds: string; // JSON-encoded array string
  outcomes: string;     // JSON-encoded array string
  outcomePrices: string; // JSON-encoded array string
  bestBid?: number;
  bestAsk?: number;
  lastTradePrice?: number;
  spread?: number;
  volume24hr?: number;
  liquidityNum?: number;
  endDate?: string;
  acceptingOrders?: boolean;
  orderPriceMinTickSize?: number;
  orderMinSize?: number;
}

function parseGammaMarket(raw: GammaMarketRaw): PolymarketMarket | null {
  try {
    const tokenIds: string[] = JSON.parse(raw.clobTokenIds);
    const outcomes: string[] = JSON.parse(raw.outcomes);
    const prices: string[] = JSON.parse(raw.outcomePrices);
    if (tokenIds.length < 2 || outcomes.length < 2 || prices.length < 2) return null;

    return {
      id: raw.id,
      conditionId: raw.conditionId,
      question: raw.question,
      slug: raw.slug,
      image: raw.image ?? "",
      clobTokenIds: [tokenIds[0], tokenIds[1]],
      outcomes: [outcomes[0], outcomes[1]],
      outcomePrices: [parseFloat(prices[0]), parseFloat(prices[1])],
      bestBid: raw.bestBid ?? 0,
      bestAsk: raw.bestAsk ?? 0,
      lastTradePrice: raw.lastTradePrice ?? 0,
      spread: raw.spread ?? 0,
      volume24h: raw.volume24hr ?? 0,
      liquidity: raw.liquidityNum ?? 0,
      endDate: raw.endDate ?? "",
      acceptingOrders: raw.acceptingOrders ?? false,
      tickSize: raw.orderPriceMinTickSize ?? 0.01,
      minOrderSize: raw.orderMinSize ?? 5,
    };
  } catch {
    return null;
  }
}

export async function fetchPolymarketMarkets(opts: {
  limit?: number;
  sortBy?: "volume24hr" | "liquidity" | "endDate";
} = {}): Promise<PolymarketMarket[]> {
  const { limit = 50, sortBy = "volume24hr" } = opts;
  const url = `${GAMMA}/markets?active=true&closed=false&acceptingOrders=true&limit=${limit}`;
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`Gamma API ${res.status}`);
  const raw: GammaMarketRaw[] = await res.json();

  const markets = raw.flatMap((r) => {
    const m = parseGammaMarket(r);
    return m ? [m] : [];
  });

  if (sortBy === "volume24hr") markets.sort((a, b) => b.volume24h - a.volume24h);
  else if (sortBy === "liquidity") markets.sort((a, b) => b.liquidity - a.liquidity);
  else if (sortBy === "endDate") markets.sort((a, b) => new Date(a.endDate).getTime() - new Date(b.endDate).getTime());

  return markets;
}

// ─── CLOB API — Order Book ────────────────────────────────────────────────────

interface CLOBBookRaw {
  asset_id: string;
  timestamp: string;
  bids: { price: string; size: string }[];
  asks: { price: string; size: string }[];
  last_trade_price?: string;
  tick_size?: string;
}

export async function fetchPolymarketBook(tokenId: string): Promise<PolymarketBook> {
  const url = `${CLOB}/book?token_id=${tokenId}`;
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`CLOB /book ${res.status}`);
  const raw: CLOBBookRaw = await res.json();

  return {
    tokenId,
    // CLOB returns asks in descending order — re-sort ascending for UI
    bids: raw.bids.map((l) => ({ price: parseFloat(l.price), size: parseFloat(l.size) }))
      .sort((a, b) => b.price - a.price),
    asks: raw.asks.map((l) => ({ price: parseFloat(l.price), size: parseFloat(l.size) }))
      .sort((a, b) => a.price - b.price),
    lastTradePrice: raw.last_trade_price ? parseFloat(raw.last_trade_price) : 0,
    tickSize: raw.tick_size ? parseFloat(raw.tick_size) : 0.01,
    timestamp: parseInt(raw.timestamp, 10),
  };
}

// ─── CLOB API — Price History ─────────────────────────────────────────────────

export type PriceHistoryInterval = "1d" | "1w" | "1m" | "all";

export async function fetchPolymarketPriceHistory(
  tokenId: string,
  interval: PriceHistoryInterval = "1w",
): Promise<PricePoint[]> {
  // fidelity: minutes per point — 60 = hourly candles, 1 = per-minute
  const fidelity = interval === "1d" ? 10 : interval === "1w" ? 60 : interval === "1m" ? 360 : 1440;
  const url = `${CLOB}/prices-history?market=${tokenId}&interval=${interval}&fidelity=${fidelity}`;
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`CLOB /prices-history ${res.status}`);
  const data: { history: PricePoint[] } = await res.json();
  return data.history ?? [];
}
