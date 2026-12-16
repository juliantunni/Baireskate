"use client";

import { useEffect, useRef } from "react";
import type { OutfitItem } from "@/lib/outfit/catalog";
import type { CharacterId } from "@/lib/skate/prefs";
import { cn } from "@/lib/utils";

/** A piece of the shop alone, turning (one shared renderer draws every tile: outfit-spinners.ts). */
export function ItemThumb({ item, character, className }: { item: OutfitItem; character: CharacterId; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let stop: (() => void) | null = null;
    let live = true;
    void import("@/lib/skate/render3d/outfit-spinners").then(({ spinOutfit }) => {
      if (live && ref.current) stop = spinOutfit(ref.current, item, character);
    });
    return () => {
      live = false;
      stop?.();
    };
  }, [item, character]);
  return <canvas ref={ref} aria-hidden="true" className={cn("size-full rounded-md object-contain", className)} />;
}
