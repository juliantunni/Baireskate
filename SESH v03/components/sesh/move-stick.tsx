"use client";

import { useEffect, useRef, useState, type PointerEvent } from "react";
import { sfx } from "@/lib/skate/audio/sfx";
import { controls } from "@/lib/skate/input";
import { cn } from "@/lib/utils";

/** Knob travel, in CSS px: a big stick gives fine control over how hard you turn (closer to a joystick's). */
const TRAVEL = 68;
const DEAD_ZONE = 0.18;

/**
 * Left stick: sideways steers (and spins in the air), back brakes
 * (powerslide when fast), forward held at a quarter pipe or bowl lip rides out
 * over it. Pushing is the kick
 * button above it. On a narrow phone it's drawn smaller, so it never reaches into the gesture zone
 * (gesture-zone.tsx: the right 48%); how far the thumb travels stays the same.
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
        "pointer-events-auto relative flex size-[min(11.875rem,calc(51vw-max(1rem,7vw)))] shrink-0 touch-none items-center justify-center rounded-full border-[3px] border-ink bg-muted",
        // Half see-through, so the park shows behind them (fainter still while not riding).
        active ? "opacity-50" : "opacity-25",
      )}
    >
      <span
        aria-hidden="true"
        className="relative size-[42%] rounded-full border-[3px] border-ink bg-card shadow-[inset_-3px_-3px_0_var(--muted)]"
        style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }}
      />
      <span className="sr-only">Stick izquierdo: a los lados gira, atrás frena, adelante sale de una transición</span>
    </div>
  );
}
