"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import { legacy } from "@/lib/legacy/client";
import type { Outfit } from "@/lib/outfit/types";
import { DEFAULT_PREFS, prefs } from "@/lib/skate/prefs";
import type { Preview } from "@/lib/skate/render3d/preview";
import { cn } from "@/lib/utils";

/**
 * Your rider, big and standing, with these clothes on (the shop's right column): drag on it to turn it
 * (mouse or touch). `turnRef` lets the gamepad turn it too.
 */
export function OutfitPreview({ outfit, className, turnRef }: { outfit: Outfit; className?: string; turnRef?: React.RefObject<((by: number) => void) | null> }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const previewRef = useRef<Preview | null>(null);
  const { character } = useSyncExternalStore(prefs.subscribe, prefs.get, () => DEFAULT_PREFS);
  const latest = useRef({ character, outfit });
  latest.current = { character, outfit };

  useEffect(() => {
    let cancelled = false;
    void import("@/lib/skate/render3d/preview").then(({ createPreview }) => {
      if (cancelled || !canvasRef.current) return;
      const p = createPreview(canvasRef.current, { ...latest.current, board: legacy.activeBoard(), alone: true });
      previewRef.current = p;
      if (turnRef) turnRef.current = (by) => p.turn(by);
    });
    return () => {
      cancelled = true;
      previewRef.current?.dispose();
      previewRef.current = null;
      if (turnRef) turnRef.current = null;
    };
    // (built once; the effects below keep it up to date)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    previewRef.current?.setCharacter(character);
  }, [character]);

  const fit = JSON.stringify(outfit);
  useEffect(() => {
    previewRef.current?.setOutfit(latest.current.outfit);
  }, [fit]);

  return <canvas ref={canvasRef} className={cn("block h-full min-h-40 w-full cursor-grab touch-none active:cursor-grabbing", className)} aria-label="Tu personaje con la ropa puesta. Arrastrá para girarlo." role="img" />;
}
