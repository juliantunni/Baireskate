"use client";

import type { StickMove, Tip } from "@/lib/quests/types";

const R = 17;
const C = 22;

/** One stick (or the gesture zone), drawn: its ring, and the thumb's path from the centre (an arrow; a dot where it's held; rings for a tap). */
function StickDrawing({ move }: { move: StickMove }) {
  const pts = move.path.map(([x, y]) => [C + x * R, C + y * R] as const);
  const end = pts[pts.length - 1]!;
  const prev = pts[pts.length - 2];
  const d = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
  // The arrowhead, pointing along the last stretch.
  const angle = prev ? Math.atan2(end[1] - prev[1], end[0] - prev[0]) : 0;
  const head = (a: number) => `${(end[0] - Math.cos(angle + a) * 6).toFixed(1)} ${(end[1] - Math.sin(angle + a) * 6).toFixed(1)}`;
  return (
    <figure className="flex flex-col items-center gap-0.5">
      <svg viewBox="0 0 44 44" className="size-11" aria-hidden="true">
        <circle cx={C} cy={C} r={R + 3} className="fill-card stroke-ink" strokeWidth={2} />
        <circle cx={C} cy={C} r={3} className="fill-ink/40" />
        {pts.length > 1 ? <path d={d} fill="none" className="stroke-primary" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" /> : null}
        {prev ? <path d={`M${head(0.5)} L${end[0].toFixed(1)} ${end[1].toFixed(1)} L${head(-0.5)}`} fill="none" className="stroke-primary" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" /> : null}
        {move.hold ? <circle cx={end[0]} cy={end[1]} r={5} className="fill-accent stroke-ink" strokeWidth={1.5} /> : null}
        {move.tap ? (
          <>
            <circle cx={end[0]} cy={end[1]} r={11} fill="none" className="stroke-primary" strokeWidth={2} strokeDasharray="3 3" />
            <circle cx={end[0]} cy={end[1]} r={5} className="fill-primary stroke-ink" strokeWidth={1.5} />
          </>
        ) : null}
      </svg>
      <figcaption className="font-display text-[10px] uppercase leading-none text-muted-foreground">
        {move.label ?? ""} · {move.stick === "izq" ? "stick" : "zona der."}
      </figcaption>
    </figure>
  );
}

/** How to do something: the stick moves drawn, and the keys on a keyboard. `text` shows the words too. */
export function StickTip({ tip, text = false }: { tip: Tip; text?: boolean }) {
  const moves = tip.moves ?? [];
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
      {tip.keys ? <p className="font-display text-[10px] uppercase leading-tight text-muted-foreground">Teclado: {tip.keys}</p> : null}
    </div>
  );
}
