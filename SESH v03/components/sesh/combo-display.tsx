"use client";

import { useEffect, useState } from "react";
import { formatMultiplier, formatPoints, useHud } from "./use-hud";

const FLASH_MS = 1400;
/** A finished combo stays up longer: the line and its total. */
const BANKED_MS = 3600;

/** Shows a value for a moment each time its id changes. */
function useFlash<T extends { id: number }>(value: T | null, ms = FLASH_MS): T | null {
  const [shown, setShown] = useState<T | null>(null);
  useEffect(() => {
    if (!value) return;
    setShown(value);
    const timer = setTimeout(() => setShown(null), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return shown;
}

/** The total's size: bigger the bigger it is (log scale), from 20 px to 40 px at most (never over the game). */
const totalSize = (points: number) => Math.round(Math.min(40, Math.max(20, 20 + 6.5 * Math.log10(Math.max(1, points) / 100))));

/**
 * The live line under the clock: trick names chained with "+", the base
 * points and the multiplier; then the banked total, or the bail that lost it.
 */
export function ComboDisplay() {
  const { combo, banked, bail, notice, phase } = useHud();
  const noticeFlash = useFlash(notice ?? null);
  const bankedFlash = useFlash(banked, BANKED_MS);
  const bailFlash = useFlash(bail);
  if (phase !== "playing") return null;

  const names = combo?.names ?? [];
  const visible = names.length > 4 ? ["…", ...names.slice(-4)] : names;

  return (
    <div aria-live="polite" className="flex flex-col items-center gap-2 px-4 pt-2 text-center">
      {combo ? (
        <div key={combo.multiplier} className="combo-pop flex max-w-xs flex-col items-center gap-1 rounded-lg border-[3px] border-ink bg-ink/80 px-3 py-2">
          <p className="text-pretty text-sm leading-snug text-foreground">{visible.join(" + ")}</p>
          <p className="font-display text-[13px] leading-none text-hp-warn tabular-nums">
            {formatPoints(combo.base)} <span className="text-foreground">x{formatMultiplier(combo.multiplier)}</span>
          </p>
        </div>
      ) : bankedFlash ? (
        // The line just landed, as it was, and its total under it (in yellow, no box), big for a big one.
        <div key={bankedFlash.id} className="flex flex-col items-center gap-1.5">
          {bankedFlash.names.length ? (
            <div className="flex max-w-xs flex-col items-center gap-1 rounded-lg border-[3px] border-ink bg-ink/80 px-3 py-2">
              <p className="text-pretty text-sm leading-snug text-foreground">{(bankedFlash.names.length > 4 ? ["…", ...bankedFlash.names.slice(-4)] : bankedFlash.names).join(" + ")}</p>
              <p className="font-display text-[13px] leading-none text-hp-warn tabular-nums">
                {formatPoints(bankedFlash.base)} <span className="text-foreground">x{formatMultiplier(bankedFlash.multiplier)}</span>
              </p>
            </div>
          ) : null}
          <p
            className="combo-pop font-display leading-none text-hp-warn [text-shadow:3px_3px_0_var(--ink)] [-webkit-text-stroke:1px_var(--ink)] tabular-nums"
            style={{ fontSize: totalSize(bankedFlash.points) }}
          >
            +{formatPoints(bankedFlash.points)}
          </p>
        </div>
      ) : bailFlash ? (
        <div key={bailFlash.id} className="bail-shake flex flex-col items-center gap-0.5">
          {/* The combo the fall cost, in red. */}
          {bailFlash.lost ? (
            <p className="font-display text-sm leading-none text-destructive [text-shadow:2px_2px_0_var(--ink)] tabular-nums">
              -{formatPoints(bailFlash.lost)}
            </p>
          ) : null}
          <p className="font-display text-[14px] leading-relaxed text-destructive [text-shadow:2px_2px_0_var(--ink)]">{bailFlash.text}</p>
        </div>
      ) : null}
      {noticeFlash ? (
        <p key={noticeFlash.id} role="status" className="combo-pop max-w-xs rounded-lg border-[3px] border-ink bg-accent px-3 py-2 text-sm leading-snug text-ink">
          {noticeFlash.text}
        </p>
      ) : null}
    </div>
  );
}
