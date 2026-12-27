import { cn } from "@/lib/utils";

/** One labelled fact in a details panel. */
export function InfoItem({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("min-w-0 rounded-xl border border-border/50 bg-panel p-4", className)}>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-1 break-words text-sm font-medium leading-6 text-foreground">{children}</div>
    </div>
  );
}
