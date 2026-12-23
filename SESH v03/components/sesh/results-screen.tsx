"use client";

import { useEffect, useSyncExternalStore } from "react";
import useSWR from "swr";
import type { WeeklyTop } from "@/lib/legacy/types";
import { legacy } from "@/lib/legacy/client";
import { TANDA_S, tanda, type TandaView } from "@/lib/skate/tanda";
import { fetchTop } from "./weekly-top";
import { GbcPanel, PanelTitle, PixelButton } from "./ui/pixel";
import { formatPoints } from "./use-hud";

const NONE: TandaView = { left: null, points: 0, result: null };

/** The end of a tanda: the score big, your record, who's next up in the week's ranking, and another one. */
export function ResultsScreen() {
  const { result } = useSyncExternalStore(tanda.subscribe, tanda.get, () => NONE);
  const { data } = useSWR<WeeklyTop>("/api/park?top=1", fetchTop);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") tanda.leave();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  if (!result) return null;
  const at = data?.top.findIndex((e) => legacy.myTag !== "" && e.tag === legacy.myTag) ?? -1;
  const mine = data?.top[at];
  const above = at > 0 ? data?.top[at - 1] : undefined;
  return (
    <div className="pointer-events-auto absolute inset-0 z-20 flex items-center justify-center bg-ink/60 p-4">
      <GbcPanel role="dialog" aria-modal="true" aria-labelledby="results-title" className="flex max-h-full w-full max-w-xs flex-col gap-4 overflow-y-auto p-5 text-center short:max-w-lg short:gap-2 short:p-3">
        <PanelTitle id="results-title">Fin de la tanda</PanelTitle>
        <div className="flex flex-col gap-1.5">
          <p className="font-display text-3xl leading-none tabular-nums">{formatPoints(result.points)}</p>
          <p className="text-sm font-semibold leading-snug">
            {result.record
              ? result.before > 0
                ? `¡Récord! El anterior era ${formatPoints(result.before)}.`
                : "Tu primer récord."
              : result.points === 0
                ? "Ningún combo cerrado. La próxima sale."
                : `Tu récord: ${formatPoints(result.before)}. Te faltaron ${formatPoints(result.before - result.points)}.`}
          </p>
        </div>
        {result.bestCombo ? (
          <p className="rounded-lg border-2 border-ink px-2 py-1.5 text-sm leading-snug">
            Mejor de {result.combos} {result.combos === 1 ? "combo" : "combos"}: <strong className="tabular-nums">{formatPoints(result.bestCombo.points)}</strong>
          </p>
        ) : null}
        {mine && at === 0 ? <p className="text-sm leading-snug">Vas 1º en el top de la semana.</p> : null}
        {mine && above ? (
          <p className="text-sm leading-snug">
            Vas {at + 1}º en la semana. Con un combo de más de <strong className="tabular-nums">{formatPoints(above.best)}</strong> pasás a {above.name}.
          </p>
        ) : null}
        <div className="flex flex-col gap-2 short:flex-row short:justify-center">
          <PixelButton autoFocus onClick={() => tanda.start()}>
            Otra
          </PixelButton>
          <PixelButton tone="paper" onClick={() => tanda.leave()}>
            Seguir sin reloj
          </PixelButton>
        </div>
        <span className="sr-only">Una tanda dura {TANDA_S / 60} minutos.</span>
      </GbcPanel>
    </div>
  );
}
