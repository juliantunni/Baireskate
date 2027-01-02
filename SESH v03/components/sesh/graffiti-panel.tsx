"use client";

import { LEVEL } from "@/lib/skate/level";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Brush, Check, Eraser, Flag, Lock, Move, ScanEye, Undo2 } from "lucide-react";
import { CoinIcon } from "./coin-icon";
import { legacy } from "@/lib/legacy/client";
import { graffitiMode, type GraffitiAction } from "@/lib/legacy/graffiti-mode";
import { CAN_INK, CAN_PRICE, CUSTOM_COLOR } from "@/lib/legacy/paint";
import { sfx } from "@/lib/skate/audio/sfx";
import { BRUSHES, COLORS, DAILY_COIN_CAP, owns } from "@/lib/legacy/unlocks";
import { quests } from "@/lib/quests/tracker";
import { session } from "@/lib/skate/session";
import { CloseButton } from "./ui/close-button";
import { cn } from "@/lib/utils";
import { DeviceText } from "./device-text";
import { PRESS } from "@/lib/skate/device-words";
import { ColorWheel } from "./color-wheel";
import { formatPoints } from "./use-hud";

const TOOL =
  "pointer-events-auto flex size-11 items-center justify-center rounded-lg border-[3px] border-ink shadow-[3px_3px_0_0_var(--ink)] active:translate-x-[3px] active:translate-y-[3px] active:shadow-none focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-trim";

const ACTIONS: { id: GraffitiAction; label: string; Icon: typeof Brush }[] = [
  { id: "paint", label: "Pintar", Icon: Brush },
  { id: "erase", label: "Borrar (también limpia la mugre del piso)", Icon: Eraser },
  { id: "move", label: "Mover la cámara", Icon: Move },
  { id: "report", label: "Reportar un graffiti", Icon: Flag },
];

/** "Clean the box": how many it would erase, and a yes / no (it can't be undone). */
function ClearCard() {
  useSyncExternalStore(graffitiMode.subscribe, graffitiMode.get, graffitiMode.get);
  const count = graffitiMode.clearAsk;
  if (count === null) return null;
  const close = () => graffitiMode.askClear(null);
  return (
    <div
      role="alertdialog"
      aria-label="Limpiar el recuadro"
      className="pointer-events-auto absolute left-1/2 top-1/2 z-10 flex w-[min(18rem,80vw)] -translate-x-1/2 -translate-y-1/2 flex-col gap-2 rounded-lg border-[3px] border-ink bg-card p-3 text-card-foreground shadow-[3px_3px_0_0_var(--ink)]"
    >
      {count === 0 ? (
        <>
          <p className="text-sm leading-snug">No hay graffitis tuyos dentro del recuadro.</p>
          <button type="button" className="self-end font-display text-[11px] uppercase underline" onClick={close}>
            Ok
          </button>
        </>
      ) : (
        <>
          <p className="text-sm leading-snug">
            ¿Borrar {count === 1 ? "1 trazo tuyo" : `${count} trazos tuyos`} dentro del recuadro? <b>No se puede deshacer.</b>
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              className="flex-1 rounded-lg border-[3px] border-ink bg-primary py-1.5 font-display text-[12px] uppercase text-primary-foreground"
              onClick={() => graffitiMode.command("clearView")}
            >
              Borrar
            </button>
            <button type="button" autoFocus className="flex-1 rounded-lg border-[3px] border-ink bg-card py-1.5 font-display text-[12px] uppercase" onClick={close}>
              Cancelar
            </button>
          </div>
        </>
      )}
    </div>
  );
}

