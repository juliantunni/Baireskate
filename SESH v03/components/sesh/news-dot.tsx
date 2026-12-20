"use client";

import { useSyncExternalStore } from "react";
import { news, type NewsSpot } from "@/lib/news";
import { cn } from "@/lib/utils";

/** Something new there (lib/news.ts). Re-renders when that changes. */
export function useNews(spot: NewsSpot): boolean {
  return useSyncExternalStore(news.subscribe, () => news.has(spot), () => false);
}

/** The little red dot in a button's top-right corner (the button needs `relative`). */
export function NewsDot({ spot, className }: { spot: NewsSpot; className?: string }) {
  const on = useNews(spot);
  if (!on) return null;
  return <RedDot className={className} />;
}

export function RedDot({ className }: { className?: string }) {
  return (
    <span
      aria-label="Nuevo"
      role="img"
      className={cn("news-dot pointer-events-none absolute -right-1.5 -top-1.5 z-10 block size-3.5 rounded-full border-2 border-ink bg-[#ff3b3b]", className)}
    />
  );
}
