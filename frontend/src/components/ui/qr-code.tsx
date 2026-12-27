import { encode } from "uqr";

/** Drawn here in the browser: the secret in it never goes to another website. */
export function QrCode({ value, label }: { value: string; label: string }) {
  const { data, size } = encode(value, { border: 2 });
  const path = data.flatMap((row, y) => row.map((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : ""))).join("");
  return (
    <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} shapeRendering="crispEdges" className="h-48 w-48 rounded-xl border border-border bg-white">
      <path d={path} fill="#000" />
    </svg>
  );
}
