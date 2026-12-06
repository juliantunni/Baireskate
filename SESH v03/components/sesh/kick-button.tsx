"use client";

import { sfx } from "@/lib/skate/audio/sfx";
import { controls } from "@/lib/skate/input";
import { cn } from "@/lib/utils";

/** Three chevrons pointing up: push forward. */
function PushIcon() {
  return (
    <svg viewBox="0 0 32 32" className="size-9" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth={3.4} strokeLinecap="round" strokeLinejoin="round">
      <path d="M8 13 L16 6 L24 13" />
      <path d="M8 20 L16 13 L24 20" />
      <path d="M8 27 L16 20 L24 27" />
    </svg>
  );
}

/**
 * Kick button over the right stick: every press is one push. A single press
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
        "pointer-events-auto flex size-[4.75rem] touch-none select-none items-center justify-center rounded-full border-[3px] border-ink bg-primary text-ink shadow-[3px_4px_0_0_var(--ink)] active:translate-x-[3px] active:translate-y-1 active:shadow-none",
        !active && "opacity-50",
      )}
    >
      <PushIcon />
    </button>
  );
}
