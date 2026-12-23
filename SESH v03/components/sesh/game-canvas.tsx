"use client";

import { useEffect, useRef } from "react";
import { diagLog, installDiag } from "@/lib/skate/diag";
import { menuView } from "@/lib/skate/menu-view";
import { track } from "@/lib/metrics";

interface Engine {
  destroy(): void;
}

/**
 * The engine's code, fetched when the page is up. A failed download (a flaky connection, or the page
 * left open over a deploy: its old files are gone) is tried again; still failing, the page reloads once.
 */
async function loadEngine() {
  try {
    return await import("@/lib/skate/render3d/engine3d");
  } catch {
    await new Promise((r) => setTimeout(r, 1500));
    try {
      return await import("@/lib/skate/render3d/engine3d");
    } catch (error) {
      try {
        if (!sessionStorage.getItem("sesh-reloaded")) {
          sessionStorage.setItem("sesh-reloaded", "1");
          window.location.reload();
        }
      } catch {
        // (no storage: no reload, the error shows)
      }
      throw error;
    }
  }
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
      const dev = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent) ? "celu" : "compu";
      try {
        created = await (await loadEngine()).createSkateEngine3D(element, font);
      } catch (error) {
        // (the metrics: why people leave before skating, a phone without WebGL or a broken download;
        // with the start of the error, to tell which)
        const message = String((error as Error)?.message ?? error);
        const why = /webgl|context/i.test(message) ? "webgl" : /chunk|import|fetch|module/i.test(message) ? "descarga" : "other";
        track("load", { ms: Math.round(performance.now()), ok: 0, err: `${why}: ${message}`.slice(0, 40), dev });
        menuView.fail(why === "webgl" ? "webgl" : "other");
        throw error;
      }
      diagLog("engine created");
      const { riderModelFailures } = await import("@/lib/skate/render3d/rider-models");
      track("load", { ms: Math.round(performance.now()), ok: 1, models: riderModelFailures(), dev });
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
