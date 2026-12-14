"use client";

import { BaseballCap, CalendarStar, CoatHanger, Pants, Sneaker, TShirt } from "@phosphor-icons/react";
import type { OutfitCategory } from "@/lib/outfit/types";
import { cn } from "@/lib/utils";

/**
 * The clothes shop's icons: Phosphor (MIT) in its bold weight, the closest to the lucide icons of
 * the menu round your skater; the board is Tabler's skateboard (MIT), same 24 grid and stroke.
 * The pieces themselves are shown as their 3D models (outfit-thumb.tsx).
 */

/** Tabler Icons "skateboard" (MIT, tabler.io/icons). */
function Skateboard({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d="M5 15a2 2 0 1 0 4 0a2 2 0 1 0 -4 0" />
      <path d="M15 15a2 2 0 1 0 4 0a2 2 0 1 0 -4 0" />
      <path d="M3 9a2 1 0 0 0 2 1h14a2 1 0 0 0 2 -1" />
    </svg>
  );
}

export function CategoryIcon({ category, className }: { category: OutfitCategory | "tabla" | "semana"; className?: string }) {
  const cls = cn("size-7", className);
  if (category === "gorra") return <BaseballCap weight="bold" className={cls} aria-hidden="true" />;
  if (category === "remera") return <TShirt weight="bold" className={cls} aria-hidden="true" />;
  if (category === "pantalon") return <Pants weight="bold" className={cls} aria-hidden="true" />;
  if (category === "semana") return <CalendarStar weight="bold" className={cls} aria-hidden="true" />;
  if (category === "zapas") return <Sneaker weight="bold" className={cls} aria-hidden="true" />;
  return <Skateboard className={cls} />;
}

/** The hanger for the menu round your skater. */
export function HangerIcon({ className }: { className?: string }) {
  return <CoatHanger weight="bold" className={cn("size-6", className)} aria-hidden="true" />;
}
