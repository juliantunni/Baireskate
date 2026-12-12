"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { GbcPanel, PixelButton } from "./ui/pixel";

/** HSV (h 0..360, s/v 0..1) to "#rrggbb". */
export function hsvToHex(h: number, s: number, v: number): string {
  const f = (n: number) => {
    const k = (n + h / 60) % 6;
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
  };
  return "#" + [f(5), f(3), f(1)].map((x) => Math.round(x * 255).toString(16).padStart(2, "0")).join("");
}

/** "#rrggbb" to HSV; anything unreadable gives white. */
export function hexToHsv(hex: string): { h: number; s: number; v: number } {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return { h: 0, s: 0, v: 1 };
  const n = parseInt(m[1]!, 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  let h = 0;
  if (d > 0) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s: max === 0 ? 0 : d / max, v: max };
}

/**
 * Our own colour picker: a colour wheel (angle = hue, distance from the
 * middle = how strong) and a light/dark bar. Replaces the browser's picker,
 * which on Android is a small grid of basic colours.
 * onChange fires live while dragging; onClose when done.
 */
export function ColorWheel({ value, title = "Elegí un color", onChange, onClose }: {
  value: string;
  title?: string;
  onChange: (hex: string) => void;
  onClose: () => void;
}) {
  const [hsv, setHsv] = useState(() => hexToHsv(value));
  const wheel = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const hex = hsvToHex(hsv.h, hsv.s, hsv.v);

  const set = (next: { h: number; s: number; v: number }) => {
    setHsv(next);
    onChange(hsvToHex(next.h, next.s, next.v));
  };

  // Esc closes the picker only (not the panel behind it).
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      close.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  const pickWheel = (event: React.PointerEvent) => {
    const el = wheel.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const dx = event.clientX - (r.left + r.width / 2);
    const dy = event.clientY - (r.top + r.height / 2);
    // conic-gradient starts at the top and goes clockwise.
    let h = (Math.atan2(dx, -dy) * 180) / Math.PI;
    if (h < 0) h += 360;
    const s = Math.min(1, Math.hypot(dx, dy) / (r.width / 2));
    // Picking on the wheel while it's black would show nothing: bring the light up.
    set({ h, s, v: hsv.v < 0.15 ? 1 : hsv.v });
  };
  const pickBar = (event: React.PointerEvent) => {
    const el = bar.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    set({ ...hsv, v: Math.max(0, Math.min(1, (event.clientX - r.left) / r.width)) });
  };
  const drag = (pick: (e: React.PointerEvent) => void) => ({
    onPointerDown: (e: React.PointerEvent) => {
      e.currentTarget.setPointerCapture(e.pointerId);
      pick(e);
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) pick(e);
    },
  });

  const rad = (hsv.h * Math.PI) / 180;
  const dot = { left: `${50 + Math.sin(rad) * hsv.s * 50}%`, top: `${50 - Math.cos(rad) * hsv.s * 50}%` };
  const pure = hsvToHex(hsv.h, hsv.s, 1);

  // On <body>, so no transformed or clipped ancestor in the HUD can trap it.
  return createPortal(
    <div data-color-wheel className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-ink/60 p-4" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <GbcPanel role="dialog" aria-modal="true" aria-label={title} className="flex w-full max-w-xs flex-col gap-3 p-4">
        <div className="flex items-center justify-between gap-2">
          <span className="font-display text-[13px] uppercase">{title}</span>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="flex size-8 items-center justify-center rounded-lg border-2 border-ink">
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
        <div
          ref={wheel}
          {...drag(pickWheel)}
          className="relative mx-auto aspect-square w-full max-w-60 touch-none select-none rounded-full border-[3px] border-ink"
          style={{
            background: "radial-gradient(closest-side, #fff, transparent), conic-gradient(red, yellow, lime, cyan, blue, magenta, red)",
          }}
        >
          {/* Dark overlay for the light/dark bar. */}
          <span aria-hidden="true" className="absolute inset-0 rounded-full bg-black" style={{ opacity: 1 - hsv.v }} />
          <span
            aria-hidden="true"
            className="absolute size-6 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-white shadow-[0_0_0_2px_var(--ink)]"
            style={{ ...dot, backgroundColor: hex }}
          />
        </div>
        <div
          ref={bar}
          {...drag(pickBar)}
          role="slider"
          aria-label="Luz"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(hsv.v * 100)}
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft") set({ ...hsv, v: Math.max(0, hsv.v - 0.05) });
            if (e.key === "ArrowRight") set({ ...hsv, v: Math.min(1, hsv.v + 0.05) });
          }}
          className="relative h-8 touch-none select-none rounded-lg border-[3px] border-ink"
          style={{ background: `linear-gradient(to right, #000, ${pure})` }}
        >
          <span
            aria-hidden="true"
            className="absolute top-1/2 h-9 w-3 -translate-x-1/2 -translate-y-1/2 rounded-md border-[3px] border-white shadow-[0_0_0_2px_var(--ink)]"
            style={{ left: `${hsv.v * 100}%`, backgroundColor: hex }}
          />
        </div>
        <div className="flex items-center gap-2">
          <span aria-hidden="true" className="size-8 shrink-0 rounded-lg border-[3px] border-ink" style={{ backgroundColor: hex }} />
          <input
            aria-label="Código del color"
            defaultValue={hex}
            key={hex}
            maxLength={7}
            onBlur={(e) => {
              const v = e.target.value.trim();
              if (/^#?[0-9a-f]{6}$/i.test(v)) set(hexToHsv(v.startsWith("#") ? v : "#" + v));
            }}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            className="h-8 w-full min-w-0 rounded-lg border-2 border-ink bg-card px-2 font-mono text-[13px] uppercase"
          />
        </div>
        <PixelButton onClick={onClose}>Listo</PixelButton>
      </GbcPanel>
    </div>,
    document.body,
  );
}
