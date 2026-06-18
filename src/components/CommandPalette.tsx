// Cmd+K command palette: jump to markets, run actions.
import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Command } from "cmdk";
import { fetchPolymarketMarkets, type PolyMarket } from "@/lib/polymarket";
import { useTrading } from "@/lib/trading-store";
import { Search } from "lucide-react";

export function CommandPalette() {
  const [open, setOpen] = useState(false);
  const [markets, setMarkets] = useState<PolyMarket[]>([]);
  const [loading, setLoading] = useState(false);
  const nav = useNavigate();
  const { state, resetAccount } = useTrading();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!open || markets.length > 0) return;
    setLoading(true);
    fetchPolymarketMarkets({ limit: 100, tag: "crypto" })
      .then(setMarkets)
      .finally(() => setLoading(false));
  }, [open, markets.length]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="hidden items-center gap-2 rounded-md border border-border bg-card px-3 py-1.5 text-xs text-muted-foreground hover:bg-accent md:flex"
      >
        <Search className="h-3.5 w-3.5" />
        Search…
        <kbd className="ml-2 rounded bg-muted px-1.5 py-0.5 font-mono text-[10px]">⌘K</kbd>
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 backdrop-blur-sm" onClick={() => setOpen(false)}>
          <div className="mt-24 w-full max-w-xl rounded-lg border border-border bg-card shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <Command label="Command palette" className="overflow-hidden rounded-lg">
              <Command.Input
                placeholder="Search markets, run actions…"
                className="w-full border-b border-border bg-transparent px-4 py-3 text-sm focus:outline-none"
              />
              <Command.List className="max-h-96 overflow-auto p-2">
                {loading && <Command.Loading>Loading markets…</Command.Loading>}
                <Command.Empty className="py-6 text-center text-sm text-muted-foreground">No results.</Command.Empty>
                <Command.Group heading="Navigation">
                  {[
                    { label: "Markets", to: "/" },
                    { label: "Portfolio", to: "/portfolio" },
                    { label: "Activity", to: "/activity" },
                    { label: "History", to: "/history" },
                    { label: "Algo Lab", to: "/lab" },
                  ].map((n) => (
                    <Command.Item key={n.to} onSelect={() => { setOpen(false); nav({ to: n.to }); }} className="cursor-pointer rounded px-2 py-1.5 text-sm aria-selected:bg-accent">
                      {n.label}
                    </Command.Item>
                  ))}
                </Command.Group>
                <Command.Group heading="Actions">
                  <Command.Item onSelect={() => { setOpen(false); if (confirm("Reset account?")) resetAccount(); }} className="cursor-pointer rounded px-2 py-1.5 text-sm aria-selected:bg-accent">
                    Reset paper account
                  </Command.Item>
                </Command.Group>
                {state.watchlist.length > 0 && (
                  <Command.Group heading="Watchlist">
                    {markets.filter((m) => state.watchlist.includes(m.conditionId)).map((m) => (
                      <Command.Item key={m.conditionId} value={`watch-${m.question}`} onSelect={() => { setOpen(false); nav({ to: "/m/$slug", params: { slug: m.slug } }); }} className="cursor-pointer rounded px-2 py-1.5 text-sm aria-selected:bg-accent">
                        ⭐ {m.question}
                      </Command.Item>
                    ))}
                  </Command.Group>
                )}
                <Command.Group heading="Markets">
                  {markets.slice(0, 30).map((m) => (
                    <Command.Item key={m.conditionId} value={m.question} onSelect={() => { setOpen(false); nav({ to: "/m/$slug", params: { slug: m.slug } }); }} className="flex cursor-pointer items-center justify-between rounded px-2 py-1.5 text-sm aria-selected:bg-accent">
                      <span className="truncate">{m.question}</span>
                      <span className="num ml-2 shrink-0 text-[11px] text-emerald-400">{(m.yesPrice * 100).toFixed(0)}¢</span>
                    </Command.Item>
                  ))}
                </Command.Group>
              </Command.List>
            </Command>
          </div>
        </div>
      )}
    </>
  );
}
