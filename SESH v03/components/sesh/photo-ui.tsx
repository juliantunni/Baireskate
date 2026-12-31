"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Aperture, ArrowCounterClockwise, CameraRotate, Fish, UserFocus, UserSquare, VideoCamera } from "@phosphor-icons/react";
import { questAction } from "@/lib/quests/action-event";
import { Download, Pencil, Share2, Trash2 } from "lucide-react";
import { DICTIONARY, FOV, ORBIT_DIST, photo, type PhotoCast, type PhotoState } from "@/lib/skate/photo";
import { drawFlare } from "@/lib/skate/photo-film";
import { session } from "@/lib/skate/session";
import { loadLogo, stampLogo } from "@/lib/skate/watermark";
import { track } from "@/lib/metrics";
import { legacy } from "@/lib/legacy/client";
import { cn } from "@/lib/utils";
import { ChatInput, ChatLog } from "./chat-box";
import { DmWindow } from "./dm-window";
import { FilterBuy, useDiscardGuard } from "./filter-buy";
import { CLIP_MAX_S, clips, type ClipState } from "@/lib/skate/clip";
import { useHudStage } from "./hud-stage";
import { CloseButton } from "./ui/close-button";
import { PixelButton } from "./ui/pixel";

const IDLE: PhotoState = { kind: "idle" };
const usePhoto = () => useSyncExternalStore(photo.subscribe, photo.get, () => IDLE);
/** Re-render on any change of the store (the filter, the camera's view). */
const useTick = () => useSyncExternalStore(photo.subscribe, () => `${photo.polaroid}${photo.reflex}${photo.polaroidPaid}${photo.cast}${photo.graffiti}${photo.camera.view}${photo.camera.placed}${photo.film?.lost}`, () => "");
const IDLE_CLIP: ClipState = { kind: "idle" };

/** The Polaroid's proportions, of the photo's side: the border round it and the wide bottom. */
const BORDER = 0.06;
const BOTTOM = 0.3;

/** Photo mode, over the game while it's on: framing, then the developed photo. */
export function PhotoUI() {
  const state = usePhoto();
  if (state.kind === "idle") return null;
  return (
    <>
      {state.kind === "framing" ? <Framing /> : <Result state={state} />}
      <PhotoChat framing={state.kind === "framing"} />
      {state.kind === "result" ? <div key={state.at} className="photo-flash pointer-events-none fixed inset-0 z-50 bg-white" aria-hidden="true" /> : null}
    </>
  );
}

/**
 * The chat while you frame, film or look at the photo: HTML over the park, so it's never in the picture or
 * the clip (both are taken from the game's own canvas). Under the sliders; lying down, in the corner.
 */
function PhotoChat({ framing }: { framing: boolean }) {
  const clip = useSyncExternalStore(clips.subscribe, clips.get, () => IDLE_CLIP);
  const stage = useHudStage();
  // (the clip's editor is up)
  if (photo.film && clip.kind !== "idle" && clip.kind !== "recording" && clip.kind !== "error") return null;
  return (
    <div
      className={cn(
        "pointer-events-none fixed left-[max(0.75rem,env(safe-area-inset-left))] z-[41] flex flex-col items-start gap-2 short:top-[max(0.75rem,env(safe-area-inset-top))] short:max-w-[10.5rem]",
        framing ? "top-[calc(max(0.75rem,env(safe-area-inset-top))+7.5rem)]" : "top-[max(0.75rem,env(safe-area-inset-top))]",
      )}
    >
      <ChatInput />
      {/* (over the finished photo it starts as a tab, so it isn't covered) */}
      {stage.people ? <ChatLog key={framing ? "framing" : "result"} /> : null}
      <DmWindow />
    </div>
  );
}

/** Where the Polaroid's frame sits on the screen (CSS px), between the controls at the top and the shutter. */
function polaroidRect(w: number, h: number) {
  // (lying down, the shutter is at the right: the frame has the height under the sliders)
  const short = h <= 520;
  const top = short ? 112 : 150;
  const bottom = short ? 16 : 130;
  const room = Math.max(120, h - top - bottom);
  const side = Math.min(w * 0.8, room / (1 + BORDER + BOTTOM)) ;
  const cardW = side * (1 + 2 * BORDER);
  const cardH = side * (1 + BORDER + BOTTOM);
  const x = (w - cardW) / 2;
  const y = top + (room - cardH) / 2;
  return { x, y, cardW, cardH, side, border: side * BORDER, win: { x: x + side * BORDER, y: y + side * BORDER, w: side, h: side } };
}

