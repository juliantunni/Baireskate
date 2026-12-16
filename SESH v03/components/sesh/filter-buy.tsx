"use client";

import { useEffect, useState } from "react";
import { legacy } from "@/lib/legacy/client";
import { priceOf } from "@/lib/legacy/unlocks";
import { track } from "@/lib/metrics";
import { cn } from "@/lib/utils";
import { CoinIcon } from "./coin-icon";
import { formatPoints } from "./use-hud";

/**
 * Buys a one-use filter (the clip's VHS, the photo's Polaroid): like the unlock button of a character on
 * the start screen, without the padlock: the coin and the price ("x1" in front when `once`). A sweep of
 * light crosses it every 3 s. `nudge` shakes it (you tried to finish without paying).
 */
export function FilterBuy({ item, onPaid, once = false, nudge = 0, className }: { item: string; onPaid: () => void; once?: boolean; nudge?: number; className?: string }) {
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
        aria-label={`Comprar el filtro por ${price} monedas${once ? ", un solo uso" : ""}`}
        className={cn(
          "buy-shine flex items-center gap-1 rounded-md border-[3px] border-ink bg-accent px-2 py-1 font-display text-[12px] uppercase leading-none text-ink shadow-[2px_2px_0_0_var(--ink)] disabled:opacity-70",
          nudge > 0 && "bail-shake",
        )}
      >
        {buying ? (
          "…"
        ) : (
          <>
            {once ? <span className="mr-0.5">x1</span> : null}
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
