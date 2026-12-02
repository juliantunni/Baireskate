"use client";

import { session } from "@/lib/skate/session";
import { formatPoints, useHud } from "./use-hud";
import { GbcPanel, PanelTitle, PixelButton } from "./ui/pixel";

/** End of session: the score big, two stats, play again or back to the menu. */
export function ResultsScreen() {
  const { score, bestLine, landedTricks } = useHud();

  return (
    <div className="pointer-events-auto absolute inset-0 z-20 flex items-center justify-center bg-ink/60 p-4">
      <GbcPanel role="dialog" aria-modal="true" aria-labelledby="results-title" className="flex w-full max-w-xs flex-col gap-5 p-5 text-center">
        <PanelTitle id="results-title">Fin de la sesión</PanelTitle>
        <p className="font-display text-2xl leading-none tabular-nums">{formatPoints(score)}</p>
        <dl className="grid grid-cols-2 gap-2">
          <div className="flex flex-col gap-1">
            <dt className="font-display text-[8px] uppercase text-muted-foreground">Mejor línea</dt>
            <dd className="font-display text-xs tabular-nums">{formatPoints(bestLine)}</dd>
          </div>
          <div className="flex flex-col gap-1">
            <dt className="font-display text-[8px] uppercase text-muted-foreground">Líneas</dt>
            <dd className="font-display text-xs tabular-nums">{landedTricks}</dd>
          </div>
        </dl>
        <div className="flex flex-col gap-2">
          <PixelButton autoFocus onClick={() => session.start()}>
            Otra sesión
          </PixelButton>
          <PixelButton tone="paper" onClick={() => session.quit()}>
            Menú
          </PixelButton>
        </div>
      </GbcPanel>
    </div>
  );
}
