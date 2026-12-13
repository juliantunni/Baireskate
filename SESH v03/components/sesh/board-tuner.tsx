"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Check, Coins, Eraser, Pencil, Plus, Trash2, X } from "lucide-react";
import { legacy } from "@/lib/legacy/client";
import { BOARD_ART_H, BOARD_ART_W, BOARD_PRICE, DEFAULT_BOARD, MAX_BOARDS, type BoardDesign } from "@/lib/legacy/types";
import { cn } from "@/lib/utils";
import { ColorWheel } from "./color-wheel";
import { RiderPreview } from "./rider-preview";
import { GbcPanel, PanelTitle, PixelButton } from "./ui/pixel";
import { formatPoints } from "./use-hud";

type Side = "top" | "bottom";

/** Marker sizes, in picture pixels (the picture is BOARD_ART_W across the board's length). */
const SIZES = [
  { id: "fino", px: 3 },
  { id: "medio", px: 8 },
  { id: "grueso", px: 18 },
] as const;

/** The deck's outline seen from above, in picture pixels (drawing stays on the board). */
function outline(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const r = h / 2;
  ctx.beginPath();
  ctx.moveTo(r, 0);
  ctx.lineTo(w - r, 0);
  ctx.arc(w - r, r, r, -Math.PI / 2, Math.PI / 2);
  ctx.lineTo(r, h);
  ctx.arc(r, r, r, Math.PI / 2, (Math.PI * 3) / 2);
  ctx.closePath();
}

/** Black, white and (for a board part) its stock colour; the wheel does the rest. */
const BASICS = [
  { hex: "#141418", name: "Negro" },
  { hex: "#f4f2ec", name: "Blanco" },
];

