"use client";

import { session } from "@/lib/skate/session";
import { formatMultiplier, formatPoints, useHud } from "./use-hud";
import { GbcPanel, PanelTitle, PixelButton } from "./ui/pixel";

/** End of session: the score big, two stats, play again or back to the menu. */
export function ResultsScreen() {
  const { score, bestLine, bestCombo, landedTricks } = useHud();

  return (
    <div className="pointer-events-auto absolute inset-0 z-20 flex items-center justify-center bg-ink/60 p-4">
      <GbcPanel role="dialog" aria-modal="true" aria-labelledby="results-title" className="flex w-full max-w-xs flex-col gap-5 p-5 text-center">
        <PanelTitle id="results-title">Fin de la sesión</PanelTitle>
        <p className="font-display text-2xl leading-none tabular-nums">{formatPoints(score)}</p>
        <dl className="grid grid-cols-2 gap-2">
          <div className="flex flex-col gap-1">
            <dt className="font-display text-[11px] uppercase text-muted-foreground">Mejor combo</dt>
            <dd className="font-display text-xs tabular-nums">{formatPoints(bestLine)}</dd>
          </div>
          <div className="flex flex-col gap-1">
            <dt className="font-display text-[11px] uppercase text-muted-foreground">Combos</dt>
            <dd className="font-display text-xs tabular-nums">{landedTricks}</dd>
          </div>
        </dl>
        {bestCombo ? (
          <section aria-label="Detalle del mejor combo" className="flex flex-col gap-2 rounded-lg border-[3px] border-ink bg-ink/10 p-3 text-left">
            <h3 className="font-display text-[11px] uppercase leading-none text-muted-foreground">Tu mejor combo</h3>
            <ol className="flex max-h-32 flex-col gap-0.5 overflow-y-auto text-sm leading-snug">
              {bestCombo.names.map((name, i) => (
                <li key={`${name}-${i}`}>
                  <span className="text-muted-foreground tabular-nums">{i + 1}.</span> {name}
                </li>
              ))}
            </ol>
            <p className="font-display text-[13px] leading-none tabular-nums">
              {formatPoints(bestCombo.base)} x{formatMultiplier(bestCombo.multiplier)} = <span className="text-primary">{formatPoints(bestCombo.points)}</span>
            </p>
          </section>
        ) : null}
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
