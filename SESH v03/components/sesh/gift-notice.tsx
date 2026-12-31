"use client";

import { L } from "@/lib/i18n";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { account } from "@/lib/account";
import { CROWN, OUTFIT_BY_ID, type OutfitItem } from "@/lib/outfit/catalog";
import { seasonPresent } from "@/lib/outfit/rotation";
import { shop } from "@/lib/outfit/shop";
import { legacy } from "@/lib/legacy/client";
import { news } from "@/lib/news";
import { npc } from "@/lib/quests/npc";
import { DEFAULT_PREFS, prefs } from "@/lib/skate/prefs";
import { useNoticeTurn } from "./goals-ui";
import { useCompeting } from "./quest-ui";
import { CloseButton } from "./ui/close-button";
import { PixelButton } from "./ui/pixel";
import { SwipeAway } from "./ui/swipe-away";
import { useHud } from "./use-hud";

/** On screen this long, it's been seen: it goes on its own and doesn't come back. */
const SEEN_MS = 20_000;

/** The cockroach (the guests') wears nothing: they're told once, and again when they come in with a cat. */
const useCanWear = () => useSyncExternalStore(prefs.subscribe, prefs.get, () => DEFAULT_PREFS).character !== "cucaracha";

// (the crown, once per month won)
const readId = (item: OutfitItem, canWear: boolean) => `regalo-${item.id.replace("fit:", "")}${item.prize ? `-${legacy.get().champion.at(-1) ?? ""}` : ""}${canWear ? "" : "-invitado"}`;

/** The month's champion's crown, till they've been told it's theirs; or the holidays' present (catalog.ts `season`), while it's there, you haven't got it and haven't been told. */
export function usePresent(): OutfitItem | null {
  useSyncExternalStore(news.subscribe, news.get, () => 0);
  const { owned, worn } = useSyncExternalStore(shop.subscribe, shop.get, shop.get);
  const canWear = useCanWear();
  const crown = OUTFIT_BY_ID.get(CROWN)!;
  if (canWear && owned.includes(CROWN) && worn.gorra !== CROWN && !news.isRead(readId(crown, true))) return crown;
  const item = seasonPresent();
  if (!item || (canWear && (owned.includes(item.id) || worn[item.category] === item.id)) || news.isRead(readId(item, canWear))) return null;
  return item;
}

/** "¡Felices fiestas, tenés un regalo!" as you get into the park: the present on your own skater, and a button to put it on. */
export function GiftNotice() {
  const { phase } = useHud();
  const competing = useCompeting();
  // (on a phone on its side it'd be under what they're telling you)
  const talking = useSyncExternalStore(npc.subscribe, () => npc.talking, () => false);
  const turn = useNoticeTurn();
  const present = usePresent();
  const canWear = useCanWear();
  // (read already, it stays till it has slid out)
  const [leaving, setLeaving] = useState<OutfitItem | null>(null);
  const item = present ?? leaving;
  if (phase !== "playing" || !turn || competing || talking || !item) return null;
  return (
    <SwipeAway
      onClose={() => {
        setLeaving(item);
        news.readUpdate(readId(item, canWear));
      }}
      onGone={() => setLeaving(null)}
    >
      {(close) => <GiftCard item={item} canWear={canWear} close={close} />}
    </SwipeAway>
  );
}

function GiftCard({ item, canWear, close }: { item: OutfitItem; canWear: boolean; close: () => void }) {
  const { character } = useSyncExternalStore(prefs.subscribe, prefs.get, () => DEFAULT_PREFS);
  const [picture, setPicture] = useState("");
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    const timer = setTimeout(() => latest.current(), SEEN_MS);
    return () => clearTimeout(timer);
  }, []);
  useEffect(() => {
    let live = true;
    void import("@/lib/skate/render3d/outfit-thumbs")
      .then(({ outfitThumb }) => outfitThumb(item, character))
      .then((url) => {
        if (live) setPicture(url);
      });
    return () => {
      live = false;
    };
  }, [item, character]);
  return (
    <section role="status" aria-label={item.prize ? L("Premio del mes", "The month's prize") : L("Regalo de las fiestas", "Holiday gift")} className="flex items-stretch gap-2.5 rounded-lg border-[3px] border-ink bg-card p-2 text-ink shadow-[3px_3px_0_0_var(--ink)]">
      <span className="size-20 shrink-0 overflow-hidden rounded-md border-2 border-ink bg-[#f8f8f0]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {picture ? <img src={picture} alt={item.name} className="gift-wiggle size-full object-cover" /> : null}
      </span>
      <div className="flex min-w-0 flex-1 flex-col justify-between gap-1.5">
        <div className="flex items-start gap-1.5">
          <p className="min-w-0 flex-1 font-display text-[13px] uppercase leading-tight">{item.prize ? L("¡Ganaste el mes! La coronita es tuya hasta el próximo rank", "You won the month! The crown is yours till the next rank") : L("¡Felices fiestas, tenés un regalo!", "Happy holidays, you got a gift!")}</p>
          <CloseButton onClick={close} label={L("Cerrar el regalo", "Close the gift")} className="size-8" />
        </div>
        <PixelButton
          className="min-h-11 w-full px-2 py-1.5"
          onClick={(e) => {
            // (in the park the space bar is the ollie, not this button again)
            e.currentTarget.blur();
            if (canWear) void shop.wear(item.id);
            else account.signIn();
            close();
          }}
        >
          {canWear ? (item.prize ? L("Ponérmela", "Wear it") : L("Ponérmelo", "Wear it")) : L("Entrar con Google", "Sign in with Google")}
        </PixelButton>
      </div>
    </section>
  );
}
