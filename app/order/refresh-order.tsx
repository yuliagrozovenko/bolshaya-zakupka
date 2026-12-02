"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

export function RefreshOrder() {
  const router = useRouter();
  useEffect(() => {
    let remaining = 10;
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      router.refresh();
      remaining -= 1;
      if (remaining === 0) window.clearInterval(timer);
    }, 6500);
    return () => window.clearInterval(timer);
  }, [router]);
  return null;
}
