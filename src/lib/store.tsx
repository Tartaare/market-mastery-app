// Paper trading store: balance, positions, trades, market snapshots, resolution.
// Persisted to localStorage. Pure client state — no backend.
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ASSETS, DURATIONS, computeUpProbability, parseMarketId, type Asset, type DurationKey } from "./markets";
import { priceFeed, type PriceMap } from "./price-feed";

export type Side = "UP" | "DOWN";

export interface Position {
  id: string;        // trade id
  marketId: string;
  asset: Asset;
  duration: DurationKey;
  startMs: number;
  endMs: number;
  side: Side;
  shares: number;    // # of $1-payout contracts
  costCents: number; // total $ cost in cents
  avgPriceCents: number;
  createdAt: number;
}

export interface ResolvedTrade extends Position {
  resolvedAt: number;
  outcome: Side;
  priceToBeat: number;
  finalPrice: number;
  payoutCents: number;
  pnlCents: number; // payout - cost
}

export interface MarketSnapshot {
  marketId: string;
  asset: Asset;
  duration: DurationKey;
  startMs: number;
  endMs: number;
  priceToBeat: number | null; // captured at first observed tick on/after startMs
  finalPrice?: number;
  outcome?: Side;
}

interface State {
  balanceCents: number;
  positions: Position[];
  history: ResolvedTrade[];
  snapshots: Record<string, MarketSnapshot>;
}

const STORAGE_KEY = "polypaper:v1";
const INITIAL_BALANCE = 1000_00; // $1000

function loadState(): State {
  if (typeof window === "undefined") return defaults();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults();
    const parsed = JSON.parse(raw) as State;
    return { ...defaults(), ...parsed };
  } catch {
    return defaults();
  }
}

function defaults(): State {
  return { balanceCents: INITIAL_BALANCE, positions: [], history: [], snapshots: {} };
}

function saveState(s: State) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(s)); } catch {}
}

export interface StoreApi {
  state: State;
  // Get or create snapshot for a market; price-to-beat is captured from current price.
  ensureSnapshot: (marketId: string, currentPrice: number | undefined) => MarketSnapshot | undefined;
  getSnapshot: (marketId: string) => MarketSnapshot | undefined;
  // Place a trade. Returns success or error message.
  placeTrade: (args: {
    marketId: string;
    side: Side;
    amountCents: number; // amount to spend
    priceCents: number;  // price per share (1..99)
  }) => { ok: true; trade: Position } | { ok: false; error: string };
  resetAccount: () => void;
}

const Ctx = createContext<StoreApi | null>(null);

