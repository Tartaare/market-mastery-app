// Polymarket paper-trading store v2.
// Owns: USDC balance, positions (per tokenId), open orders (market/limit/stop), fills,
// mark prices, alerts, and bot leaderboard.
// Pure client state, persisted to localStorage.
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { fetchPolymarketBook, simulateMarketOrder, type NormalizedBook } from "./polymarket";

export type OrderSide = "buy" | "sell";
export type OrderType = "market" | "limit" | "stop";
export type OrderStatus = "open" | "filled" | "partial" | "cancelled" | "rejected";

export interface Order {
  id: string;
  marketId: string;       // Polymarket conditionId
  marketSlug: string;
  marketQuestion: string;
  outcome: "YES" | "NO";
  tokenId: string;
  side: OrderSide;
  type: OrderType;
  limitPrice?: number;    // 0..1
  stopPrice?: number;     // trigger
  sizeShares: number;     // requested
  filledShares: number;
  avgFillPrice: number;
  usdcSpent: number;
  status: OrderStatus;
  createdAt: number;
  updatedAt: number;
  note?: string;
  botId?: string;
}

export interface Fill {
  id: string;
  orderId: string;
  marketId: string;
  marketQuestion: string;
  outcome: "YES" | "NO";
  tokenId: string;
  side: OrderSide;
  price: number;
  shares: number;
  usdc: number;
  slippageBps: number;
  ts: number;
  botId?: string;
}

export interface Position {
  tokenId: string;
  marketId: string;
  marketSlug: string;
  marketQuestion: string;
  outcome: "YES" | "NO";
  shares: number;           // net long shares
  avgPrice: number;         // weighted avg cost in [0..1]
  realizedPnl: number;      // USDC
  endMs: number;
  createdAt: number;
  updatedAt: number;
  // Last seen mark price (mid of book) — kept for portfolio view.
  markPrice?: number;
  markTs?: number;
  resolved?: { outcome: "YES" | "NO" | "INVALID"; resolvedAt: number; payoutPerShare: number };
}

export interface Alert {
  id: string;
  marketId: string;
  tokenId: string;
  marketQuestion: string;
  type: "price_above" | "price_below";
  threshold: number; // 0..1
  fired?: number;
  createdAt: number;
}

export interface BotRecord {
  id: string;
  name: string;
  language: "javascript" | "pine" | "python";
  code: string;
  enabled: boolean;
  marketId?: string;
  tokenId?: string;
  marketQuestion?: string;
  startedAt?: number;
  stats: {
    runs: number;
    signals: number;
    pnl: number;
    winRate: number;
    sharpe: number;
    maxDrawdown: number;
    trades: number;
  };
  createdAt: number;
  updatedAt: number;
}

interface State {
  balanceUsdc: number;
  positions: Position[];
  orders: Order[];
  fills: Fill[];
  alerts: Alert[];
  bots: BotRecord[];
  watchlist: string[]; // marketIds
  equityCurve: Array<{ t: number; v: number }>;
}

const STORAGE_KEY = "polypaper:v2";
const INITIAL_BALANCE = 10_000;

function defaults(): State {
  return {
    balanceUsdc: INITIAL_BALANCE,
    positions: [],
    orders: [],
    fills: [],
    alerts: [],
    bots: [],
    watchlist: [],
    equityCurve: [{ t: Date.now(), v: INITIAL_BALANCE }],
  };
}

function loadState(): State {
  if (typeof window === "undefined") return defaults();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults();
    const parsed = JSON.parse(raw) as Partial<State>;
    return { ...defaults(), ...parsed };
  } catch { return defaults(); }
}

function saveState(s: State) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(s)); } catch {}
}

function genId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export interface MarketContext {
  marketId: string;
  marketSlug: string;
  marketQuestion: string;
  endMs: number;
  outcome: "YES" | "NO";
  tokenId: string;
}

export interface PlaceMarketOrderInput extends MarketContext {
  side: OrderSide;
  /** USDC for buy; shares for sell. */
  amount: number;
  amountMode: "usdc" | "shares";
  botId?: string;
}

