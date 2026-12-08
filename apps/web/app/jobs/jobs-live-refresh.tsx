"use client";

import { useEffect, useTransition } from "react";
import { useRouter } from "next/navigation";

import { isStudioPollingVisible, STUDIO_POLL_INTERVAL_MS } from "@/lib/studio-polling";

export function JobsLiveRefresh() {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    if (isPending) return;
    let timer: number | undefined;
    function clearTimer() {
      window.clearTimeout(timer);
      timer = undefined;
    }
    function scheduleRefresh() {
      clearTimer();
      if (!isStudioPollingVisible(document.visibilityState)) return;
      timer = window.setTimeout(() => {
        // refresh() returns before the server snapshot arrives. The pending
        // transition prevents another read until that snapshot has committed.
        startTransition(() => router.refresh());
      }, STUDIO_POLL_INTERVAL_MS);
    }
    scheduleRefresh();
    document.addEventListener("visibilitychange", scheduleRefresh);
    return () => {
      clearTimer();
      document.removeEventListener("visibilitychange", scheduleRefresh);
    };
  }, [isPending, router]);

  return null;
}
