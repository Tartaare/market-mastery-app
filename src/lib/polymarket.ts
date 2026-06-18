// Polymarket types + client helpers. All calls go through our same-origin proxy.

export interface PolyMarketRaw {
  id?: string;
  conditionId?: string;
  slug?: string;
  question?: string;
  description?: string;
  endDate?: string;
  startDate?: string;
  closed?: boolean;
  active?: boolean;
  volume?: number | string;
  volume24hr?: number | string;
  liquidity?: number | string;
  outcomes?: string; // JSON-encoded
  outcomePrices?: string; // JSON-encoded
  clobTokenIds?: string; // JSON-encoded
  groupItemTitle?: string;
  image?: string;
  icon?: string;
  category?: string;
  tags?: Array<{ slug?: string; label?: string }>;
}

export interface PolyMarket {
  id: string;
  conditionId: string;
  slug: string;
  question: string;
  description: string;
  endMs: number;
  startMs: number;
  closed: boolean;
  active: boolean;
  volume: number;
  volume24h: number;
  liquidity: number;
  outcomes: string[]; // ["Yes", "No"]
  outcomePrices: number[]; // matching outcomes; in [0..1]
  tokenIds: string[]; // CLOB token IDs, matches outcomes
  yesTokenId: string | null;
  noTokenId: string | null;
  yesPrice: number; // 0..1
  noPrice: number;
  asset: string | null; // BTC/ETH/SOL/XRP/... if detectable
  targetPrice: number | null; // numeric strike if detectable
  direction: "up" | "down" | "reach" | null;
  image?: string;
  category?: string;
}

const ASSET_PATTERNS: Array<{ k: string; re: RegExp }> = [
  { k: "BTC", re: /\bbitcoin\b|\bbtc\b/i },
  { k: "ETH", re: /\bethereum\b|\beth\b/i },
  { k: "SOL", re: /\bsolana\b|\bsol\b/i },
  { k: "XRP", re: /\bxrp\b|\bripple\b/i },
  { k: "DOGE", re: /\bdoge(coin)?\b/i },
  { k: "ADA", re: /\bcardano\b|\bada\b/i },
];

export function detectAsset(text: string): string | null {
  for (const p of ASSET_PATTERNS) if (p.re.test(text)) return p.k;
  return null;
}

export function detectTargetAndDirection(text: string): { target: number | null; direction: "up" | "down" | "reach" | null } {
  // Examples:
  // "Will Bitcoin be above $120,000 on Dec 19?"  -> up, 120000
  // "Will Bitcoin hit $130,000 in November?"     -> reach, 130000
  // "Bitcoin dip to $80,000 in 2025?"            -> down, 80000
  const numMatch = text.match(/\$([\d,]+(?:\.\d+)?)/);
  const target = numMatch ? parseFloat(numMatch[1].replace(/,/g, "")) : null;
  let direction: "up" | "down" | "reach" | null = null;
  if (/\babove\b|\bover\b|\b>\s*\$/i.test(text)) direction = "up";
  else if (/\bbelow\b|\bunder\b|\bdip\b|\b<\s*\$/i.test(text)) direction = "down";
  else if (/\bhit\b|\breach\b|\bgo to\b|\btouch\b/i.test(text)) direction = "reach";
  else if (/\bup\b/i.test(text)) direction = "up";
  else if (/\bdown\b/i.test(text)) direction = "down";
  return { target, direction };
}

function parseJsonArray<T>(s: string | undefined): T[] {
  if (!s) return [];
  try {
    const v = JSON.parse(s);
    return Array.isArray(v) ? (v as T[]) : [];
  } catch {
    return [];
  }
}

export function normalizeMarket(raw: PolyMarketRaw): PolyMarket | null {
  if (!raw) return null;
  const id = String(raw.id ?? raw.conditionId ?? raw.slug ?? "");
  const conditionId = String(raw.conditionId ?? raw.id ?? "");
  const slug = String(raw.slug ?? id);
  const question = String(raw.question ?? "");
  if (!conditionId || !question) return null;
  const outcomes = parseJsonArray<string>(raw.outcomes);
  const pricesStr = parseJsonArray<string>(raw.outcomePrices);
  const outcomePrices = pricesStr.map((p) => parseFloat(p)).map((n) => (Number.isFinite(n) ? n : 0));
  const tokenIds = parseJsonArray<string>(raw.clobTokenIds);
  const yesIdx = outcomes.findIndex((o) => /^yes$/i.test(o));
  const noIdx = outcomes.findIndex((o) => /^no$/i.test(o));
  const yesTokenId = yesIdx >= 0 && tokenIds[yesIdx] ? String(tokenIds[yesIdx]) : null;
  const noTokenId = noIdx >= 0 && tokenIds[noIdx] ? String(tokenIds[noIdx]) : null;
  const yesPrice = yesIdx >= 0 ? outcomePrices[yesIdx] ?? 0.5 : 0.5;
  const noPrice = noIdx >= 0 ? outcomePrices[noIdx] ?? (1 - yesPrice) : 1 - yesPrice;
  const text = `${question} ${raw.description ?? ""}`;
  const asset = detectAsset(text);
  const td = detectTargetAndDirection(question);
  const endMs = raw.endDate ? new Date(raw.endDate).getTime() : 0;
  const startMs = raw.startDate ? new Date(raw.startDate).getTime() : 0;
  return {
    id,
    conditionId,
    slug,
    question,
    description: String(raw.description ?? ""),
    endMs,
    startMs,
    closed: Boolean(raw.closed),
    active: Boolean(raw.active),
    volume: Number(raw.volume ?? 0),
    volume24h: Number(raw.volume24hr ?? 0),
    liquidity: Number(raw.liquidity ?? 0),
    outcomes,
    outcomePrices,
    tokenIds,
    yesTokenId,
    noTokenId,
    yesPrice,
    noPrice,
    asset,
    targetPrice: td.target,
    direction: td.direction,
    image: raw.image ?? raw.icon,
    category: raw.category,
  };
}

