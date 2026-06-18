import { useState, useEffect } from "react";
import { STRATEGIES, runBacktest, liveBotRunner, type BotAccount, type BacktestResult } from "@/lib/bot-runner";
import { ASSETS, type Asset } from "@/lib/markets";
import { formatUsd } from "@/lib/store";
import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer } from "recharts";
import { Play, RotateCcw, Award, BarChart3, ShieldAlert, Cpu } from "lucide-react";
import { toast } from "sonner";

export function BotRunnerUI() {
  const [activeTab, setActiveTab] = useState<"leaderboard" | "backtest">("leaderboard");
  const [bots, setBots] = useState<BotAccount[]>([]);

  // Backtester states
  const [backtestStrat, setBacktestStrat] = useState<string>(Object.keys(STRATEGIES)[0]);
  const [backtestAsset, setBacktestAsset] = useState<Asset>("BTC");
  const [backtestResult, setBacktestResult] = useState<BacktestResult | null>(null);
  const [isBacktesting, setIsBacktesting] = useState(false);

  // Écouter les mises à jour des bots live
  useEffect(() => {
    const unsub = liveBotRunner.subscribe((updatedBots) => {
      // Trier les bots par performance décroissante (valeur totale)
      const sorted = [...updatedBots].sort((a, b) => {
        const aVal = a.balanceCents + calculatePosValue(a);
        const bVal = b.balanceCents + calculatePosValue(b);
        return bVal - aVal;
      });
      setBots(sorted);
    });
    return unsub;
  }, []);

  function calculatePosValue(bot: BotAccount): number {
    // Équité simplifiée des positions actives du bot
    return bot.positions.reduce((sum, p) => sum + p.shares * p.avgPriceCents, 0);
  }

  function handleRunBacktest() {
    setIsBacktesting(true);
    
    setTimeout(() => {
      try {
        // Générer un historique de prix synthétique réaliste sur 300 points
        // en simulant un mouvement brownien géométrique (GBM)
        const basePrice = backtestAsset === "BTC" ? 67000 : backtestAsset === "ETH" ? 3500 : backtestAsset === "SOL" ? 145 : 0.50;
        const vol = ASSETS[backtestAsset].annualVol;
        const dt = 1 / 300;
        
        const history: { timestamp: number; price: number }[] = [];
        let price = basePrice;
        let now = Date.now() - 300 * 2000;

        for (let i = 0; i < 300; i++) {
          const rand = Math.random() * 2 - 1; // approximation de distribution normale
          const drift = 0.05 * price * dt; // petite tendance haussière
          const shock = price * vol * Math.sqrt(dt) * rand;
          price = Math.max(0.01, price + drift + shock);
          now += 2000;
          history.push({ timestamp: now, price });
        }

        const result = runBacktest(backtestStrat, backtestAsset, history);
        setBacktestResult(result);
        toast.success(`Backtest complété pour ${backtestStrat}`);
      } catch (e: any) {
        toast.error(`Erreur de backtest: ${e.message}`);
      } finally {
        setIsBacktesting(false);
      }
    }, 800);
  }

  return (
    <div className="flex flex-col gap-4 rounded-xl border border-border bg-[#0a0c10] p-5">
      {/* Header et sélecteur d'onglets */}
      <div className="flex items-center justify-between border-b border-border/50 pb-3">
        <div className="flex items-center gap-2 font-sans font-bold text-foreground">
          <Cpu className="h-5 w-5 text-primary" />
          <span>Algorithmes & Automatisation</span>
        </div>
        <div className="flex gap-1">
          <button
            onClick={() => setActiveTab("leaderboard")}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-all ${
              activeTab === "leaderboard" ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Award className="h-3.5 w-3.5" /> Bots Live
          </button>
          <button
            onClick={() => setActiveTab("backtest")}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-all ${
              activeTab === "backtest" ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <BarChart3 className="h-3.5 w-3.5" /> Backtester
          </button>
        </div>
      </div>

      {/* Onglet Leaderboard Bots */}
      {activeTab === "leaderboard" && (
        <div className="flex flex-col gap-3">
          <p className="text-xs text-muted-foreground font-sans">
            Des instances de bots s'exécutent en direct en arrière-plan à chaque tick de prix. Ils disposent chacun d'un portefeuille de $1000 et leurs ordres limités sont injectés dans le carnet d'ordres général.
          </p>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left font-sans text-xs">
              <thead>
                <tr className="border-b border-border/50 text-muted-foreground font-semibold">
                  <th className="pb-2">Rang</th>
                  <th className="pb-2">Nom du Bot</th>
                  <th className="pb-2">Stratégie</th>
                  <th className="pb-2 text-right">Balance</th>
                  <th className="pb-2 text-right">Encours</th>
                  <th className="pb-2 text-right">Valeur Totale</th>
                  <th className="pb-2 text-right">Rendement</th>
                </tr>
              </thead>
              <tbody>
                {bots.map((bot, index) => {
                  const posVal = calculatePosValue(bot);
                  const totalVal = bot.balanceCents + posVal;
                  const returnPct = ((totalVal - 1000_00) / 1000_00) * 100;
                  const isPositive = returnPct >= 0;

                  return (
                    <tr key={bot.id} className="border-b border-border/10 py-2 hover:bg-secondary/10 transition-colors">
                      <td className="py-2.5 font-bold text-muted-foreground">
                        {index === 0 ? "🥇" : index === 1 ? "🥈" : index === 2 ? "🥉" : `#${index + 1}`}
                      </td>
                      <td className="py-2.5 font-bold text-foreground">{bot.name}</td>
                      <td className="py-2.5 text-muted-foreground">{bot.strategyName}</td>
                      <td className="py-2.5 text-right font-mono">{formatUsd(bot.balanceCents)}</td>
                      <td className="py-2.5 text-right font-mono text-muted-foreground">{formatUsd(posVal)}</td>
                      <td className="py-2.5 text-right font-mono font-bold text-foreground">{formatUsd(totalVal)}</td>
                      <td className={`py-2.5 text-right font-mono font-bold ${isPositive ? "text-emerald-500" : "text-red-500"}`}>
                        {isPositive ? "+" : ""}{returnPct.toFixed(2)}%
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Onglet Backtester */}
      {activeTab === "backtest" && (
        <div className="flex flex-col gap-4">
          {/* Panneau de configuration */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 bg-secondary/20 p-3 rounded-lg border border-border/40">
            <div className="flex flex-col gap-1">
              <label className="text-[10px] font-bold uppercase text-muted-foreground">Stratégie</label>
              <select
                value={backtestStrat}
                onChange={(e) => setBacktestStrat(e.target.value)}
                className="bg-background border border-border rounded px-2.5 py-1.5 text-xs font-semibold text-foreground cursor-pointer"
              >
                {Object.keys(STRATEGIES).map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[10px] font-bold uppercase text-muted-foreground">Actif</label>
              <select
                value={backtestAsset}
                onChange={(e) => setBacktestAsset(e.target.value as Asset)}
                className="bg-background border border-border rounded px-2.5 py-1.5 text-xs font-semibold text-foreground cursor-pointer"
              >
                {Object.keys(ASSETS).map((a) => (
                  <option key={a} value={a}>{a} ({ASSETS[a as Asset].name})</option>
                ))}
              </select>
            </div>
            <div className="flex items-end">
              <button
                onClick={handleRunBacktest}
                disabled={isBacktesting}
                className="w-full bg-primary hover:brightness-110 text-primary-foreground text-xs font-bold rounded py-2 transition-all flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5" />
                {isBacktesting ? "Simulation..." : "Lancer le Backtest"}
              </button>
            </div>
          </div>

          {/* Résultats du Backtest */}
          {backtestResult ? (
            <div className="flex flex-col gap-4 bg-secondary/10 p-4 rounded-lg border border-border/20">
              <div className="flex items-center justify-between border-b border-border/30 pb-2">
                <span className="text-xs font-bold text-foreground uppercase tracking-wide">
                  Rapport de Performance : {backtestResult.strategyName} ({backtestResult.asset})
                </span>
                <button
                  onClick={() => setBacktestResult(null)}
                  className="text-muted-foreground hover:text-foreground text-[10px] uppercase font-bold flex items-center gap-1"
                >
                  <RotateCcw className="h-3 w-3" /> Réinitialiser
                </button>
              </div>

              {/* Métriques */}
              <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                <MetricCard label="Balance Initiale" value={`$${backtestResult.initialBalance.toFixed(2)}`} />
                <MetricCard label="Balance Finale" value={`$${backtestResult.finalBalance.toFixed(2)}`} />
                <MetricCard
                  label="Rendement Total"
                  value={`${backtestResult.totalReturnPct >= 0 ? "+" : ""}${backtestResult.totalReturnPct.toFixed(2)}%`}
                  color={backtestResult.totalReturnPct >= 0 ? "text-emerald-500" : "text-red-500"}
                />
                <MetricCard label="Ratio de Sharpe" value={backtestResult.sharpeRatio.toString()} sub="Annualisé" />
                <MetricCard label="Max Drawdown" value={`-${backtestResult.maxDrawdownPct.toFixed(1)}%`} color="text-red-400" />
              </div>

              <div className="grid grid-cols-2 gap-4 mt-2">
                <MetricCard label="Nombre de Trades" value={backtestResult.totalTrades.toString()} />
                <MetricCard label="Taux de Réussite" value={`${backtestResult.winRatePct}%`} color="text-emerald-500" />
              </div>

              {/* Graphique de Courbe d'Équité */}
              <div className="h-48 w-full mt-2 bg-[#0c0e12] p-2 rounded-lg border border-border/40">
                <span className="text-[10px] text-muted-foreground uppercase font-bold px-1 mb-1 block">
                  Évolution de l'Équité (USD)
                </span>
                <ResponsiveContainer width="100%" height="90%">
                  <LineChart data={backtestResult.equityCurve}>
                    <XAxis dataKey="timestamp" type="number" domain={["auto", "auto"]} hide />
                    <YAxis
                      domain={["auto", "auto"]}
                      orientation="right"
                      tickFormatter={(v) => `$${(v / 100).toFixed(0)}`}
                      stroke="#4b5563"
                      fontSize={9}
                      tickLine={false}
                    />
                    <Tooltip
                      contentStyle={{ background: "#1f2937", border: "1px solid #374151", borderRadius: 4, fontSize: 10 }}
                      formatter={(v: any) => [`$${(v / 100).toFixed(2)}`, "Équité"]}
                      labelFormatter={() => "Événement de Tick"}
                    />
                    <Line type="monotone" dataKey="value" stroke="#10b981" strokeWidth={1.5} dot={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>

              {/* Log de Trades */}
              <div className="mt-2">
                <span className="text-[10px] text-muted-foreground uppercase font-bold mb-1.5 block">
                  Journal des Trades exécutés ({backtestResult.tradesLog.length})
                </span>
                <div className="max-h-36 overflow-y-auto rounded bg-[#0c0e12] border border-border/30 p-2 font-mono text-[10px] flex flex-col gap-1">
                  {backtestResult.tradesLog.length === 0 ? (
                    <div className="text-center text-muted-foreground/60 py-6 font-sans">Aucun trade exécuté.</div>
                  ) : (
                    backtestResult.tradesLog.map((t, idx) => (
                      <div key={idx} className="flex justify-between py-0.5 border-b border-border/10 hover:bg-secondary/20">
                        <span className="text-muted-foreground/80">
                          {new Date(t.timestamp).toLocaleTimeString()}
                        </span>
                        <span className="font-bold text-foreground">
                          {t.side} {t.outcome}
                        </span>
                        <span>
                          {t.shares} parts @ {t.priceCents}¢
                        </span>
                        <span className="text-emerald-500 font-bold">
                          Total: ${(t.totalCents / 100).toFixed(2)}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="text-center text-muted-foreground/60 py-16 border border-dashed border-border/40 rounded-lg">
              Aucun backtest exécuté. Configurez votre stratégie et cliquez sur "Lancer le Backtest".
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function MetricCard({ label, value, sub, color }: { label: string; value: string; sub?: string; color?: string }) {
  return (
    <div className="bg-background rounded border border-border/50 p-2.5 flex flex-col gap-0.5">
      <span className="text-[9px] uppercase font-bold text-muted-foreground">{label}</span>
      <span className={`num text-base font-extrabold ${color || "text-foreground"}`}>{value}</span>
      {sub && <span className="text-[8px] text-muted-foreground/80 font-sans">{sub}</span>}
    </div>
  );
}
