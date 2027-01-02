"use client";

import { L as Lnow } from "@/lib/i18n";
import { useL } from "@/lib/use-lang";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { CoinIcon } from "./coin-icon";
import { Footprints, Maximize, Menu, MessageCircle, Minimize, SprayCan, SwitchCamera, Volume2, VolumeX } from "lucide-react";
import { account } from "@/lib/account";
import { quests } from "@/lib/quests/tracker";
import { npc } from "@/lib/quests/npc";
import { questAction } from "@/lib/quests/action-event";
import type { QuestHighlight } from "@/lib/quests/types";
import { anchors, radialMenu } from "@/lib/skate/screen-anchor";
import { cn } from "@/lib/utils";
import { usePendingHighlights } from "./quest-ui";
import { cameraMode, type CameraMode } from "@/lib/skate/camera-mode";
import { ClipButton, ClipCameraChoice, ClipRecording } from "./clip-ui";
import { Camera } from "@phosphor-icons/react";
import { shop } from "@/lib/outfit/shop";
import { HangerIcon } from "./outfit-icons";
import { GhostButton } from "./ghost-ui";
import { CompButton } from "./comp-ui";
import { VoiceToggle } from "./online-players";
import { NewsDot } from "./news-dot";
import { CrewButton } from "./crew-ui";
import { GoalsButton } from "./goals-ui";

import { legacy } from "@/lib/legacy/client";
import { LEVEL } from "@/lib/skate/level";
import { net } from "@/lib/multiplayer/net";
import { chatPanel } from "./chat-box";
import { sfx } from "@/lib/skate/audio/sfx";
import { DAILY_COIN_CAP } from "@/lib/legacy/unlocks";
import { session } from "@/lib/skate/session";
import { controls } from "@/lib/skate/input";
import { useHudStage } from "./hud-stage";
import { secondFinger } from "./second-finger";
import { formatPoints, useHud, useMuted } from "./use-hud";

/** The cameras, as the button names them. */
const CAMERA_NAMES: Record<CameraMode | "filmer", string> = { seguir: "fisheye", alta: Lnow("alta", "high"), filmer: "filmer" };
const NEXT_CAMERA = { seguir: "alta", alta: "filmer", filmer: "seguir" } as const;

const SQUARE_BUTTON =
  "pointer-events-auto flex size-11 items-center justify-center rounded-lg border-[3px] border-ink bg-card text-card-foreground shadow-[3px_3px_0_0_var(--ink)] active:translate-x-[3px] active:translate-y-[3px] active:shadow-none focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-trim";

/** The menu round the skater: round buttons. */
const ROUND_BUTTON =
  "pointer-events-auto flex size-11 items-center justify-center rounded-full border-[3px] border-ink bg-card text-card-foreground shadow-[2px_2px_0_0_var(--ink)] active:translate-x-[2px] active:translate-y-[2px] active:shadow-none disabled:opacity-40";

/** Top left: your coins (a guest's are saved from the pause: GuestCoins). Bare text over the game, no boxes. */
export function HudClock() {
  const L = useL();
  const view = useSyncExternalStore(legacy.subscribe, legacy.get, legacy.get);
  useSyncExternalStore(account.subscribe, account.get, account.get);
  const guest = account.guestEarns();
  const stage = useHudStage();
  return (
    <div className="flex flex-col items-start gap-1.5">
      <div className="relative flex items-center gap-1.5">
        {stage.coins ? (
          <>
            <CoinIcon className="size-[1.15rem] shrink-0" />
            <span className="hud-ink font-display text-lg leading-none tabular-nums text-[#7ad35a]">
              {guest ? formatPoints(view.pending) : view.coins === null ? "…" : formatPoints(view.coins)}
            </span>
            <span className="sr-only">{L("monedas", "coins")}</span>
          </>
        ) : null}
        {view.sessionCoins >= DAILY_COIN_CAP ? (
          <span className="hud-ink font-display text-[11px] uppercase leading-none text-card" title={L(`Ya ganaste las ${DAILY_COIN_CAP} monedas de hoy con combos`, `You already earned today's ${DAILY_COIN_CAP} coins from combos`)}>
            {L("máx", "max")}
          </span>
        ) : null}
        {view.earned ? (
          <span key={view.earned.id} className="coin-pop hud-ink absolute left-full ml-2 font-display text-[13px] leading-none text-[#7ad35a]" aria-live="polite">
            +{formatPoints(view.earned.coins)}
          </span>
        ) : null}
      </div>
    </div>
  );
}

