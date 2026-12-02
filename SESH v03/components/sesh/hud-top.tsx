"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Maximize, Menu, Minimize, SlidersHorizontal, SwitchCamera, Volume2, VolumeX } from "lucide-react";
import { cameraMode } from "@/lib/skate/camera-mode";
import { sfx } from "@/lib/skate/audio/sfx";
import { session } from "@/lib/skate/session";
import { formatClock, formatPoints, useHud, useMuted } from "./use-hud";

const SQUARE_BUTTON =
  "pointer-events-auto flex size-11 items-center justify-center rounded-sm border-4 border-ink bg-card text-card-foreground shadow-[0_3px_0_0_var(--ink)] active:translate-y-0.5 active:shadow-none focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-trim";

/** Top left: the session clock in an LCD-style box, the score under it. */
export function HudClock() {
  const { timeLeft, score, phase } = useHud();
  const lowTime = phase === "playing" && timeLeft <= 15;
  return (
    <div className="flex flex-col items-start gap-2">
      <div
        role="timer"
        aria-label={`Tiempo restante ${formatClock(timeLeft)}`}
        className="rounded-sm border-4 border-ink bg-card px-3 py-2 text-card-foreground shadow-[inset_0_0_0_2px_var(--card),inset_0_0_0_4px_var(--ink)]"
      >
        <span className={`font-display text-lg leading-none tabular-nums ${lowTime ? "text-destructive" : ""}`}>{formatClock(timeLeft)}</span>
      </div>
      <div className="flex min-w-24 flex-col gap-1 rounded-sm border-4 border-ink bg-card px-2 py-1.5 text-card-foreground shadow-[inset_0_0_0_2px_var(--card),inset_0_0_0_4px_var(--ink)]">
        <span className="font-display text-[8px] uppercase leading-none text-muted-foreground">Puntos</span>
        <span className="font-display text-xs leading-none tabular-nums">{formatPoints(score)}</span>
      </div>
    </div>
  );
}

/** Full screen on or off (mobile browsers hide their bars; iPhone Safari doesn't allow it for pages). */
function useFullscreen(): { supported: boolean; on: boolean; toggle: () => void } {
  const [supported, setSupported] = useState(false);
  const [on, setOn] = useState(false);
  useEffect(() => {
    setSupported(typeof document !== "undefined" && document.fullscreenEnabled === true);
    const sync = () => setOn(document.fullscreenElement !== null);
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, []);
  const toggle = () => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    else
      void document.documentElement
        .requestFullscreen({ navigationUI: "hide" })
        .then(() => {
          // Landscape when the device lets a page lock it (Android).
          const orientation = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
          return orientation.lock?.("landscape").catch(() => undefined);
        })
        .catch(() => undefined);
  };
  return { supported, on, toggle };
}

/** Top right: menu, sound, camera, full screen and the physics test sliders. */
export function HudButtons({ onPhysics, physicsOpen }: { onPhysics: () => void; physicsOpen: boolean }) {
  const { phase } = useHud();
  const muted = useMuted();
  const view = useSyncExternalStore(cameraMode.subscribe, cameraMode.get, () => "seguir" as const);
  const fullscreen = useFullscreen();
  return (
    <div className="flex flex-col items-end gap-2">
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
      {fullscreen.supported ? (
        <button
          type="button"
          className={SQUARE_BUTTON}
          onClick={fullscreen.toggle}
          aria-label={fullscreen.on ? "Salir de pantalla completa" : "Pantalla completa"}
          aria-pressed={fullscreen.on}
        >
          {fullscreen.on ? <Minimize className="size-5" aria-hidden="true" /> : <Maximize className="size-5" aria-hidden="true" />}
        </button>
      ) : null}
      <button type="button" className={SQUARE_BUTTON} onClick={onPhysics} aria-label="Ajustes de física (prueba)" aria-pressed={physicsOpen} title="Física">
        <SlidersHorizontal className="size-5" aria-hidden="true" />
      </button>
    </div>
  );
}