/** Where the dictionary's 5:3 window sits on the screen (CSS px): as big as fits between the controls and the shutter. */
function dictionaryRect(w: number, h: number) {
  const short = h <= 520;
  const top = short ? 112 : 150;
  const bottom = short ? 16 : 130;
  const room = Math.max(120, h - top - bottom);
  // (lying down, clear of the shutter at the right)
  const width = Math.min(short ? w - 250 : w * 0.94, (room * DICTIONARY.w) / DICTIONARY.h);
  const height = (width * DICTIONARY.h) / DICTIONARY.w;
  return { x: (w - width) / 2, y: top + (room - height) / 2, w: width, h: height };
}

function useViewport() {
  const [size, setSize] = useState({ w: 1, h: 1 });
  useLayoutEffect(() => {
    const read = () => setSize({ w: window.innerWidth, h: window.innerHeight });
    read();
    window.addEventListener("resize", read);
    return () => window.removeEventListener("resize", read);
  }, []);
  return size;
}

function Framing() {
  useTick();
  const clip = useSyncExternalStore(clips.subscribe, clips.get, () => IDLE_CLIP);
  const film = photo.film;
  const cam = photo.camera;
  const { w, h } = useViewport();
  const [nudge, setNudge] = useState(0);
  const [focus, setFocus] = useState(cam.focus);
  const [fisheye, setFisheye] = useState(cam.fisheye);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<number | null>(null);
  const preview = photo.polaroid;
  const rect = polaroidRect(w, h);
  const dictionary = photo.dictionary;
  const page = dictionaryRect(w, h);
  const win = preview ? rect.win : dictionary ? page : null;
  const guard = useDiscardGuard(photo.polaroidPaid, "la Polaroid", () => session.closePhoto());

  // The slider starts where the engine put the focus (on the skater) once it placed the camera.
  useEffect(() => setFocus(photo.camera.focus), [cam.placed]);
  // The frame's window, for the shot to crop; the film look over the live view while previewing.
  useEffect(() => {
    photo.frame = win ? { x: win.x / w, y: win.y / h, w: win.w / w, h: win.h / h } : null;
    if (preview) document.documentElement.setAttribute("data-photo-vintage", "");
    else document.documentElement.removeAttribute("data-photo-vintage");
    return () => document.documentElement.removeAttribute("data-photo-vintage");
  }, [preview, win?.x, win?.y, win?.w, win?.h, w, h]);

  const zoom = (factor: number) => {
    if (cam.view === "orbit") cam.dist = Math.min(ORBIT_DIST.max, Math.max(ORBIT_DIST.min, cam.dist * factor));
    else cam.fov = Math.min(FOV.max, Math.max(FOV.min, cam.fov * factor));
  };
  const onDown = (e: React.PointerEvent) => {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    pinch.current = null;
  };
  const onMove = (e: React.PointerEvent) => {
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()];
      const d = Math.hypot(a!.x - b!.x, a!.y - b!.y);
      if (pinch.current) zoom(pinch.current / Math.max(1, d));
      pinch.current = d;
      return;
    }
    const dx = e.clientX - prev.x;
    const dy = e.clientY - prev.y;
    if (cam.view === "orbit") {
      cam.yaw += dx * 0.008;
      cam.pitch = Math.min(1.45, Math.max(-0.15, cam.pitch + dy * 0.006));
    } else {
      // Dragging the view: the camera turns on itself (less the more it's zoomed in).
      const k = (cam.fov / FOV.base) * 0.005;
      cam.lookYaw -= dx * k;
      cam.lookPitch = Math.min(1.3, Math.max(-1.3, cam.lookPitch + dy * k));
    }
  };
  const onUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    pinch.current = null;
  };

  // The free camera with the keys (for the dictionary): WASD or the arrows; the mouse turns it.
  const flying = !!dictionary && cam.view === "free";
  useEffect(() => {
    if (!flying) return;
    const held = new Set<string>();
    const on = (e: KeyboardEvent) => {
      if (!FLY_KEYS[e.code]) return;
      e.preventDefault();
      if (e.type === "keydown") held.add(e.code);
      else held.delete(e.code);
      const m = { x: 0, y: 0 };
      for (const k of held) {
        m.x += FLY_KEYS[k]![0];
        m.y += FLY_KEYS[k]![1];
      }
      photo.camera.move = { x: Math.sign(m.x), y: Math.sign(m.y) };
    };
    window.addEventListener("keydown", on);
    window.addEventListener("keyup", on);
    return () => {
      window.removeEventListener("keydown", on);
      window.removeEventListener("keyup", on);
    };
  }, [flying]);

  const shoot = () => {
    // Filming: the button records (and stops) a clip.
    if (film) {
      if (clips.recording) clips.stop();
      else clips.start();
      return;
    }
    if (photo.polaroid && !photo.polaroidPaid) {
      setNudge((n) => n + 1);
      return;
    }
    photo.shoot();
  };

  // (the clip just filmed: its editor, over the park; back here after)
  if (film && clip.kind !== "idle" && clip.kind !== "recording" && clip.kind !== "error") return null;
  const recording = clip.kind === "recording";
  const free = cam.view === "free";
  return (
    <div data-pad-menu role="dialog" aria-label={film ? `Filmando a ${film.name}` : "Modo foto"} className="pointer-events-auto fixed inset-0 z-40 select-none text-white">
      {/* The view: drag to turn, pinch or the wheel to zoom. */}
      <div
        className="absolute inset-0 touch-none"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onWheel={(e) => zoom(Math.exp(e.deltaY * 0.0012))}
        aria-hidden="true"
      />
      <FlareLayer />
      {photo.reflex ? <Viewfinder /> : null}
      {preview ? (
        <div
          className="pointer-events-none absolute"
          style={{
            left: rect.x,
            top: rect.y,
            width: rect.cardW,
            height: rect.cardH,
            borderStyle: "solid",
            borderColor: "#fbf7ef",
            borderWidth: `${rect.border}px ${rect.border}px ${rect.side * BOTTOM}px`,
            boxShadow: "0 0 0 200vmax rgba(12,11,16,0.62)",
          }}
          aria-hidden="true"
        />
      ) : null}

      {dictionary ? (
        <div className="pointer-events-none absolute border-2 border-white" style={{ left: page.x, top: page.y, width: page.w, height: page.h, boxShadow: "0 0 0 200vmax rgba(12,11,16,0.62)" }} aria-hidden="true">
          {/* (the margin to leave clear round what's shown; it isn't in the picture) */}
          <div className="absolute border border-dashed border-white/60" style={{ inset: `${(DICTIONARY.margin / DICTIONARY.h) * 100}% ${(DICTIONARY.margin / DICTIONARY.w) * 100}%` }} />
        </div>
      ) : null}

      {dictionary ? (
        // Under the window; lying down there's no room there: at its left.
        <div className="pointer-events-none absolute z-10 flex justify-center gap-2 *:pointer-events-auto max-[480px]:gap-1.5 short:flex-col short:items-start" style={h <= 520 ? { left: "max(0.75rem, env(safe-area-inset-left))", top: 64, width: page.x - 20 } : { left: 0, right: 0, top: page.y + page.h + 6 }}>
          <Toggle label="Personajes" value={CASTS[photo.cast].name} onClick={() => { photo.cast = CASTS[photo.cast].next; photo.changed(); }} />
          <Toggle label="Graffitis" value={photo.graffiti ? "sí" : "no"} onClick={() => { photo.graffiti = !photo.graffiti; photo.changed(); }} />
        </div>
      ) : null}

      {/* (lying down: the chat to its left, the shutter to its right) */}
      <div className={cn("absolute inset-x-0 top-0 flex flex-col items-center gap-1 px-4 pt-[max(0.75rem,env(safe-area-inset-top))] short:pl-[calc(max(0.75rem,env(safe-area-inset-left))+11.5rem)]", !film && "short:pr-[calc(max(1.5rem,env(safe-area-inset-right))+6rem)]")}>
        <div className="flex w-full max-w-md items-center gap-2">
          <CloseButton onClick={guard.ask} label={dictionary ? "Seguir patinando" : "Salir del modo foto"} />
          {film ? (
            <p className="flex-1 truncate text-center font-display text-sm uppercase leading-tight drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]" role="status">
              {film.lost ? `${film.name} no está a la vista` : recording ? `Grabando a ${film.name} · ${Math.floor(clip.elapsed)}/${CLIP_MAX_S}s` : `Filmando a ${film.name}`}
            </p>
          ) : dictionary ? (
            <p className="flex-1 truncate text-center font-display text-sm uppercase leading-tight drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]">Foto: {dictionary.word}</p>
          ) : (
          <div className="flex flex-1 items-center justify-center gap-1.5" role="radiogroup" aria-label="Filtro">
            <Chip on={!preview && !photo.reflex} onClick={() => { photo.setPolaroid(false); photo.setReflex(false); }}>
              Normal
            </Chip>
            <Chip on={photo.reflex} onClick={() => photo.setReflex(true)}>
              Reflex
            </Chip>
            <Chip on={preview} onClick={() => photo.setPolaroid(true)}>
              <UserSquare className="size-4 max-[480px]:hidden short:hidden" weight="bold" aria-hidden="true" />
              Polaroid
            </Chip>
            {preview && !photo.polaroidPaid ? <FilterBuy item="filter:polaroid" nudge={nudge} onPaid={() => photo.paidPolaroid()} /> : null}
          </div>
          )}
        </div>
        <Slider icon={<Aperture className="size-5" weight="bold" aria-hidden="true" />} label="Foco" value={focus} onChange={(v) => { setFocus(v); cam.focus = v; }} />
        <Slider icon={<Fish className="size-5" weight="bold" aria-hidden="true" />} label="Ojo de pez" value={fisheye} onChange={(v) => { setFisheye(v); cam.fisheye = v; }} />
      </div>

      <div className={cn("absolute inset-x-0 bottom-0 flex items-center justify-center pb-[max(1.5rem,env(safe-area-inset-bottom))]", !film && "short:left-auto short:right-[max(1.5rem,env(safe-area-inset-right))] short:top-0 short:flex-col short:gap-5 short:pb-0", !film && free && "short:justify-start short:gap-3 short:pt-[max(0.75rem,env(safe-area-inset-top))]")}>
        {film ? (
          // (the same label as the shutter: the joystick's A presses it)
          <button type="button" onClick={shoot} className="flex size-[72px] items-center justify-center rounded-full border-[5px] border-white shadow-[0_0_6px_rgba(0,0,0,0.5)] active:scale-95" aria-label="Sacar la foto" title={recording ? "Terminar el clip" : "Grabar"}>
            <span className={cn("bg-[#e8322e]", recording ? "size-6 rounded-sm" : "size-12 rounded-full")} aria-hidden="true" />
          </button>
        ) : (
          <button type="button" onClick={shoot} className="size-[72px] rounded-full border-[5px] border-white shadow-[0_0_6px_rgba(0,0,0,0.5)] active:scale-95" aria-label="Sacar la foto" />
        )}
        {film ? (
          <button
            type="button"
            onClick={() => {
              cam.view = free ? "orbit" : "free";
              cam.at = null;
              cam.move = { x: 0, y: 0 };
              cam.turn = { x: 0, y: 0 };
              photo.changed();
            }}
            aria-pressed={free}
            className={cn("absolute flex size-12 items-center justify-center rounded-full drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)]", free ? "bottom-[calc(max(1.5rem,env(safe-area-inset-bottom))+9rem)] right-[max(1.5rem,env(safe-area-inset-right))]" : "right-[max(1.5rem,12vw)]")}
            aria-label={free ? `Cámara siguiendo a ${film.name}` : "Cámara libre"}
            title={free ? `Seguir a ${film.name}` : "Cámara libre"}
          >
            {free ? <UserFocus className="size-9" weight="bold" aria-hidden="true" /> : <VideoCamera className="size-9" weight="bold" aria-hidden="true" />}
          </button>
        ) : (
        <button
          type="button"
          onClick={() => {
            // (for the dictionary: round you or flying anywhere, to get to what the word names)
            if (dictionary) {
              cam.view = free ? "orbit" : "free";
              cam.at = null;
              cam.move = { x: 0, y: 0 };
              cam.turn = { x: 0, y: 0 };
            } else {
              cam.view = cam.view === "orbit" ? "first" : "orbit";
              if (cam.view === "first") cam.lookYaw = cam.yaw + Math.PI;
            }
            photo.changed();
          }}
          aria-pressed={cam.view !== "orbit"}
          className={cn("absolute flex size-12 items-center justify-center rounded-full drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)] short:static", free ? "bottom-[calc(max(1.5rem,env(safe-area-inset-bottom))+9rem)] right-[max(1.5rem,env(safe-area-inset-right))]" : "right-[max(1.5rem,12vw)]")}
          aria-label={cam.view !== "orbit" ? "Cámara alrededor del personaje" : dictionary ? "Cámara libre" : "Cámara en primera persona"}
        >
          <CameraRotate className="size-9" weight="bold" aria-hidden="true" />
        </button>
        )}
      </div>
      {free ? (
        <>
          <FlyStick className="left-[max(1rem,env(safe-area-inset-left))]" label="Mover la cámara" onMove={(x, y) => { cam.move = { x, y }; }} />
          <FlyStick className="right-[max(1rem,env(safe-area-inset-right))]" label="Girar la cámara" onMove={(x, y) => { cam.turn = { x, y }; }} />
        </>
      ) : null}
      {guard.dialog}
    </div>
  );
}

