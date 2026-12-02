"use client";

import { useEffect, useState } from "react";
import { useGyro, formatPoints, useHud } from "./use-hud";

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
  const { combo, banked, bail, grinding, manualing, phase } = useHud();
  const gyro = useGyro();
  const bankedFlash = useFlash(banked);
  const bailFlash = useFlash(bail);
  if (phase !== "playing") return null;

  const names = combo?.names ?? [];
  const visible = names.length > 4 ? ["…", ...names.slice(-4)] : names;

  return (
    <div aria-live="polite" className="flex flex-col items-center gap-2 px-4 pt-2 text-center">
      {combo ? (
        <div key={combo.multiplier} className="combo-pop flex max-w-xs flex-col items-center gap-1 rounded-sm border-4 border-ink bg-ink/80 px-3 py-2">
          <p className="text-pretty text-sm leading-snug text-foreground">{visible.join(" + ")}</p>
          <p className="font-display text-[10px] leading-none text-hp-warn tabular-nums">
            {formatPoints(combo.base)} <span className="text-foreground">x{combo.multiplier}</span>
          </p>
        </div>
      ) : bankedFlash ? (
        <p key={bankedFlash.id} className="combo-pop font-display text-sm leading-none text-hp-warn [text-shadow:2px_2px_0_var(--ink)] tabular-nums">
          +{formatPoints(bankedFlash.points)}
        </p>
      ) : bailFlash ? (
        <p key={bailFlash.id} className="bail-shake font-display text-[11px] leading-relaxed text-destructive [text-shadow:2px_2px_0_var(--ink)]">
          {bailFlash.text}
        </p>
      ) : null}

      {grinding ? (
        <p className="rounded-sm border-2 border-ink bg-card px-2 py-1 font-display text-[8px] uppercase leading-relaxed text-card-foreground">
          {gyro === "on" ? "Inclina el teléfono para equilibrar · soltá el stick der. para bajarte" : "Equilibrá con el stick izq. o A / D · soltá el stick der. para bajarte"}
        </p>
      ) : manualing ? (
        <p className="rounded-sm border-2 border-ink bg-card px-2 py-1 font-display text-[8px] uppercase leading-relaxed text-card-foreground">
          Manual: dosificá cuánto inclinás el stick der. (o W / S)
        </p>
      ) : null}
    </div>
  );
}
