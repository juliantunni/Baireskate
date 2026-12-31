"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Pencil, Plus } from "lucide-react";
import { CoinIcon } from "./coin-icon";
import { legacy } from "@/lib/legacy/client";
import { BOARD_PRICE, MAX_BOARDS } from "@/lib/legacy/types";
import { OUTFIT_BY_ID, OUTFIT_ITEMS, SHOP_CATEGORIES, type OutfitItem } from "@/lib/outfit/catalog";
import { shop } from "@/lib/outfit/shop";
import { isYours, onSale, timeLeft, weeklyItems } from "@/lib/outfit/rotation";
import type { OutfitCategory } from "@/lib/outfit/types";
import { CloseButton } from "./ui/close-button";
import { cn } from "@/lib/utils";
import { DEFAULT_PREFS, prefs } from "@/lib/skate/prefs";
import { CategoryIcon, HangerIcon } from "./outfit-icons";
import { ItemThumb } from "./outfit-thumb";
import { OutfitPreview } from "./outfit-preview";
import { BoardTuner } from "./board-tuner";
import { usePendingHighlights } from "./quest-ui";
import { BoardSpinner } from "./board-spinner";
import { RiderPreview } from "./rider-preview";
import { GbcPanel, PanelTitle, PixelButton } from "./ui/pixel";
import { SignInPopup } from "./google-button";
import { formatPoints } from "./use-hud";

export { HangerIcon };

/** What goes first in its category: the holidays' present, then what you won (it'd be off the screen, last). */
const ahead = (item: OutfitItem) => (item.season && onSale(item.id) ? 2 : item.prize ? 1 : 0);
const owns = (owned: readonly string[], item: OutfitItem) => isYours(item, owned);

/**
 * The clothes shop (the hanger in the menu round your skater), drawn like the board editor: the
 * categories down the left (the one open in orange), the pieces in a grid, and you, big, on the
 * right in what you're trying on (drag to turn round). Lying down (a computer, a phone on its side)
 * it's those three columns; standing up (a phone) the categories go along the top, you under them
 * and the grid below. Picking a piece of yours puts it on (again: takes it off); the button at the bottom buys the one tried on, or closes.
 */
