// Live price feed using Binance public REST API (no auth, CORS-enabled).
import { useEffect, useRef, useState } from "react";
import { ASSETS, type Asset } from "./markets";

export interface PriceTick { price: number; ts: number; }
export type PriceMap = Record<Asset, PriceTick | undefined>;

type Listener = (map: PriceMap) => void;

class PriceFeed {
  private map: PriceMap = { BTC: undefined, ETH: undefined, SOL: undefined, XRP: undefined };
  private listeners = new Set<Listener>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private starting = false;

  start() {
    if (this.timer || this.starting) return;
    this.starting = true;
    this.tick();
    this.timer = setInterval(() => this.tick(), 2000);
    this.starting = false;
  }

  stop() {
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    fn(this.map);
    this.start();
    return () => {
      this.listeners.delete(fn);
      if (this.listeners.size === 0) this.stop();
    };
  }

  getMap(): PriceMap { return this.map; }

  private async tick() {
    try {
      const symbols = (Object.keys(ASSETS) as Asset[]).map((a) => `%22${ASSETS[a].binance}%22`).join(",");
      const url = `https://api.binance.com/api/v3/ticker/price?symbols=[${symbols}]`;
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) throw new Error(`Binance ${res.status}`);
      const data = (await res.json()) as Array<{ symbol: string; price: string }>;
      const ts = Date.now();
      const next: PriceMap = { ...this.map };
      for (const row of data) {
        const asset = (Object.keys(ASSETS) as Asset[]).find((a) => ASSETS[a].binance === row.symbol);
        if (asset) next[asset] = { price: parseFloat(row.price), ts };
      }
      this.map = next;
      this.listeners.forEach((l) => l(next));
    } catch (e) {
      // Silent fail; try again on next tick.
      console.warn("[price-feed] tick failed", e);
    }
  }
}

export const priceFeed = new PriceFeed();

export function usePrices(): PriceMap {
  const [map, setMap] = useState<PriceMap>(() => priceFeed.getMap());
  useEffect(() => priceFeed.subscribe(setMap), []);
  return map;
}

export function usePrice(asset: Asset): PriceTick | undefined {
  const map = usePrices();
  return map[asset];
}

/** Per-market in-memory rolling price history (for charts). */
const HISTORY_LIMIT = 600;
const histories: Map<string, PriceTick[]> = new Map();

export function recordHistory(key: string, tick: PriceTick) {
  const arr = histories.get(key) ?? [];
  if (arr.length > 0 && arr[arr.length - 1].ts === tick.ts) return;
  arr.push(tick);
  if (arr.length > HISTORY_LIMIT) arr.splice(0, arr.length - HISTORY_LIMIT);
  histories.set(key, arr);
}

export function getHistory(key: string): PriceTick[] {
  return histories.get(key) ?? [];
}

export function useHistory(key: string, tick: PriceTick | undefined): PriceTick[] {
  const [, force] = useState(0);
  const last = useRef<number>(0);
  useEffect(() => {
    if (!tick) return;
    if (tick.ts === last.current) return;
    last.current = tick.ts;
    recordHistory(key, tick);
    force((n) => n + 1);
  }, [key, tick]);
  return getHistory(key);
}
