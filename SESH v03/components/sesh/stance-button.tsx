"use client";

import { sfx } from "@/lib/skate/audio/sfx";
import { controls } from "@/lib/skate/input";
import { cn } from "@/lib/utils";
import { useHud } from "./use-hud";

/**
 * O/N button above the right stick: tricks pop off the tail (Ollie) or the
 * nose (Nollie). Shows SW when riding switch (circle the left stick).
 */
export function StanceButton({ active }: { active: boolean }) {
  const { stance, switchStance } = useHud();
  const nollie = stance === "nollie";

  return (
    <button
      type="button"
      disabled={!active}
      onPointerDown={(event) => {
        // Pointer down, not click: it has to work while the other thumb is on a stick.
        event.preventDefault();
        event.stopPropagation();
        if (!active) return;
        sfx.unlock();
        controls.toggleStance();
      }}
      aria-label={`Posición: ${nollie ? "nollie" : "ollie"}${switchStance ? ", switch" : ""}. Tocá para cambiar.`}
      aria-pressed={nollie}
      className={cn(
        "pointer-events-auto relative flex size-12 touch-none select-none items-center justify-center rounded-sm border-4 border-ink font-display text-sm leading-none shadow-[0_3px_0_0_var(--ink)] active:translate-y-0.5 active:shadow-none",
        nollie ? "bg-hp-warn text-ink" : "bg-card text-card-foreground",
        !active && "opacity-50",
      )}
    >
      {nollie ? "N" : "O"}
      {switchStance ? (
        <span className="absolute -right-2 -top-2 rounded-sm border-2 border-ink bg-destructive px-0.5 font-display text-[7px] leading-tight text-white">SW</span>
      ) : null}
    </button>
  );
}
