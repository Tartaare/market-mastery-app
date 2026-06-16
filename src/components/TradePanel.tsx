import { useState } from "react";
import { toast } from "sonner";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { useStore, formatUsd } from "@/lib/store";
import type { Side } from "@/lib/store";

interface Props {
  marketId: string;
  upCents: number;
  marketOpen: boolean;
  balanceCents: number;
}

const QUICK = [100, 500, 1000, 10000]; // cents

export function TradePanel({ marketId, upCents, marketOpen, balanceCents }: Props) {
  const downCents = 100 - upCents;
  const [side, setSide] = useState<Side>("UP");
  const [amount, setAmount] = useState<string>("10.00");
  const { placeTrade } = useStore();
  const amountCents = Math.round((parseFloat(amount || "0") || 0) * 100);
  const priceCents = side === "UP" ? upCents : downCents;
  const shares = priceCents > 0 ? amountCents / priceCents : 0;
  const potentialPayout = shares * 100;
  const potentialPnl = potentialPayout - amountCents;

  function submit() {
    if (!marketOpen) { toast.error("Market is closed"); return; }
    const res = placeTrade({ marketId, side, amountCents, priceCents });
    if (!res.ok) { toast.error(res.error); return; }
    toast.success(`Bought ${shares.toFixed(2)} ${side} @ ${priceCents}¢`);
  }

  return (
    <div className="flex flex-col gap-4 rounded-xl border border-border bg-card p-4">
      <div className="grid grid-cols-2 gap-1 rounded-lg bg-secondary p-1">
        <button
          onClick={() => setSide("UP")}
          className={`flex items-center justify-center gap-2 rounded-md px-3 py-2 text-sm font-semibold transition-colors ${
            side === "UP" ? "bg-[color:var(--up)] text-[color:var(--up-foreground)]" : "text-muted-foreground hover:text-foreground"
          }`}
        >
          <ArrowUpRight className="h-4 w-4" /> Up <span className="num opacity-80">{upCents}¢</span>
        </button>
        <button
          onClick={() => setSide("DOWN")}
          className={`flex items-center justify-center gap-2 rounded-md px-3 py-2 text-sm font-semibold transition-colors ${
            side === "DOWN" ? "bg-[color:var(--down)] text-[color:var(--down-foreground)]" : "text-muted-foreground hover:text-foreground"
          }`}
        >
          <ArrowDownRight className="h-4 w-4" /> Down <span className="num opacity-80">{downCents}¢</span>
        </button>
      </div>

      <div>
        <div className="mb-1.5 flex items-center justify-between text-xs">
          <label className="font-medium text-muted-foreground">Amount</label>
          <button
            type="button"
            onClick={() => setAmount((balanceCents / 100).toFixed(2))}
            className="text-primary hover:underline"
          >
            Max {formatUsd(balanceCents)}
          </button>
        </div>
        <div className="flex items-center rounded-md border border-input bg-background px-3 py-2 focus-within:border-primary">
          <span className="mr-1 text-muted-foreground">$</span>
          <input
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))}
            className="num w-full bg-transparent text-2xl font-bold outline-none"
          />
        </div>
        <div className="mt-2 grid grid-cols-4 gap-1.5">
          {QUICK.map((c) => (
            <button
              key={c}
              onClick={() => setAmount(((amountCents + c) / 100).toFixed(2))}
              className="rounded-md bg-secondary px-2 py-1.5 text-xs font-medium hover:bg-accent"
            >
              +${c / 100}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-1.5 rounded-lg bg-secondary/50 p-3 text-xs">
        <Row label="Avg price" value={`${priceCents}¢`} />
        <Row label="Shares" value={shares.toFixed(2)} />
        <Row label="Potential payout" value={formatUsd(potentialPayout)} accent="up" />
        <Row label="Potential profit" value={formatUsd(potentialPnl)} accent="up" />
      </div>

      <button
        onClick={submit}
        disabled={!marketOpen || amountCents <= 0 || amountCents > balanceCents}
        className={`rounded-lg px-4 py-3 text-base font-bold transition-all disabled:cursor-not-allowed disabled:opacity-50 ${
          side === "UP"
            ? "bg-[color:var(--up)] text-[color:var(--up-foreground)] hover:brightness-110"
            : "bg-[color:var(--down)] text-[color:var(--down-foreground)] hover:brightness-110"
        }`}
      >
        {marketOpen ? `Buy ${side} ${priceCents}¢` : "Market closed"}
      </button>
      <p className="text-center text-[11px] text-muted-foreground">
        Paper trading — no real money. Each winning share pays $1.
      </p>
    </div>
  );
}

function Row({ label, value, accent }: { label: string; value: string; accent?: "up" | "down" }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-muted-foreground">{label}</span>
      <span className={`num font-semibold ${accent === "up" ? "text-[color:var(--up)]" : ""}`}>{value}</span>
    </div>
  );
}
