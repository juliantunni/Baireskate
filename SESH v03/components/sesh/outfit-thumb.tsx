"use client";

import { useEffect, useState } from "react";
import type { OutfitItem } from "@/lib/outfit/catalog";
import type { CharacterId } from "@/lib/skate/prefs";
import { cn } from "@/lib/utils";

/** A piece of the shop as its own 3D model (drawn once, then a picture). */
export function ItemThumb({ item, character, className }: { item: OutfitItem; character: CharacterId; className?: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void import("@/lib/skate/render3d/outfit-thumbs").then(({ outfitThumb }) => outfitThumb(item, character)).then((u) => live && setUrl(u || null));
    return () => {
      live = false;
    };
  }, [item, character]);
  return url ? <img src={url} alt="" draggable={false} className={cn("size-full rounded-md object-contain", className)} /> : <span className={cn("block size-full animate-pulse rounded-md bg-muted", className)} />;
}
