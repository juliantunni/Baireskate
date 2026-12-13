"use client";

import { useEffect, useRef } from "react";
import type { BoardDesign } from "@/lib/legacy/types";
import type { CharacterId } from "@/lib/skate/prefs";
import type { Preview } from "@/lib/skate/render3d/preview";
import { cn } from "@/lib/utils";

/**
 * The rider and their board turning beside them (or just the board, with no
 * character), drawn live in 3D. Loads three.js only on the client.
 */
export function RiderPreview({ character, board, riderOnly = false, goofy = false, spinBoard = false, className }: { character: CharacterId | null; board: BoardDesign; riderOnly?: boolean; goofy?: boolean; spinBoard?: boolean; className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const previewRef = useRef<Preview | null>(null);
  const latest = useRef({ character, board, goofy });
  latest.current = { character, board, goofy };

  useEffect(() => {
    let cancelled = false;
    void import("@/lib/skate/render3d/preview").then(({ createPreview }) => {
      if (cancelled || !canvasRef.current) return;
      previewRef.current = createPreview(canvasRef.current, { ...latest.current, riderOnly, spinBoard });
    });
    return () => {
      cancelled = true;
      previewRef.current?.dispose();
      previewRef.current = null;
    };
  }, []);

  useEffect(() => {
    previewRef.current?.setCharacter(character);
  }, [character]);

  useEffect(() => {
    previewRef.current?.setBoard(board);
  }, [board]);

  useEffect(() => {
    previewRef.current?.setGoofy(goofy);
  }, [goofy]);

  return <canvas ref={canvasRef} className={cn("block h-40 w-full", className)} aria-label="Tu personaje y tu tabla" role="img" />;
}
