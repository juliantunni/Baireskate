"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Maximize, Menu, MessageCircle, Minimize, SprayCan, SwitchCamera, Volume2, VolumeX } from "lucide-react";
import { cameraMode } from "@/lib/skate/camera-mode";
import { legacy } from "@/lib/legacy/client";
import { net } from "@/lib/multiplayer/net";
import { chatPanel } from "./chat-box";
import { sfx } from "@/lib/skate/audio/sfx";
import { SESSION_COIN_CAP } from "@/lib/legacy/unlocks";
import { session } from "@/lib/skate/session";
import { formatPoints, useHud, useMuted } from "./use-hud";

const SQUARE_BUTTON =
  "pointer-events-auto flex size-11 items-center justify-center rounded-sm border-4 border-ink bg-card text-card-foreground shadow-[0_3px_0_0_var(--ink)] active:translate-y-0.5 active:shadow-none focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-trim";

/** Top left: your coins (spent on graffiti), and below them this session's best combo (free session: no clock). */
export function HudClock() {
  const { bestLine } = useHud();
  const view = useSyncExternalStore(legacy.subscribe, legacy.get, legacy.get);
  const best = bestLine;
  return (
    <div className="flex flex-col items-start gap-2">
      <div className="relative flex min-w-24 items-center gap-1.5 rounded-sm border-4 border-ink bg-card px-2 py-1.5 text-card-foreground shadow-[inset_0_0_0_2px_var(--card),inset_0_0_0_4px_var(--ink)]">
        <span className="font-display text-xs leading-none text-accent [text-shadow:1px_1px_0_var(--ink)]" aria-hidden="true">
          $
        </span>
        <span className="font-display text-xs leading-none tabular-nums">{view.coins === null ? "…" : formatPoints(view.coins)}</span>
        <span className="sr-only">monedas</span>
        {view.sessionCoins >= SESSION_COIN_CAP ? (
          <span className="font-display text-[7px] uppercase leading-none text-muted-foreground" title={`Ya ganaste las ${SESSION_COIN_CAP} monedas de esta sesión`}>
            máx
          </span>
        ) : null}
        {view.earned ? (
          <span key={view.earned.id} className="coin-pop absolute left-full ml-2 font-display text-[10px] leading-none text-accent [text-shadow:1px_1px_0_var(--ink)]" aria-live="polite">
            +{formatPoints(view.earned.coins)}
          </span>
        ) : null}
      </div>
      <div className="flex min-w-24 flex-col gap-1 rounded-sm border-4 border-ink bg-card px-2 py-1.5 text-card-foreground shadow-[inset_0_0_0_2px_var(--card),inset_0_0_0_4px_var(--ink)]">
        <span className="font-display text-[8px] uppercase leading-none text-muted-foreground">Tu mejor combo</span>
        <span className="font-display text-xs leading-none tabular-nums">{formatPoints(best)}</span>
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
export function HudButtons() {
  const { phase } = useHud();
  const muted = useMuted();
  const view = useSyncExternalStore(cameraMode.subscribe, cameraMode.get, () => "seguir" as const);
  const fullscreen = useFullscreen();
  const live = useSyncExternalStore(net.subscribe, net.get, net.get);
  return (
    <div className="flex flex-col items-end gap-2">
      <button type="button" className={SQUARE_BUTTON} onClick={() => session.pause()} aria-label="Pausa y menú" disabled={phase !== "playing"}>
        <Menu className="size-5" aria-hidden="true" />
      </button>
      <button
        type="button"
        className={SQUARE_BUTTON}
        onClick={() => session.graffiti()}
        aria-label="Modo graffiti: pintar el parque"
        title="Graffiti (G)"
        disabled={phase !== "playing"}
      >
        <SprayCan className="size-5" aria-hidden="true" />
      </button>
      {live.status !== "off" ? (
        <button
          type="button"
          className={SQUARE_BUTTON}
          onClick={() => chatPanel.set(true)}
          aria-label="Chat: hablarle al parque"
          title="Chat (T)"
          disabled={phase !== "playing" || live.status !== "online"}
        >
          <MessageCircle className="size-5" aria-hidden="true" />
        </button>
      ) : null}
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
    </div>
  );
}