export function PaperTradingProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>(loadState);
  const stateRef = useRef(state);
  stateRef.current = state;

  // Persist
  useEffect(() => { saveState(state); }, [state]);

  // Subscribe to price feed for snapshot capture + resolution.
  useEffect(() => {
    const unsub = priceFeed.subscribe((map: PriceMap) => {
      setState((prev) => {
        let changed = false;
        const snapshots = { ...prev.snapshots };
        const now = Date.now();

        // 1) Capture priceToBeat for any snapshot whose start has passed and no priceToBeat yet.
        for (const id of Object.keys(snapshots)) {
          const snap = snapshots[id];
          if (snap.priceToBeat == null && now >= snap.startMs) {
            const tick = map[snap.asset];
            if (tick && tick.ts >= snap.startMs) {
              snapshots[id] = { ...snap, priceToBeat: tick.price };
              changed = true;
            }
          }
        }

        // 2) Auto-create snapshots for any open position whose market we don't yet track.
        for (const p of prev.positions) {
          if (!snapshots[p.marketId]) {
            snapshots[p.marketId] = {
              marketId: p.marketId,
              asset: p.asset,
              duration: p.duration,
              startMs: p.startMs,
              endMs: p.endMs,
              priceToBeat: null,
            };
            changed = true;
          }
        }

        // 3) Resolve any market whose endMs has passed.
        let positions = prev.positions;
        let history = prev.history;
        let balanceCents = prev.balanceCents;

        for (const id of Object.keys(snapshots)) {
          const snap = snapshots[id];
          if (snap.outcome) continue;
          if (now < snap.endMs) continue;
          const tick = map[snap.asset];
          if (!tick) continue;
          // Require priceToBeat captured (otherwise use first available tick price as fallback).
          const ptb = snap.priceToBeat ?? tick.price;
          const finalPrice = tick.price;
          const outcome: Side = finalPrice > ptb ? "UP" : "DOWN";
          snapshots[id] = { ...snap, priceToBeat: ptb, finalPrice, outcome };
          changed = true;

          // Settle positions on this market.
          const winners = positions.filter((p) => p.marketId === id && p.side === outcome);
          const losers = positions.filter((p) => p.marketId === id && p.side !== outcome);
          if (winners.length + losers.length > 0) {
            const newResolved: ResolvedTrade[] = [...winners, ...losers].map((p) => {
              const payoutCents = p.side === outcome ? Math.round(p.shares * 100) : 0;
              return {
                ...p,
                resolvedAt: now,
                outcome,
                priceToBeat: ptb,
                finalPrice,
                payoutCents,
                pnlCents: payoutCents - p.costCents,
              };
            });
            const winnings = newResolved.reduce((s, t) => s + t.payoutCents, 0);
            balanceCents = balanceCents + winnings;
            positions = positions.filter((p) => p.marketId !== id);
            history = [...newResolved, ...history];
          }
        }

        if (!changed) return prev;
        return { ...prev, snapshots, positions, history, balanceCents };
      });
    });
    return unsub;
  }, []);

  const api: StoreApi = useMemo(() => ({
    state,
    getSnapshot: (id) => stateRef.current.snapshots[id],
    ensureSnapshot: (id, currentPrice) => {
      const parsed = parseMarketId(id);
      if (!parsed) return undefined;
      const existing = stateRef.current.snapshots[id];
      if (existing) {
        // Capture price-to-beat if window is active and price not yet set.
        if (existing.priceToBeat == null && currentPrice != null && Date.now() >= existing.startMs) {
          const updated = { ...existing, priceToBeat: currentPrice };
          setState((prev) => ({ ...prev, snapshots: { ...prev.snapshots, [id]: updated } }));
          return updated;
        }
        return existing;
      }
      const dur = DURATIONS[parsed.duration].ms;
      const snap: MarketSnapshot = {
        marketId: id,
        asset: parsed.asset,
        duration: parsed.duration,
        startMs: parsed.startMs,
        endMs: parsed.startMs + dur,
        priceToBeat: Date.now() >= parsed.startMs && currentPrice != null ? currentPrice : null,
      };
      setState((prev) => ({ ...prev, snapshots: { ...prev.snapshots, [id]: snap } }));
      return snap;
    },
    placeTrade: ({ marketId, side, amountCents, priceCents }) => {
      const parsed = parseMarketId(marketId);
      if (!parsed) return { ok: false, error: "Invalid market" };
      if (priceCents < 1 || priceCents > 99) return { ok: false, error: "Invalid price" };
      if (amountCents <= 0) return { ok: false, error: "Amount must be positive" };
      if (amountCents > stateRef.current.balanceCents) return { ok: false, error: "Insufficient balance" };
      if (Date.now() >= parsed.startMs + DURATIONS[parsed.duration].ms) return { ok: false, error: "Market closed" };
      const shares = amountCents / priceCents; // each share pays $1 = 100¢; cost in cents / cents per share = shares
      const trade: Position = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        marketId,
        asset: parsed.asset,
        duration: parsed.duration,
        startMs: parsed.startMs,
        endMs: parsed.startMs + DURATIONS[parsed.duration].ms,
        side,
        shares,
        costCents: amountCents,
        avgPriceCents: priceCents,
        createdAt: Date.now(),
      };
      setState((prev) => ({
        ...prev,
        balanceCents: prev.balanceCents - amountCents,
        positions: [trade, ...prev.positions],
        snapshots: prev.snapshots[marketId]
          ? prev.snapshots
          : {
              ...prev.snapshots,
              [marketId]: {
                marketId,
                asset: parsed.asset,
                duration: parsed.duration,
                startMs: parsed.startMs,
                endMs: parsed.startMs + DURATIONS[parsed.duration].ms,
                priceToBeat: null,
              },
            },
      }));
      return { ok: true, trade };
    },
    resetAccount: () => setState(defaults()),
  }), [state]);

  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}

export function useStore(): StoreApi {
  const s = useContext(Ctx);
  if (!s) throw new Error("useStore must be used inside PaperTradingProvider");
  return s;
}

/** Compute live UP cents for a market given its snapshot & current price. */
export function liveUpCents(args: {
  asset: Asset;
  currentPrice: number;
  priceToBeat: number | null;
  endMs: number;
}): number {
  const { asset, currentPrice, priceToBeat, endMs } = args;
  if (priceToBeat == null) return 50;
  const secondsLeft = Math.max(0, (endMs - Date.now()) / 1000);
  const p = computeUpProbability({
    currentPrice,
    priceToBeat,
    secondsLeft,
    annualVol: ASSETS[asset].annualVol,
  });
  return Math.min(99, Math.max(1, Math.round(p * 100)));
}

export function formatUsd(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const v = Math.abs(cents) / 100;
  return `${sign}$${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