export interface PlaceLimitOrderInput extends MarketContext {
  side: OrderSide;
  shares: number;
  limitPrice: number;
  botId?: string;
}

export interface PlaceStopOrderInput extends MarketContext {
  side: OrderSide;
  shares: number;
  stopPrice: number;
  botId?: string;
}

export interface TradingApi {
  state: State;
  placeMarketOrder: (i: PlaceMarketOrderInput, book: NormalizedBook) => { ok: true; order: Order; fills: Fill[] } | { ok: false; error: string };
  placeLimitOrder: (i: PlaceLimitOrderInput) => { ok: true; order: Order } | { ok: false; error: string };
  placeStopOrder: (i: PlaceStopOrderInput) => { ok: true; order: Order } | { ok: false; error: string };
  cancelOrder: (id: string) => void;
  updateMark: (tokenId: string, price: number) => void;
  addAlert: (a: Omit<Alert, "id" | "createdAt">) => Alert;
  removeAlert: (id: string) => void;
  toggleWatch: (marketId: string) => void;
  saveBot: (b: Omit<BotRecord, "id" | "createdAt" | "updatedAt" | "stats"> & Partial<Pick<BotRecord, "id" | "stats">>) => BotRecord;
  deleteBot: (id: string) => void;
  updateBotStats: (id: string, stats: Partial<BotRecord["stats"]>) => void;
  resetAccount: () => void;
  /** Manually settle a resolved market — applied automatically when market closes. */
  settleMarket: (marketId: string, outcome: "YES" | "NO" | "INVALID") => void;
}

const Ctx = createContext<TradingApi | null>(null);

