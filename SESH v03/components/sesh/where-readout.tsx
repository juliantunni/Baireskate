"use client";

import { useState, useSyncExternalStore } from "react";
import { whereStore } from "@/lib/skate/where";
import { useHud } from "./use-hud";

/**
 * Where you are in the park, small, in the HUD: x and y across the park, z the height (15 = 1 m).
 * Tap it to copy them, to say where something is.
 */
export function WhereReadout() {
  const { phase } = useHud();
  const at = useSyncExternalStore(whereStore.subscribe, whereStore.get, whereStore.get);
  const [copied, setCopied] = useState(false);
  if (phase !== "playing" && phase !== "watching" && phase !== "graffiti") return null;
  const text = `x ${at.x} · y ${at.y} · z ${at.z}`;
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard
          ?.writeText(`${at.x}, ${at.y}, ${at.z}`)
          .then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1200);
          })
          .catch(() => undefined);
      }}
      className="hud-ink pointer-events-auto select-text font-display text-[11px] leading-none tabular-nums text-card"
      title="Tocá para copiar las coordenadas"
      aria-label={`Coordenadas: ${text}. Tocá para copiarlas`}
    >
      {copied ? "¡Copiado!" : text}
    </button>
  );
}