/** The sun's lens flare over the live view, as it'll go into the photo (the engine updates it each frame). */
function FlareLayer() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const c = ref.current;
      if (!c) return;
      const w = Math.round(c.clientWidth * Math.min(2, window.devicePixelRatio || 1) * 0.5);
      const h = Math.round(c.clientHeight * Math.min(2, window.devicePixelRatio || 1) * 0.5);
      if (c.width !== w || c.height !== h) {
        c.width = w;
        c.height = h;
      }
      const ctx = c.getContext("2d");
      if (!ctx) return;
      ctx.clearRect(0, 0, w, h);
      if (photo.flare) drawFlare(ctx, w, h, photo.flare);
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, []);
  return <canvas ref={ref} className="pointer-events-none absolute inset-0 size-full" aria-hidden="true" />;
}

/** The reflex's viewfinder: the frame's corners, the focus circle and its points. */
function Viewfinder() {
  return (
    <svg className="pointer-events-none absolute inset-0 size-full" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <g fill="none" stroke="rgba(255,255,255,0.75)" strokeWidth="0.25" vectorEffect="non-scaling-stroke">
        <path d="M8 14 V8 H14 M86 8 H92 V14 M92 86 V92 H86 M14 92 H8 V86" vectorEffect="non-scaling-stroke" style={{ strokeWidth: 2 }} />
        <ellipse cx="50" cy="50" rx="4" ry="6" vectorEffect="non-scaling-stroke" style={{ strokeWidth: 1.5 }} />
      </g>
      <g fill="rgba(255,255,255,0.7)">
        {[[50, 50], [35, 50], [65, 50], [50, 38], [50, 62], [28, 40], [72, 40], [28, 60], [72, 60]].map(([x, y]) => (
          <rect key={`${x}-${y}`} x={x! - 0.35} y={y! - 0.5} width="0.7" height="1" />
        ))}
      </g>
    </svg>
  );
}

