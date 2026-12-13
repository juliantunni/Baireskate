"use client";

import { useEffect, useRef } from "react";
import type { BoardDesign } from "@/lib/legacy/types";
import { cn } from "@/lib/utils";

/** A board turning on its tail, small (the shop's board tiles; one shared renderer draws them all). */
export function BoardSpinner({ board, className }: { board: BoardDesign; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let stop: (() => void) | null = null;
    let live = true;
    void import("@/lib/skate/render3d/board-spinners").then(({ spinBoard }) => {
      if (live && ref.current) stop = spinBoard(ref.current, board);
    });
    return () => {
      live = false;
      stop?.();
    };
  }, [board]);
  return <canvas ref={ref} aria-hidden="true" className={cn("size-full object-contain", className)} />;
}