export function ShopPanel() {
  const view = useSyncExternalStore(shop.subscribe, shop.get, shop.get);
  const { character } = useSyncExternalStore(prefs.subscribe, prefs.get, () => DEFAULT_PREFS);
  const boards = useSyncExternalStore(legacy.subscribe, legacy.get, legacy.get);
  // "Tablas": the collection (tiles turning), or the editor for the one picked (the pencil).
  // A guest going to buy: the way in with Google.
  const [signIn, setSignIn] = useState(false);
  const [editing, setEditing] = useState(false);
  // (the rat sent you to your board: its tab, then the pencil)
  const toBoard = usePendingHighlights().has("board");
  const [boardMessage, setBoardMessage] = useState<string | null>(null);
  // In "Esta semana" (pieces of every kind): the last one picked, for the button below.
  const [weekPick, setWeekPick] = useState<string | null>(null);
  const close = useRef(shop.close);
  // (only while it's open: otherwise Escape is the pause's)
  useEffect(() => {
    if (!view.open) return;
    const onKey = (event: KeyboardEvent) => {
      // (the colour wheel, when open over the board editor, closes first)
      if (event.key !== "Escape" || document.querySelector("[data-color-wheel], [data-sign-in]")) return;
      event.stopPropagation();
      close.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [view.open]);
  if (!view.open) {
    if (signIn) setSignIn(false);
    return null;
  }

  const category = view.category;
  if (category !== "tabla" && editing) setEditing(false);
  // "Esta semana": this week's three dear pieces. Elsewhere a weekly piece shows only once it's yours.
  const week = weeklyItems();
  const pieces =
    category === "tabla"
      ? []
      : category === "semana"
        ? week
        : OUTFIT_ITEMS.filter((i) => i.category === category && (owns(view.owned, i) || onSale(i.id))).sort((a, b) => ahead(b) - ahead(a));
  // A holiday's present here (first in the grid): said over it.
  const present = category === "semana" ? undefined : pieces.find((i) => i.season && onSale(i.id));
  const picked =
    category === "tabla"
      ? undefined
      : category === "semana"
        ? week.find((i) => i.id === weekPick && view.trying[i.category] === i.id)
        : OUTFIT_BY_ID.get(view.trying[category] ?? "");
  // A guest's coins wait for an account: they show here, but they're spent signed in.
  const guest = view.guest;
  const coins = guest ? boards.pending : (view.coins ?? 0);

  let action: { label: React.ReactNode; run: () => void; disabled?: boolean; tone: "primary" | "paper" } | null = null;
  if (picked && guest) {
    action = {
      label: picked.price === 0 ? (
        "Ponérmelo"
      ) : (
        <>
          Comprar <CoinIcon className="size-3.5" /> {picked.price}
        </>
      ),
      run: () => setSignIn(true),
      tone: "primary",
    };
  } else if (picked) {
    if (!owns(view.owned, picked)) {
      const short = coins < picked.price;
      action = {
        label: short ? (
          `Te faltan ${formatPoints(picked.price - coins)}`
        ) : (
          <>
            Comprar <CoinIcon className="size-3.5" /> {picked.price}
          </>
        ),
        run: () => void shop.buy(picked.id),
        disabled: short || view.busy,
        tone: "primary",
      };
    }
  }
  // A piece of yours: picking it puts it on (picked = worn, nothing more to press); picking the one you wear takes it off.
  // One that isn't: picking it tries it on the big rider, and the button below buys it.
  const pick = (item: OutfitItem) => {
    setWeekPick(item.id);
    // (a guest only tries things on: nothing's theirs till they come in)
    if (guest || !owns(view.owned, item)) return shop.tryOn(item.id);
    const c = item.category as OutfitCategory;
    if (view.worn[c] === item.id) void shop.takeOff(c);
    else void shop.wear(item.id);
  };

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
        className="flex max-h-[calc(100dvh-1.5rem)] w-full max-w-sm flex-col gap-3 overflow-hidden p-4 landscape:max-w-3xl short:gap-2 short:p-3"
      >
        <div className="flex shrink-0 items-center justify-between gap-2">
          <PanelTitle id="shop-title">Tus cosas</PanelTitle>
          <span className="flex items-center gap-1 font-display text-[13px] tabular-nums">
            <CoinIcon className="size-3.5" />
            {view.coins === null && !guest ? "…" : formatPoints(coins)}
          </span>
          <CloseButton onClick={() => shop.close()} />
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-3 landscape:flex-row">
          {/* Categories: a row on a standing phone, a column lying down. */}
          <div role="tablist" aria-label="Categorías" className="flex shrink-0 gap-1.5 landscape:flex-col landscape:overflow-y-auto short:grid short:grid-cols-2 short:content-start">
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
                    toBoard && c.id === "tabla" && !on && "quest-pulse",
                  )}
                >
                  <CategoryIcon category={c.id} />
                </button>
              );
            })}
          </div>

          {/* You, in what you're trying on: on top standing up, on the right lying down. */}
          {category !== "tabla" ? (
            <OutfitPreview outfit={view.trying} className="h-52 shrink-0 rounded-lg bg-card landscape:order-last landscape:h-auto landscape:w-64 short:w-48" />
          ) : editing ? null : (
            // The board you ride, big, turning slowly; drag to turn it. The pencil opens the editor.
            <div className="relative h-52 shrink-0 rounded-lg bg-card landscape:order-last landscape:h-auto landscape:w-64 short:w-48">
              <RiderPreview character={null} board={legacy.activeBoard()} spinBoard className="absolute inset-0 size-full" />
              <button
                type="button"
                onClick={() => setEditing(true)}
                aria-label="Editar esta tabla"
                title="Editar esta tabla"
                className={cn("absolute right-2 top-2 flex size-10 items-center justify-center rounded-lg border-[3px] border-ink bg-primary text-ink shadow-[2px_3px_0_0_var(--ink)]", toBoard && "quest-pulse")}
              >
                <Pencil className="size-5" aria-hidden="true" />
              </button>
            </div>
          )}

          {/* The pieces (or the board editor) scroll on their own and fade out at the bottom: the
              header, the categories, you and the button below always stay in view. */}
          <div className="scroll-fade -m-1 flex min-h-0 min-w-0 flex-1 flex-col gap-2 overflow-y-auto overscroll-contain p-1 pb-8">
            {category === "tabla" ? (
              editing ? (
                <BoardTuner embedded onClose={() => shop.close()} onBack={() => setEditing(false)} />
              ) : (
                <ul className="grid grid-cols-3 gap-2 short:grid-cols-4" aria-label="Tus tablas">
                  {boards.boards.map((b) => {
                    const on = b.id === boards.activeBoard;
                    return (
                      <li key={b.id}>
                        <button
                          type="button"
                          aria-pressed={on}
                          onClick={() => void legacy.selectBoard(b.id).then(setBoardMessage)}
                          aria-label={b.name}
                          className={cn("flex aspect-[3/4] w-full items-center justify-center rounded-lg border-[3px] border-ink bg-card p-1.5 text-card-foreground", on && "outline-3 outline-offset-1 outline-primary")}
                        >
                          <BoardSpinner board={b} />
                        </button>
                      </li>
                    );
                  })}
                  {/* The free slots: a new board for the price (fills the grid's rows, up to the most you can have). */}
                  {Array.from({ length: Math.max(0, Math.min(MAX_BOARDS, Math.max(6, Math.ceil((boards.boards.length + 1) / 3) * 3)) - boards.boards.length) }, (_, i) => (
                    <li key={`new-${i}`}>
                      <button
                        type="button"
                        onClick={() => (guest ? setSignIn(true) : void legacy.buyBoard().then(setBoardMessage))}
                        disabled={!guest && (coins < BOARD_PRICE || view.busy)}
                        title={!guest && coins < BOARD_PRICE ? `Te faltan ${formatPoints(BOARD_PRICE - coins)} monedas` : undefined}
                        className="flex aspect-[3/4] h-full w-full flex-col items-center justify-center gap-1 rounded-lg border-[3px] border-dashed border-ink bg-card p-1.5 font-display text-[11px] uppercase leading-tight text-card-foreground disabled:opacity-50"
                      >
                        <Plus className="size-5" aria-hidden="true" />
                        Tabla nueva
                        <span className="flex items-center gap-0.5 tabular-nums">
                          <CoinIcon className="size-3" /> {BOARD_PRICE}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )
            ) : (
              <>
              {category === "semana" ? (
                <p className="flex items-center justify-between gap-2 font-display text-[11px] uppercase leading-tight">
                  <span>Solo esta semana</span>
                  <span className="rounded-md border-2 border-ink bg-primary px-1.5 py-0.5 tabular-nums text-ink">Se va en {timeLeft()}</span>
                </p>
              ) : null}
              {present ? (
                <p className="flex items-center justify-between gap-2 font-display text-[11px] uppercase leading-tight">
                  <span>Regalo de las fiestas</span>
                  <span className="rounded-md border-2 border-ink bg-primary px-1.5 py-0.5 text-ink">{present.season!.label}</span>
                </p>
              ) : null}
              <ul className="grid grid-cols-3 gap-2 short:grid-cols-4" aria-label={SHOP_CATEGORIES.find((c) => c.id === category)?.label}>
                {pieces.map((item) => {
                  const on = picked?.id === item.id;
                  const mine = owns(view.owned, item);
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        aria-pressed={on}
                        onClick={() => pick(item)}
                        disabled={view.busy}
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
                          {item === present ? "Gratis" : mine ? null : (
                            <>
                              <CoinIcon className="size-3" /> {item.price}
                            </>
                          )}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              </>
            )}
            {view.error ? <p className="font-display text-[11px] leading-tight text-primary">{view.error}</p> : null}
            {category === "tabla" && boardMessage ? <p className="font-display text-[11px] leading-tight text-primary">{boardMessage}</p> : null}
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
      {signIn ? <SignInPopup onClose={() => setSignIn(false)} /> : null}
    </div>
  );
}
