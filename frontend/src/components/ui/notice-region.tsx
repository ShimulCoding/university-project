"use client";

import { useSyncExternalStore } from "react";
import { CheckCircle2 } from "lucide-react";

import { noticeStore } from "@/lib/notice";

export function NoticeRegion() {
  const notice = useSyncExternalStore(noticeStore.subscribe, noticeStore.read, () => null);
  return (
    <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-4 bottom-4 z-50 flex justify-center">
      {notice ? (
        <div key={notice.id} className="flex max-w-xl items-start gap-3 rounded-xl bg-primary px-5 py-4 text-sm leading-6 text-primary-foreground shadow-lift">
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          {notice.message}
        </div>
      ) : null}
    </div>
  );
}
