import { useEffect, useRef, useState } from "react";
import { createChart, CandlestickSeries, LineSeries, HistogramSeries, type IChartApi, type ISeriesApi, type CandlestickData, type LineData, type HistogramData } from "lightweight-charts";
import type { PriceTick } from "@/lib/price-feed";
import { formatPrice } from "@/lib/markets";

interface Props {
  data: PriceTick[];
  priceToBeat: number | null;
  startMs: number;
  endMs: number;
  color: string;
}

// Convertit les ticks plats { ts, price } en bougies OHLC
function aggregateTicksToCandles(ticks: PriceTick[], intervalMs = 5000): {
  candles: CandlestickData[];
  volumes: HistogramData[];
} {
  if (ticks.length === 0) return { candles: [], volumes: [] };

  // Trier les ticks par temps
  const sortedTicks = [...ticks].sort((a, b) => a.ts - b.ts);
  const candles: CandlestickData[] = [];
  const volumes: HistogramData[] = [];

  let currentCandle: {
    time: number;
    open: number;
    high: number;
    low: number;
    close: number;
    volume: number;
  } | null = null;

  for (const tick of sortedTicks) {
    // Tronquer le timestamp à l'intervalle le plus proche (en secondes pour Lightweight Charts)
    const candleTime = Math.floor(tick.ts / intervalMs) * (intervalMs / 1000);

    if (!currentCandle) {
      currentCandle = {
        time: candleTime,
        open: tick.price,
        high: tick.price,
        low: tick.price,
        close: tick.price,
        volume: 1,
      };
    } else if (currentCandle.time === candleTime) {
      currentCandle.high = Math.max(currentCandle.high, tick.price);
      currentCandle.low = Math.min(currentCandle.low, tick.price);
      currentCandle.close = tick.price;
      currentCandle.volume += 1;
    } else {
      // Sauvegarder la bougie précédente
      candles.push({
        time: currentCandle.time as any,
        open: currentCandle.open,
        high: currentCandle.high,
        low: currentCandle.low,
        close: currentCandle.close,
      });

      volumes.push({
        time: currentCandle.time as any,
        value: currentCandle.volume,
        color: currentCandle.close >= currentCandle.open ? "#10b98144" : "#ef444444",
      });

      // Démarrer la nouvelle bougie
      currentCandle = {
        time: candleTime,
        open: tick.price,
        high: tick.price,
        low: tick.price,
        close: tick.price,
        volume: 1,
      };
    }
  }

  // Ajouter la dernière bougie en cours
  if (currentCandle) {
    candles.push({
      time: currentCandle.time as any,
      open: currentCandle.open,
      high: currentCandle.high,
      low: currentCandle.low,
      close: currentCandle.close,
    });

    volumes.push({
      time: currentCandle.time as any,
      value: currentCandle.volume,
      color: currentCandle.close >= currentCandle.open ? "#10b98144" : "#ef444444",
    });
  }

  return { candles, volumes };
}

// Calcul de la Moyenne Mobile Exponentielle (EMA)
function calculateEMA(candles: CandlestickData[], period = 9): LineData[] {
  if (candles.length < period) return [];
  const emaData: LineData[] = [];
  const k = 2 / (period + 1);
  let prevEma = candles[0].close;

  emaData.push({ time: candles[0].time as any, value: prevEma });

  for (let i = 1; i < candles.length; i++) {
    const currentClose = candles[i].close;
    const emaValue = currentClose * k + prevEma * (1 - k);
    emaData.push({ time: candles[i].time as any, value: emaValue });
    prevEma = emaValue;
  }
  return emaData;
}