/** The report tool: tap someone's graffiti, then confirm. */
function ReportCard() {
  const settings = useSyncExternalStore(graffitiMode.subscribe, graffitiMode.get, graffitiMode.get);
  const [sent, setSent] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const pick = graffitiMode.reportPick;
  useEffect(() => {
    if (settings.action !== "report") {
      graffitiMode.pickToReport(null);
      setSent(null);
    }
  }, [settings.action]);
  if (settings.action !== "report") return null;
  return (
    <div className="pointer-events-auto absolute left-1/2 top-[max(0.75rem,env(safe-area-inset-top))] flex w-[min(18rem,60vw)] -translate-x-1/2 flex-col gap-2 rounded-lg border-[3px] border-ink bg-card p-2.5 text-card-foreground shadow-[3px_3px_0_0_var(--ink)]">
      {sent ? (
        <>
          <p className="text-sm leading-snug">{sent}</p>
          <button type="button" className="self-end font-display text-[11px] uppercase underline" onClick={() => setSent(null)}>
            Ok
          </button>
        </>
      ) : pick ? (
        <>
          <p className="text-sm leading-snug">¿Reportar este graffiti a los moderadores?</p>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={sending}
              className="flex-1 rounded-lg border-[3px] border-ink bg-primary py-1.5 font-display text-[12px] uppercase text-primary-foreground disabled:opacity-50"
              onClick={() => {
                setSending(true);
                void legacy.report({ kind: "graffiti", target: pick.target, ids: pick.ids, spot: pick.spot }).then((why) => {
                  setSending(false);
                  graffitiMode.pickToReport(null);
                  setSent(why ?? "Gracias, lo vamos a revisar.");
                });
              }}
            >
              Reportar
            </button>
            <button type="button" className="flex-1 rounded-lg border-[3px] border-ink bg-card py-1.5 font-display text-[12px] uppercase" onClick={() => graffitiMode.pickToReport(null)}>
              No
            </button>
          </div>
        </>
      ) : (
        <p className="text-sm leading-snug"><DeviceText>{PRESS}</DeviceText> el graffiti que querés reportar (de otro jugador).</p>
      )}
    </div>
  );
}

type ShopItem = { id: string; name: string; price: number; pick: () => void; hex?: string };

/**
 * Graffiti mode: tools on the right, colours and brushes along the bottom,
 * coins top left. Each colour is a can that empties as you paint (its square
 * drains from the top); an empty one, or a refill, costs CAN_PRICE. Locked
 * brushes show their price: tap one to buy it. You paint only inside the frame
 * round your skater. The middle of the screen is left free to paint on.
 */