/** The free camera's keys: sideways, and forward (-1) or back. */
const FLY_KEYS: Readonly<Record<string, readonly [number, number]>> = { KeyW: [0, -1], ArrowUp: [0, -1], KeyS: [0, 1], ArrowDown: [0, 1], KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0] };

/** Knob travel of the free camera's sticks (CSS px). */
const FLY_TRAVEL = 44;

/** One of the free camera's on-screen sticks: -1..1 each way while held, back to 0 when let go. */
function FlyStick({ className, label, onMove }: { className: string; label: string; onMove: (x: number, y: number) => void }) {
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const center = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => () => onMove(0, 0), []); // eslint-disable-line react-hooks/exhaustive-deps
  const steer = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!center.current) return;
    const dx = e.clientX - center.current.x;
    const dy = e.clientY - center.current.y;
    const d = Math.hypot(dx, dy);
    const k = d > FLY_TRAVEL ? FLY_TRAVEL / d : 1;
    setKnob({ x: dx * k, y: dy * k });
    const m = Math.min(1, d / FLY_TRAVEL);
    // (a little dead zone, then the rest eased in: slow moves for a smooth shot)
    const eased = m < 0.15 ? 0 : ((m - 0.15) / 0.85) ** 1.6;
    onMove(d ? (dx / d) * eased : 0, d ? (dy / d) * eased : 0);
  };
  const release = () => {
    center.current = null;
    setKnob({ x: 0, y: 0 });
    onMove(0, 0);
  };
  return (
    <div
      role="presentation"
      aria-label={label}
      onPointerDown={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        center.current = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        e.currentTarget.setPointerCapture(e.pointerId);
        steer(e);
      }}
      onPointerMove={steer}
      onPointerUp={release}
      onPointerCancel={release}
      className={cn("absolute bottom-[max(1.5rem,env(safe-area-inset-bottom))] flex size-32 touch-none items-center justify-center rounded-full border-[3px] border-ink bg-muted/50", className)}
    >
      <span aria-hidden="true" className="size-14 rounded-full border-[3px] border-ink bg-card shadow-[inset_-3px_-3px_0_var(--muted)]" style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }} />
    </div>
  );
}

