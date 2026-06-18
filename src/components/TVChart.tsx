// TradingView Lightweight Charts wrapper with indicators + target line.
import { useEffect, useRef, useState } from "react";
import {
  createChart,
  CandlestickSeries,
  HistogramSeries,
  LineSeries,
  type IChartApi,
  type ISeriesApi,
  type UTCTimestamp,
} from "lightweight-charts";
import type { Candle } from "@/lib/binance";
import { ema, rsi, bbands, vwap } from "@/lib/indicators";

export type IndicatorKey = "ema20" | "ema50" | "ema200" | "bb" | "vwap" | "rsi";

interface Props {
  candles: Candle[];
  target?: number | null;
  height?: number;
  indicators?: IndicatorKey[];
  yesHistory?: Array<{ t: number; p: number }>; // optional: Polymarket YES price overlay
  liveCandle?: Candle; // optional: append-or-update last
}

export function TVChart({ candles, target, height = 420, indicators = ["ema20", "ema50"], yesHistory, liveCandle }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<{
    candle: ISeriesApi<"Candlestick"> | null;
    vol: ISeriesApi<"Histogram"> | null;
    ema20: ISeriesApi<"Line"> | null;
    ema50: ISeriesApi<"Line"> | null;
    ema200: ISeriesApi<"Line"> | null;
    bbU: ISeriesApi<"Line"> | null;
    bbL: ISeriesApi<"Line"> | null;
    vwap: ISeriesApi<"Line"> | null;
    yes: ISeriesApi<"Line"> | null;
  }>({ candle: null, vol: null, ema20: null, ema50: null, ema200: null, bbU: null, bbL: null, vwap: null, yes: null });

  useEffect(() => {
    if (!containerRef.current) return;
    const chart = createChart(containerRef.current, {
      height,
      layout: {
        background: { color: "transparent" },
        textColor: "rgba(255,255,255,0.7)",
        fontSize: 11,
      },
      grid: {
        vertLines: { color: "rgba(255,255,255,0.04)" },
        horzLines: { color: "rgba(255,255,255,0.04)" },
      },
      rightPriceScale: { borderColor: "rgba(255,255,255,0.06)" },
      timeScale: { borderColor: "rgba(255,255,255,0.06)", timeVisible: true, secondsVisible: false },
      crosshair: { mode: 1 },
    });
    chartRef.current = chart;
    const candle = chart.addSeries(CandlestickSeries, {
      upColor: "#00C896",
      downColor: "#FF4D6D",
      borderUpColor: "#00C896",
      borderDownColor: "#FF4D6D",
      wickUpColor: "#00C896",
      wickDownColor: "#FF4D6D",
    });
    const vol = chart.addSeries(HistogramSeries, {
      priceFormat: { type: "volume" },
      priceScaleId: "vol",
      color: "rgba(255,255,255,0.25)",
    });
    chart.priceScale("vol").applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });

    seriesRef.current.candle = candle;
    seriesRef.current.vol = vol;

    const ro = new ResizeObserver(() => {
      if (containerRef.current) chart.applyOptions({ width: containerRef.current.clientWidth });
    });
    ro.observe(containerRef.current);
    return () => { ro.disconnect(); chart.remove(); chartRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [height]);

  // Set candle / volume data.
  useEffect(() => {
    const s = seriesRef.current;
    if (!s.candle || !s.vol) return;
    s.candle.setData(candles.map((c) => ({ time: c.time as UTCTimestamp, open: c.open, high: c.high, low: c.low, close: c.close })));
    s.vol.setData(candles.map((c) => ({ time: c.time as UTCTimestamp, value: c.volume, color: c.close >= c.open ? "rgba(0,200,150,0.35)" : "rgba(255,77,109,0.35)" })));
  }, [candles]);

  // Indicators.
  useEffect(() => {
    const chart = chartRef.current;
    const s = seriesRef.current;
    if (!chart || !s.candle) return;
    const closes = candles.map((c) => c.close);
    const wantEma = (k: "ema20" | "ema50" | "ema200", period: number, color: string) => {
      const active = indicators.includes(k);
      if (active && !s[k]) {
        s[k] = chart.addSeries(LineSeries, { color, lineWidth: 1, priceLineVisible: false, lastValueVisible: false });
      } else if (!active && s[k]) { chart.removeSeries(s[k]!); s[k] = null; }
      if (s[k]) {
        const vals = ema(closes, period);
        s[k]!.setData(
          candles
            .map((c, i) => ({ time: c.time as UTCTimestamp, value: vals[i] }))
            .filter((d): d is { time: UTCTimestamp; value: number } => d.value != null),
        );
      }
    };
    wantEma("ema20", 20, "#FFD93D");
    wantEma("ema50", 50, "#5BCEFA");
    wantEma("ema200", 200, "#C77DFF");

    // Bollinger
    const bbActive = indicators.includes("bb");
    if (bbActive && !s.bbU) s.bbU = chart.addSeries(LineSeries, { color: "rgba(120,200,255,0.5)", lineWidth: 1, priceLineVisible: false, lastValueVisible: false });
    if (bbActive && !s.bbL) s.bbL = chart.addSeries(LineSeries, { color: "rgba(120,200,255,0.5)", lineWidth: 1, priceLineVisible: false, lastValueVisible: false });
    if (!bbActive && s.bbU) { chart.removeSeries(s.bbU); s.bbU = null; }
    if (!bbActive && s.bbL) { chart.removeSeries(s.bbL); s.bbL = null; }
    if (bbActive) {
      const { upper, lower } = bbands(closes, 20, 2);
      s.bbU!.setData(candles.map((c, i) => ({ time: c.time as UTCTimestamp, value: upper[i] })).filter((d): d is { time: UTCTimestamp; value: number } => d.value != null));
      s.bbL!.setData(candles.map((c, i) => ({ time: c.time as UTCTimestamp, value: lower[i] })).filter((d): d is { time: UTCTimestamp; value: number } => d.value != null));
    }
    // VWAP
    const vwapActive = indicators.includes("vwap");
    if (vwapActive && !s.vwap) s.vwap = chart.addSeries(LineSeries, { color: "#FF8FAB", lineWidth: 1, priceLineVisible: false, lastValueVisible: false });
    if (!vwapActive && s.vwap) { chart.removeSeries(s.vwap); s.vwap = null; }
    if (s.vwap) {
      const vals = vwap(candles);
      s.vwap.setData(candles.map((c, i) => ({ time: c.time as UTCTimestamp, value: vals[i] })).filter((d): d is { time: UTCTimestamp; value: number } => d.value != null));
    }
  }, [candles, indicators]);

  // Target line.
  useEffect(() => {
    const s = seriesRef.current.candle;
    if (!s) return;
    const lines = (s as unknown as { _targetLines?: ReturnType<ISeriesApi<"Candlestick">["createPriceLine"]>[] })._targetLines;
    if (lines) for (const l of lines) try { s.removePriceLine(l); } catch {}
    if (target != null && Number.isFinite(target)) {
      const pl = s.createPriceLine({
        price: target,
        color: "#FFD93D",
        lineWidth: 2,
        lineStyle: 2,
        axisLabelVisible: true,
        title: "Target",
      });
      (s as unknown as { _targetLines?: ReturnType<ISeriesApi<"Candlestick">["createPriceLine"]>[] })._targetLines = [pl];
    }
  }, [target]);

  // Live candle update.
  useEffect(() => {
    if (!liveCandle || !seriesRef.current.candle) return;
    try {
      seriesRef.current.candle.update({
        time: liveCandle.time as UTCTimestamp,
        open: liveCandle.open,
        high: liveCandle.high,
        low: liveCandle.low,
        close: liveCandle.close,
      });
      if (seriesRef.current.vol) {
        seriesRef.current.vol.update({
          time: liveCandle.time as UTCTimestamp,
          value: liveCandle.volume,
          color: liveCandle.close >= liveCandle.open ? "rgba(0,200,150,0.35)" : "rgba(255,77,109,0.35)",
        });
      }
    } catch {}
  }, [liveCandle]);

  // Polymarket YES overlay (separate price scale on the left).
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    if (!yesHistory || yesHistory.length === 0) {
      if (seriesRef.current.yes) { chart.removeSeries(seriesRef.current.yes); seriesRef.current.yes = null; }
      return;
    }
    if (!seriesRef.current.yes) {
      seriesRef.current.yes = chart.addSeries(LineSeries, {
        color: "#FFD93D",
        lineWidth: 2,
        priceScaleId: "yes",
        priceLineVisible: false,
        lastValueVisible: true,
        title: "YES",
      });
      chart.priceScale("yes").applyOptions({ scaleMargins: { top: 0.1, bottom: 0.6 }, visible: true });
    }
    const data = yesHistory
      .map((h) => ({ time: Math.floor(h.t) as UTCTimestamp, value: h.p }))
      .sort((a, b) => (a.time as number) - (b.time as number));
    seriesRef.current.yes.setData(data);
  }, [yesHistory]);

  return <div ref={containerRef} style={{ width: "100%", height }} />;
}