// Calcul du Relative Strength Index (RSI)
function calculateRSI(candles: CandlestickData[], period = 14): LineData[] {
  if (candles.length < period + 1) return [];
  const rsiData: LineData[] = [];
  
  let gains = 0;
  let losses = 0;

  // Calcul initial
  for (let i = 1; i <= period; i++) {
    const diff = candles[i].close - candles[i - 1].close;
    if (diff > 0) {
      gains += diff;
    } else {
      losses -= diff;
    }
  }

  let avgGain = gains / period;
  let avgLoss = losses / period;
  
  const initialRs = avgLoss === 0 ? 100 : avgGain / avgLoss;
  const initialRsi = 100 - 100 / (1 + initialRs);
  rsiData.push({ time: candles[period].time as any, value: initialRsi });

  // Boucle de lissage (RMA)
  for (let i = period + 1; i < candles.length; i++) {
    const diff = candles[i].close - candles[i - 1].close;
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? -diff : 0;

    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;

    const rs = avgLoss === 0 ? 100 : avgGain / avgLoss;
    const rsiValue = 100 - 100 / (1 + rs);
    rsiData.push({ time: candles[i].time as any, value: rsiValue });
  }

  return rsiData;
}

// Calcul du MACD (EMA 12, EMA 26, Signal 9)
function calculateMACD(candles: CandlestickData[]): {
  macdLine: LineData[];
  signalLine: LineData[];
  histogram: HistogramData[];
} {
  const macdLine: LineData[] = [];
  const signalLine: LineData[] = [];
  const histogram: HistogramData[] = [];

  if (candles.length < 26) return { macdLine, signalLine, histogram };

  const ema12 = calculateEMA(candles, 12);
  const ema26 = calculateEMA(candles, 26);

  // Trouver le décalage pour s'aligner sur les index
  const macdValues: { time: number; value: number }[] = [];
  for (let i = 0; i < candles.length; i++) {
    const t = candles[i].time as number;
    const e12 = ema12.find((e) => (e.time as number) === t);
    const e26 = ema26.find((e) => (e.time as number) === t);

    if (e12 && e26) {
      macdValues.push({ time: t, value: e12.value - e26.value });
      macdLine.push({ time: t as any, value: e12.value - e26.value });
    }
  }

  // Calcul du signal (EMA 9 de la ligne MACD)
  if (macdValues.length >= 9) {
    const k = 2 / (9 + 1);
    let prevSignal = macdValues[0].value;
    signalLine.push({ time: macdValues[0].time as any, value: prevSignal });

    for (let i = 1; i < macdValues.length; i++) {
      const signalValue = macdValues[i].value * k + prevSignal * (1 - k);
      signalLine.push({ time: macdValues[i].time as any, value: signalValue });

      // Histogramme = MACD - Signal
      const histVal = macdValues[i].value - signalValue;
      histogram.push({
        time: macdValues[i].time as any,
        value: histVal,
        color: histVal >= 0 ? "#10b98188" : "#ef444488",
      });

      prevSignal = signalValue;
    }
  }

  return { macdLine, signalLine, histogram };
}

