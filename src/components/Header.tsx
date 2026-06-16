import { Link, useRouterState } from "@tanstack/react-router";
import { useStore, formatUsd } from "@/lib/store";
import { TrendingUp } from "lucide-react";

export function Header() {
  const { state } = useStore();
  const router = useRouterState();
  const path = router.location.pathname;
  const navItems = [
    { to: "/", label: "Markets" },
    { to: "/portfolio", label: "Portfolio" },
    { to: "/activity", label: "Activity" },
  ];
  return (
    <header className="sticky top-0 z-30 border-b border-border bg-background/80 backdrop-blur">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3">
        <Link to="/" className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-md bg-primary text-primary-foreground">
            <TrendingUp className="h-4 w-4" />
          </div>
          <div className="text-lg font-bold tracking-tight">PolyPaper</div>
          <span className="hidden rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold uppercase text-muted-foreground sm:inline">
            Paper Trading
          </span>
        </Link>
        <nav className="flex items-center gap-1">
          {navItems.map((n) => {
            const active = n.to === "/" ? path === "/" : path.startsWith(n.to);
            return (
              <Link
                key={n.to}
                to={n.to}
                className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                  active ? "bg-accent text-foreground" : "text-muted-foreground hover:bg-accent/60 hover:text-foreground"
                }`}
              >
                {n.label}
              </Link>
            );
          })}
        </nav>
        <div className="flex items-center gap-3">
          <div className="text-right">
            <div className="text-[10px] uppercase tracking-wider text-muted-foreground">Balance</div>
            <div className="num text-sm font-bold text-primary">{formatUsd(state.balanceCents)}</div>
          </div>
        </div>
      </div>
    </header>
  );
}