/** In the pause: a guest's coins, which aren't theirs until they come in with Google. */
export function GuestCoins() {
  const L = useL();
  const { pending } = useSyncExternalStore(legacy.subscribe, legacy.get, legacy.get);
  useSyncExternalStore(account.subscribe, account.get, account.get);
  if (!account.guestEarns() || pending <= 0) return null;
  return (
    <button
      type="button"
      onClick={() => account.signIn()}
      className="flex min-h-11 shrink-0 items-center gap-2 rounded-lg border-[3px] border-ink bg-card px-2.5 py-1.5 text-left text-card-foreground shadow-[3px_3px_0_0_var(--ink)] focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-trim"
    >
      <CoinIcon className="size-5 shrink-0" />
      <span className="text-sm font-semibold leading-tight">
        {L(`Tenés $${formatPoints(pending)} sin guardar.`, `You have $${formatPoints(pending)} unsaved.`)} <span className="underline underline-offset-2">{L("Entrá con Google", "Sign in with Google")}</span>
      </span>
    </button>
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

/** Sound and full screen, at the top of the pause menu. */
export function SystemButtons() {
  const L = useL();
  const muted = useMuted();
  const fullscreen = useFullscreen();
  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        className={SQUARE_BUTTON}
        onClick={() => {
          sfx.unlock();
          sfx.setMuted(!muted);
        }}
        aria-label={muted ? L("Activar sonido", "Sound on") : L("Silenciar", "Mute")}
        aria-pressed={muted}
      >
        {muted ? <VolumeX className="size-5" aria-hidden="true" /> : <Volume2 className="size-5" aria-hidden="true" />}
      </button>
      {fullscreen.supported ? (
        <button
          type="button"
          className={SQUARE_BUTTON}
          onClick={fullscreen.toggle}
          aria-label={fullscreen.on ? L("Salir de pantalla completa", "Exit full screen") : L("Pantalla completa", "Full screen")}
          aria-pressed={fullscreen.on}
        >
          {fullscreen.on ? <Minimize className="size-5" aria-hidden="true" /> : <Maximize className="size-5" aria-hidden="true" />}
        </button>
      ) : null}
    </div>
  );
}

/**
 * Top right, from the top down: pause (the three lines, always there; sound and full screen are in it),
 * the camera, photo mode and what there is to do (the target). The rest (graffiti,
 * chat, voice, competitions) is in the menu round your skater (tap them twice).
 */
export function HudButtons() {
  const L = useL();
  const { phase } = useHud();
  const stage = useHudStage();
  const view = useSyncExternalStore(cameraMode.subscribe, cameraMode.shown, () => "seguir" as const);
  const pending = usePendingHighlights();
  const flag = (id: QuestHighlight) => (pending.has(id) ? "quest-pulse" : "");
  // (the fly said where the chill mode is: this way)
  const chillHint = useSyncExternalStore(npc.subscribe, () => npc.get().chillHint, () => false);
  return (
    <div className="flex flex-col items-end gap-2" {...secondFinger}>
      <button type="button" className={cn(SQUARE_BUTTON, "relative", chillHint && "quest-pulse")} onClick={() => session.pause()} aria-label={L("Pausa y menú", "Pause and menu")} title={L("Pausa", "Pause")} disabled={phase !== "playing"}>
        <Menu className="size-5" aria-hidden="true" />
        {chillHint ? <span className="hud-ink pointer-events-none absolute right-full top-1/2 mr-2 -translate-y-1/2 whitespace-nowrap font-display text-[12px] uppercase leading-none text-accent">{L("Pausa: Modo Chill", "Pause: Chill mode")}</span> : null}
        <NewsDot spot="pause" />
      </button>
      {/* (the camera and photos, once you've landed something: hud-stage.ts) */}
      {stage.tools ? (
        <>
          <button
            type="button"
            className={cn(SQUARE_BUTTON, flag("camera"))}
            onClick={() => cameraMode.toggle()}
            aria-label={L(`Cámara: ${CAMERA_NAMES[view]}. Cambiar a ${CAMERA_NAMES[NEXT_CAMERA[view]]}`, `Camera: ${CAMERA_NAMES[view]}. Switch to ${CAMERA_NAMES[NEXT_CAMERA[view]]}`)}
            title={L(`Cámara ${CAMERA_NAMES[view]}`, `Camera ${CAMERA_NAMES[view]}`)}
          >
            <SwitchCamera className="size-5" aria-hidden="true" />
          </button>
          {/* Photo mode, also here (the same as the one in the menu round the skater). */}
          <button
            type="button"
            className={cn(SQUARE_BUTTON, flag("photo"))}
            onClick={() => {
              radialMenu.set(false);
              session.photo();
              questAction("photo");
            }}
            aria-label={L("Modo foto", "Photo mode")}
            title={L("Modo foto", "Photo mode")}
            disabled={phase !== "playing"}
          >
            <Camera className="size-5" weight="bold" aria-hidden="true" />
          </button>
        </>
      ) : null}
      {LEVEL ? null : <GoalsButton className={SQUARE_BUTTON} />}
      <ClipRecording pulse={pending.has("clip")} />
    </div>
  );
}

/** Radius of the arc round the skater, px (wider with the online buttons), and from one button's centre to the next. */
const ARC_R = 92;
const ARC_R_WIDE = 128;
const ARC_GAP = 60;
/** What each button is, under it. */
const ARC_LABELS: Record<string, string> = { foot: "Caminar", graffiti: "Graffiti", comp: "Compes", clip: "Clip", photo: "Foto", ghost: "Fantasma", shop: "Ropa", crew: "Crew", voice: "Voz", chat: "Chat" };

/**
 * The menu round your skater (tap them twice to open it, once or anywhere else to
 * close): walk, graffiti, competitions, record, clothes, voice and chat, on an arc over their head.
 * It follows them on screen.
 */
export function RadialMenu() {
  const L = useL();
  const open = useSyncExternalStore(radialMenu.subscribe, radialMenu.get, () => false);
  const { phase, onFoot } = useHud();
  const live = useSyncExternalStore(net.subscribe, net.get, net.get);
  const ref = useRef<HTMLDivElement>(null);
  const pending = usePendingHighlights();

  // Follow the skater (their middle) every frame while open.
  useEffect(() => {
    if (!open) return;
    const place = () => {
      const p = anchors.get("skater");
      const el = ref.current;
      if (!el) return;
      if (!p) {
        el.style.visibility = "hidden";
        return;
      }
      el.style.visibility = "visible";
      // (low enough that the top button stays on screen)
      const y = Math.max(p.y, Number(el.dataset.reach) || 0);
      el.style.transform = `translate(${p.x}px, ${y}px)`;
    };
    place();
    return anchors.subscribe(place);
  }, [open]);

  // Close on a tap anywhere else, or when you're not riding any more.
  useEffect(() => {
    if (!open) return;
    if (phase !== "playing") {
      radialMenu.set(false);
      return;
    }
    const away = (event: PointerEvent) => {
      if (ref.current && event.target instanceof Node && ref.current.contains(event.target)) return;
      // (a tap on the game closes it from the game itself)
      if (event.target instanceof HTMLCanvasElement) return;
      // (nor on the gesture zone: a tap there decides for itself, it may be on you)
      if (event.target instanceof Element && event.target.closest("[data-gesture-zone]")) return;
      radialMenu.set(false);
    };
    window.addEventListener("pointerdown", away, true);
    return () => window.removeEventListener("pointerdown", away, true);
  }, [open, phase]);

  if (!open) return null;
  const online = live.status !== "off";
  // Left to right: walk, graffiti, competitions, record, photo, ghost, clothes, crew, voice, chat.
  const items: { key: string; node: ReactNode; big?: boolean }[] = [
    // Off the board to walk (the right stick jumps), or back on it.
    {
      key: "foot",
      node: (
        <button
          type="button"
          className={ROUND_BUTTON}
          onClick={() => {
            radialMenu.set(false);
            controls.toggleFoot();
          }}
          aria-label={onFoot ? L("Subirse a la tabla", "Get on the board") : L("Bajarse de la tabla y caminar", "Get off the board and walk")}
          title={onFoot ? L("Subirse a la tabla (B)", "Get on the board (B)") : L("Caminar (B)", "Walk (B)")}
        >
          {onFoot ? <BoardIcon /> : <Footprints className="size-5" aria-hidden="true" />}
        </button>
      ),
    },
    {
      key: "graffiti",
      node: (
        <button
          type="button"
          className={cn(ROUND_BUTTON, pending.has("graffiti") && "quest-pulse", !account.earns() && "opacity-50")}
          onClick={() => {
            radialMenu.set(false);
            session.graffiti();
          }}
          aria-label={account.earns() ? L("Modo graffiti: pintar el parque", "Graffiti mode: paint the park") : L("Graffiti: entrá con Google para pintar", "Graffiti: sign in with Google to paint")}
          title={account.earns() ? "Graffiti (G)" : L("Graffiti: entrá con Google para pintar", "Graffiti: sign in with Google to paint")}
        >
          <SprayCan className="size-5" aria-hidden="true" />
        </button>
      ),
    },
    ...(online ? [{ key: "comp", node: <CompButton className={cn(ROUND_BUTTON, pending.has("comp") && "quest-pulse")} onPick={() => radialMenu.set(false)} /> }] : []),
    // Record a clip (it's yours: nothing is uploaded).
    { key: "clip", node: <ClipButton className={cn(ROUND_BUTTON, pending.has("clip") && "quest-pulse")} onPick={() => radialMenu.set(false)} /> },
    // Photo mode: the park stands still and the camera is yours.
    {
      key: "photo",
      node: (
        <button
          type="button"
          className={cn(ROUND_BUTTON, pending.has("photo") && "quest-pulse")}
          onClick={() => {
            radialMenu.set(false);
            session.photo();
            questAction("photo");
          }}
          aria-label={L("Modo foto", "Photo mode")}
          title={L("Modo foto", "Photo mode")}
        >
          <Camera className="size-5" weight="bold" aria-hidden="true" />
        </button>
      ),
    },
    // Your ghost: a line to send as a challenge.
    ...(LEVEL ? [] : [{ key: "ghost", node: <GhostButton className={ROUND_BUTTON} onPick={() => radialMenu.set(false)} /> }]),
    // The clothes shop (the game pauses while it's open).
    {
      key: "shop",
      node: (
        <button
          type="button"
          className={cn(ROUND_BUTTON, (pending.has("shop") || pending.has("board")) && "quest-pulse")}
          onClick={() => {
            radialMenu.set(false);
            shop.openShop();
          }}
          aria-label={L("Tus cosas: ropa y tablas", "Your stuff: clothes and boards")}
          title={L("Tus cosas", "Your stuff")}
        >
          <HangerIcon className="size-5" />
        </button>
      ),
    },
    // Your crew (its chat, inviting, filming a mate).
    ...(LEVEL ? [] : [{ key: "crew", node: <CrewButton className={ROUND_BUTTON} onPick={() => radialMenu.set(false)} /> }]),
    ...(online ? [{ key: "voice", node: <VoiceToggle className={ROUND_BUTTON} /> }] : []),
    ...(online
      ? [
          {
            key: "chat",
            node: (
              <button
                type="button"
                className={cn(ROUND_BUTTON, pending.has("chat") && "quest-pulse")}
                onClick={() => {
                  radialMenu.set(false);
                  chatPanel.set(true);
                }}
                aria-label={L("Chat: hablarle al parque", "Chat: talk to the park")}
                title="Chat (T)"
                disabled={live.status !== "online"}
              >
                <MessageCircle className="size-5" aria-hidden="true" />
              </button>
            ),
          },
        ]
      : []),
  ];
  // Centred over the head: each button a fixed distance from the next along the arc (no overlaps).
  const r = items.length > 4 ? ARC_R_WIDE : ARC_R;
  const step = (2 * Math.asin(ARC_GAP / 2 / r) * 180) / Math.PI;
  const from = -90 - (step * (items.length - 1)) / 2;
  return (
    <div ref={ref} data-reach={r + 30 + 28 + 10} className="pointer-events-none fixed left-0 top-0 z-10" style={{ visibility: "hidden" }} role="menu" aria-label={L("Menú del skater", "Skater menu")}>
      {items.map((item, i) => {
        const a = ((from + step * i) * Math.PI) / 180;
        return (
          <div
            key={item.key}
            role="menuitem"
            {...secondFinger}
            className={cn("radial-pop pointer-events-auto absolute", item.big ? "-ml-[28px] -mt-[28px]" : "-ml-[22px] -mt-[22px]")}
            style={{ left: Math.cos(a) * r, top: Math.sin(a) * r - 30, animationDelay: `${i * 40}ms` }}
          >
            {item.node}
            <span aria-hidden="true" className="hud-ink pointer-events-none absolute left-1/2 top-[46px] -translate-x-1/2 whitespace-nowrap font-display text-[11px] leading-none text-card">
              {item.key === "foot" && onFoot ? "Tabla" : ARC_LABELS[item.key]}
            </span>
          </div>
        );
      })}
    </div>
  );
}

/** A little skateboard, side on (lucide has none). */
function BoardIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2 10.5c1 1.5 2 2 3.5 2h13c1.5 0 2.5-.5 3.5-2" />
      <circle cx="7" cy="16.5" r="1.8" />
      <circle cx="17" cy="16.5" r="1.8" />
    </svg>
  );
}

/** Before filming a clip, which camera (top middle; it pulses when the tutorial's waiting for the clip). */
export function ClipChoice() {
  const pending = usePendingHighlights();
  return <ClipCameraChoice pulse={pending.has("clip")} />;
}
