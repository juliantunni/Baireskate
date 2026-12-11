"use client";

import { useEffect, useState } from "react";
import { formatMultiplier, formatPoints, useHud } from "./use-hud";

const FLASH_MS = 1400;

/** Shows a value for a moment each time its id changes. */
function useFlash<T extends { id: number }>(value: T | null): T | null {
  const [shown, setShown] = useState<T | null>(null);
  useEffect(() => {
    if (!value) return;
    setShown(value);
    const timer = setTimeout(() => setShown(null), FLASH_MS);
    return () => clearTimeout(timer);
  }, [value]);
  return shown;
}

/**
 * The live line under the clock: trick names chained with "+", the base
 * points and the multiplier; then the banked total, or the bail that lost it.
 */
export function ComboDisplay() {
  const { combo, banked, bail, notice, phase } = useHud();
  const noticeFlash = useFlash(notice ?? null);
  const bankedFlash = useFlash(banked);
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
        <p key={bankedFlash.id} className="combo-pop font-display text-sm leading-none text-hp-warn [text-shadow:2px_2px_0_var(--ink)] tabular-nums">
          +{formatPoints(bankedFlash.points)}
        </p>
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
