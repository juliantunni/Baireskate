"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowCounterClockwise, ArrowUpRight, Circle, Highlighter, PencilSimple } from "@phosphor-icons/react";
import type { Drawing } from "@/lib/glossary/editor";
import { MARKS_MAX, MARK_COLORS, MARK_POINTS_MAX, MARK_UNIT, drawMarks, type Mark, type MarkTool } from "@/lib/glossary/marks";
import { cn } from "@/lib/utils";
import { PixelButton } from "./ui/pixel";

const TOOLS: readonly { id: MarkTool; name: string; Icon: typeof Circle }[] = [
  { id: "flecha", name: "Flecha", Icon: ArrowUpRight },
  { id: "circulo", name: "Círculo", Icon: Circle },
  { id: "lapiz", name: "Lápiz", Icon: PencilSimple },
  { id: "resaltador", name: "Resaltador", Icon: Highlighter },
];
const COLOR_NAMES = ["Naranja", "Crema", "Negro", "Rojo", "Celeste"];
/** The least a drag has to go to be an arrow or a circle (a tap by mistake isn't one). */
const MIN_DRAG = 15;

/** Drawing on a dictionary picture: arrows, circles, the pencil and the highlighter, each undone on its own. */
export function GlossaryDraw({ drawing, onDone, onCancel, busy }: { drawing: Drawing; onDone: (marks: Mark[]) => void; onCancel: () => void; busy: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [marks, setMarks] = useState<Mark[]>(drawing.marks);
  const [tool, setTool] = useState<MarkTool>("flecha");
  const [color, setColor] = useState<string>(MARK_COLORS[0]);
  const now = useRef<{ mark: Mark; pointer: number } | null>(null);
  const { image } = drawing;

  const paint = () => {
    const c = canvas.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx) return;
    ctx.drawImage(image, 0, 0, c.width, c.height);
    drawMarks(ctx, now.current ? [...marks, now.current.mark] : marks, c.width);
  };
  useEffect(paint);

  const undo = () => setMarks((m) => m.slice(0, -1));
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "KeyZ" || !(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      undo();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  const at = (e: React.PointerEvent<HTMLCanvasElement>): [number, number] => {
    const r = e.currentTarget.getBoundingClientRect();
    const k = MARK_UNIT / r.width;
    const top = (MARK_UNIT * image.height) / image.width;
    return [Math.round(Math.min(MARK_UNIT, Math.max(0, (e.clientX - r.left) * k))), Math.round(Math.min(top, Math.max(0, (e.clientY - r.top) * k)))];
  };
  const down = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (busy || now.current || marks.length >= MARKS_MAX) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    now.current = { pointer: e.pointerId, mark: { t: tool, c: color, p: at(e) } };
    paint();
  };
  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (now.current?.pointer !== e.pointerId) return;
    const { mark } = now.current;
    const [x, y] = at(e);
    if (mark.t === "flecha" || mark.t === "circulo") mark.p = [mark.p[0]!, mark.p[1]!, x, y];
    else if (mark.p.length < MARK_POINTS_MAX && Math.hypot(x - mark.p.at(-2)!, y - mark.p.at(-1)!) >= 4) mark.p.push(x, y);
    paint();
  };
  const up = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (now.current?.pointer !== e.pointerId) return;
    const { mark } = now.current;
    now.current = null;
    const [x0, y0, x1 = x0, y1 = y0] = mark.p as [number, number, number?, number?];
    if ((mark.t === "flecha" || mark.t === "circulo") && Math.hypot(x1 - x0, y1 - y0) < MIN_DRAG) paint();
    else setMarks([...marks, mark]);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col items-center gap-3 short:flex-row">
      <div className="flex min-h-0 w-full min-w-0 flex-1 items-center justify-center short:h-full">
        <canvas
          ref={canvas}
          width={image.width}
          height={image.height}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          className="max-h-[calc(100dvh-19.5rem)] w-auto max-w-full cursor-crosshair touch-none rounded-md border-2 border-ink short:max-h-[calc(100dvh-5.5rem)]"
          aria-label="La foto: arrastrá para dibujar"
        />
      </div>
      <div className="flex w-full max-w-md shrink-0 flex-col gap-2 short:w-52">
        <div className="grid grid-cols-4 gap-1.5" role="radiogroup" aria-label="Con qué dibujar">
          {TOOLS.map(({ id, name, Icon }) => (
            <button key={id} type="button" role="radio" aria-checked={tool === id} aria-label={name} title={name} onClick={() => setTool(id)} className={cn("flex h-11 items-center justify-center rounded-lg border-[3px] border-ink", tool === id ? "bg-primary" : "bg-card")}>
              <Icon className="size-5" weight="bold" aria-hidden="true" />
            </button>
          ))}
        </div>
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex gap-1.5" role="radiogroup" aria-label="Color">
            {MARK_COLORS.map((c, i) => (
              <button key={c} type="button" role="radio" aria-checked={color === c} aria-label={COLOR_NAMES[i]} title={COLOR_NAMES[i]} onClick={() => setColor(c)} className={cn("tap-area relative size-8 rounded-full border-[3px] border-ink short:size-7", color === c && "outline-[3px] outline-offset-2 outline-primary")} style={{ background: c }} />
            ))}
          </div>
          <button type="button" onClick={undo} disabled={!marks.length} aria-label="Deshacer el último trazo" title="Deshacer" className="flex size-10 shrink-0 items-center justify-center rounded-lg border-[3px] border-ink bg-card disabled:opacity-40 short:size-8">
            <ArrowCounterClockwise className="size-5" weight="bold" aria-hidden="true" />
          </button>
        </div>
        <div className="grid grid-cols-2 gap-2 [&>button]:px-2">
          <PixelButton tone="paper" onClick={onCancel} disabled={busy}>
            {drawing.at === null ? "Descartar" : "Cancelar"}
          </PixelButton>
          <PixelButton onClick={() => onDone(marks)} disabled={busy}>
            {busy ? "Subiendo…" : "Usar foto"}
          </PixelButton>
        </div>
      </div>
    </div>
  );
}
