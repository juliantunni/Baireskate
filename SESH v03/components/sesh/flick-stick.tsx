"use client";

import { useEffect, useRef, useState, type PointerEvent } from "react";
import { sfx } from "@/lib/skate/audio/sfx";
import { controls } from "@/lib/skate/input";
import { cn } from "@/lib/utils";

/** Knob travel, in CSS px: a big stick gives fine control for manuals and grinds. */
const TRAVEL = 54;
const SIZE = 152;
const TRAIL_MS = 320;

interface TrailPoint {
  x: number;
  y: number;
  t: number;
}

/**
 * Right stick, Skate-style flick-it: pull back (down) and flick toward the
 * nose to pop. Where the flick ends picks the trick; swinging around a side
 * adds a shuv. Pushed all the way down / up and held, on the ground or as you
 * land: manual / nose manual.
 * In the air, holding a direction grabs. Pressing it just as you touch a rail
 * or ledge (and keeping it pressed) locks into a grind or slide.
 */
export function FlickStick({ active }: { active: boolean }) {
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const [trail, setTrail] = useState<TrailPoint[]>([]);
  const center = useRef<{ x: number; y: number } | null>(null);
  const clearTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (active) return;
    if (center.current) controls.flickEnd();
    center.current = null;
    setKnob({ x: 0, y: 0 });
    setTrail([]);
  }, [active]);

  useEffect(
    () => () => {
      if (clearTimer.current) clearTimeout(clearTimer.current);
    },
    [],
  );

  const track = (event: PointerEvent<HTMLDivElement>) => {
    if (!center.current) return;
    const dx = event.clientX - center.current.x;
    const dy = event.clientY - center.current.y;
    const distance = Math.hypot(dx, dy);
    const scale = distance > TRAVEL ? TRAVEL / distance : 1;
    const x = dx * scale;
    const y = dy * scale;
    setKnob({ x, y });
    const now = performance.now();
    setTrail((points) => [...points.filter((p) => now - p.t < TRAIL_MS), { x, y, t: now }]);
    controls.flickMove(x / TRAVEL, y / TRAVEL);
  };

  const release = (event: PointerEvent<HTMLDivElement>) => {
    if (!center.current) return;
    center.current = null;
    controls.flickEnd();
    setKnob({ x: 0, y: 0 });
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (clearTimer.current) clearTimeout(clearTimer.current);
    clearTimer.current = setTimeout(() => setTrail([]), 220);
  };

  const half = SIZE / 2 - 4;
  const path = trail.map((p) => `${(half + p.x).toFixed(1)},${(half + p.y).toFixed(1)}`).join(" ");

  return (
    <div
      role="presentation"
      onPointerDown={(event) => {
        if (!active) return;
        sfx.unlock();
        const rect = event.currentTarget.getBoundingClientRect();
        center.current = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
        event.currentTarget.setPointerCapture(event.pointerId);
        if (clearTimer.current) clearTimeout(clearTimer.current);
        setTrail([]);
        controls.flickBegin();
        track(event);
      }}
      onPointerMove={track}
      onPointerUp={release}
      onPointerCancel={release}
      className={cn(
        "pointer-events-auto relative flex size-38 shrink-0 touch-none items-center justify-center rounded-full border-[3px] border-ink bg-muted",
        // Half see-through, so the park shows behind them (fainter still while not riding).
        active ? "opacity-50" : "opacity-25",
      )}
    >
      <span aria-hidden="true" className="absolute inset-4 rounded-full border-2 border-dashed border-ink/30" />
      {trail.length > 1 ? (
        <svg aria-hidden="true" className="pointer-events-none absolute inset-0 size-full overflow-visible" viewBox={`0 0 ${SIZE - 8} ${SIZE - 8}`}>
          <polyline points={path} fill="none" stroke="var(--ink)" strokeWidth={14} strokeLinecap="round" strokeLinejoin="round" opacity={0.25} />
          <polyline points={path} fill="none" stroke="var(--primary)" strokeWidth={8} strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      ) : null}
      <span
        aria-hidden="true"
        className="relative size-16 rounded-full border-[3px] border-ink bg-card shadow-[inset_-3px_-3px_0_var(--muted)]"
        style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }}
      />
      <span className="sr-only">Stick derecho: deslizá para trucos, llevalo a fondo abajo o arriba y mantenelo para manual o nose manual, mantené una dirección en el aire para grabs, apretá y mantené al tocar un obstáculo para grindar</span>
    </div>
  );
}
