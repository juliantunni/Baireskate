"use client";

import { useEffect, useRef, useState, type PointerEvent } from "react";
import { sfx } from "@/lib/skate/audio/sfx";
import { controls } from "@/lib/skate/input";
import { cn } from "@/lib/utils";

/** How far the knob travels from the center, in CSS px. */
/** Knob travel, in CSS px: a big stick gives fine control for manuals and grinds. */
const TRAVEL = 54;
const DEAD_ZONE = 0.18;

/**
 * Left stick: sideways steers (and spins in the air), back brakes
 * (powerslide when fast), forward held at a quarter pipe or bowl lip rides out
 * over it. Spin it around once to switch your stance. Pushing is the kick
 * button above it.
 */
export function MoveStick({ active }: { active: boolean }) {
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const center = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (active) return;
    center.current = null;
    controls.setStick(0, 0);
    setKnob({ x: 0, y: 0 });
  }, [active]);

  useEffect(() => () => controls.setStick(0, 0), []);

  const steer = (event: PointerEvent<HTMLDivElement>) => {
    if (!center.current) return;
    const dx = event.clientX - center.current.x;
    const dy = event.clientY - center.current.y;
    const distance = Math.hypot(dx, dy);
    const scale = distance > TRAVEL ? TRAVEL / distance : 1;
    setKnob({ x: dx * scale, y: dy * scale });
    const magnitude = Math.min(1, distance / TRAVEL);
    if (magnitude < DEAD_ZONE) controls.setStick(0, 0);
    else controls.setStick((dx / distance) * magnitude, (dy / distance) * magnitude);
  };

  const release = (event: PointerEvent<HTMLDivElement>) => {
    if (!center.current) return;
    center.current = null;
    controls.setStick(0, 0);
    setKnob({ x: 0, y: 0 });
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };

  return (
    <div
      role="presentation"
      onPointerDown={(event) => {
        if (!active) return;
        sfx.unlock();
        const rect = event.currentTarget.getBoundingClientRect();
        center.current = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
        event.currentTarget.setPointerCapture(event.pointerId);
        steer(event);
      }}
      onPointerMove={steer}
      onPointerUp={release}
      onPointerCancel={release}
      className={cn(
        "pointer-events-auto relative flex size-38 shrink-0 touch-none items-center justify-center rounded-full border-[3px] border-ink bg-muted",
        // Half see-through, so the park shows behind them (fainter still while not riding).
        active ? "opacity-50" : "opacity-25",
      )}
    >
      <span aria-hidden="true" className="absolute inset-4 rounded-full border-2 border-dashed border-ink/30" />
      <span
        aria-hidden="true"
        className="relative size-16 rounded-full border-[3px] border-ink bg-card shadow-[inset_-3px_-3px_0_var(--muted)]"
        style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }}
      />
      <span className="sr-only">Stick izquierdo: a los lados gira, atrás frena, adelante sale de una transición; giralo en círculo para cambiar a switch</span>
    </div>
  );
}
