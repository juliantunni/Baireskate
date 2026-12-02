"use client";

import { useEffect, useRef } from "react";

interface Engine {
  destroy(): void;
}

/**
 * Mounts the game renderer on the client: the new Three.js engine by default,
 * or the old Pixi 2.5D one with `?engine=pixi` (to compare them side by side).
 */
export function GameCanvas() {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    let engine: Engine | null = null;
    let cancelled = false;
    void (async () => {
      await document.fonts.ready;
      const legacy = new URLSearchParams(window.location.search).get("engine") === "pixi";
      const font = getComputedStyle(element).fontFamily;
      const created = legacy
        ? await (await import("@/lib/skate/render/engine")).createSkateEngine(element, font)
        : await (await import("@/lib/skate/render3d/engine3d")).createSkateEngine3D(element, font);
      if (cancelled) created.destroy();
      else engine = created;
    })();
    return () => {
      cancelled = true;
      engine?.destroy();
    };
  }, []);

  return <div ref={ref} className="absolute inset-0 overflow-hidden font-sans" />;
}
