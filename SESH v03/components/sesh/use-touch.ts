"use client";

import { useEffect, useState } from "react";

/**
 * A touch screen (a phone, a tablet): the on-screen stick and the "tap" hints are for it. On a computer
 * (mouse and keyboard) they step aside, and come back at the first touch (a laptop with a touch screen).
 */
export function useTouch(): boolean {
  const [touch, setTouch] = useState(true);
  useEffect(() => {
    const coarse = window.matchMedia?.("(pointer: coarse)");
    setTouch(coarse?.matches ?? true);
    const onTouch = () => setTouch(true);
    const onChange = () => setTouch(coarse?.matches ?? true);
    window.addEventListener("touchstart", onTouch, { passive: true, once: true });
    coarse?.addEventListener?.("change", onChange);
    return () => {
      window.removeEventListener("touchstart", onTouch);
      coarse?.removeEventListener?.("change", onChange);
    };
  }, []);
  return touch;
}
