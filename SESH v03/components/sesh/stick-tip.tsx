"use client";

import { useSyncExternalStore } from "react";
import type { StickMove, Tip } from "@/lib/quests/types";
import { forDevice, useDevice, type Device } from "@/lib/skate/input-device";
import { DEFAULT_PREFS, prefs } from "@/lib/skate/prefs";

/** A goofy rider does the right stick's moves mirrored (the game reads it so): left and right swap. */
export function goofyMove(move: StickMove): StickMove {
  return move.stick === "der" ? { ...move, path: move.path.map(([x, y]) => [-x, y] as const) } : move;
}

/** As the hands are: the left stick's drawings to the left, the right one's to the right (each hand's in order). */
export function byHand(moves: readonly StickMove[]): StickMove[] {
  return [...moves.filter((m) => m.stick === "izq"), ...moves.filter((m) => m.stick === "der")];
}

/** The words of a tip whose right-stick moves go to a side: "a la izquierda" and "a la derecha" swap for goofy. */
function goofyText(text: string): string {
  return text.replace(/(a|por|desde) la (izquierda|derecha)/g, (_, pre: string, side: string) => `${pre} la ${side === "izquierda" ? "derecha" : "izquierda"}`);
}

/** A move's name as you do it: a tap is a click, or the stick pressed in. */
export function moveLabel(move: StickMove, device: Device): string {
  if (move.tap && device !== "touch") return device === "keys" ? "Click" : "R3";
  return move.label ?? "";
}

/** What does it, under its drawing. */
const HAND: Record<Device, Record<StickMove["stick"], string>> = {
  touch: { izq: "izquierda", der: "derecha" },
  keys: { izq: "teclado", der: "click izq." },
  pad: { izq: "stick izq.", der: "stick der." },
};
const HAND_SAID: Record<Device, Record<StickMove["stick"], string>> = {
  touch: { izq: "con el stick izquierdo", der: "en la zona derecha" },
  keys: { izq: "con el teclado", der: "arrastrando con el click izquierdo" },
  pad: { izq: "con el stick izquierdo", der: "con el stick derecho" },
};

/** The keys that make a left stick's move (W A S D: the arrows do the same). */
function keysOf(move: StickMove): Set<string> {
  const on = new Set<string>();
  for (const [x, y] of move.path) {
    if (x < -0.5) on.add("A");
    if (x > 0.5) on.add("D");
    // (a turn's drawn round the stick: with the keys it's just to the sides)
    if (y < -0.5 && !move.path.some(([px]) => Math.abs(px) > 0.5)) on.add("W");
    if (y > 0.5) on.add("S");
  }
  return on;
}

/** W A S D, the ones to press lit. */
function KeysDrawing({ move, size }: { move: StickMove; size: string }) {
  const on = keysOf(move);
  return (
    <svg viewBox="0 0 64 64" className={size} aria-hidden="true">
      {([["W", 23, 12], ["A", 3, 32], ["S", 23, 32], ["D", 43, 32]] as const).map(([key, x, y]) => (
        <g key={key}>
          <rect x={x} y={y} width={18} height={18} rx={4} className={on.has(key) ? "fill-primary stroke-ink" : "fill-card stroke-ink"} strokeWidth={2.5}>
            {on.has(key) ? <animate attributeName="opacity" values="1;0.55;1" dur={`${LOOP_S * 0.7}s`} repeatCount="indefinite" /> : null}
          </rect>
          <text x={x + 9} y={y + 13} textAnchor="middle" className={on.has(key) ? "fill-primary-foreground font-display" : "fill-ink/60 font-display"} fontSize={10}>
            {key}
          </text>
        </g>
      ))}
    </svg>
  );
}

const R = 24;
const C = 32;
/** One loop of the thumb's move: there, a pause, back to the start. */
const LOOP_S = 1.8;

/**
 * One stick (or the gesture zone), drawn: its ring, the way to go (a faint track with an arrowhead), and a
 * thumb that does the move over and over: slides along and lets go, stays put where it's held, or taps.
 */
