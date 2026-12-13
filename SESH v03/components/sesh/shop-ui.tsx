"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import { Check, Coins, X } from "lucide-react";
import { OUTFIT_BY_ID, OUTFIT_ITEMS, SHOP_CATEGORIES, type OutfitItem } from "@/lib/outfit/catalog";
import { shop } from "@/lib/outfit/shop";
import type { OutfitCategory } from "@/lib/outfit/types";
import { cn } from "@/lib/utils";
import { DEFAULT_PREFS, prefs } from "@/lib/skate/prefs";
import { CategoryIcon, HangerIcon } from "./outfit-icons";
import { ItemThumb } from "./outfit-thumb";
import { OutfitPreview } from "./outfit-preview";
import { BoardTuner } from "./board-tuner";
import { GbcPanel, PanelTitle, PixelButton } from "./ui/pixel";
import { formatPoints } from "./use-hud";

export { HangerIcon };

/** Yours: bought, or free. */
function owns(owned: Iterable<string>, item: OutfitItem): boolean {
  if (item.price === 0) return true;
  for (const id of owned) if (id === item.id) return true;
  return false;
}

/**
 * The clothes shop (the hanger in the menu round your skater), drawn like the board editor: the
 * categories down the left (the one open in orange), the pieces in a grid, and you, big, on the
 * right in what you're trying on (drag to turn round). Lying down (a computer, a phone on its side)
 * it's those three columns; standing up (a phone) the categories go along the top, you under them
 * and the grid below. One button at the bottom buys, puts on or takes off the piece picked.
 */
export function ShopPanel() {
  const view = useSyncExternalStore(shop.subscribe, shop.get, shop.get);
  const { character } = useSyncExternalStore(prefs.subscribe, prefs.get, () => DEFAULT_PREFS);
  const close = useRef(shop.close);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // (the colour wheel, when open over the board editor, closes first)
      if (event.key !== "Escape" || document.querySelector("[data-color-wheel]")) return;
      event.stopPropagation();
      close.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);
  if (!view.open) return null;

  const category = view.category;
  const pieces = category === "tabla" ? [] : OUTFIT_ITEMS.filter((i) => i.category === category);
  const picked = category === "tabla" ? undefined : OUTFIT_BY_ID.get(view.trying[category] ?? "");
  const coins = view.coins ?? 0;

  let action: { label: React.ReactNode; run: () => void; disabled?: boolean; tone: "primary" | "paper" } | null = null;
  if (picked) {
    const cat = picked.category;
    if (!owns(view.owned, picked)) {
      const short = coins < picked.price;
      action = {
        label: short ? (
          `Te faltan ${formatPoints(picked.price - coins)}`
        ) : (
          <>
            Comprar <Coins className="size-3.5" aria-hidden="true" /> {picked.price}
          </>
        ),
        run: () => void shop.buy(picked.id),
        disabled: short || view.busy,
        tone: "primary",
      };
    } else if (view.worn[cat] === picked.id) action = { label: "Sacármela", run: () => void shop.takeOff(cat), disabled: view.busy, tone: "paper" };
    else action = { label: "Ponérmela", run: () => void shop.wear(picked.id), disabled: view.busy, tone: "primary" };
  }

  return (
    <div
      data-pad-menu
      className="pointer-events-auto absolute inset-0 z-30 flex items-center justify-center bg-ink/70 p-3"
      onClick={(event) => {
        if (event.target === event.currentTarget) shop.close();
      }}
    >
      <GbcPanel
        role="dialog"
        aria-modal="true"
        aria-labelledby="shop-title"
        className="flex max-h-[calc(100dvh-1.5rem)] w-full max-w-sm flex-col gap-3 overflow-y-auto p-4 landscape:max-w-3xl landscape:overflow-hidden short:gap-2 short:p-3"
      >
        <div className="flex shrink-0 items-center justify-between gap-2">
          <PanelTitle id="shop-title">Ropa</PanelTitle>
          <span className="flex items-center gap-1 font-display text-[13px] tabular-nums">
            <Coins className="size-3.5 text-accent" aria-hidden="true" />
            {view.coins === null ? "…" : formatPoints(coins)}
          </span>
          <button type="button" onClick={() => shop.close()} aria-label="Cerrar" className="flex size-8 items-center justify-center rounded-lg border-2 border-ink">
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-3 landscape:flex-row">
          {/* Categories: a row on a standing phone, a column lying down. */}
          <div role="tablist" aria-label="Categorías" className="flex shrink-0 gap-1.5 landscape:flex-col landscape:overflow-y-auto">
            {SHOP_CATEGORIES.map((c) => {
              const on = c.id === category;
              return (
                <button
                  key={c.id}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  aria-label={c.label}
                  title={c.label}
                  onClick={() => shop.setCategory(c.id)}
                  className={cn(
                    "flex aspect-square flex-1 items-center justify-center rounded-lg border-[3px] border-ink p-1.5 landscape:size-14 landscape:flex-none short:size-11",
                    on ? "bg-primary text-ink" : "bg-card text-ink",
                  )}
                >
                  <CategoryIcon category={c.id} />
                </button>
              );
            })}
          </div>

          {/* You, in what you're trying on: on top standing up, on the right lying down. */}
          {category === "tabla" ? null : (
            <OutfitPreview outfit={view.trying} className="h-52 shrink-0 rounded-lg border-[3px] border-ink bg-card landscape:order-last landscape:h-auto landscape:w-64 short:w-48" />
          )}

          <div className="-m-1 flex min-h-0 min-w-0 flex-1 flex-col gap-2 p-1 landscape:overflow-y-auto">
            {category === "tabla" ? (
              // The board editor, as it is, in the shop's frame (its own preview turns the board).
              <BoardTuner embedded onClose={() => shop.close()} />
            ) : (
              <ul className="grid grid-cols-3 gap-2 short:grid-cols-4" aria-label={SHOP_CATEGORIES.find((c) => c.id === category)?.label}>
                {pieces.map((item) => {
                  const on = picked?.id === item.id;
                  const mine = owns(view.owned, item);
                  const worn = view.worn[item.category as OutfitCategory] === item.id;
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        aria-pressed={on}
                        onClick={() => shop.tryOn(item.id)}
                        className={cn(
                          "flex w-full flex-col items-center gap-1 rounded-lg border-[3px] border-ink p-1.5 text-card-foreground",
                          on ? "bg-card outline-3 outline-offset-1 outline-primary" : "bg-card",
                        )}
                      >
                        <span className="aspect-square w-full">
                          <ItemThumb item={item} character={character} />
                        </span>
                        <span className="line-clamp-2 min-h-[2lh] text-center text-xs font-semibold leading-tight">{item.name}</span>
                        <span className="flex h-4 items-center gap-0.5 font-display text-[11px] leading-none tabular-nums">
                          {worn ? (
                            <>
                              <Check className="size-3" aria-hidden="true" /> Puesta
                            </>
                          ) : mine ? (
                            "Tuya"
                          ) : (
                            <>
                              <Coins className="size-3 text-accent" aria-hidden="true" /> {item.price}
                            </>
                          )}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
            {view.error ? <p className="font-display text-[11px] leading-tight text-primary">{view.error}</p> : null}
          </div>
        </div>

        {action ? (
          <PixelButton tone={action.tone} onClick={action.run} disabled={action.disabled} className="w-full shrink-0">
            {action.label}
          </PixelButton>
        ) : (
          <PixelButton onClick={() => shop.close()} className="w-full shrink-0">
            Listo
          </PixelButton>
        )}
      </GbcPanel>
    </div>
  );
}
