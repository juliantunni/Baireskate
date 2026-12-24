"use client";

import { useEffect, useRef, useState } from "react";

/** Swiped this far to the right, it goes (px); a quick flick needs less. */
const SWIPE_PX = 90;
const FLICK_PX = 30;
const FLICK_SPEED = 0.5;
const OUT_MS = 200;

/**
 * A notice in the park that slides out to the right: on a phone with a swipe, or when its own button calls
 * the `close` it's given. `onClose` as it starts to go, `onGone` once it's out of sight.
 */
export function SwipeAway({ onClose, onGone, children }: { onClose: () => void; onGone: () => void; children: (close: () => void) => React.ReactNode }) {
  const drag = useRef<{ x: number; y: number; at: number; sideways: boolean } | null>(null);
  const [dx, setDx] = useState(0);
  const [held, setHeld] = useState(false);
  const [gone, setGone] = useState(false);
  // (a swipe that ends on the card's own button isn't a tap on it)
  const swiped = useRef(false);
  const after = useRef(onGone);
  after.current = onGone;
  useEffect(() => {
    if (!gone) return;
    const timer = setTimeout(() => after.current(), OUT_MS);
    return () => clearTimeout(timer);
  }, [gone]);
  const close = () => {
    onClose();
    setGone(true);
  };
  const end = (e: React.PointerEvent, cancelled = false) => {
    const from = drag.current;
    drag.current = null;
    setHeld(false);
    if (!from?.sideways) return;
    const moved = e.clientX - from.x;
    const fast = moved > FLICK_PX && moved / Math.max(1, e.timeStamp - from.at) > FLICK_SPEED;
    if (!cancelled && (moved > SWIPE_PX || fast)) close();
    else setDx(0);
  };
  return (
    <div
      className="pointer-events-auto relative z-20 w-[min(18rem,calc(100vw-5.5rem))] touch-pan-y"
      style={{ transform: gone ? "translateX(110vw)" : `translateX(${dx}px)`, opacity: gone ? 0 : 1, transition: held ? "none" : `transform ${OUT_MS}ms ease-in, opacity ${OUT_MS}ms ease-in` }}
      onPointerDown={(e) => {
        swiped.current = false;
        if (e.pointerType !== "touch" || !e.isPrimary) return;
        drag.current = { x: e.clientX, y: e.clientY, at: e.timeStamp, sideways: false };
      }}
      onPointerMove={(e) => {
        const from = drag.current;
        if (!from) return;
        const x = e.clientX - from.x;
        if (!from.sideways) {
          if (x < 8 || x < Math.abs(e.clientY - from.y)) return;
          from.sideways = true;
          swiped.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          setHeld(true);
        }
        setDx(Math.max(0, x));
      }}
      onPointerUp={(e) => end(e)}
      onPointerCancel={(e) => end(e, true)}
      onClickCapture={(e) => {
        if (!swiped.current) return;
        swiped.current = false;
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      {children(close)}
    </div>
  );
}