export function StickDrawing({ move, size = "size-16", caption = true }: { move: StickMove; size?: string; caption?: boolean }) {
  const device = useDevice();
  const pts = move.path.map(([x, y]) => [C + x * R, C + y * R] as const);
  const start = pts[0]!;
  const end = pts[pts.length - 1]!;
  const prev = pts[pts.length - 2];
  const d = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
  // The arrowhead, pointing along the last stretch.
  const angle = prev ? Math.atan2(end[1] - prev[1], end[0] - prev[0]) : 0;
  const head = (a: number) => `${(end[0] - Math.cos(angle + a) * 8).toFixed(1)} ${(end[1] - Math.sin(angle + a) * 8).toFixed(1)}`;
  const moves = pts.length > 1;
  const legend = caption ? (
    <figcaption className="font-display text-[11px] uppercase leading-none text-muted-foreground">
      {moveLabel(move, device)} · {HAND[device][move.stick]}
    </figcaption>
  ) : null;
  // (on a computer the left stick is the keys)
  if (device === "keys" && move.stick === "izq")
    return (
      <figure className="flex flex-col items-center gap-1">
        <KeysDrawing move={move} size={size} />
        {legend}
      </figure>
    );
  return (
    <figure className="flex flex-col items-center gap-1">
      <svg viewBox="0 0 64 64" className={size} aria-hidden="true">
        <circle cx={C} cy={C} r={R + 5} className="fill-card stroke-ink" strokeWidth={2.5} />
        <circle cx={C} cy={C} r={R - 6} fill="none" className="stroke-ink/15" strokeWidth={1.5} strokeDasharray="3 3" />
        {moves ? (
          <>
            <path d={d} fill="none" className="stroke-primary/35" strokeWidth={7} strokeLinecap="round" strokeLinejoin="round" />
            <path d={`M${head(0.55)} L${end[0].toFixed(1)} ${end[1].toFixed(1)} L${head(-0.55)}`} fill="none" className="stroke-primary" strokeWidth={3.5} strokeLinecap="round" strokeLinejoin="round" />
          </>
        ) : null}
        {move.tap ? (
          <circle cx={end[0]} cy={end[1]} r={9} fill="none" className="stroke-primary" strokeWidth={2.5}>
            <animate attributeName="r" values="7;17;17" keyTimes="0;0.6;1" dur={`${LOOP_S * 0.6}s`} repeatCount="indefinite" />
            <animate attributeName="opacity" values="1;0;0" keyTimes="0;0.6;1" dur={`${LOOP_S * 0.6}s`} repeatCount="indefinite" />
          </circle>
        ) : null}
        {/* The thumb. */}
        <g>
          <circle cx={0} cy={0} r={7.5} className={move.hold ? "fill-accent stroke-ink" : "fill-ink/85 stroke-card"} strokeWidth={2} />
          {moves ? (
            <animateMotion
              path={d}
              dur={`${LOOP_S}s`}
              repeatCount="indefinite"
              keyPoints={move.hold ? "0;1;1" : "0;1;1;0"}
              keyTimes={move.hold ? "0;0.4;1" : "0;0.35;0.7;1"}
              calcMode="linear"
            />
          ) : (
            <animateMotion path={`M${start[0]} ${start[1]} L${start[0]} ${start[1]}`} dur="1s" repeatCount="indefinite" />
          )}
        </g>
      </svg>
      {legend}
    </figure>
  );
}

/** How to do something, with what you're playing with: the moves drawn. `text` shows the words too. */
export function StickTip({ tip: given, text = false }: { tip: Tip; text?: boolean }) {
  const goofy = useSyncExternalStore(prefs.subscribe, prefs.get, () => DEFAULT_PREFS).stance === "goofy";
  const device = useDevice();
  const sideways = (given.moves ?? []).some((m) => m.stick === "der" && m.path.some(([x]) => Math.abs(x) > 0.2));
  const tip: Tip = goofy ? { ...given, moves: given.moves?.map(goofyMove), text: sideways ? goofyText(given.text) : given.text } : given;
  const moves = byHand(tip.moves ?? []);
  const label = moves.map((m) => `${moveLabel(m, device)} ${HAND_SAID[device][m.stick]}${m.tap ? ", un toque" : m.hold ? ", mantenido" : ""}`).join("; ");
  return (
    <div className="flex flex-col gap-1">
      {text ? <p className="text-base font-medium leading-snug">{forDevice(tip.text, device)}</p> : null}
      {moves.length ? (
        <div className="flex flex-wrap items-end gap-2" role="img" aria-label={label}>
          {moves.map((m, i) => (
            <StickDrawing key={i} move={m} />
          ))}
        </div>
      ) : null}
    </div>
  );
}
