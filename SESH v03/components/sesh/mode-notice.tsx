"use client";

import { L } from "@/lib/i18n";
import { useEffect, useSyncExternalStore } from "react";
import { chill } from "@/lib/skate/chill";
import { useHud } from "./use-hud";

/** On screen this long. */
const SHOW_MS = 4_000;

const TEXT = {
  nitro: L("¡Ahora vas a ir muy rápido! Ideal para volar y hacer grinds largos.", "Now you'll go really fast! Great for flying and long grinds."),
  chill: L("Ahora vas más tranqui... ideal para líneas más técnicas.", "Now you're more chill... great for technical lines."),
};

/** The mode picked in the pause (MODO NITRO / MODO CHILL, Julián 28-dic), told for a few seconds once back in the park. */
export function ModeNotice() {
  const { phase } = useHud();
  const picked = useSyncExternalStore(chill.subscribe, chill.picked, () => null);
  const showing = phase === "playing" && picked !== null;
  useEffect(() => {
    if (!showing) return;
    const timer = setTimeout(() => chill.told(), SHOW_MS);
    return () => clearTimeout(timer);
  }, [showing, picked]);
  if (!showing) return null;
  return (
    <section role="status" aria-label={picked === "chill" ? L("Modo chill", "Chill mode") : L("Modo nitro", "Nitro mode")} className="rounded-lg border-[3px] border-ink bg-card p-2 text-ink shadow-[3px_3px_0_0_var(--ink)]">
      <p className="text-[13px] leading-snug">
        <span className="font-display uppercase">{picked === "chill" ? L("Modo chill.", "Chill mode.") : L("Modo nitro.", "Nitro mode.")}</span> {TEXT[picked]}
      </p>
    </section>
  );
}