/** Who's in the dictionary's picture, and what a tap changes it to. */
const CASTS: Readonly<Record<PhotoCast, { name: string; next: PhotoCast }>> = { me: { name: "solo yo", next: "nobody" }, nobody: { name: "nadie", next: "all" }, all: { name: "todos", next: "me" } };

function Toggle({ label, value, onClick }: { label: string; value: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="tap-area relative rounded-md border-[3px] border-ink bg-[#f6f4ea] px-2 py-1 text-left font-display text-xs uppercase leading-none text-ink active:scale-95">
      {label}: <span className="text-[#b34d00]">{value}</span>
    </button>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      onClick={onClick}
      className={cn(
        "flex items-center gap-1.5 rounded-md border-[3px] px-2.5 py-1 font-display text-sm uppercase leading-none max-[480px]:px-1.5 max-[480px]:text-xs",
        on ? "border-white bg-ink text-white" : "border-ink bg-[#f6f4ea] text-ink",
      )}
    >
      {children}
    </button>
  );
}

function Slider({ icon, label, value, onChange }: { icon: React.ReactNode; label: string; value: number; onChange: (v: number) => void }) {
  return (
    <label className="flex w-full max-w-md items-center gap-3 drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)]">
      {icon}
      <span className="sr-only">{label}</span>
      <input type="range" min={0} max={1} step={0.005} value={value} onChange={(e) => onChange(Number(e.target.value))} className="photo-slider w-full" />
    </label>
  );
}

