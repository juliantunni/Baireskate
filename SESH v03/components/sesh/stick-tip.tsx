"use client";

import { useSyncExternalStore } from "react";
import type { StickMove, Tip } from "@/lib/quests/types";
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

const R = 24;
const C = 32;
/** One loop of the thumb's move: there, a pause, back to the start. */
const LOOP_S = 1.8;

/**
 * One stick (or the gesture zone), drawn: its ring, the way to go (a faint track with an arrowhead), and a
 * thumb that does the move over and over: slides along and lets go, stays put where it's held, or taps.
 */
export function StickDrawing({ move, size = "size-16", caption = true }: { move: StickMove; size?: string; caption?: boolean }) {
  const pts = move.path.map(([x, y]) => [C + x * R, C + y * R] as const);
  const start = pts[0]!;
  const end = pts[pts.length - 1]!;
  const prev = pts[pts.length - 2];
  const d = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
  // The arrowhead, pointing along the last stretch.
  const angle = prev ? Math.atan2(end[1] - prev[1], end[0] - prev[0]) : 0;
  const head = (a: number) => `${(end[0] - Math.cos(angle + a) * 8).toFixed(1)} ${(end[1] - Math.sin(angle + a) * 8).toFixed(1)}`;
  const moves = pts.length > 1;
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
      {caption ? (
        <figcaption className="font-display text-[11px] uppercase leading-none text-muted-foreground">
          {move.label ?? ""} · {move.stick === "izq" ? "izquierda" : "derecha"}
        </figcaption>
      ) : null}
    </figure>
  );
}

/** How to do something: the stick moves drawn, and the keys on a keyboard. `text` shows the words too. */
export function StickTip({ tip: given, text = false }: { tip: Tip; text?: boolean }) {
  const goofy = useSyncExternalStore(prefs.subscribe, prefs.get, () => DEFAULT_PREFS).stance === "goofy";
  const sideways = (given.moves ?? []).some((m) => m.stick === "der" && m.path.some(([x]) => Math.abs(x) > 0.2));
  const tip: Tip = goofy ? { ...given, moves: given.moves?.map(goofyMove), text: sideways ? goofyText(given.text) : given.text } : given;
  const moves = byHand(tip.moves ?? []);
  const label = moves.map((m) => `${m.label ?? ""} ${m.stick === "izq" ? "con el stick izquierdo" : "en la zona derecha"}${m.tap ? ", un toque" : m.hold ? ", mantenido" : ""}`).join("; ");
  return (
    <div className="flex flex-col gap-1">
      {text ? <p className="text-base font-medium leading-snug">{tip.text}</p> : null}
      {moves.length ? (
        <div className="flex flex-wrap items-end gap-2" role="img" aria-label={label}>
          {moves.map((m, i) => (
            <StickDrawing key={i} move={m} />
          ))}
        </div>
      ) : null}
      {tip.keys ? <p className="font-display text-[11px] uppercase leading-tight text-muted-foreground">En la compu: {tip.keys}</p> : null}
    </div>
  );
}
