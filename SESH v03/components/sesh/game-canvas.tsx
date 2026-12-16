"use client";

import { useEffect, useRef } from "react";
import { diagLog, installDiag } from "@/lib/skate/diag";

interface Engine {
  destroy(): void;
}

/** Mounts the game's Three.js renderer on the client. */
export function GameCanvas() {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    let engine: Engine | null = null;
    let cancelled = false;
    installDiag();
    void (async () => {
      await document.fonts.ready;
      diagLog("creating engine");
      const font = getComputedStyle(element).fontFamily;
      const created = await (await import("@/lib/skate/render3d/engine3d")).createSkateEngine3D(element, font);
      diagLog("engine created");
      if (cancelled) created.destroy();
      else engine = created;
    })();
    return () => {
      cancelled = true;
      engine?.destroy();
    };
  }, []);

  return <div ref={ref} data-game-canvas className="absolute inset-0 overflow-hidden font-sans" />;
}