function Swatches({ label, value, stock, onPick }: { label: string; value: string; stock?: string; onPick: (hex: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <fieldset className="flex flex-col gap-1">
      <legend className="mb-1 font-display text-[11px] uppercase leading-none text-muted-foreground">{label}</legend>
      <div className="flex flex-wrap gap-1">
        {[...BASICS, ...(stock ? [{ hex: stock, name: "Original" }] : [])].map((c) => (
          <button
            key={c.hex}
            type="button"
            aria-label={c.name}
            aria-pressed={value === c.hex}
            title={c.name}
            onClick={() => onPick(c.hex)}
            className={cn("size-6 rounded-lg border-2 border-ink", value === c.hex && "outline-3 outline-offset-1 outline-ink")}
            style={{ backgroundColor: c.hex }}
          />
        ))}
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Otro color"
          title="Otro color"
          className="relative size-6 overflow-hidden rounded-lg border-2 border-dashed border-ink"
          style={{ background: "conic-gradient(red, yellow, lime, cyan, blue, magenta, red)" }}
        />
        {open ? <ColorWheel value={value} title={label} onChange={onPick} onClose={() => setOpen(false)} /> : null}
      </div>
    </fieldset>
  );
}

/**
 * Tune your boards: pick one of your collection (or buy another), change the
 * deck's, grip's and wheels' colours, and draw on either side with a marker.
 * The one picked is the one you ride. Saved as you go.
 */
export function BoardTuner({ onClose }: { onClose: () => void }) {
  const view = useSyncExternalStore(legacy.subscribe, legacy.get, legacy.get);
  const active = view.boards.find((b) => b.id === view.activeBoard) ?? view.boards[0]!;
  const [draft, setDraft] = useState<BoardDesign>(active);
  const [side, setSide] = useState<Side>("top");
  const [ink, setInk] = useState<string>("#f4f2ec");
  const [size, setSize] = useState<number>(SIZES[1].px);
  const [erasing, setErasing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  // The drawing of each side (transparent where nothing's drawn), at picture size.
  const art = useRef<Record<Side, HTMLCanvasElement | null>>({ top: null, bottom: null });
  const last = useRef<{ x: number; y: number } | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Switching boards: start from the one picked.
  useEffect(() => {
    setDraft(active);
    // (only when another board is picked)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active.id]);

  /** Loads a side's drawing into its own canvas. */
  const loadArt = useCallback((which: Side, url: string | null) => {
    const c = document.createElement("canvas");
    c.width = BOARD_ART_W;
    c.height = BOARD_ART_H;
    art.current[which] = c;
    if (!url) return Promise.resolve();
    return new Promise<void>((resolve) => {
      const img = new Image();
      img.onload = () => {
        c.getContext("2d")?.drawImage(img, 0, 0, BOARD_ART_W, BOARD_ART_H);
        resolve();
      };
      img.onerror = () => resolve();
      img.src = url;
    });
  }, []);

  const paint = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.save();
    outline(ctx, canvas.width, canvas.height);
    ctx.clip();
    ctx.fillStyle = side === "top" ? draft.grip : draft.deck;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const drawing = art.current[side];
    if (drawing) ctx.drawImage(drawing, 0, 0);
    ctx.restore();
    outline(ctx, canvas.width, canvas.height);
    ctx.lineWidth = 3;
    ctx.strokeStyle = "#1c1a24";
    ctx.stroke();
    // The trucks' bolts, to show where nose and tail are.
    ctx.fillStyle = "rgba(255,255,255,0.35)";
    for (const x of [0.2, 0.8]) for (const dx of [-8, 8]) for (const dy of [-10, 10]) ctx.fillRect(x * canvas.width + dx - 2, canvas.height / 2 + dy - 2, 4, 4);
  }, [draft.deck, draft.grip, side]);

  useEffect(() => {
    let live = true;
    void Promise.all([loadArt("top", draft.top), loadArt("bottom", draft.bottom)]).then(() => live && paint());
    return () => {
      live = false;
    };
    // Reload the drawings only when the board changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft.id]);

  useEffect(paint, [paint]);

  const save = (next: BoardDesign) => {
    setDraft(next);
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      void legacy.saveBoard(next).then((why) => setMessage(why));
    }, 500);
  };

  useEffect(
    () => () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
    },
    [],
  );

  const toArt = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: ((event.clientX - rect.left) / rect.width) * BOARD_ART_W, y: ((event.clientY - rect.top) / rect.height) * BOARD_ART_H };
  };

  const stroke = (from: { x: number; y: number }, to: { x: number; y: number }) => {
    const drawing = art.current[side];
    const ctx = drawing?.getContext("2d");
    if (!ctx) return;
    ctx.save();
    outline(ctx, BOARD_ART_W, BOARD_ART_H);
    ctx.clip();
    ctx.globalCompositeOperation = erasing ? "destination-out" : "source-over";
    ctx.strokeStyle = ink;
    ctx.lineWidth = erasing ? size * 2 : size;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x + 0.01, to.y);
    ctx.stroke();
    ctx.restore();
    paint();
  };

  const endStroke = () => {
    if (!last.current) return;
    last.current = null;
    const drawing = art.current[side];
    if (!drawing) return;
    save({ ...draft, [side]: drawing.toDataURL("image/png") });
  };

  const clearSide = () => {
    const drawing = art.current[side];
    drawing?.getContext("2d")?.clearRect(0, 0, BOARD_ART_W, BOARD_ART_H);
    paint();
    save({ ...draft, [side]: null });
  };

  const buy = async () => {
    setMessage(null);
    const why = await legacy.buyBoard();
    setMessage(why);
  };

  const coins = view.coins ?? 0;

  // Esc (or a gamepad's B) closes it.
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      // The colour wheel on top closes first.
      if (document.querySelector("[data-color-wheel]")) return;
      event.stopPropagation();
      close.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  return (
    <div
      data-pad-menu
      className="pointer-events-auto absolute inset-0 z-30 flex items-center justify-center bg-ink/70 p-3"
      // A tap outside the panel closes it (not while the colour wheel is open over it).
      onClick={(event) => {
        if (event.target === event.currentTarget && !document.querySelector("[data-color-wheel]")) onClose();
      }}
    >
      <GbcPanel role="dialog" aria-modal="true" aria-labelledby="tuner-title" className="flex max-h-[calc(100dvh-1.5rem)] w-full max-w-2xl flex-col gap-3 overflow-y-auto p-4 *:shrink-0">
        <div className="flex items-center justify-between gap-2">
          <PanelTitle id="tuner-title">Tablas</PanelTitle>
          <span className="flex items-center gap-1 font-display text-[13px] tabular-nums">
            <Coins className="size-3.5 text-accent" aria-hidden="true" />
            {view.coins === null ? "…" : formatPoints(coins)}
          </span>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="flex size-8 items-center justify-center rounded-lg border-2 border-ink">
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        {/* The collection: tap one to ride it and tune it. */}
        <div className="flex gap-2 overflow-x-auto pb-1" role="radiogroup" aria-label="Tus tablas">
          {view.boards.map((b) => (
            <button
              key={b.id}
              type="button"
              role="radio"
              aria-checked={b.id === view.activeBoard}
              onClick={() => void legacy.selectBoard(b.id)}
              className={cn(
                "flex shrink-0 flex-col items-center gap-1 rounded-lg border-[3px] border-ink px-2 py-1.5 font-display text-[11px] uppercase leading-none",
                b.id === view.activeBoard ? "bg-secondary text-secondary-foreground" : "bg-card text-muted-foreground",
              )}
            >
              <span aria-hidden="true" className="flex h-3 w-12 overflow-hidden rounded-full border-2 border-ink">
                <span className="h-full w-1/2" style={{ backgroundColor: b.grip }} />
                <span className="h-full w-1/2" style={{ backgroundColor: b.deck }} />
              </span>
              {b.name}
              {b.id === view.activeBoard ? <Check className="size-3" aria-hidden="true" /> : null}
            </button>
          ))}
          {view.boards.length < MAX_BOARDS ? (
            <button
              type="button"
              onClick={() => void buy()}
              disabled={coins < BOARD_PRICE}
              className="flex shrink-0 flex-col items-center justify-center gap-1 rounded-lg border-[3px] border-dashed border-ink bg-card px-2 py-1.5 font-display text-[11px] uppercase leading-none text-card-foreground disabled:opacity-50"
              title={coins < BOARD_PRICE ? `Te faltan ${formatPoints(BOARD_PRICE - coins)} monedas` : undefined}
            >
              <Plus className="size-3.5" aria-hidden="true" />
              <span className="flex items-center gap-0.5">
                Tabla nueva <Coins className="size-2.5" aria-hidden="true" />
                {BOARD_PRICE}
              </span>
            </button>
          ) : null}
        </div>
        <label className="flex cursor-pointer items-center gap-2 text-sm leading-snug">
          <input
            type="checkbox"
            checked={view.boardPublic}
            onChange={(e) => void legacy.setBoardPublic(e.target.checked).then((why) => setMessage(why))}
            className="size-5 shrink-0 cursor-pointer accent-[var(--ink)]"
          />
          Mostrar mi tabla al resto (ven tus dibujos mientras patinás)
        </label>
        {message ? <p className="font-display text-[11px] leading-tight text-primary">{message}</p> : null}

        <div className="grid gap-3 sm:grid-cols-[1fr_11rem]">
          <div className="flex flex-col gap-2">
            <div className="flex gap-1.5" role="radiogroup" aria-label="Lado">
              {(
                [
                  ["top", "Lija"],
                  ["bottom", "Abajo"],
                ] as const
              ).map(([id, name]) => (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={side === id}
                  onClick={() => setSide(id)}
                  className={cn("flex-1 rounded-lg border-[3px] border-ink py-1 font-display text-[11px] uppercase", side === id ? "bg-ink text-card" : "bg-card text-card-foreground")}
                >
                  {name}
                </button>
              ))}
            </div>
            <canvas
              ref={canvasRef}
              width={BOARD_ART_W}
              height={BOARD_ART_H}
              aria-label={side === "top" ? "La lija: dibujá con el dedo o el mouse" : "La parte de abajo: dibujá con el dedo o el mouse"}
              className="aspect-[512/146] w-full touch-none select-none"
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                const p = toArt(e);
                last.current = p;
                stroke(p, p);
              }}
              onPointerMove={(e) => {
                if (!last.current) return;
                const p = toArt(e);
                stroke(last.current, p);
                last.current = p;
              }}
              onPointerUp={endStroke}
              onPointerCancel={endStroke}
            />
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                aria-pressed={!erasing}
                onClick={() => setErasing(false)}
                className={cn("flex h-8 items-center gap-1 rounded-lg border-2 border-ink px-2 font-display text-[11px] uppercase", !erasing ? "bg-ink text-card" : "bg-card")}
              >
                <Pencil className="size-3.5" aria-hidden="true" /> Marcador
              </button>
              <button
                type="button"
                aria-pressed={erasing}
                onClick={() => setErasing(true)}
                className={cn("flex h-8 items-center gap-1 rounded-lg border-2 border-ink px-2 font-display text-[11px] uppercase", erasing ? "bg-ink text-card" : "bg-card")}
              >
                <Eraser className="size-3.5" aria-hidden="true" /> Borrar
              </button>
              {SIZES.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  aria-pressed={size === s.px}
                  onClick={() => setSize(s.px)}
                  className={cn("flex h-8 items-center gap-1 rounded-lg border-2 border-ink px-2 font-display text-[11px] uppercase", size === s.px ? "bg-ink text-card" : "bg-card")}
                >
                  <span aria-hidden="true" className="inline-block rounded-full bg-current" style={{ width: 2 + s.px / 2, height: 2 + s.px / 2 }} />
                  {s.id}
                </button>
              ))}
              <button type="button" onClick={clearSide} className="ml-auto flex h-8 items-center gap-1 rounded-lg border-2 border-ink bg-card px-2 font-display text-[11px] uppercase">
                <Trash2 className="size-3.5" aria-hidden="true" /> Limpiar lado
              </button>
            </div>
            <Swatches label="Marcador" value={ink} onPick={(hex) => { setInk(hex); setErasing(false); }} />
          </div>

          <div className="flex flex-col gap-2">
            <RiderPreview character={null} board={draft} className="h-48 rounded-lg border-[3px] border-ink bg-card shadow-[3px_3px_0_0_var(--ink)]" />
            <Swatches label="Abajo (tabla)" value={draft.deck} stock={DEFAULT_BOARD.deck} onPick={(hex) => save({ ...draft, deck: hex })} />
            <Swatches label="Lija" value={draft.grip} stock={DEFAULT_BOARD.grip} onPick={(hex) => save({ ...draft, grip: hex })} />
            <Swatches label="Ruedas" value={draft.wheels} stock={DEFAULT_BOARD.wheels} onPick={(hex) => save({ ...draft, wheels: hex })} />
          </div>
        </div>

        <PixelButton onClick={onClose}>Listo</PixelButton>
      </GbcPanel>
    </div>
  );
}
