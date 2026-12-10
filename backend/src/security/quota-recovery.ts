import { randomInt } from "node:crypto";
import type { QuotaRuntime } from "./quota-context";
import { RequestWork } from "../utils/request-work";
import { logInternalFailure } from "../utils/security-logging";

// Retry only fresh connection/configuration establishment. Unknown commands are
// never replayed. Recovery is outside request handling and remains drain-owned.
export function startQuotaRecovery(runtime: QuotaRuntime, work: RequestWork): () => void {
  if (runtime.mode === "memory") return () => {};
  let stopped = false, delay = 1000;
  let timer: NodeJS.Timeout | undefined;
  const schedule = () => {
    if (stopped || !work.isReady) return;
    timer = setTimeout(attempt, delay + randomInt(0, Math.floor(delay / 4) + 1));
    timer.unref();
  };
  const attempt = () => {
    if (stopped || !work.isReady) return;
    if (runtime.isReady) { delay = 1000; schedule(); return; }
    void work.track(() => runtime.start()).then(() => { delay = 1000; }).catch(() => {
      delay = Math.min(30000, delay * 2);
      logInternalFailure("quota.recovery.failure");
    }).finally(schedule);
  };
  schedule();
  return () => { stopped = true; clearTimeout(timer); };
}
