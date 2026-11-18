import Link from "next/link";

import { cn } from "@/lib/utils";

/** A strip of continuous stationery: punched edges and printed lines. */
export function LedgerMark({
  className,
  inverse = false,
}: {
  className?: string;
  inverse?: boolean;
}) {
  const sheet = inverse ? "hsl(var(--highlight))" : "hsl(var(--carbon))";
  const mark = inverse ? "hsl(var(--carbon))" : "hsl(var(--highlight))";
  return (
    <svg viewBox="0 0 40 40" className={className} aria-hidden="true">
      <rect width="40" height="40" rx="5" fill={sheet} />
      {[8, 20, 32].map((y) => (
        <g key={y} fill={mark}>
          <circle cx="6" cy={y} r="2" />
          <circle cx="34" cy={y} r="2" />
        </g>
      ))}
      <rect x="12" y="10" width="16" height="3" fill={mark} />
      <rect x="12" y="18.5" width="11" height="3" fill={mark} />
      <rect x="12" y="27" width="16" height="3" fill={mark} />
    </svg>
  );
}

type AppLogoProps = {
  className?: string;
  compact?: boolean;
  inverse?: boolean;
};

export function AppLogo({
  className,
  compact = false,
  inverse = false,
}: AppLogoProps) {
  return (
    <Link
      href="/"
      aria-label="MU CSE Transparency home"
      className={cn(
        "focus-ring inline-flex min-h-11 min-w-0 items-center gap-3 rounded-md",
        className,
      )}
    >
      <LedgerMark className="h-10 w-10 shrink-0" inverse={inverse} />
      <div className="min-w-0">
        <div
          className={cn(
            "font-display text-lg leading-none",
            inverse ? "text-carbon-foreground" : "text-foreground",
          )}
        >
          MU CSE{" "}
          <span className={compact ? "hidden sm:inline" : ""}>
            Transparency
          </span>
        </div>
        <div
          className={cn(
            "mt-1 text-xs leading-none",
            inverse ? "text-carbon-muted" : "text-muted-foreground",
          )}
        >
          Society finance and events
        </div>
      </div>
    </Link>
  );
}
