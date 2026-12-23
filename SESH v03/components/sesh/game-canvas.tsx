"use client";

import { useEffect, useRef } from "react";
import { diagLog, installDiag } from "@/lib/skate/diag";
import { menuView } from "@/lib/skate/menu-view";
import { track } from "@/lib/metrics";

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
      let created: Engine;
      try {
        created = await (await import("@/lib/skate/render3d/engine3d")).createSkateEngine3D(element, font);
      } catch (error) {
        // (the metrics: why people leave before skating, a phone without WebGL or a broken download)
        const why = /webgl|context/i.test(String((error as Error)?.message ?? error)) ? "webgl" : "other";
        track("load", { ms: Math.round(performance.now()), ok: 0, why });
        menuView.fail(why);
        throw error;
      }
      diagLog("engine created");
      const { riderModelFailures } = await import("@/lib/skate/render3d/rider-models");
      track("load", { ms: Math.round(performance.now()), ok: 1, models: riderModelFailures() });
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