// --- The result ----------------------------------------------------------------

type Stroke = { x: number; y: number }[];

let concrete: Promise<HTMLImageElement | null> | null = null;
function loadConcrete(): Promise<HTMLImageElement | null> {
  concrete ??= new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = "/concrete.png";
  });
  return concrete;
}

/** A new slight tilt for each card on the concrete (degrees): 1 to 4, either way. */
const randomTilt = () => (Math.random() < 0.5 ? -1 : 1) * (1 + Math.random() * 3);
/** The marker's width, of the card's width. */
const MARKER = 0.014;

function Result({ state }: { state: Extract<PhotoState, { kind: "result" }> }) {
  const shot = useRef<HTMLCanvasElement>(null);
  const ink = useRef<HTMLCanvasElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const strokes = useRef<Stroke[]>([]);
  const drawing = useRef<Stroke | null>(null);
  const [note, setNote] = useState<string | null>(null);
  /** How many marker strokes are on it (the undo button shows once there's one). */
  const [drawn, setDrawn] = useState(0);
  const { w, h } = useViewport();
  const polaroid = state.polaroid;
  const img = state.image;
  const TILT = useMemo(() => randomTilt(), [img]);
  const guard = useDiscardGuard(photo.polaroidPaid, "la Polaroid", () => session.closePhoto());

  // The card's size on screen: as big as fits above the buttons.
  const room = { w: w * 0.86, h: h - 240 };
  const aspect = polaroid ? (1 + BORDER + BOTTOM) / (1 + 2 * BORDER) : img.height / img.width;
  const cardW = Math.min(room.w, room.h / aspect, polaroid ? 560 : 1100);
  const cardH = cardW * aspect;

  useEffect(() => {
    const c = shot.current;
    if (!c) return;
    c.width = img.width;
    c.height = img.height;
    c.getContext("2d")?.drawImage(img, 0, 0);
  }, [img]);
  useEffect(() => {
    strokes.current = [];
    setDrawn(0);
  }, [img]);
  // The marker's layer, at the card's size in device pixels.
  useEffect(() => {
    const c = ink.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(cardW * dpr);
    c.height = Math.round(cardH * dpr);
    redraw(c.getContext("2d"), strokes.current, c.width, c.height);
  }, [cardW, cardH]);

  /** A point on the card, 0..1 of its width and height (undoing the tilt). */
  const toCard = (e: React.PointerEvent) => {
    const el = card.current;
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const a = (-TILT * Math.PI) / 180;
    const dx = e.clientX - cx;
    const dy = e.clientY - cy;
    const x = dx * Math.cos(a) - dy * Math.sin(a);
    const y = dx * Math.sin(a) + dy * Math.cos(a);
    return { x: x / cardW + 0.5, y: y / cardH + 0.5 };
  };
  const down = (e: React.PointerEvent) => {
    if (!polaroid) return;
    const p = toCard(e);
    if (!p) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drawing.current = [p];
    strokes.current.push(drawing.current);
    setDrawn(strokes.current.length);
    paint();
  };
  const move = (e: React.PointerEvent) => {
    if (!drawing.current) return;
    const p = toCard(e);
    if (p) drawing.current.push(p);
    paint();
  };
  const up = () => {
    drawing.current = null;
  };
  const undo = () => {
    strokes.current.pop();
    setDrawn(strokes.current.length);
    paint();
  };
  const paint = () => {
    const c = ink.current;
    if (c) redraw(c.getContext("2d"), strokes.current, c.width, c.height);
  };

  const exportBlob = async (): Promise<Blob | null> => {
    const logo = await loadLogo();
    // (a moderator, signed in at /admin: just the card, straight, no concrete and no logo, for the game's own posts)
    if (polaroid && legacy.get().admin) {
      const card = polaroidCard(img, strokes.current);
      return new Promise((resolve) => card.toBlob(resolve, "image/png"));
    }
    const canvas = polaroid ? await composePolaroid(img, strokes.current, TILT) : plainWithMark(img);
    if (logo) stampLogo(canvas.getContext("2d")!, logo, canvas.width, canvas.height);
    return new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  };
  const name = () => `sesh-foto-${new Date(state.at).toISOString().slice(0, 19).replace(/[:T]/g, "-")}.png`;
  const download = async () => {
    const blob = await exportBlob();
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name();
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    track("clip_download", { kind: "photo", id: state.at });
    questAction("photoShare");
  };
  const canShare = typeof navigator !== "undefined" && typeof navigator.canShare === "function";
  const share = async () => {
    setNote(null);
    const blob = await exportBlob();
    if (!blob) return;
    const file = new File([blob], name(), { type: "image/png" });
    try {
      if (!navigator.canShare({ files: [file] })) throw new Error("no");
      await navigator.share({ files: [file], title: "SESH", text: "Mi foto en SESH" });
      track("clip_share", { kind: "photo", id: state.at });
      questAction("photoShare");
    } catch (e) {
      if ((e as Error).name !== "AbortError") setNote("No se pudo compartir. Bajala y compartila desde tu galería.");
    }
  };

  return (
    <div data-pad-menu role="dialog" aria-modal="true" aria-label="Tu foto" className="pointer-events-auto fixed inset-0 z-40 flex flex-col items-center justify-between overflow-hidden bg-[#5e5a57] bg-[url(/concrete.png)] bg-[length:400px_400px] px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-[max(1.25rem,env(safe-area-inset-top))]">
      <div className="relative flex min-h-0 w-full flex-1 items-center justify-center">
        <div
          ref={card}
          className={cn("relative touch-none", polaroid ? "bg-[#fbf7ef] shadow-[3px_4px_3px_rgba(0,0,0,0.55)]" : "shadow-[3px_4px_3px_rgba(0,0,0,0.55)]")}
          style={{ width: cardW, height: cardH, transform: polaroid ? `rotate(${TILT}deg)` : undefined }}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
        >
          <div
            className="absolute overflow-hidden"
            style={polaroid ? { left: cardW * (BORDER / (1 + 2 * BORDER)), top: cardW * (BORDER / (1 + 2 * BORDER)), width: cardW / (1 + 2 * BORDER), height: cardW / (1 + 2 * BORDER) } : { inset: 0 }}
          >
            <canvas ref={shot} className="size-full" aria-label="La foto" />
            {polaroid ? <div key={state.at} className="photo-develop absolute inset-0 bg-[#fbf7ef]" aria-hidden="true" /> : null}
          </div>
          {polaroid ? <canvas ref={ink} className="pointer-events-none absolute inset-0 size-full" aria-hidden="true" /> : null}
        </div>
        {drawn > 0 ? (
          <button
            type="button"
            onClick={undo}
            className="absolute flex size-11 items-center justify-center rounded-full border-[3px] border-ink bg-[#f6f4ea] text-ink shadow-[2px_2px_0_0_var(--ink)] active:scale-95"
            style={{ left: `calc(50% + ${cardW / 2}px - 1.25rem)`, top: `calc(50% - ${cardH / 2}px - 1.75rem)` }}
            aria-label="Deshacer el último trazo"
            title="Deshacer"
          >
            <ArrowCounterClockwise className="size-6" weight="bold" aria-hidden="true" />
          </button>
        ) : null}
      </div>
      <div className="grid w-full max-w-md shrink-0 grid-cols-2 gap-2 pt-4">
        <PixelButton onClick={() => void download()} className="flex-row gap-2">
          <Download className="size-4" aria-hidden="true" />
          Descargar
        </PixelButton>
        {canShare ? (
          <PixelButton tone="accent" onClick={() => void share()} className="flex-row gap-2">
            <Share2 className="size-4" aria-hidden="true" />
            Compartir
          </PixelButton>
        ) : (
          <span />
        )}
        <PixelButton tone="paper" onClick={() => photo.edit()} className="flex-row gap-2">
          <Pencil className="size-4" aria-hidden="true" />
          Editar
        </PixelButton>
        <PixelButton tone="paper" onClick={guard.ask} className="flex-row gap-2">
          <Trash2 className="size-4" aria-hidden="true" />
          Descartar
        </PixelButton>
        {note ? <p className="col-span-2 text-sm text-[#ffd0c8]">{note}</p> : null}
      </div>
      {guard.dialog}
    </div>
  );
}

