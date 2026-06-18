// Market types and pricing logic for paper-trading Polymarket UP/DOWN markets.

export type Asset = "BTC" | "ETH" | "SOL" | "XRP";
export type DurationKey = "5m" | "15m" | "1h" | "1d";

export interface AssetMeta {
  symbol: Asset;
  binance: string;
  coingecko: string;
  name: string;
  color: string;
  // Annualized volatility approximation; used to derive per-second sigma.
  annualVol: number;
}

export const ASSETS: Record<Asset, AssetMeta> = {
  BTC: { symbol: "BTC", binance: "BTCUSDT", coingecko: "bitcoin", name: "Bitcoin", color: "#f7931a", annualVol: 0.6 },
  ETH: { symbol: "ETH", binance: "ETHUSDT", coingecko: "ethereum", name: "Ethereum", color: "#627eea", annualVol: 0.7 },
  SOL: { symbol: "SOL", binance: "SOLUSDT", coingecko: "solana", name: "Solana", color: "#14f195", annualVol: 0.9 },
  XRP: { symbol: "XRP", binance: "XRPUSDT", coingecko: "ripple", name: "XRP", color: "#7c7c7c", annualVol: 0.85 },
};

export const DURATIONS: Record<DurationKey, { ms: number; label: string }> = {
  "5m": { ms: 5 * 60_000, label: "5 min" },
  "15m": { ms: 15 * 60_000, label: "15 min" },
  "1h": { ms: 60 * 60_000, label: "1 hour" },
  "1d": { ms: 24 * 60 * 60_000, label: "1 day" },
};

export interface Market {
  id: string; // `${asset}-${duration}-${startMs}`
  asset: Asset;
  duration: DurationKey;
  startMs: number;
  endMs: number;
  priceToBeat: number | null; // null until first tick observed
  finalPrice?: number;
  resolved?: "UP" | "DOWN";
}

const SECONDS_PER_YEAR = 365 * 24 * 3600;

/** Standard normal CDF approximation (Abramowitz & Stegun). */
export function normCdf(x: number): number {
  const a1 = 0.254829592, a2 = -0.284496736, a3 = 1.421413741;
  const a4 = -1.453152027, a5 = 1.061405429, p = 0.3275911;
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x) / Math.sqrt(2);
  const t = 1 / (1 + p * ax);
  const y = 1 - (((((a5 * t + a4) * t) + a3) * t + a2) * t + a1) * t * Math.exp(-ax * ax);
  return 0.5 * (1 + sign * y);
}

/**
 * Compute probability that finalPrice > priceToBeat using a geometric Brownian motion
 * model. Returns probability in (0,1). Used as UP "price" in dollars (0..1).
 */
export function computeUpProbability(args: {
  currentPrice: number;
  priceToBeat: number;
  secondsLeft: number;
  annualVol: number;
}): number {
  const { currentPrice, priceToBeat, secondsLeft, annualVol } = args;
  if (priceToBeat <= 0 || currentPrice <= 0) return 0.5;
  if (secondsLeft <= 0) return currentPrice > priceToBeat ? 1 : 0;
  const sigmaT = annualVol * Math.sqrt(secondsLeft / SECONDS_PER_YEAR);
  if (sigmaT <= 0) return currentPrice > priceToBeat ? 1 : 0;
  // P(S_T > K) with drift ~0: ln(S_T/S_0) ~ N(-sigmaT^2/2, sigmaT)
  const d = (Math.log(currentPrice / priceToBeat) + 0.5 * sigmaT * sigmaT) / sigmaT;
  return Math.min(0.99, Math.max(0.01, normCdf(d)));
}

/** Round a UP probability to a cent value clamped to 1..99. */
export function probToCents(p: number): number {
  return Math.min(99, Math.max(1, Math.round(p * 100)));
}

/** Generate active and upcoming markets aligned to wall-clock boundaries. */
export function generateActiveMarkets(now: number, assets: Asset[] = ["BTC", "ETH", "SOL", "XRP"]): Market[] {
  const out: Market[] = [];
  for (const asset of assets) {
    for (const dk of Object.keys(DURATIONS) as DurationKey[]) {
      const d = DURATIONS[dk].ms;
      // Align starts to boundaries.
      const start = Math.floor(now / d) * d;
      // Include current and next 2 windows
      for (let i = 0; i < 3; i++) {
        const s = start + i * d;
        out.push({
          id: `${asset}-${dk}-${s}`,
          asset,
          duration: dk,
          startMs: s,
          endMs: s + d,
          priceToBeat: null,
        });
      }
    }
  }
  return out;
}

export function parseMarketId(id: string): { asset: Asset; duration: DurationKey; startMs: number } | null {
  const m = id.match(/^([A-Z]+)-(5m|15m|1h|1d)-(\d+)$/);
  if (!m) return null;
  return { asset: m[1] as Asset, duration: m[2] as DurationKey, startMs: parseInt(m[3], 10) };
}

export function formatPrice(n: number): string {
  if (n >= 1000) return n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (n >= 1) return n.toFixed(2);
  return n.toFixed(4);
}

export function formatCountdown(ms: number): { mins: string; secs: string; total: string } {
  const tot = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(tot / 3600);
  const m = Math.floor((tot % 3600) / 60);
  const s = tot % 60;
  if (h > 0) {
    return {
      mins: String(h * 60 + m).padStart(2, "0"),
      secs: String(s).padStart(2, "0"),
      total: `${h}h ${String(m).padStart(2, "0")}m ${String(s).padStart(2, "0")}s`,
    };
  }
  return {
    mins: String(m).padStart(2, "0"),
    secs: String(s).padStart(2, "0"),
    total: `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`,
  };
}