export async function fetchPolymarketMarkets(opts?: { closed?: boolean; limit?: number; tag?: string }): Promise<PolyMarket[]> {
  const p = new URLSearchParams();
  if (opts?.closed) p.set("closed", "true");
  if (opts?.limit) p.set("limit", String(opts.limit));
  if (opts?.tag) p.set("tag", opts.tag);
  const r = await fetch(`/api/public/poly/markets?${p.toString()}`);
  if (!r.ok) return [];
  const data = (await r.json()) as { markets: PolyMarketRaw[] };
  return (data.markets ?? []).map(normalizeMarket).filter((m): m is PolyMarket => m !== null);
}

export interface PolyOrderBook {
  market: string;
  asset_id: string;
  hash?: string;
  timestamp?: string;
  bids: Array<{ price: string; size: string }>;
  asks: Array<{ price: string; size: string }>;
}

export interface BookLevel { price: number; size: number; total: number }
export interface NormalizedBook {
  tokenId: string;
  bids: BookLevel[]; // sorted desc by price
  asks: BookLevel[]; // sorted asc by price
  mid: number;
  spread: number;
  bestBid: number;
  bestAsk: number;
  ts: number;
}

export async function fetchPolymarketBook(tokenId: string): Promise<NormalizedBook | null> {
  if (!tokenId) return null;
  const r = await fetch(`/api/public/poly/book?token_id=${encodeURIComponent(tokenId)}`);
  if (!r.ok) return null;
  const raw = (await r.json()) as PolyOrderBook & { error?: string };
  if (raw.error || !raw.bids || !raw.asks) return null;
  const parse = (rows: Array<{ price: string; size: string }>) =>
    rows.map((l) => ({ price: parseFloat(l.price), size: parseFloat(l.size) })).filter((l) => Number.isFinite(l.price) && l.size > 0);
  const bidsRaw = parse(raw.bids).sort((a, b) => b.price - a.price);
  const asksRaw = parse(raw.asks).sort((a, b) => a.price - b.price);
  let bidT = 0, askT = 0;
  const bids: BookLevel[] = bidsRaw.map((l) => ({ ...l, total: (bidT += l.size) }));
  const asks: BookLevel[] = asksRaw.map((l) => ({ ...l, total: (askT += l.size) }));
  const bestBid = bids[0]?.price ?? 0;
  const bestAsk = asks[0]?.price ?? 1;
  return {
    tokenId,
    bids,
    asks,
    mid: bestBid && bestAsk ? (bestBid + bestAsk) / 2 : bestBid || bestAsk || 0.5,
    spread: bestBid && bestAsk ? bestAsk - bestBid : 0,
    bestBid,
    bestAsk,
    ts: Date.now(),
  };
}

export interface PolyHistoryPoint { t: number; p: number }
export async function fetchPolymarketHistory(tokenId: string, interval = "1d"): Promise<PolyHistoryPoint[]> {
  if (!tokenId) return [];
  const r = await fetch(`/api/public/poly/history?market=${encodeURIComponent(tokenId)}&interval=${interval}`);
  if (!r.ok) return [];
  const raw = (await r.json()) as { history?: Array<{ t: number; p: number }>; error?: string };
  if (raw.error) return [];
  return raw.history ?? [];
}

/** Format USDC cents value. Polymarket sizes/USDC are in dollars (not cents). */
export function formatUsdc(n: number): string {
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `$${(n / 1_000).toFixed(1)}K`;
  return `$${n.toFixed(2)}`;
}

/**
 * Walk the book to simulate a market order and return the average price + filled size.
 * `side` is which side of the book to consume: "buy" eats asks, "sell" eats bids.
 */
export function simulateMarketOrder(
  book: NormalizedBook,
  side: "buy" | "sell",
  /** USDC amount the trader wants to spend (buy) or shares to dump (sell). */
  amount: number,
  mode: "usdc" | "shares" = "usdc",
): { filledShares: number; spentUsdc: number; avgPrice: number; slippageBps: number; fills: Array<{ price: number; size: number }> } {
  const levels = side === "buy" ? book.asks : book.bids;
  const ref = side === "buy" ? book.bestAsk : book.bestBid;
  let remaining = amount;
  let filledShares = 0;
  let spentUsdc = 0;
  const fills: Array<{ price: number; size: number }> = [];
  for (const lvl of levels) {
    if (remaining <= 0) break;
    if (mode === "usdc") {
      const canSpend = Math.min(remaining, lvl.price * lvl.size);
      const shares = canSpend / lvl.price;
      fills.push({ price: lvl.price, size: shares });
      filledShares += shares;
      spentUsdc += canSpend;
      remaining -= canSpend;
    } else {
      const shares = Math.min(remaining, lvl.size);
      fills.push({ price: lvl.price, size: shares });
      filledShares += shares;
      spentUsdc += shares * lvl.price;
      remaining -= shares;
    }
  }
  const avgPrice = filledShares > 0 ? spentUsdc / filledShares : ref;
  const slippageBps = ref > 0 ? Math.round(((avgPrice - ref) / ref) * 10_000 * (side === "buy" ? 1 : -1)) : 0;
  return { filledShares, spentUsdc, avgPrice, slippageBps, fills };
}
