"use client";

import { L, english } from "@/lib/i18n";
import { useHydrated } from "@/lib/use-lang";
import { useEffect, useRef, useState, useSyncExternalStore, type PointerEvent } from "react";
import { LEVEL } from "@/lib/skate/level";
import { learned } from "@/lib/progress/learned";
import { npc } from "@/lib/quests/npc";
import { quests } from "@/lib/quests/tracker";
import type { StickMove } from "@/lib/quests/types";
import { sfx } from "@/lib/skate/audio/sfx";
import { controls } from "@/lib/skate/input";
import { pushHint } from "@/lib/skate/push-hint";
import { isTap } from "@/lib/skate/double-tap";
import { radialMenu, tapTargets } from "@/lib/skate/screen-anchor";
import { cn } from "@/lib/utils";
import { StickDrawing } from "./stick-tip";
import { useHud } from "./use-hud";
import { by, flick, hook } from "@/lib/skate/device-words";
import { forDevice, useDevice } from "@/lib/skate/input-device";

/** How far a drag reads as a full stick push, in CSS px. */
const TRAVEL = 54;
/** A tap: let go this soon, having moved less than this. */
const TRAIL_MS = 320;
/** The "tap here" hint goes once you've pushed off this many times. */
const HINT_TAPS = 3;
/** Then, until the first trick is landed: the ollie, drawn. */
const FIRST_TRICK: StickMove = { stick: "der", path: [[0, 0.6], [0, -1]] };
const NONE: readonly string[] = [];

interface Pt {
  x: number;
  y: number;
  t: number;
}

/** The first things to do, over the zone. */
const TO_PUSH = L(by("tocá", "apretá W o hacé click", "apretá %push%"), by("tap", "press W or click", "press %push%"));
const PUSH_HINT = L(by("Tocá para avanzar", "W o click para avanzar", "%push% para avanzar"), by("Tap to roll", "W or click to roll", "%push% to roll"));
const OLLIE_HINT = L(by("Ollie: deslizá para arriba", "Ollie: click y arrastrá para arriba", "Ollie: stick derecho para arriba"), by("Ollie: swipe up", "Ollie: click and drag up", "Ollie: right stick up"));

/**
 * The right side of the screen, for everything the right thumb does (no stick,
 * no buttons): wherever you put your thumb down is the stick's centre.
 * - Tap: push (tap again and again for speed). Tap as you land on, or roll up
 *   to, a rail, a ledge or a coping: grind, slide or stall (it holds for you;
 *   tap again to let go).
 * - Slide and let go: flicks for tricks, as before (up: ollie; diagonals: flips…).
 * - Hold down / up: manual / nose manual. Hold a direction in the air: grab.
 * At the start of every session it pulses until you've pushed off a few times; then, for someone who
 * hasn't landed a trick yet, it shows the ollie (a quest's own drawing takes over once there is one).
 */