export function TradingProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>(loadState);
  const stateRef = useRef(state);
  stateRef.current = state;

  useEffect(() => { saveState(state); }, [state]);

  // Periodically scan open orders + alerts against live books (lazy fetch).
  useEffect(() => {
    let cancelled = false;
    let tick = 0;
    const loop = async () => {
      while (!cancelled) {
        tick++;
        const cur = stateRef.current;
        const openOrders = cur.orders.filter((o) => o.status === "open" || o.status === "partial");
        const tokensToCheck = new Set<string>();
        for (const o of openOrders) tokensToCheck.add(o.tokenId);
        for (const a of cur.alerts) if (!a.fired) tokensToCheck.add(a.tokenId);
        // Also refresh marks for all positions every 3 ticks (~9s).
        if (tick % 3 === 0) for (const p of cur.positions) if (!p.resolved) tokensToCheck.add(p.tokenId);
        for (const tokenId of tokensToCheck) {
          try {
            const book = await fetchPolymarketBook(tokenId);
            if (cancelled || !book) continue;
            applyBookTick(tokenId, book);
          } catch {}
        }
        await new Promise((r) => setTimeout(r, 3000));
      }
    };
    loop();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Recompute equity curve every minute.
  useEffect(() => {
    const t = setInterval(() => {
      setState((prev) => {
        const eq = computeEquity(prev);
        const last = prev.equityCurve[prev.equityCurve.length - 1];
        if (last && Math.abs(last.v - eq) < 0.01 && Date.now() - last.t < 60_000) return prev;
        const next = [...prev.equityCurve, { t: Date.now(), v: eq }];
        // Cap to last 5000 points.
        if (next.length > 5000) next.splice(0, next.length - 5000);
        return { ...prev, equityCurve: next };
      });
    }, 30_000);
    return () => clearInterval(t);
  }, []);

  function applyBookTick(tokenId: string, book: NormalizedBook) {
    setState((prev) => {
      let next = prev;
      let positionsChanged = false;
      const newPositions = next.positions.map((p) => {
        if (p.tokenId !== tokenId) return p;
        positionsChanged = true;
        return { ...p, markPrice: book.mid, markTs: book.ts };
      });
      if (positionsChanged) next = { ...next, positions: newPositions };

      // Fire alerts.
      const newAlerts = next.alerts.map((a) => {
        if (a.fired || a.tokenId !== tokenId) return a;
        const trigger =
          (a.type === "price_above" && book.mid >= a.threshold) ||
          (a.type === "price_below" && book.mid <= a.threshold);
        if (trigger) {
          notifyBrowser(`Alert: ${a.marketQuestion}`, `Price ${book.mid.toFixed(3)} ${a.type === "price_above" ? "≥" : "≤"} ${a.threshold.toFixed(3)}`);
          return { ...a, fired: Date.now() };
        }
        return a;
      });
      if (newAlerts !== next.alerts) next = { ...next, alerts: newAlerts };

      // Try to fill open limit/stop orders.
      const orders = [...next.orders];
      const fills = [...next.fills];
      let balance = next.balanceUsdc;
      let positions = [...next.positions];
      let touched = false;
      for (let i = 0; i < orders.length; i++) {
        const o = orders[i];
        if (o.tokenId !== tokenId) continue;
        if (o.status !== "open" && o.status !== "partial") continue;
        // Stop triggers convert to market when crossed.
        if (o.type === "stop") {
          const trigger =
            (o.side === "buy" && book.bestAsk >= (o.stopPrice ?? 1)) ||
            (o.side === "sell" && book.bestBid <= (o.stopPrice ?? 0));
          if (!trigger) continue;
          const res = simulateMarketOrder(book, o.side, o.sizeShares - o.filledShares, "shares");
          if (res.filledShares > 0) {
            const cost = res.spentUsdc;
            if (o.side === "buy" && cost > balance) {
              orders[i] = { ...o, status: "rejected", updatedAt: Date.now(), note: "Insufficient balance at trigger" };
              touched = true;
              continue;
            }
            const fill: Fill = {
              id: genId("fl"),
              orderId: o.id,
              marketId: o.marketId,
              marketQuestion: o.marketQuestion,
              outcome: o.outcome,
              tokenId: o.tokenId,
              side: o.side,
              price: res.avgPrice,
              shares: res.filledShares,
              usdc: cost,
              slippageBps: res.slippageBps,
              ts: Date.now(),
              botId: o.botId,
            };
            fills.unshift(fill);
            balance = o.side === "buy" ? balance - cost : balance + cost;
            const { positions: np, realized } = applyFillToPositions(positions, fill, o.marketSlug);
            positions = np;
            if (realized) balance = balance; // realized already reflected
            const newFilled = o.filledShares + res.filledShares;
            const newAvg = (o.avgFillPrice * o.filledShares + res.avgPrice * res.filledShares) / newFilled;
            orders[i] = {
              ...o,
              filledShares: newFilled,
              avgFillPrice: newAvg,
              usdcSpent: o.usdcSpent + cost,
              status: newFilled >= o.sizeShares - 1e-6 ? "filled" : "partial",
              updatedAt: Date.now(),
            };
            touched = true;
          }
          continue;
        }
        if (o.type === "limit") {
          // Buy limit fills when bestAsk <= limit; sell limit fills when bestBid >= limit.
          const canBuy = o.side === "buy" && book.bestAsk > 0 && book.bestAsk <= (o.limitPrice ?? 0);
          const canSell = o.side === "sell" && book.bestBid > 0 && book.bestBid >= (o.limitPrice ?? 1);
          if (!canBuy && !canSell) continue;
          // Walk the book but cap fill at the limit price.
          const remaining = o.sizeShares - o.filledShares;
          const levels = o.side === "buy" ? book.asks : book.bids;
          let filledShares = 0;
          let usdc = 0;
          for (const lvl of levels) {
            if (filledShares >= remaining) break;
            if (o.side === "buy" && lvl.price > (o.limitPrice ?? 0)) break;
            if (o.side === "sell" && lvl.price < (o.limitPrice ?? 1)) break;
            const take = Math.min(remaining - filledShares, lvl.size);
            filledShares += take;
            usdc += take * lvl.price;
          }
          if (filledShares > 0) {
            if (o.side === "buy" && usdc > balance) {
              orders[i] = { ...o, status: "rejected", updatedAt: Date.now(), note: "Insufficient balance" };
              touched = true;
              continue;
            }
            const avg = usdc / filledShares;
            const fill: Fill = {
              id: genId("fl"),
              orderId: o.id,
              marketId: o.marketId,
              marketQuestion: o.marketQuestion,
              outcome: o.outcome,
              tokenId: o.tokenId,
              side: o.side,
              price: avg,
              shares: filledShares,
              usdc,
              slippageBps: 0,
              ts: Date.now(),
              botId: o.botId,
            };
            fills.unshift(fill);
            balance = o.side === "buy" ? balance - usdc : balance + usdc;
            const { positions: np } = applyFillToPositions(positions, fill, o.marketSlug);
            positions = np;
            const newFilled = o.filledShares + filledShares;
            const newAvg = (o.avgFillPrice * o.filledShares + avg * filledShares) / newFilled;
            orders[i] = {
              ...o,
              filledShares: newFilled,
              avgFillPrice: newAvg,
              usdcSpent: o.usdcSpent + usdc,
              status: newFilled >= o.sizeShares - 1e-6 ? "filled" : "partial",
              updatedAt: Date.now(),
            };
            touched = true;
          }
        }
      }
      if (touched) next = { ...next, orders, fills, positions, balanceUsdc: balance };
      return next;
    });
  }

  const api: TradingApi = useMemo(() => ({
    state,
    placeMarketOrder: (i, book) => {
      const sim = simulateMarketOrder(book, i.side, i.amount, i.amountMode);
      if (sim.filledShares <= 0) return { ok: false, error: "Insufficient book depth" };
      if (i.side === "buy" && sim.spentUsdc > stateRef.current.balanceUsdc) {
        return { ok: false, error: "Insufficient USDC balance" };
      }
      if (i.side === "sell") {
        const pos = stateRef.current.positions.find((p) => p.tokenId === i.tokenId);
        if (!pos || pos.shares + 1e-9 < sim.filledShares) return { ok: false, error: "Not enough shares to sell" };
      }
      const order: Order = {
        id: genId("ord"),
        marketId: i.marketId,
        marketSlug: i.marketSlug,
        marketQuestion: i.marketQuestion,
        outcome: i.outcome,
        tokenId: i.tokenId,
        side: i.side,
        type: "market",
        sizeShares: sim.filledShares,
        filledShares: sim.filledShares,
        avgFillPrice: sim.avgPrice,
        usdcSpent: sim.spentUsdc,
        status: "filled",
        createdAt: Date.now(),
        updatedAt: Date.now(),
        botId: i.botId,
      };
      const fill: Fill = {
        id: genId("fl"),
        orderId: order.id,
        marketId: i.marketId,
        marketQuestion: i.marketQuestion,
        outcome: i.outcome,
        tokenId: i.tokenId,
        side: i.side,
        price: sim.avgPrice,
        shares: sim.filledShares,
        usdc: sim.spentUsdc,
        slippageBps: sim.slippageBps,
        ts: Date.now(),
        botId: i.botId,
      };
      setState((prev) => {
        const balance = i.side === "buy" ? prev.balanceUsdc - sim.spentUsdc : prev.balanceUsdc + sim.spentUsdc;
        const { positions } = applyFillToPositions(prev.positions, fill, i.marketSlug);
        return {
          ...prev,
          balanceUsdc: balance,
          positions,
          orders: [order, ...prev.orders],
          fills: [fill, ...prev.fills],
        };
      });
      return { ok: true, order, fills: [fill] };
    },
    placeLimitOrder: (i) => {
      if (i.limitPrice <= 0 || i.limitPrice >= 1) return { ok: false, error: "Limit price must be in (0,1)" };
      if (i.shares <= 0) return { ok: false, error: "Invalid size" };
      if (i.side === "buy") {
        const need = i.limitPrice * i.shares;
        if (need > stateRef.current.balanceUsdc) return { ok: false, error: "Insufficient balance for worst-case fill" };
      } else {
        const pos = stateRef.current.positions.find((p) => p.tokenId === i.tokenId);
        if (!pos || pos.shares < i.shares - 1e-9) return { ok: false, error: "Not enough shares" };
      }
      const order: Order = {
        id: genId("ord"),
        marketId: i.marketId,
        marketSlug: i.marketSlug,
        marketQuestion: i.marketQuestion,
        outcome: i.outcome,
        tokenId: i.tokenId,
        side: i.side,
        type: "limit",
        limitPrice: i.limitPrice,
        sizeShares: i.shares,
        filledShares: 0,
        avgFillPrice: 0,
        usdcSpent: 0,
        status: "open",
        createdAt: Date.now(),
        updatedAt: Date.now(),
        botId: i.botId,
      };
      setState((prev) => ({ ...prev, orders: [order, ...prev.orders] }));
      return { ok: true, order };
    },
    placeStopOrder: (i) => {
      if (i.stopPrice <= 0 || i.stopPrice >= 1) return { ok: false, error: "Stop must be in (0,1)" };
      if (i.shares <= 0) return { ok: false, error: "Invalid size" };
      const order: Order = {
        id: genId("ord"),
        marketId: i.marketId,
        marketSlug: i.marketSlug,
        marketQuestion: i.marketQuestion,
        outcome: i.outcome,
        tokenId: i.tokenId,
        side: i.side,
        type: "stop",
        stopPrice: i.stopPrice,
        sizeShares: i.shares,
        filledShares: 0,
        avgFillPrice: 0,
        usdcSpent: 0,
        status: "open",
        createdAt: Date.now(),
        updatedAt: Date.now(),
        botId: i.botId,
      };
      setState((prev) => ({ ...prev, orders: [order, ...prev.orders] }));
      return { ok: true, order };
    },
    cancelOrder: (id) => {
      setState((prev) => ({
        ...prev,
        orders: prev.orders.map((o) =>
          o.id === id && (o.status === "open" || o.status === "partial")
            ? { ...o, status: "cancelled", updatedAt: Date.now() }
            : o,
        ),
      }));
    },
    updateMark: (tokenId, price) => {
      setState((prev) => ({
        ...prev,
        positions: prev.positions.map((p) => (p.tokenId === tokenId ? { ...p, markPrice: price, markTs: Date.now() } : p)),
      }));
    },
    addAlert: (a) => {
      const alert: Alert = { ...a, id: genId("al"), createdAt: Date.now() };
      setState((prev) => ({ ...prev, alerts: [alert, ...prev.alerts] }));
      requestNotificationPermission();
      return alert;
    },
    removeAlert: (id) => setState((prev) => ({ ...prev, alerts: prev.alerts.filter((a) => a.id !== id) })),
    toggleWatch: (marketId) =>
      setState((prev) => ({
        ...prev,
        watchlist: prev.watchlist.includes(marketId)
          ? prev.watchlist.filter((m) => m !== marketId)
          : [marketId, ...prev.watchlist],
      })),
    saveBot: (b) => {
      const now = Date.now();
      const existing = b.id ? stateRef.current.bots.find((x) => x.id === b.id) : null;
      const record: BotRecord = existing
        ? { ...existing, ...b, id: existing.id, stats: { ...existing.stats, ...(b.stats ?? {}) }, updatedAt: now }
        : {
            id: b.id ?? genId("bot"),
            name: b.name,
            language: b.language,
            code: b.code,
            enabled: b.enabled,
            marketId: b.marketId,
            tokenId: b.tokenId,
            marketQuestion: b.marketQuestion,
            stats: { runs: 0, signals: 0, pnl: 0, winRate: 0, sharpe: 0, maxDrawdown: 0, trades: 0, ...(b.stats ?? {}) },
            createdAt: now,
            updatedAt: now,
          };
      setState((prev) => {
        const others = prev.bots.filter((x) => x.id !== record.id);
        return { ...prev, bots: [record, ...others] };
      });
      return record;
    },
    deleteBot: (id) => setState((prev) => ({ ...prev, bots: prev.bots.filter((b) => b.id !== id) })),
    updateBotStats: (id, stats) =>
      setState((prev) => ({
        ...prev,
        bots: prev.bots.map((b) => (b.id === id ? { ...b, stats: { ...b.stats, ...stats }, updatedAt: Date.now() } : b)),
      })),
    resetAccount: () => setState(defaults()),
    settleMarket: (marketId, outcome) => {
      setState((prev) => {
        let balance = prev.balanceUsdc;
        const positions = prev.positions.map((p) => {
          if (p.marketId !== marketId || p.resolved) return p;
          const payoutPerShare = outcome === "INVALID" ? p.avgPrice : p.outcome === outcome ? 1 : 0;
          const payout = p.shares * payoutPerShare;
          balance += payout;
          return { ...p, resolved: { outcome, resolvedAt: Date.now(), payoutPerShare }, updatedAt: Date.now() };
        });
        return { ...prev, positions, balanceUsdc: balance };
      });
    },
  }), [state]);

  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}

export function useTrading(): TradingApi {
  const v = useContext(Ctx);
  if (!v) throw new Error("useTrading must be used inside TradingProvider");
  return v;
}

function applyFillToPositions(positions: Position[], fill: Fill, slug: string): { positions: Position[]; realized: number } {
  const existing = positions.find((p) => p.tokenId === fill.tokenId);
  if (fill.side === "buy") {
    if (!existing) {
      const p: Position = {
        tokenId: fill.tokenId,
        marketId: fill.marketId,
        marketSlug: slug,
        marketQuestion: fill.marketQuestion,
        outcome: fill.outcome,
        shares: fill.shares,
        avgPrice: fill.price,
        realizedPnl: 0,
        endMs: 0,
        createdAt: fill.ts,
        updatedAt: fill.ts,
        markPrice: fill.price,
        markTs: fill.ts,
      };
      return { positions: [p, ...positions], realized: 0 };
    }
    const newShares = existing.shares + fill.shares;
    const newAvg = (existing.avgPrice * existing.shares + fill.price * fill.shares) / newShares;
    return {
      positions: positions.map((p) => (p.tokenId === fill.tokenId ? { ...p, shares: newShares, avgPrice: newAvg, updatedAt: fill.ts, markPrice: fill.price, markTs: fill.ts } : p)),
      realized: 0,
    };
  }
  // sell
  if (!existing) return { positions, realized: 0 };
  const sold = Math.min(existing.shares, fill.shares);
  const realized = (fill.price - existing.avgPrice) * sold;
  const remaining = existing.shares - sold;
  if (remaining < 1e-9) {
    return {
      positions: positions.filter((p) => p.tokenId !== fill.tokenId),
      realized,
    };
  }
  return {
    positions: positions.map((p) =>
      p.tokenId === fill.tokenId
        ? { ...p, shares: remaining, realizedPnl: p.realizedPnl + realized, updatedAt: fill.ts, markPrice: fill.price, markTs: fill.ts }
        : p,
    ),
    realized,
  };
}

export function computeEquity(s: State): number {
  let v = s.balanceUsdc;
  for (const p of s.positions) {
    if (p.resolved) continue;
    const mark = p.markPrice ?? p.avgPrice;
    v += p.shares * mark;
  }
  return v;
}

export function unrealizedPnl(p: Position): number {
  if (p.resolved) return 0;
  const mark = p.markPrice ?? p.avgPrice;
  return p.shares * (mark - p.avgPrice);
}

export function formatUsdc(n: number, dp = 2): string {
  const sign = n < 0 ? "-" : "";
  const v = Math.abs(n);
  if (v >= 1_000_000) return `${sign}$${(v / 1_000_000).toFixed(2)}M`;
  if (v >= 1_000) return `${sign}$${v.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: dp })}`;
  return `${sign}$${v.toFixed(dp)}`;
}

export function formatCents(p: number): string {
  return `${(p * 100).toFixed(1)}¢`;
}

function requestNotificationPermission() {
  if (typeof window === "undefined") return;
  if (!("Notification" in window)) return;
  if (Notification.permission === "default") {
    try { Notification.requestPermission(); } catch {}
  }
}

function notifyBrowser(title: string, body: string) {
  if (typeof window === "undefined") return;
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  try { new Notification(title, { body }); } catch {}
}
