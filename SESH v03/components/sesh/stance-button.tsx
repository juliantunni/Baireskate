"use client";

import { sfx } from "@/lib/skate/audio/sfx";
import { controls } from "@/lib/skate/input";
import { cn } from "@/lib/utils";
import { useHud } from "./use-hud";

/** A foot across the board at height y (in the 40 x 96 drawing). */
function Foot({ y, popping }: { y: number; popping: boolean }) {
  return (
    <g>
      <rect x={3} y={y - 6} width={34} height={12} rx={6} fill={popping ? "var(--primary)" : "#f2b48a"} stroke="var(--ink)" strokeWidth={3} />
      <rect x={6} y={y - 3} width={7} height={6} rx={3} fill="var(--ink)" opacity={0.35} />
    </g>
  );
}

/**
 * The board with your feet on it, next to the kick button: tap it to switch
 * between ollie (back foot on the tail) and nollie (front foot on the nose).
 * Riding switch shows it mirrored. After a nollie trick it goes back to ollie.
 */
export function StanceButton({ active }: { active: boolean }) {
  const { stance, switchStance } = useHud();
  const nollie = stance === "nollie";
  // Nose at the top. Ollie: front foot over the front bolts, back foot on the tail; nollie the other way.
  const front = nollie ? 16 : 36;
  const back = nollie ? 60 : 80;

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
      className={cn("pointer-events-auto relative flex h-24 w-10 touch-none select-none items-center justify-center active:translate-y-0.5", !active && "opacity-50")}
    >
      <svg viewBox="0 0 40 96" className="size-full overflow-visible" aria-hidden="true" style={{ transform: switchStance ? "scaleY(-1)" : undefined }}>
        <rect x={8} y={2} width={24} height={92} rx={12} fill="#3a3550" stroke="var(--ink)" strokeWidth={3} />
        <line x1={20} y1={14} x2={20} y2={82} stroke="#ffffff" strokeOpacity={0.12} strokeWidth={2} />
        <Foot y={front} popping={nollie} />
        <Foot y={back} popping={!nollie} />
      </svg>
      {switchStance ? (
        <span className="absolute -right-3 -top-2 rounded-sm border-2 border-ink bg-destructive px-0.5 font-display text-[7px] leading-tight text-white">SW</span>
      ) : null}
    </button>
  );
}
