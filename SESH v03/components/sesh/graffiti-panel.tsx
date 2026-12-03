"use client";

import { useState, useSyncExternalStore } from "react";
import { Brush, Check, Coins, Eraser, Lock, Move, ScanEye, Undo2, X } from "lucide-react";
import { legacy } from "@/lib/legacy/client";
import { graffitiMode, type GraffitiAction } from "@/lib/legacy/graffiti-mode";
import { BRUSHES, COLORS, owns } from "@/lib/legacy/unlocks";
import { session } from "@/lib/skate/session";
import { cn } from "@/lib/utils";
import { formatPoints } from "./use-hud";

const TOOL =
  "pointer-events-auto flex size-11 items-center justify-center rounded-sm border-4 border-ink shadow-[0_3px_0_0_var(--ink)] active:translate-y-0.5 active:shadow-none focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-trim";

const ACTIONS: { id: GraffitiAction; label: string; Icon: typeof Brush }[] = [
  { id: "paint", label: "Pintar", Icon: Brush },
  { id: "erase", label: "Borrar (también limpia la mugre del piso)", Icon: Eraser },
  { id: "move", label: "Mover la cámara", Icon: Move },
];

type ShopItem = { id: string; name: string; price: number; pick: () => void };

/**
 * Graffiti mode: tools on the right, colours and brushes along the bottom,
 * coins top left. Locked colours and brushes show their price: tap one to buy it.
 * The middle of the screen is left free to paint on.
 */
export function GraffitiPanel() {
  const settings = useSyncExternalStore(graffitiMode.subscribe, graffitiMode.get, graffitiMode.get);
  const view = useSyncExternalStore(legacy.subscribe, legacy.get, legacy.get);
  const coins = view.coins ?? 0;
  const [offer, setOffer] = useState<ShopItem | null>(null);
  const [buying, setBuying] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);

  const buy = async (item: ShopItem) => {
    setBuying(true);
    const why = await legacy.buy(item.id);
    setBuying(false);
    if (why) {
      setRefusal(why);
      return;
    }
    item.pick();
    setOffer(null);
  };

  const ask = (item: ShopItem) => {
    setRefusal(null);
    setOffer(item);
  };

  return (
    <div className="pointer-events-none absolute inset-0 z-20">
      <div className="absolute left-3 top-[max(0.75rem,env(safe-area-inset-top))] flex max-w-[55vw] flex-col gap-1 rounded-sm border-4 border-ink bg-card px-2 py-1.5 text-card-foreground">
        <span className="font-display text-[10px] uppercase leading-none">Graffiti</span>
        <span className="flex items-center gap-1 font-display text-[10px] leading-none tabular-nums">
          <Coins className="size-3.5 text-accent" aria-hidden="true" />
          {view.coins === null ? "…" : formatPoints(coins)}
          <span className="sr-only">monedas</span>
        </span>
        <span className="font-display text-[8px] leading-tight text-muted-foreground">Los combos dan monedas: cuanto más grande, más.</span>
        {!view.online ? <span className="font-display text-[8px] leading-tight text-primary">Sin conexión: se guarda al volver</span> : null}
      </div>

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
          onClick={() => graffitiMode.command("clearView")}
          aria-label="Borrar los graffitis que se ven en pantalla"
          title="Limpiar lo que se ve"
        >
          <ScanEye className="size-5" aria-hidden="true" />
        </button>
      </div>

      <div className="absolute inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] flex flex-col items-start gap-2">
        {offer ? (
          <div role="dialog" aria-label={`Comprar ${offer.name}`} className="pointer-events-auto flex max-w-full flex-wrap items-center gap-2 rounded-sm border-4 border-ink bg-card px-2 py-1.5 text-card-foreground">
            <span className="font-display text-[9px] uppercase leading-tight">
              {offer.name}: {formatPoints(offer.price)} monedas
            </span>
            {refusal ? (
              <span className="font-display text-[8px] leading-tight text-primary">{refusal}</span>
            ) : coins < offer.price ? (
              <span className="font-display text-[8px] leading-tight text-muted-foreground">Te faltan {formatPoints(offer.price - coins)}</span>
            ) : (
              <button
                type="button"
                disabled={buying}
                onClick={() => void buy(offer)}
                className="flex h-7 items-center gap-1 rounded-sm border-2 border-ink bg-accent px-2 font-display text-[8px] uppercase leading-none text-accent-foreground disabled:opacity-50"
              >
                <Coins className="size-3" aria-hidden="true" />
                Comprar
              </button>
            )}
            <button type="button" onClick={() => setOffer(null)} aria-label="Cerrar" className="flex size-7 items-center justify-center rounded-sm border-2 border-ink">
              <X className="size-3.5" aria-hidden="true" />
            </button>
          </div>
        ) : null}
        <div className="pointer-events-auto flex max-w-full gap-1.5 overflow-x-auto rounded-sm border-4 border-ink bg-card p-1.5" role="radiogroup" aria-label="Color">
          {COLORS.map((c) => {
            const locked = !owns(view.owned, c);
            const selected = settings.color === c.hex;
            const pick = () => graffitiMode.set({ color: c.hex });
            return (
              <button
                key={c.id}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => (locked ? ask({ id: c.id, name: c.name, price: c.price, pick }) : pick())}
                aria-label={locked ? `${c.name}: comprar por ${formatPoints(c.price)} monedas` : c.name}
                title={locked ? `${c.name} · ${formatPoints(c.price)} monedas` : c.name}
                className={cn("relative size-8 shrink-0 rounded-sm border-2 border-ink", selected && "outline-3 outline-offset-1 outline-ink", locked && "opacity-45")}
                style={{ backgroundColor: c.hex }}
              >
                {locked ? <Lock className="absolute inset-0 m-auto size-3.5 text-ink mix-blend-difference" aria-hidden="true" /> : null}
              </button>
            );
          })}
        </div>
        <div className="pointer-events-auto flex max-w-full gap-1.5 overflow-x-auto rounded-sm border-4 border-ink bg-card p-1.5" role="radiogroup" aria-label="Herramienta y grosor">
          {BRUSHES.map((b) => {
            const locked = !owns(view.owned, b);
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
                  "flex h-8 shrink-0 items-center gap-1.5 rounded-sm border-2 border-ink px-2 font-display text-[8px] uppercase leading-none",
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
                    <Coins className="size-2.5" aria-hidden="true" />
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