/** The marker's strokes on a canvas the card's size (points 0..1 of the card). */
function redraw(ctx: CanvasRenderingContext2D | null, strokes: Stroke[], w: number, h: number): void {
  if (!ctx) return;
  ctx.clearRect(0, 0, w, h);
  drawStrokes(ctx, strokes, w, h);
}
function drawStrokes(ctx: CanvasRenderingContext2D, strokes: Stroke[], w: number, h: number): void {
  ctx.save();
  ctx.strokeStyle = "rgba(20,18,24,0.94)";
  ctx.fillStyle = "rgba(20,18,24,0.94)";
  ctx.lineWidth = Math.max(2, w * MARKER);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const s of strokes) {
    if (s.length === 1) {
      ctx.beginPath();
      ctx.arc(s[0]!.x * w, s[0]!.y * h, ctx.lineWidth / 2, 0, Math.PI * 2);
      ctx.fill();
      continue;
    }
    ctx.beginPath();
    ctx.moveTo(s[0]!.x * w, s[0]!.y * h);
    for (let i = 1; i < s.length - 1; i++) {
      const mx = ((s[i]!.x + s[i + 1]!.x) / 2) * w;
      const my = ((s[i]!.y + s[i + 1]!.y) / 2) * h;
      ctx.quadraticCurveTo(s[i]!.x * w, s[i]!.y * h, mx, my);
    }
    ctx.lineTo(s[s.length - 1]!.x * w, s[s.length - 1]!.y * h);
    ctx.stroke();
  }
  ctx.restore();
}

