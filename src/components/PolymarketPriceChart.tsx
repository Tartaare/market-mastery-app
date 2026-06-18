// Chart léger pour les prix Polymarket (probabilités 0-1).
// Réutilise lightweight-charts, données {t (unix seconds), p (float 0..1)}.
import { useEffect, useRef } from "react";
import { createChart, LineSeries, type IChartApi } from "lightweight-charts";
import type { PricePoint } from "@/lib/polymarket-api";

interface Props {
  history: PricePoint[];
  outcomeColor: string;
  outcomeName: string;
  currentPrice?: number;
}

export function PolymarketPriceChart({ history, outcomeColor, outcomeName, currentPrice }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);

  useEffect(() => {
    if (!containerRef.current || history.length === 0) return;

    const chart = createChart(containerRef.current, {
      width: containerRef.current.clientWidth,
      height: 280,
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
        secondsVisible: false,
        borderColor: "#1f2937",
      },
      rightPriceScale: {
        borderColor: "#1f2937",
        // price format: percentage display
        mode: 0,
      },
      localization: {
        priceFormatter: (p: number) => `${(p * 100).toFixed(1)}¢`,
      },
    });
    chartRef.current = chart;

    const series = chart.addSeries(LineSeries, {
      color: outcomeColor,
      lineWidth: 2,
      title: outcomeName,
      priceLineVisible: true,
      lastValueVisible: true,
    });

    // 50% reference line
    series.createPriceLine({
      price: 0.5,
      color: "#6b7280",
      lineWidth: 1,
      lineStyle: 2,
      axisLabelVisible: true,
      title: "50%",
    });

    const data = history.map((pt) => ({
      time: pt.t as any,
      value: pt.p,
    }));

    series.setData(data);
    chart.timeScale().fitContent();

    const handleResize = () => {
      if (containerRef.current && chartRef.current) {
        chartRef.current.resize(containerRef.current.clientWidth, 280);
      }
    };
    window.addEventListener("resize", handleResize);

    return () => {
      window.removeEventListener("resize", handleResize);
      chart.remove();
      chartRef.current = null;
    };
  }, [history, outcomeColor, outcomeName]);

  if (history.length === 0) {
    return (
      <div className="flex items-center justify-center h-[280px] rounded-xl border border-border bg-[#0c0e12] text-muted-foreground/40 text-sm">
        Chargement de l'historique…
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-border bg-[#0c0e12] p-3">
      <div className="flex items-center justify-between mb-2 px-1">
        <span className="text-[10px] uppercase font-bold text-muted-foreground">Historique — {outcomeName}</span>
        {currentPrice !== undefined && (
          <span className="num text-sm font-extrabold" style={{ color: outcomeColor }}>
            {Math.round(currentPrice * 100)}¢
          </span>
        )}
      </div>
      <div ref={containerRef} className="w-full" />
    </div>
  );
}