export function GraffitiPanel() {
  const settings = useSyncExternalStore(graffitiMode.subscribe, graffitiMode.get, graffitiMode.get);
  const view = useSyncExternalStore(legacy.subscribe, legacy.get, legacy.get);
  const coins = view.coins ?? 0;
  // The quest step to do now, if you're on one (painting is a step of the rat's).
  const questView = useSyncExternalStore(quests.subscribe, quests.get, quests.get);
  const step = questView.active?.def.objectives.find((o) => (questView.active!.progress[o.id] ?? 0) < o.goal) ?? null;
  const [offer, setOffer] = useState<ShopItem | null>(null);
  const [buying, setBuying] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  // A stroke the server turned down (an empty can…): say so for a moment.
  const [refused, setRefused] = useState<string | null>(null);
  // The colour wheel for your own can: the colour picked so far, or null when closed.
  const [wheel, setWheel] = useState<string | null>(null);
  const changeCan = (hex: string) => {
    const pick = () => graffitiMode.set({ color: hex });
    // Full: free. Otherwise it's a refill in the new colour.
    if (level(CUSTOM_COLOR) >= 1) void legacy.buy(CUSTOM_COLOR, hex).then((why) => (why ? setRefused(why) : pick()));
    else ask({ id: CUSTOM_COLOR, name: "Recargar tu lata con este color", price: CAN_PRICE, pick, hex });
  };
  useEffect(() => {
    if (!view.outOfPaint) return;
    setRefused(view.outOfPaint.text);
    const timer = setTimeout(() => setRefused(null), 3500);
    return () => clearTimeout(timer);
  }, [view.outOfPaint]);
  // The shop's colours, and your own can's (the rat's present) first, if you have it.
  const palette = [...(view.customColor ? [{ id: CUSTOM_COLOR, hex: view.customColor, name: "Tu color" }] : []), ...COLORS];
  const selectedColor = palette.find((c) => c.hex === settings.color) ?? COLORS[0]!;
  // (on a level everything's there to use, and never runs out)
  const level = (id: string) => LEVEL ? 1 : Math.max(0, Math.min(1, (view.paint[id] ?? 0) / CAN_INK));
  const selectedLevel = level(selectedColor.id);

  const buy = async (item: ShopItem) => {
    setBuying(true);
    const why = await legacy.buy(item.id, item.hex);
    setBuying(false);
    if (why) {
      setRefusal(why);
      return;
    }
    // A can (new or refilled) rattles like opening the graffiti mode.
    if (item.hex || COLORS.some((c) => c.id === item.id)) sfx.playSample("graffitiMode");
    item.pick();
    setOffer(null);
  };

  /** Refill the selected colour's can straight away (one tap: the button already says what it costs). */
  const [refillNote, setRefillNote] = useState<string | null>(null);
  const refill = async () => {
    setBuying(true);
    setRefillNote(null);
    const why = await legacy.buy(selectedColor.id);
    setBuying(false);
    if (why) setRefillNote(why);
    else sfx.playSample("graffitiMode");
  };

  const ask = (item: ShopItem) => {
    setRefusal(null);
    setOffer(item);
  };

  return (
    <div className="pointer-events-none absolute inset-0 z-20">
      <div className="absolute left-3 top-[max(0.75rem,env(safe-area-inset-top))] flex max-w-[55vw] flex-col gap-1 rounded-lg border-[3px] border-ink bg-card px-2 py-1.5 text-card-foreground shadow-[3px_3px_0_0_var(--ink)]">
        <span className="font-display text-[13px] uppercase leading-none">Graffiti</span>
        {step ? (
          <span className="rounded-md bg-accent px-1.5 py-0.5 text-sm font-semibold leading-tight text-accent-foreground" role="status">
            Misión: {step.label}
          </span>
        ) : null}
        {LEVEL ? (
          <span className="font-display text-[11px] leading-tight text-muted-foreground">Acá lo que pintás dura hasta que salís del nivel.</span>
        ) : (
          <>
            <span className="flex items-center gap-1 font-display text-[13px] leading-none tabular-nums">
              <CoinIcon className="size-3.5" />
              {view.coins === null ? "…" : formatPoints(coins)}
              <span className="sr-only">monedas</span>
            </span>
            <span className="font-display text-[11px] leading-tight text-muted-foreground">
              Los combos de 2.000 o más dan monedas: hasta {DAILY_COIN_CAP} por día ({formatPoints(view.sessionCoins)} ganadas hoy).
            </span>
          </>
        )}
        {view.admin ? null : <span className="font-display text-[11px] leading-tight text-muted-foreground">Pintás solo dentro del recuadro, a tu alrededor.</span>}
        {!view.online ? <span className="font-display text-[11px] leading-tight text-primary">Sin conexión: se guarda al volver</span> : null}
        {view.admin ? (
          <span className="rounded-md bg-primary px-1.5 py-0.5 font-display text-[11px] leading-tight text-primary-foreground">
            Moderación: pintás y borrás en cualquier lado (también lo de otros). Cámara: WASD, E o Espacio sube, Q o C baja; arrastrá para mirar, también hacia arriba.
          </span>
        ) : null}
      </div>

      <ReportCard />
      <ClearCard />
      <div className="absolute right-3 top-[max(0.75rem,env(safe-area-inset-top))] flex flex-col items-end gap-2">
        <button type="button" className={cn(TOOL, "bg-accent text-accent-foreground")} onClick={() => session.closeGraffiti()} aria-label="Listo, volver a patinar" title="Listo (G)">
          <Check className="size-5" aria-hidden="true" />
        </button>
        {ACTIONS.map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            className={cn(TOOL, settings.action === id ? "bg-ink text-card" : "bg-card text-card-foreground")}
            onClick={() => graffitiMode.set({ action: id })}
            aria-label={label}
            aria-pressed={settings.action === id}
            title={label}
          >
            <Icon className="size-5" aria-hidden="true" />
          </button>
        ))}
        <button type="button" className={cn(TOOL, "bg-card text-card-foreground")} onClick={() => graffitiMode.command("undo")} aria-label="Deshacer el último trazo" title="Deshacer">
          <Undo2 className="size-5" aria-hidden="true" />
        </button>
        <button
          type="button"
          className={cn(TOOL, "bg-card text-card-foreground")}
          onClick={() => graffitiMode.command("askClear")}
          aria-label="Borrar tus graffitis dentro del recuadro"
          title="Limpiar el recuadro"
        >
          <ScanEye className="size-5" aria-hidden="true" />
        </button>
      </div>

      <div className="absolute inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] flex flex-col items-start gap-2">
        {offer ? (
          <div role="dialog" aria-label={`Comprar ${offer.name}`} className="pointer-events-auto flex max-w-full flex-wrap items-center gap-2 rounded-lg border-[3px] border-ink bg-card px-2 py-1.5 text-card-foreground shadow-[3px_3px_0_0_var(--ink)]">
            <span className="font-display text-[12px] uppercase leading-tight">
              {offer.name}: {formatPoints(offer.price)} monedas
            </span>
            {refusal ? (
              <span className="font-display text-[11px] leading-tight text-primary">{refusal}</span>
            ) : coins < offer.price ? (
              <span className="font-display text-[11px] leading-tight text-muted-foreground">Te faltan {formatPoints(offer.price - coins)}</span>
            ) : (
              <button
                type="button"
                disabled={buying}
                onClick={() => void buy(offer)}
                className="tap-area flex h-7 items-center gap-1 rounded-lg border-2 border-ink bg-accent px-2 font-display text-[11px] uppercase leading-none text-accent-foreground disabled:opacity-50"
              >
                <CoinIcon className="size-3" />
                Comprar
              </button>
            )}
            <CloseButton onClick={() => setOffer(null)} />
          </div>
        ) : null}
        {refused ? (
          <p role="alert" className="rounded-lg border-2 border-ink bg-card px-2 py-1 font-display text-[11px] uppercase leading-tight text-primary">
            {refused}
          </p>
        ) : null}
        {!LEVEL && !offer && selectedLevel < 1 && view.coins !== null ? (
          <div className="pointer-events-auto flex items-center gap-2 rounded-lg border-2 border-ink bg-card px-2 py-1 text-card-foreground">
            <span className="font-display text-[11px] uppercase leading-none">
              {selectedColor.name}: {selectedLevel <= 0 ? "lata vacía" : `queda ${Math.round(selectedLevel * 100)}%`}
            </span>
            {coins < CAN_PRICE ? (
              <span className="font-display text-[11px] leading-none text-muted-foreground">Recargar: {CAN_PRICE} (te faltan {formatPoints(CAN_PRICE - coins)})</span>
            ) : (
              <button
                type="button"
                disabled={buying}
                onClick={() => void refill()}
                className="tap-area flex h-6 items-center gap-1 rounded-lg border-2 border-ink bg-accent px-2 font-display text-[11px] uppercase leading-none text-accent-foreground disabled:opacity-50"
              >
                <CoinIcon className="size-3" />
                Recargar {CAN_PRICE}
              </button>
            )}
            {refillNote ? <span className="font-display text-[11px] leading-none text-primary">{refillNote}</span> : null}
          </div>
        ) : null}
        <div className="pointer-events-auto flex max-w-full gap-1.5 overflow-x-auto rounded-lg border-[3px] border-ink bg-card p-1.5 shadow-[3px_3px_0_0_var(--ink)]" role="radiogroup" aria-label="Color">
          {view.customColor ? (
            <button
              type="button"
              onClick={() => setWheel(view.customColor)}
              className="relative flex size-11 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-lg border-2 border-ink bg-[conic-gradient(#e8322e,#ffd23f,#2fbf71,#45c9f0,#7b3fe0,#ff5fb0,#e8322e)]"
              title="Cambiar el color de tu lata (gratis con la lata llena; si no, al recargarla)"
              aria-label="Cambiar el color de tu lata"
            />
          ) : null}
          {wheel !== null ? (
            <ColorWheel
              value={wheel}
              title="Color de tu lata"
              onChange={setWheel}
              onClose={() => {
                if (wheel.toLowerCase() !== view.customColor?.toLowerCase()) changeCan(wheel.toLowerCase());
                setWheel(null);
              }}
            />
          ) : null}
          {palette.map((c) => {
            const full = level(c.id);
            // Never bought: shown in its colour, with a lock. Bought and used up: an empty can.
            const locked = !LEVEL && view.paint[c.id] === undefined;
            const empty = full <= 0;
            const selected = settings.color === c.hex;
            const pick = () => graffitiMode.set({ color: c.hex });
            const percent = Math.round(full * 100);
            return (
              <button
                key={c.id}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => (empty ? ask({ id: c.id, name: `Lata de ${c.name}`, price: CAN_PRICE, pick }) : pick())}
                aria-label={locked ? `${c.name}: bloqueado, comprar por ${CAN_PRICE} monedas` : empty ? `${c.name}: lata vacía, comprar por ${CAN_PRICE} monedas` : `${c.name}: queda ${percent}%`}
                title={locked ? `${c.name} · bloqueado · ${CAN_PRICE} monedas` : empty ? `${c.name} · lata vacía · ${CAN_PRICE} monedas` : `${c.name} · ${percent}%`}
                className={cn("relative size-11 shrink-0 overflow-hidden rounded-lg border-2 border-ink bg-ink/15", selected && "outline-3 outline-offset-1 outline-ink")}
              >
                {/* The paint left: it drains from the top down. A locked colour shows what it looks like. */}
                <span
                  aria-hidden="true"
                  className={cn("absolute inset-x-0 bottom-0 transition-[height] duration-300", locked && "opacity-60")}
                  style={{ height: `${locked ? 100 : full * 100}%`, backgroundColor: c.hex }}
                />
                {locked ? (
                  <span aria-hidden="true" className="absolute inset-0 m-auto flex size-4 items-center justify-center rounded-md bg-card/85">
                    <Lock className="size-3 text-ink" />
                  </span>
                ) : empty ? (
                  <CoinIcon className="absolute inset-0 m-auto size-3.5" />
                ) : null}
              </button>
            );
          })}
        </div>
        <div className="pointer-events-auto flex max-w-full gap-1.5 overflow-x-auto rounded-lg border-[3px] border-ink bg-card p-1.5 shadow-[3px_3px_0_0_var(--ink)]" role="radiogroup" aria-label="Herramienta y grosor">
          {BRUSHES.map((b) => {
            const locked = !LEVEL && !owns(view.owned, b);
            const selected = settings.brush === b.id;
            const pick = () => graffitiMode.set({ brush: b.id, action: "paint" });
            return (
              <button
                key={b.id}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => (locked ? ask({ id: b.id, name: b.name, price: b.price, pick }) : pick())}
                title={locked ? `${b.name} · ${formatPoints(b.price)} monedas` : b.name}
                className={cn(
                  "flex h-11 shrink-0 items-center gap-1.5 rounded-lg border-2 border-ink px-2 font-display text-[11px] uppercase leading-none",
                  selected ? "bg-ink text-card" : "bg-card text-card-foreground",
                  locked && "opacity-60",
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn("inline-block rounded-full", b.tool === "spray" ? "blur-[1px]" : "")}
                  style={{ width: Math.min(18, 3 + b.width * 1.4), height: Math.min(18, 3 + b.width * 1.4), backgroundColor: selected ? "var(--card)" : settings.color }}
                />
                {b.name}
                {locked ? (
                  <span className="flex items-center gap-0.5 text-muted-foreground">
                    <CoinIcon className="size-2.5" />
                    {formatPoints(b.price)}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
