"use client";

import { useEffect, useState } from "react";
import { legacy } from "@/lib/legacy/client";
import { priceOf } from "@/lib/legacy/unlocks";
import { track } from "@/lib/metrics";
import { cn } from "@/lib/utils";
import { CoinIcon } from "./coin-icon";
import { formatPoints } from "./use-hud";
import { PixelButton } from "./ui/pixel";

/**
 * Buys a one-use filter (the clip's VHS, the photo's Polaroid): like the unlock button of a character on
 * the start screen, without the padlock: the coin and the price. A sweep of
 * light crosses it every 3 s. `nudge` shakes it (you tried to finish without paying).
 */
export function FilterBuy({ item, onPaid, nudge = 0, className }: { item: string; onPaid: () => void; nudge?: number; className?: string }) {
  const price = priceOf(item) ?? 0;
  const [buying, setBuying] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  // (the server's no, for a moment, over the middle of the screen)
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(null), 3000);
    return () => clearTimeout(t);
  }, [note]);
  const buy = async () => {
    setBuying(true);
    setNote(null);
    const why = await legacy.buy(item);
    setBuying(false);
    if (why) {
      setNote(why);
      return;
    }
    track("buy", { id: item, price });
    onPaid();
  };
  return (
    <span className={cn("relative inline-flex", className)}>
      <button
        key={nudge}
        type="button"
        disabled={buying}
        onClick={() => void buy()}
        aria-label={`Comprar el filtro por ${price} monedas, un solo uso`}
        className={cn(
          "buy-shine flex items-center gap-1 rounded-md border-[3px] border-ink bg-accent px-2 py-1 font-display text-[12px] uppercase leading-none text-ink shadow-[2px_2px_0_0_var(--ink)] disabled:opacity-70",
          nudge > 0 && "bail-shake",
        )}
      >
        {buying ? (
          "…"
        ) : (
          <>
            <CoinIcon className="size-3.5" />${formatPoints(price)}
          </>
        )}
      </button>
      {note ? (
        <span role="alert" className="fixed left-1/2 top-[38%] z-50 w-max max-w-[80vw] -translate-x-1/2 rounded-lg border-[3px] border-ink bg-[#f6f4ea] px-3 py-2 text-center font-display text-xs uppercase leading-tight text-ink shadow-[3px_3px_0_0_var(--ink)]">
          {note}
        </span>
      ) : null}
    </span>
  );
}

/**
 * Before throwing away a clip or photo whose filter you paid for: it's one use, so it goes with it.
 * `discard` throws it away; with nothing paid it does at once.
 */
export function useDiscardGuard(paid: boolean, what: string, discard: () => void) {
  const [asking, setAsking] = useState(false);
  const ask = () => (paid ? setAsking(true) : discard());
  const dialog = asking ? (
    <div data-pad-menu className="pointer-events-auto fixed inset-0 z-[60] flex items-center justify-center bg-ink/70 p-4" role="alertdialog" aria-modal="true" aria-labelledby="lose-filter">
      <div className="flex w-full max-w-xs flex-col gap-3 rounded-xl border-[3px] border-ink bg-[#f6f4ea] p-4 text-ink shadow-[4px_4px_0_0_var(--ink)]">
        <p id="lose-filter" className="text-center font-display text-sm uppercase leading-snug">
          ¡Perderás {what} que compraste! ¿Descartar igual?
        </p>
        <div className="grid grid-cols-2 gap-2">
          <PixelButton tone="paper" autoFocus onClick={() => setAsking(false)}>
            No
          </PixelButton>
          <PixelButton
            onClick={() => {
              setAsking(false);
              discard();
            }}
          >
            Descartar
          </PixelButton>
        </div>
      </div>
    </div>
  ) : null;
  return { ask, dialog };
}
