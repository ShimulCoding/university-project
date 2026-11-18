import { Check } from "lucide-react";

export function ParticipationSteps({
  current,
  complete = false,
}: {
  current: 0 | 1 | 2;
  complete?: boolean;
}) {
  return (
    <ol
      aria-label="Participation progress"
      className="mb-6 grid gap-3 rounded-lg border border-border bg-panel p-4 sm:grid-cols-3"
    >
      {["Student account", "Event registration", "Payment review"].map(
        (label, index) => {
          const done = index < current || complete;
          const active = !complete && index === current;
          return (
            <li
              key={label}
              aria-current={active ? "step" : undefined}
              className="flex items-center gap-3"
            >
              <span
                className={`step-mark ${done ? "border-success bg-success text-success-foreground" : active ? "border-foreground bg-highlight text-foreground" : "border-foreground/40 text-muted-foreground"}`}
              >
                {done ? (
                  <Check className="h-4 w-4" aria-hidden="true" />
                ) : (
                  index + 1
                )}
              </span>
              <span
                className={`text-sm font-semibold ${index <= current || complete ? "text-foreground" : "text-muted-foreground"}`}
              >
                {label}
                {done ? <span className="sr-only"> complete</span> : null}
              </span>
            </li>
          );
        },
      )}
    </ol>
  );
}