/** Compact indicator toggle bar. */
export function IndicatorBar({
  value,
  onChange,
}: {
  value: IndicatorKey[];
  onChange: (next: IndicatorKey[]) => void;
}) {
  const ITEMS: Array<{ k: IndicatorKey; label: string }> = [
    { k: "ema20", label: "EMA 20" },
    { k: "ema50", label: "EMA 50" },
    { k: "ema200", label: "EMA 200" },
    { k: "bb", label: "BB(20,2)" },
    { k: "vwap", label: "VWAP" },
  ];
  return (
    <div className="flex flex-wrap items-center gap-1">
      {ITEMS.map(({ k, label }) => {
        const on = value.includes(k);
        return (
          <button
            key={k}
            type="button"
            onClick={() => onChange(on ? value.filter((x) => x !== k) : [...value, k])}
            className={`rounded px-2 py-0.5 text-[11px] font-medium transition-colors ${on ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground hover:bg-accent"}`}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}

/** Sub-panel for RSI under main chart. */
export function RsiPanel({ candles, height = 100 }: { candles: Candle[]; height?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    const chart = createChart(ref.current, {
      height,
      layout: { background: { color: "transparent" }, textColor: "rgba(255,255,255,0.6)", fontSize: 10 },
      grid: { vertLines: { color: "rgba(255,255,255,0.04)" }, horzLines: { color: "rgba(255,255,255,0.04)" } },
      rightPriceScale: { borderColor: "rgba(255,255,255,0.06)" },
      timeScale: { borderColor: "rgba(255,255,255,0.06)", visible: false },
    });
    const s = chart.addSeries(LineSeries, { color: "#C77DFF", lineWidth: 1, priceLineVisible: false });
    const closes = candles.map((c) => c.close);
    const vals = rsi(closes, 14);
    s.setData(candles.map((c, i) => ({ time: c.time as UTCTimestamp, value: vals[i] })).filter((d): d is { time: UTCTimestamp; value: number } => d.value != null));
    s.createPriceLine({ price: 70, color: "rgba(255,77,109,0.5)", lineWidth: 1, lineStyle: 2, axisLabelVisible: false, title: "" });
    s.createPriceLine({ price: 30, color: "rgba(0,200,150,0.5)", lineWidth: 1, lineStyle: 2, axisLabelVisible: false, title: "" });
    const ro = new ResizeObserver(() => { if (ref.current) chart.applyOptions({ width: ref.current.clientWidth }); });
    ro.observe(ref.current);
    return () => { ro.disconnect(); chart.remove(); };
  }, [candles, height]);
  return <div ref={ref} style={{ width: "100%", height }} />;
}

export function useTimeframe(initial: string = "5m") {
  const [tf, setTf] = useState(initial);
  return [tf, setTf] as const;
}
