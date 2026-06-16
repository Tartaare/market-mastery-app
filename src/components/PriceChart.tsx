import { Area, AreaChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { PriceTick } from "@/lib/price-feed";
import { formatPrice } from "@/lib/markets";

interface Props {
  data: PriceTick[];
  priceToBeat: number | null;
  startMs: number;
  endMs: number;
  color: string;
}

export function PriceChart({ data, priceToBeat, startMs, endMs, color }: Props) {
  const chartData = data.map((d) => ({ ts: d.ts, price: d.price }));
  return (
    <div className="h-72 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={chartData} margin={{ top: 10, right: 60, bottom: 24, left: 0 }}>
          <defs>
            <linearGradient id="priceFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity={0.35} />
              <stop offset="100%" stopColor={color} stopOpacity={0} />
            </linearGradient>
          </defs>
          <XAxis
            dataKey="ts"
            type="number"
            domain={[startMs, endMs]}
            tickFormatter={(v) => new Date(v).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
            stroke="oklch(0.55 0.02 250)"
            fontSize={10}
            tickLine={false}
          />
          <YAxis
            domain={["auto", "auto"]}
            orientation="right"
            tickFormatter={(v) => `$${formatPrice(v as number)}`}
            stroke="oklch(0.55 0.02 250)"
            fontSize={10}
            tickLine={false}
            width={70}
          />
          <Tooltip
            contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 }}
            labelFormatter={(v) => new Date(v as number).toLocaleString()}
            formatter={(v: number) => [`$${formatPrice(v)}`, "Price"]}
          />
          {priceToBeat != null && (
            <ReferenceLine
              y={priceToBeat}
              stroke={color}
              strokeDasharray="4 4"
              strokeOpacity={0.7}
              label={{ value: "Target", position: "right", fill: color, fontSize: 11 }}
            />
          )}
          <Area type="monotone" dataKey="price" stroke={color} strokeWidth={2} fill="url(#priceFill)" isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
