"use client";

import { useSyncExternalStore } from "react";
import { Menu, SwitchCamera, Volume2, VolumeX } from "lucide-react";
import { cameraMode } from "@/lib/skate/camera-mode";
import { sfx } from "@/lib/skate/audio/sfx";
import { session } from "@/lib/skate/session";
import { formatClock, formatPoints, useHud, useMuted } from "./use-hud";

const SQUARE_BUTTON =
  "pointer-events-auto flex size-11 items-center justify-center rounded-sm border-4 border-ink bg-card text-card-foreground shadow-[0_3px_0_0_var(--ink)] active:translate-y-0.5 active:shadow-none focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-trim";

/** Session clock in an LCD-style box, score on the left, menu and sound on the right. */
export function HudTop() {
  const { timeLeft, score, phase } = useHud();
  const muted = useMuted();
  const view = useSyncExternalStore(cameraMode.subscribe, cameraMode.get, () => "alta" as const);
  const lowTime = phase === "playing" && timeLeft <= 15;

  return (
    <header className="flex items-start justify-between gap-2 px-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
      <div className="flex min-w-24 flex-col gap-1 rounded-sm border-4 border-ink bg-card px-2 py-1.5 text-card-foreground shadow-[inset_0_0_0_2px_var(--card),inset_0_0_0_4px_var(--ink)]">
        <span className="font-display text-[8px] uppercase leading-none text-muted-foreground">Puntos</span>
        <span className="font-display text-xs leading-none tabular-nums">{formatPoints(score)}</span>
      </div>

      <div
        role="timer"
        aria-label={`Tiempo restante ${formatClock(timeLeft)}`}
        className="rounded-sm border-4 border-ink bg-card px-3 py-2 text-card-foreground shadow-[inset_0_0_0_2px_var(--card),inset_0_0_0_4px_var(--ink)]"
      >
        <span className={`font-display text-lg leading-none tabular-nums ${lowTime ? "text-destructive" : ""}`}>{formatClock(timeLeft)}</span>
      </div>

      <div className="flex min-w-24 flex-col items-end gap-2">
        <button type="button" className={SQUARE_BUTTON} onClick={() => session.pause()} aria-label="Pausa y menú" disabled={phase !== "playing"}>
          <Menu className="size-5" aria-hidden="true" />
        </button>
        <button
          type="button"
          className={SQUARE_BUTTON}
          onClick={() => {
            sfx.unlock();
            sfx.setMuted(!muted);
          }}
          aria-label={muted ? "Activar sonido" : "Silenciar"}
          aria-pressed={muted}
        >
          {muted ? <VolumeX className="size-5" aria-hidden="true" /> : <Volume2 className="size-5" aria-hidden="true" />}
        </button>
        <button
          type="button"
          className={SQUARE_BUTTON}
          onClick={() => cameraMode.toggle()}
          aria-label={view === "alta" ? "Cámara: alta. Cambiar a cámara que te sigue (fisheye)" : "Cámara: te sigue (fisheye). Cambiar a cámara alta"}
          title={view === "alta" ? "Cámara alta" : "Cámara fisheye"}
        >
          <SwitchCamera className="size-5" aria-hidden="true" />
        </button>
      </div>
    </header>
  );
}