export function GestureZone({ active }: { active: boolean }) {
  const { phase, onFoot } = useHud();
  const tricks = useSyncExternalStore(learned.subscribe, learned.get, () => NONE);
  const following = useSyncExternalStore(quests.subscribe, () => quests.get().active !== null, () => false);
  const talking = useSyncExternalStore(npc.subscribe, () => npc.get().dialog !== null, () => false);
  const device = useDevice();
  // (the server draws it in Spanish: in English, only once in the browser)
  const hydrated = useHydrated();
  const [origin, setOrigin] = useState<{ x: number; y: number } | null>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const [trail, setTrail] = useState<Pt[]>([]);
  const [taps, setTaps] = useState(0);
  const down = useRef<{ x: number; y: number; t: number; far: number; id: number } | null>(null);
  const zone = useRef<HTMLDivElement>(null);
  const lastPhase = useRef(phase);

  // A new session: the hint again.
  useEffect(() => {
    if (phase === "playing" && (lastPhase.current === "intro" || lastPhase.current === "over")) setTaps(0);
    lastPhase.current = phase;
  }, [phase]);

  useEffect(() => {
    if (active) return;
    if (down.current) controls.flickEnd();
    down.current = null;
    setOrigin(null);
    setTrail([]);
  }, [active]);

  const local = (event: PointerEvent<HTMLDivElement>) => {
    const r = zone.current!.getBoundingClientRect();
    return { x: event.clientX - r.left, y: event.clientY - r.top };
  };

  const track = (event: PointerEvent<HTMLDivElement>) => {
    const d = down.current;
    if (!d || event.pointerId !== d.id) return;
    const dx = event.clientX - d.x;
    const dy = event.clientY - d.y;
    const distance = Math.hypot(dx, dy);
    d.far = Math.max(d.far, distance);
    const scale = distance > TRAVEL ? TRAVEL / distance : 1;
    const x = dx * scale;
    const y = dy * scale;
    setKnob({ x, y });
    const now = performance.now();
    setTrail((points) => [...points.filter((p) => now - p.t < TRAIL_MS), { x, y, t: now }]);
    controls.flickMove(x / TRAVEL, y / TRAVEL, dx / TRAVEL, dy / TRAVEL);
  };

  const release = (event: PointerEvent<HTMLDivElement>) => {
    const d = down.current;
    if (!d || event.pointerId !== d.id) return;
    down.current = null;
    controls.flickEnd();
    if (isTap(event.timeStamp - d.t, d.far)) {
      // On someone standing over the zone (a regular's bubble, another player, yourself twice): that, not a push.
      const view = document.querySelector("main canvas")?.getBoundingClientRect();
      const at = { x: event.clientX - (view?.left ?? 0), y: event.clientY - (view?.top ?? 0) };
      if (!tapTargets.self?.(at, event.timeStamp, true) && !tapTargets.pick?.(at, event.timeStamp)) {
        radialMenu.set(false);
        controls.tap();
        if (phase === "playing") setTaps((n) => n + 1);
      }
    }
    setOrigin(null);
    setKnob({ x: 0, y: 0 });
    setTimeout(() => setTrail([]), 200);
  };

  // On a computer W pushes too, and a joystick's button: it counts for the hint.
  useEffect(() => {
    if (phase !== "playing") return;
    const onKey = (event: KeyboardEvent) => {
      if (event.repeat || (event.code !== "KeyW" && event.code !== "ArrowUp" && event.code !== "PadKick")) return;
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
      setTaps((n) => n + 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase]);

  const half = TRAVEL + 10;
  const path = trail.map((p) => `${(half + p.x).toFixed(1)},${(half + p.y).toFixed(1)}`).join(" ");
  const hint = active && phase === "playing" && taps < HINT_TAPS;
  useEffect(() => {
    pushHint.set(hint);
    return () => pushHint.set(false);
  }, [hint]);
  // (on a level nothing learned is kept: it would never go)
  const trickHint = !LEVEL && active && phase === "playing" && !hint && !origin && !onFoot && !following && !talking && tricks.length === 0;

  return (
    <div
      ref={zone}
      data-gesture-zone
      role="presentation"
      onPointerDown={(event) => {
        if (!active || down.current) return;
        sfx.unlock();
        zone.current!.setPointerCapture(event.pointerId);
        down.current = { x: event.clientX, y: event.clientY, t: event.timeStamp, far: 0, id: event.pointerId };
        setOrigin(local(event));
        setKnob({ x: 0, y: 0 });
        setTrail([]);
        controls.flickBegin();
      }}
      onPointerMove={track}
      onPointerUp={release}
      onPointerCancel={release}
      className="pointer-events-auto absolute bottom-0 right-0 top-[38%] w-[48%] touch-none select-none"
    >
      {hint ? (
        <div aria-hidden="true" className="pointer-events-none absolute bottom-[18%] left-1/2 flex w-40 max-w-full -translate-x-1/2 flex-col items-center gap-3 text-center">
          {/* (the thumb's spot only on a touch screen; on a computer, just the words) */}
          {device === "touch" ? (
            <span className="relative flex size-24 items-center justify-center">
              <span className="tap-ripple absolute inset-0 rounded-full border-[3px] border-card" />
              <span className="tap-ripple absolute inset-0 rounded-full border-[3px] border-card [animation-delay:0.6s]" />
              <span className="size-10 rounded-full border-[3px] border-ink bg-card/90 shadow-[2px_2px_0_0_var(--ink)]" />
            </span>
          ) : null}
          <span className="hud-ink font-display text-sm uppercase text-card">{forDevice(PUSH_HINT, device)}</span>
        </div>
      ) : null}
      {trickHint ? (
        <div aria-hidden="true" className="pointer-events-none absolute bottom-[18%] left-1/2 flex w-40 max-w-full -translate-x-1/2 flex-col items-center gap-2 text-center">
          <StickDrawing move={FIRST_TRICK} size="size-24" caption={false} />
          <span className="hud-ink font-display text-sm uppercase leading-tight text-card">{forDevice(OLLIE_HINT, device)}</span>
        </div>
      ) : null}
      {origin ? (
        <div aria-hidden="true" className="pointer-events-none absolute" style={{ left: origin.x - half, top: origin.y - half, width: half * 2, height: half * 2 }}>
          <span className="absolute inset-[10px] rounded-full border-2 border-dashed border-card/60" />
          {trail.length > 1 ? (
            <svg className="absolute inset-0 size-full overflow-visible" viewBox={`0 0 ${half * 2} ${half * 2}`}>
              <polyline points={path} fill="none" stroke="var(--ink)" strokeWidth={14} strokeLinecap="round" strokeLinejoin="round" opacity={0.25} />
              <polyline points={path} fill="none" stroke="var(--primary)" strokeWidth={8} strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          ) : null}
          <span
            className={cn("absolute left-1/2 top-1/2 -ml-6 -mt-6 size-12 rounded-full border-[3px] border-ink bg-card/80")}
            style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }}
          />
        </div>
      ) : null}
      <span className="sr-only">
        {!hydrated ? null : english
          ? `Gesture zone: ${forDevice(TO_PUSH, device)} to push; ${forDevice(hook, device)} at a rail, a ledge or a coping to grind or stall; ${forDevice(flick, device)} and let go for tricks; hold down or up for a manual or nose manual; in the air hold a direction for a grab.`
          : `Zona de gestos: ${forDevice(TO_PUSH, device)} para empujar; ${forDevice(hook, device)} al llegar a una baranda, un cantero o un coping para grindar o hacer un stall; ${forDevice(flick, device)} y soltá para los trucos; mantené abajo o arriba para manual o nose manual; en el aire mantené una dirección para un grab.`}
      </span>
    </div>
  );
}
