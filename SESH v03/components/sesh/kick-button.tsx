"use client";

import { Footprints } from "lucide-react";
import { sfx } from "@/lib/skate/audio/sfx";
import { controls } from "@/lib/skate/input";
import { cn } from "@/lib/utils";

/**
 * Kick button above the left stick: every press is one push. A single press
 * rolls you off slowly; pressing again quickly builds speed.
 */
export function KickButton({ active }: { active: boolean }) {
  return (
    <button
      type="button"
      disabled={!active}
      onPointerDown={(event) => {
        // Pointer down, not click: it has to fire instantly while the other thumb is on a stick.
        event.preventDefault();
        event.stopPropagation();
        if (!active) return;
        sfx.unlock();
        controls.kick();
      }}
      aria-label="Patear para avanzar"
      className={cn(
        "pointer-events-auto flex size-14 touch-none select-none items-center justify-center rounded-full border-4 border-ink bg-primary text-primary-foreground shadow-[0_4px_0_0_var(--ink)] active:translate-y-1 active:shadow-none",
        !active && "opacity-50",
      )}
    >
      <Footprints className="size-6" aria-hidden="true" />
    </button>
  );
}
