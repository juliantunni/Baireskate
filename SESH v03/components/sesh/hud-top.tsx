"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Maximize, Menu, MessageCircle, Minimize, SprayCan, SwitchCamera, Volume2, VolumeX } from "lucide-react";
import { cameraMode, type CameraMode } from "@/lib/skate/camera-mode";
import { CompButton } from "./comp-ui";
import { VoiceToggle } from "./online-players";

/** The three cameras, as the button names them. */
const CAMERA_NAMES: Record<CameraMode, string> = { seguir: "fisheye", cerca: "cercana (fisheye fuerte)", alta: "alta" };
import { legacy } from "@/lib/legacy/client";
import { net } from "@/lib/multiplayer/net";
import { chatPanel } from "./chat-box";
import { sfx } from "@/lib/skate/audio/sfx";
import { SESSION_COIN_CAP } from "@/lib/legacy/unlocks";
import { session } from "@/lib/skate/session";
import { formatPoints, useHud, useMuted } from "./use-hud";

const SQUARE_BUTTON =
  "pointer-events-auto flex size-11 items-center justify-center rounded-lg border-[3px] border-ink bg-card text-card-foreground shadow-[3px_3px_0_0_var(--ink)] active:translate-x-[3px] active:translate-y-[3px] active:shadow-none focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-trim";

/** Top left: your coins (spent on graffiti), and below them this session's best combo. Bare text over the game, no boxes. */
export function HudClock() {
  const { bestLine } = useHud();
  const view = useSyncExternalStore(legacy.subscribe, legacy.get, legacy.get);
  return (
    <div className="flex flex-col items-start gap-1.5">
      <div className="relative flex items-baseline gap-1.5">
        <span className="hud-ink font-display text-lg leading-none tabular-nums text-[#7ad35a]">
          ${view.coins === null ? "…" : formatPoints(view.coins)}
        </span>
        <span className="sr-only">monedas</span>
        {view.sessionCoins >= SESSION_COIN_CAP ? (
          <span className="hud-ink font-display text-[10px] uppercase leading-none text-card" title={`Ya ganaste las ${SESSION_COIN_CAP} monedas de esta sesión`}>
            máx
          </span>
        ) : null}
        {view.earned ? (
          <span key={view.earned.id} className="coin-pop hud-ink absolute left-full ml-2 font-display text-[13px] leading-none text-[#7ad35a]" aria-live="polite">
            +{formatPoints(view.earned.coins)}
          </span>
        ) : null}
      </div>
      <div className="flex flex-col gap-1">
        <span className="hud-ink font-display text-[11px] uppercase leading-none text-secondary">Mejor combo</span>
        <span className="hud-ink font-display text-lg leading-none tabular-nums text-primary">{formatPoints(bestLine)}</span>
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
          // Portrait only, when the device lets a page lock it (Android): turning the phone doesn't rotate the game.
          const orientation = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
          return orientation.lock?.("portrait-primary").catch(() => undefined);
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
          disabled={(phase !== "playing" && phase !== "watching") || live.status !== "online"}
        >
          <MessageCircle className="size-5" aria-hidden="true" />
        </button>
      ) : null}
      {/* Voice chat and group competitions (online only). */}
      {live.status !== "off" ? <VoiceToggle className={SQUARE_BUTTON} /> : null}
      {live.status !== "off" ? <CompButton className={SQUARE_BUTTON} /> : null}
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
        aria-label={`Cámara: ${CAMERA_NAMES[view]}. Cambiar a ${CAMERA_NAMES[view === "seguir" ? "cerca" : view === "cerca" ? "alta" : "seguir"]}`}
        title={`Cámara ${CAMERA_NAMES[view]}`}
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