export function PriceChart({ data, priceToBeat, startMs, endMs, color }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const rsiContainerRef = useRef<HTMLDivElement>(null);

  const [activeTab, setActiveTab] = useState<"price" | "rsi" | "macd">("price");
  const [showEMA, setShowEMA] = useState(true);
  const [chartType, setChartType] = useState<"candle" | "line">("candle");

  // Déterminer l'intervalle d'agrégation selon la durée du marché
  const durationMs = endMs - startMs;
  const intervalMs = durationMs <= 5 * 60_000 ? 5000 : durationMs <= 15 * 60_000 ? 15000 : 60000;

  useEffect(() => {
    if (!containerRef.current) return;

    // 1. Initialiser le graphique principal
    const chart = createChart(containerRef.current, {
      width: containerRef.current.clientWidth,
      height: 300,
      layout: {
        background: { color: "#0c0e12" },
        textColor: "#9ca3af",
      },
      grid: {
        vertLines: { color: "#1f2937" },
        horzLines: { color: "#1f2937" },
      },
      timeScale: {
        timeVisible: true,
        secondsVisible: intervalMs < 60000,
        borderColor: "#1f2937",
      },
      rightPriceScale: {
        borderColor: "#1f2937",
      },
    });

    // Préparer les données OHLC et volume
    const { candles, volumes } = aggregateTicksToCandles(data, intervalMs);

    // Série principale
    let mainSeries: ISeriesApi<"Candlestick" | "Line">;
    if (chartType === "candle") {
      mainSeries = chart.addSeries(CandlestickSeries, {
        upColor: "#10b981",
        downColor: "#ef4444",
        borderVisible: false,
        wickUpColor: "#10b981",
        wickDownColor: "#ef4444",
      });
      (mainSeries as ISeriesApi<"Candlestick">).setData(candles);
    } else {
      mainSeries = chart.addSeries(LineSeries, {
        color: color,
        lineWidth: 2,
      });
      const lineData: LineData[] = candles.map((c) => ({
        time: c.time,
        value: c.close,
      }));
      (mainSeries as ISeriesApi<"Line">).setData(lineData);
    }

    // Volume
    const volumeSeries = chart.addSeries(HistogramSeries, {
      priceFormat: {
        type: "volume",
      },
      priceScaleId: "", // Échelle de prix secondaire invisible
    });
    volumeSeries.priceScale().applyOptions({
      scaleMargins: {
        top: 0.8, // Positionne l'histogramme en bas (20% de hauteur max)
        bottom: 0,
      },
    });
    volumeSeries.setData(volumes);

    // Ajouter la ligne cible (Price to Beat)
    if (priceToBeat !== null) {
      mainSeries.createPriceLine({
        price: priceToBeat,
        color: "#f59e0b",
        lineWidth: 1,
        lineStyle: 2, // pointillé
        axisLabelVisible: true,
        title: "TARGET",
      });
    }

    // Ajouter l'EMA si activée
    let emaSeries: ISeriesApi<"Line"> | null = null;
    if (showEMA && candles.length >= 9) {
      const emaData = calculateEMA(candles, 9);
      emaSeries = chart.addSeries(LineSeries, {
        color: "#6366f1",
        lineWidth: 1.5,
        title: "EMA (9)",
      });
      emaSeries.setData(emaData);
    }

    // 2. Initialiser le graphique RSI ou MACD inférieur
    let indicatorChart: IChartApi | null = null;
    if ((activeTab === "rsi" || activeTab === "macd") && rsiContainerRef.current) {
      indicatorChart = createChart(rsiContainerRef.current, {
        width: rsiContainerRef.current.clientWidth,
        height: 120,
        layout: {
          background: { color: "#0c0e12" },
          textColor: "#9ca3af",
        },
        grid: {
          vertLines: { color: "#1f2937" },
          horzLines: { color: "#1f2937" },
        },
        timeScale: {
          visible: false, // Cacher l'axe temporel car synchronisé avec le graphique du dessus
        },
        rightPriceScale: {
          borderColor: "#1f2937",
        },
      });

      if (activeTab === "rsi" && candles.length >= 14) {
        const rsiSeries = indicatorChart.addSeries(LineSeries, {
          color: "#ec4899",
          lineWidth: 1.5,
          title: "RSI (14)",
        });
        rsiSeries.setData(calculateRSI(candles, 14));

        // Lignes de surachat/survente à 70/30
        rsiSeries.createPriceLine({ price: 70, color: "#ef444444", lineWidth: 1, lineStyle: 2, axisLabelVisible: true });
        rsiSeries.createPriceLine({ price: 30, color: "#10b98144", lineWidth: 1, lineStyle: 2, axisLabelVisible: true });
      } else if (activeTab === "macd" && candles.length >= 26) {
        const { macdLine, signalLine, histogram } = calculateMACD(candles);
        
        const mLine = indicatorChart.addSeries(LineSeries, { color: "#3b82f6", lineWidth: 1, title: "MACD" });
        mLine.setData(macdLine);

        const sLine = indicatorChart.addSeries(LineSeries, { color: "#f59e0b", lineWidth: 1, title: "Signal" });
        sLine.setData(signalLine);

        const hSeries = indicatorChart.addSeries(HistogramSeries, { title: "Hist" });
        hSeries.setData(histogram);
      }

      // Synchroniser le zoom et le scroll des deux graphiques
      let isSyncing = false;
      chart.timeScale().subscribeVisibleLogicalRangeChange((range) => {
        if (isSyncing || !indicatorChart) return;
        isSyncing = true;
        indicatorChart.timeScale().setVisibleLogicalRange(range!);
        isSyncing = false;
      });

      indicatorChart.timeScale().subscribeVisibleLogicalRangeChange((range) => {
        if (isSyncing) return;
        isSyncing = true;
        chart.timeScale().setVisibleLogicalRange(range!);
        isSyncing = false;
      });
    }

    // Gestion de la responsivité
    const handleResize = () => {
      if (containerRef.current) {
        chart.resize(containerRef.current.clientWidth, 300);
      }
      if (rsiContainerRef.current && indicatorChart) {
        indicatorChart.resize(rsiContainerRef.current.clientWidth, 120);
      }
    };

    window.addEventListener("resize", handleResize);

    return () => {
      window.removeEventListener("resize", handleResize);
      chart.remove();
      if (indicatorChart) indicatorChart.remove();
    };
  }, [data, priceToBeat, activeTab, showEMA, chartType]);

  return (
    <div className="flex flex-col gap-2 rounded-xl border border-border bg-[#0c0e12] p-4">
      {/* Contrôles du graphique */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/50 pb-3">
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => setChartType("candle")}
            className={`rounded px-2.5 py-1 text-xs font-semibold transition-all ${
              chartType === "candle" ? "bg-secondary text-foreground" : "text-muted-foreground hover:bg-secondary/40"
            }`}
          >
            Bougies
          </button>
          <button
            onClick={() => setChartType("line")}
            className={`rounded px-2.5 py-1 text-xs font-semibold transition-all ${
              chartType === "line" ? "bg-secondary text-foreground" : "text-muted-foreground hover:bg-secondary/40"
            }`}
          >
            Ligne
          </button>
          <div className="h-4 w-px bg-border/50 mx-1.5" />
          <button
            onClick={() => setShowEMA(!showEMA)}
            className={`rounded px-2.5 py-1 text-xs font-semibold transition-all ${
              showEMA ? "bg-secondary text-primary-foreground text-primary" : "text-muted-foreground hover:bg-secondary/40"
            }`}
          >
            EMA (9)
          </button>
        </div>

        {/* Choix de l'indicateur bas */}
        <div className="flex items-center gap-1">
          <button
            onClick={() => setActiveTab("price")}
            className={`rounded px-2.5 py-1 text-xs font-semibold transition-all ${
              activeTab === "price" ? "bg-secondary text-foreground" : "text-muted-foreground hover:bg-secondary/40"
            }`}
          >
            Sans ind.
          </button>
          <button
            onClick={() => setActiveTab("rsi")}
            className={`rounded px-2.5 py-1 text-xs font-semibold transition-all ${
              activeTab === "rsi" ? "bg-secondary text-foreground" : "text-muted-foreground hover:bg-secondary/40"
            }`}
          >
            RSI
          </button>
          <button
            onClick={() => setActiveTab("macd")}
            className={`rounded px-2.5 py-1 text-xs font-semibold transition-all ${
              activeTab === "macd" ? "bg-secondary text-foreground" : "text-muted-foreground hover:bg-secondary/40"
            }`}
          >
            MACD
          </button>
        </div>
      </div>

      {/* Conteneur principal du graphique de prix */}
      <div ref={containerRef} className="w-full relative" />

      {/* Conteneur secondaire pour les indicateurs (RSI, MACD) */}
      {(activeTab === "rsi" || activeTab === "macd") && (
        <div className="mt-1 border-t border-border/30 pt-2">
          <div ref={rsiContainerRef} className="w-full" />
        </div>
      )}

      {/* Légende rapide */}
      <div className="mt-1 flex items-center justify-between text-[10px] text-muted-foreground/80 px-1">
        <span>Intervalle : {intervalMs / 1000}s/bougie</span>
        <div className="flex gap-4">
          <span className="flex items-center gap-1">
            <span className="h-1.5 w-1.5 rounded-full bg-[#f59e0b]" /> Target Price
          </span>
          {showEMA && (
            <span className="flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full bg-[#6366f1]" /> EMA (9)
            </span>
          )}
          {activeTab === "rsi" && (
            <span className="flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full bg-[#ec4899]" /> RSI (14)
            </span>
          )}
          {activeTab === "macd" && (
            <span className="flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full bg-[#3b82f6]" /> MACD
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