/** The download of a Polaroid: the card (with the marker) tilted on the concrete, 1080 x 1350. */
async function composePolaroid(img: HTMLCanvasElement, strokes: Stroke[], TILT: number): Promise<HTMLCanvasElement> {
  const W = 1080;
  const H = 1350;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d")!;
  const tile = await loadConcrete();
  ctx.fillStyle = "#5e5a57";
  ctx.fillRect(0, 0, W, H);
  if (tile) {
    const pattern = ctx.createPattern(tile, "repeat");
    if (pattern) {
      ctx.fillStyle = pattern;
      ctx.fillRect(0, 0, W, H);
    }
  }
  const cardW = W * 0.8;
  const side = cardW / (1 + 2 * BORDER);
  const cardH = side * (1 + BORDER + BOTTOM);
  ctx.save();
  ctx.translate(W / 2, H * 0.46);
  ctx.rotate((TILT * Math.PI) / 180);
  // A short, hard shadow: the card lying on the concrete, not floating over it.
  ctx.shadowColor = "rgba(0,0,0,0.55)";
  ctx.shadowBlur = 7;
  ctx.shadowOffsetX = 6;
  ctx.shadowOffsetY = 8;
  ctx.fillStyle = "#fbf7ef";
  ctx.fillRect(-cardW / 2, -cardH / 2, cardW, cardH);
  ctx.shadowColor = "transparent";
  const b = side * BORDER;
  ctx.drawImage(img, -cardW / 2 + b, -cardH / 2 + b, side, side);
  ctx.translate(-cardW / 2, -cardH / 2);
  drawStrokes(ctx, strokes, cardW, cardH);
  ctx.restore();
  return c;
}

/** Just the Polaroid card (with the marker), straight, nothing around it: a moderator's download. */
function polaroidCard(img: HTMLCanvasElement, strokes: Stroke[]): HTMLCanvasElement {
  const side = Math.max(img.width, 1080);
  const cardW = Math.round(side * (1 + 2 * BORDER));
  const cardH = Math.round(side * (1 + BORDER + BOTTOM));
  const c = document.createElement("canvas");
  c.width = cardW;
  c.height = cardH;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#fbf7ef";
  ctx.fillRect(0, 0, cardW, cardH);
  const b = side * BORDER;
  ctx.drawImage(img, b, b, side, side);
  drawStrokes(ctx, strokes, cardW, cardH);
  return c;
}

/** The download of a plain photo: the picture as it is. */
function plainWithMark(img: HTMLCanvasElement): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = img.width;
  c.height = img.height;
  c.getContext("2d")!.drawImage(img, 0, 0);
  return c;
}
