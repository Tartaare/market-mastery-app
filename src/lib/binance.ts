// Binance klines fetcher (via our same-origin proxy) + WSS live ticker.
export type Interval = "1m" | "3m" | "5m" | "15m" | "30m" | "1h" | "2h" | "4h" | "6h" | "12h" | "1d";

export interface Candle {
  time: number; // seconds (TradingView convention)
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export async function fetchKlines(symbol: string, interval: Interval, limit = 500): Promise<Candle[]> {
  const r = await fetch(`/api/public/binance/klines?symbol=${symbol}&interval=${interval}&limit=${limit}`);
  if (!r.ok) return [];
  const data = (await r.json()) as { klines?: Array<{ openTime: number; open: number; high: number; low: number; close: number; volume: number }> };
  return (data.klines ?? []).map((k) => ({
    time: Math.floor(k.openTime / 1000),
    open: k.open,
    high: k.high,
    low: k.low,
    close: k.close,
    volume: k.volume,
  }));
}

/** Subscribe to live ticker via Binance WebSocket. Returns unsubscribe. */
export function subscribeTicker(symbols: string[], onTick: (s: string, price: number, ts: number) => void): () => void {
  if (typeof window === "undefined") return () => {};
  const streams = symbols.map((s) => `${s.toLowerCase()}@trade`).join("/");
  const url = `wss://stream.binance.com:9443/stream?streams=${streams}`;
  let ws: WebSocket | null = null;
  let closed = false;
  let backoff = 1000;
  const connect = () => {
    if (closed) return;
    try {
      ws = new WebSocket(url);
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          const d = msg.data;
          if (d && d.s && d.p) onTick(String(d.s), parseFloat(d.p), Number(d.T ?? Date.now()));
        } catch {}
      };
      ws.onopen = () => { backoff = 1000; };
      ws.onclose = () => {
        if (closed) return;
        setTimeout(connect, backoff);
        backoff = Math.min(backoff * 2, 30_000);
      };
      ws.onerror = () => { try { ws?.close(); } catch {} };
    } catch {
      setTimeout(connect, backoff);
    }
  };
  connect();
  return () => { closed = true; try { ws?.close(); } catch {} };
}
