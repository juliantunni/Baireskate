"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { quests } from "@/lib/quests/tracker";
import { questAction } from "@/lib/quests/action-event";
import { ArrowLeft, Check, Eraser, Pencil, Plus, SprayCan, Trash2 } from "lucide-react";
import { CoinIcon } from "./coin-icon";
import { legacy } from "@/lib/legacy/client";
import { BOARD_ART_H, BOARD_ART_W, BOARD_PRICE, DEFAULT_BOARD, MAX_BOARDS, type BoardDesign } from "@/lib/legacy/types";
import { PROFE_BOARD, SESH_BOARD } from "@/lib/quests/rewards";
import { deckOutline as outline, deckWidth, paintDeck, factoryBottom } from "@/lib/skate/board-art";
import { CloseButton } from "./ui/close-button";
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
export function BoardTuner({ onClose, embedded = false, onBack }: { onClose: () => void; embedded?: boolean; onBack?: () => void }) {
  const view = useSyncExternalStore(legacy.subscribe, legacy.get, legacy.get);
  const active = view.boards.find((b) => b.id === view.activeBoard) ?? view.boards[0]!;
  const [draft, setDraft] = useState<BoardDesign>(active);
  const [side, setSide] = useState<Side>("top");
  const [ink, setInk] = useState<string>("#f4f2ec");
  const [size, setSize] = useState<number>(SIZES[1].px);
  const [tool, setTool] = useState<"marcador" | "aerosol" | "borrar">("marcador");
  const erasing = tool === "borrar";
  // (the rat wants to see the marker on it)
  const toBoard = useSyncExternalStore(quests.subscribe, () => quests.highlight() === "board", () => false);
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

  // The board's own graphic underneath (some come with one: board-art.ts), under the marker; never saved with it.
  const base = useRef<HTMLImageElement | null>(null);
  const paint = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    paintDeck(ctx, canvas.width, canvas.height, side === "top" ? draft.grip : draft.deck, art.current[side], draft.shape, side === "bottom" ? base.current : null);
  }, [draft.deck, draft.grip, draft.shape, side]);

  useEffect(() => {
    let live = true;
    base.current = null;
    const graphic = factoryBottom(draft.id);
    const loadBase = graphic
      ? new Promise<void>((resolve) => {
          const img = new Image();
          img.onload = () => {
            base.current = img;
            resolve();
          };
          img.onerror = () => resolve();
          img.src = graphic;
        })
      : Promise.resolve();
    void Promise.all([loadArt("top", draft.top), loadArt("bottom", draft.bottom), loadBase]).then(() => live && paint());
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
    outline(ctx, BOARD_ART_W, BOARD_ART_H, draft.shape);
    ctx.clip();
    if (tool === "aerosol") {
      // A spray can: a mist of fine dots round the nozzle, denser in the middle, its spread the size picked.
      const spread = size * 1.7;
      const steps = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / (spread * 0.35)));
      ctx.fillStyle = ink;
      for (let k = 0; k < steps; k++) {
        const cx = from.x + ((to.x - from.x) * (k + 1)) / steps;
        const cy = from.y + ((to.y - from.y) * (k + 1)) / steps;
        for (let i = 0; i < 10 + size * 3; i++) {
          const a = Math.random() * Math.PI * 2;
          const d = spread * Math.random() * Math.random();
          ctx.globalAlpha = 0.35 + Math.random() * 0.4;
          ctx.fillRect(cx + Math.cos(a) * d, cy + Math.sin(a) * d, 1.4, 1.4);
        }
      }
      ctx.restore();
      paint();
      return;
    }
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
    if (!erasing) questAction("boardDraw");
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
    // (inside the shop, the shop's own Esc closes it)
    if (embedded) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      // The colour wheel on top closes first.
      if (document.querySelector("[data-color-wheel]")) return;
      event.stopPropagation();
      close.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [embedded]);

  const body = (
    <>
        {/* The collection: tap one to ride it and tune it (inside the shop, its grid does this). */}
        {embedded ? null : (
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
                Tabla nueva <CoinIcon className="size-2.5" />
                {BOARD_PRICE}
              </span>
            </button>
          ) : null}
        </div>
        )}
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
              className="w-full touch-none select-none"
              // (a wider deck, a taller picture: what's drawn comes out on the board as it looks here)
              style={{ aspectRatio: `${BOARD_ART_W} / ${BOARD_ART_H * deckWidth(draft.shape)}` }}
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
                aria-pressed={tool === "marcador"}
                onClick={() => setTool("marcador")}
                className={cn("tap-area flex h-8 items-center gap-1 rounded-lg border-2 border-ink px-2 font-display text-[11px] uppercase", tool === "marcador" ? "bg-ink text-card" : "bg-card", toBoard && "quest-pulse")}
              >
                <Pencil className="size-3.5" aria-hidden="true" /> Marcador
              </button>
              <button
                type="button"
                aria-pressed={tool === "aerosol"}
                onClick={() => setTool("aerosol")}
                className={cn("tap-area flex h-8 items-center gap-1 rounded-lg border-2 border-ink px-2 font-display text-[11px] uppercase", tool === "aerosol" ? "bg-ink text-card" : "bg-card")}
              >
                <SprayCan className="size-3.5" aria-hidden="true" /> Aerosol
              </button>
              <button
                type="button"
                aria-pressed={erasing}
                onClick={() => setTool("borrar")}
                className={cn("tap-area flex h-8 items-center gap-1 rounded-lg border-2 border-ink px-2 font-display text-[11px] uppercase", erasing ? "bg-ink text-card" : "bg-card")}
              >
                <Eraser className="size-3.5" aria-hidden="true" /> Borrar
              </button>
              {SIZES.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  aria-pressed={size === s.px}
                  onClick={() => setSize(s.px)}
                  className={cn("tap-area flex h-8 items-center gap-1 rounded-lg border-2 border-ink px-2 font-display text-[11px] uppercase", size === s.px ? "bg-ink text-card" : "bg-card")}
                >
                  <span aria-hidden="true" className="inline-block rounded-full bg-current" style={{ width: 2 + s.px / 2, height: 2 + s.px / 2 }} />
                  {s.id}
                </button>
              ))}
              <button type="button" onClick={clearSide} className="tap-area ml-auto flex h-8 items-center gap-1 rounded-lg border-2 border-ink bg-card px-2 font-display text-[11px] uppercase">
                <Trash2 className="size-3.5" aria-hidden="true" /> Limpiar lado
              </button>
            </div>
            <Swatches label={tool === "aerosol" ? "Aerosol" : "Marcador"} value={ink} onPick={(hex) => { setInk(hex); if (tool === "borrar") setTool("marcador"); }} />
          </div>

          <div className="flex flex-col gap-2">
            <RiderPreview character={null} board={draft} className="h-48 rounded-lg border-[3px] border-ink bg-card shadow-[3px_3px_0_0_var(--ink)]" />
            <Swatches label="Lija" value={draft.grip} stock={DEFAULT_BOARD.grip} onPick={(hex) => save({ ...draft, grip: hex })} />
            <Swatches label="Abajo (tabla)" value={draft.deck} stock={draft.shape === "vieja" ? SESH_BOARD.deck : draft.shape === "setentera" ? PROFE_BOARD.deck : DEFAULT_BOARD.deck} onPick={(hex) => save({ ...draft, deck: hex })} />
            <Swatches label="Trucks" value={draft.trucks ?? DEFAULT_BOARD.trucks ?? "#a8b0c8"} stock={DEFAULT_BOARD.trucks} onPick={(hex) => save({ ...draft, trucks: hex })} />
            <Swatches label="Ruedas" value={draft.wheels} stock={DEFAULT_BOARD.wheels} onPick={(hex) => save({ ...draft, wheels: hex })} />
          </div>
        </div>

    </>
  );
  // Inside the clothes shop (its "Tablas"): just the editor, the shop has the frame, the coins and the close.
  if (embedded)
    return (
      <div className="flex flex-col gap-3 *:shrink-0">
        {/* Stays on top while the editor scrolls: the way back is always in view. */}
        <div className="sticky -top-1 z-10 -mx-1 -mt-1 flex items-center gap-2 bg-card px-1 pt-1 pb-1">
          <button type="button" onClick={onBack ?? onClose} className="tap-area flex h-8 items-center gap-1 rounded-lg border-2 border-ink bg-card px-2 font-display text-[11px] uppercase">
            <ArrowLeft className="size-3.5" aria-hidden="true" /> Volver
          </button>
          {/* The board's name: only you see it (your collection), so it's yours to change. */}
          <label className="flex min-w-0 flex-1 items-center gap-1.5 rounded-lg border-2 border-dashed border-ink/40 px-2 focus-within:border-solid focus-within:border-ink">
            <Pencil className="size-3 shrink-0 opacity-60" aria-hidden="true" />
            <input
              value={draft.name}
              maxLength={24}
              aria-label="Nombre de la tabla"
              onChange={(event) => save({ ...draft, name: event.target.value })}
              onBlur={() => {
                if (!draft.name.trim()) save({ ...draft, name: "Mi tabla" });
              }}
              onKeyDown={(event) => {
                event.stopPropagation();
                if (event.key === "Enter") event.currentTarget.blur();
              }}
              className="h-8 min-w-0 flex-1 bg-transparent font-display text-[13px] uppercase leading-none outline-none"
            />
          </label>
        </div>
        {body}
      </div>
    );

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
            <CoinIcon className="size-3.5" />
            {view.coins === null ? "…" : formatPoints(coins)}
          </span>
          <CloseButton onClick={onClose} />
        </div>

        {body}
        <PixelButton onClick={onClose}>Listo</PixelButton>
      </GbcPanel>
    </div>
  );
}
