"use client";

import { useEffect, useRef } from "react";
import { speedo } from "@/lib/skate/render3d/speedo";

/** Segments in the arc, and the arc itself (degrees, 0 = right, counter-clockwise; from the left of the stick up over it). */
const SEGMENTS = 6;
const FROM = 165;
const TO = 88;
const GAP = 3.5;
/** Radius of the arc's middle, and each segment's thickness (thin at the start, thicker as you go). */
const R = 88;
const THICK = [6, 7, 8, 9, 10, 11];
const SIZE = 2 * (R + 12);
const C = SIZE / 2;

const point = (deg: number, r: number) => {
  const a = (deg * Math.PI) / 180;
  return `${(C + r * Math.cos(a)).toFixed(2)} ${(C - r * Math.sin(a)).toFixed(2)}`;
};
/** One segment: a slice of the ring between two angles. */
function segment(i: number): string {
  const span = (FROM - TO) / SEGMENTS;
  const a0 = FROM - i * span - GAP / 2;
  const a1 = FROM - (i + 1) * span + GAP / 2;
  const t = THICK[i] ?? 8;
  const ro = R + t / 2;
  const ri = R - t / 2;
  return `M ${point(a0, ro)} A ${ro} ${ro} 0 0 1 ${point(a1, ro)} L ${point(a1, ri)} A ${ri} ${ri} 0 0 0 ${point(a0, ri)} Z`;
}
const PATHS = Array.from({ length: SEGMENTS }, (_, i) => segment(i));

/**
 * Speed over the left stick: an arc of segments, all white at 30% while still, filling up to solid white
 * as you go faster (all of them: top push speed). HUD only, so it never shows in clips.
 */
export function Speedometer() {
  const refs = useRef<(SVGPathElement | null)[]>([]);

  useEffect(() => {
    let frame = 0;
    let shown = -1;
    const tick = () => {
      frame = requestAnimationFrame(tick);
      const speed = Math.max(0, Math.min(1, speedo.value ?? 0));
      const lit = Math.min(SEGMENTS, Math.floor(speed * SEGMENTS + 0.05));
      if (lit === shown) return;
      shown = lit;
      refs.current.forEach((el, i) => el?.setAttribute("fill-opacity", i < lit ? "1" : "0.3"));
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <svg
      aria-hidden="true"
      width={SIZE}
      height={SIZE}
      viewBox={`0 0 ${SIZE} ${SIZE}`}
      className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 overflow-visible"
    >
      {PATHS.map((d, i) => (
        <path
          key={i}
          ref={(el) => {
            refs.current[i] = el;
          }}
          d={d}
          fill="#ffffff"
          fillOpacity={0.3}
          className="transition-[fill-opacity] duration-150"
        />
      ))}
    </svg>
  );
}
