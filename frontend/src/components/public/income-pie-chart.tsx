"use client";

import { useState } from "react";
import type { PublicFinancialSummaryBreakdownLine } from "@/types";
import { formatMoney } from "@/lib/format";
import { financialChartPalette, pieSlices } from "@/lib/charts";

const PIE_COLORS = financialChartPalette.income;

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  // Rounded so server and browser floating-point results render the same path.
  return {
    x: Number((cx + r * Math.cos(rad)).toFixed(3)),
    y: Number((cy + r * Math.sin(rad)).toFixed(3)),
  };
}

function describeArc(
  cx: number,
  cy: number,
  r: number,
  startAngle: number,
  endAngle: number,
) {
  const start = polarToCartesian(cx, cy, r, endAngle);
  const end = polarToCartesian(cx, cy, r, startAngle);
  const largeArc = endAngle - startAngle > 180 ? 1 : 0;

  return [
    `M ${cx} ${cy}`,
    `L ${start.x} ${start.y}`,
    `A ${r} ${r} 0 ${largeArc} 0 ${end.x} ${end.y}`,
    "Z",
  ].join(" ");
}

export function IncomePieChart({
  title,
  description,
  total,
  items,
}: {
  title: string;
  description: string;
  total: string;
  items: PublicFinancialSummaryBreakdownLine[];
}) {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const activeIndex = hoveredIndex ?? selectedIndex;
  const numericTotal = Number(total);

  return (
    <div className="min-w-0 rounded-lg border border-border bg-panel p-4 sm:p-6">
      <div>
        <h3 className="font-display text-3xl leading-tight text-foreground">{title}</h3>
        <p className="mt-1 text-base leading-7 text-muted-foreground">
          {description}
        </p>
        <p className="print-money mt-3 text-3xl">
          {formatMoney(total)}
        </p>
      </div>

      {items.length === 0 || numericTotal <= 0 ? (
        <div className="mt-5 rounded-md border border-dashed border-foreground/35 px-4 py-4 text-sm text-muted-foreground">
          No public-safe breakdown lines are available for this side of the
          report yet.
        </div>
      ) : (
        <div className="mt-5 flex flex-col items-center gap-6 md:flex-row md:items-start">
          {/* Pie chart */}
          <div className="shrink-0">
            <svg
              viewBox="0 0 220 220"
              className="h-52 w-52"
              role="img"
              aria-label={`${title} pie chart`}
            >
              {(() => {
                const slices = pieSlices(items.map((item) => item.amount));
                return slices.map(({ index, startAngle, endAngle }) => {
                  const item = items[index]!;
                  const isFullCircle = slices.length === 1;
                  const isHovered = activeIndex === index;
                  const scale = isHovered ? "scale(1.04)" : "scale(1)";

                  if (isFullCircle) {
                    return (
                      <circle
                        key={item.key}
                        cx="110"
                        cy="110"
                        r="90"
                        fill={PIE_COLORS[index % PIE_COLORS.length]}
                        opacity={activeIndex !== null && !isHovered ? 0.4 : 1}
                        className="transition-colors duration-200"
                        style={{
                          transformOrigin: "110px 110px",
                          transform: scale,
                        }}
                        onMouseEnter={() => setHoveredIndex(index)}
                        onMouseLeave={() => setHoveredIndex(null)}
                      />
                    );
                  }

                  return (
                    <path
                      key={item.key}
                      d={describeArc(110, 110, 90, startAngle, endAngle)}
                      fill={PIE_COLORS[index % PIE_COLORS.length]}
                      stroke="hsl(var(--panel))"
                      strokeWidth="2"
                      opacity={activeIndex !== null && !isHovered ? 0.4 : 1}
                      className="cursor-pointer transition-colors duration-200"
                      style={{
                        transformOrigin: "110px 110px",
                        transform: scale,
                      }}
                      onMouseEnter={() => setHoveredIndex(index)}
                      onMouseLeave={() => setHoveredIndex(null)}
                    />
                  );
                });
              })()}
              <circle
                cx="110"
                cy="110"
                r="50"
                fill="hsl(var(--panel))"
                className="pointer-events-none"
              />
              <text
                x="110"
                y="105"
                textAnchor="middle"
                className="fill-foreground text-xs font-semibold"
              >
                Total
              </text>
              <text
                x="110"
                y="122"
                textAnchor="middle"
                className="fill-primary text-xs font-semibold"
              >
                BDT
              </text>
            </svg>
          </div>

          {/* Legend — scrollable when many items */}
          <div className="w-full min-w-0 flex-1">
            <div className="max-h-[320px] space-y-1 overflow-y-auto pr-1">
              {items.map((item, index) => {
                const pct = (
                  (Number(item.amount) / numericTotal) *
                  100
                ).toFixed(1);
                const isHovered = activeIndex === index;
                return (
                  <button
                    type="button"
                    key={item.key}
                    aria-pressed={selectedIndex === index}
                    className={
                      "focus-ring flex min-h-11 w-full flex-wrap items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-sm transition-colors aria-pressed:bg-highlight" +
                      (isHovered ? " bg-highlight-soft" : " hover:bg-highlight-soft")
                    }
                    onMouseEnter={() => setHoveredIndex(index)}
                    onMouseLeave={() => setHoveredIndex(null)}
                    onFocus={() => setHoveredIndex(index)}
                    onBlur={() => setHoveredIndex(null)}
                    onClick={() =>
                      setSelectedIndex((selected) =>
                        selected === index ? null : index,
                      )
                    }
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span
                        className="h-3 w-3 shrink-0 rounded-sm"
                        style={{
                          backgroundColor:
                            PIE_COLORS[index % PIE_COLORS.length],
                        }}
                      />
                      <span className="break-words font-semibold text-foreground">
                        {item.label}
                      </span>
                    </span>
                    <span className="break-words text-sm tabular-nums text-foreground">
                      {formatMoney(item.amount)} ({pct}%)
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
