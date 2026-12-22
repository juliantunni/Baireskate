"use client";

import { useSyncExternalStore } from "react";
import { legacy } from "@/lib/legacy/client";
import { crew } from "@/lib/multiplayer/crew";
import { dm } from "@/lib/multiplayer/dm";
import { net } from "@/lib/multiplayer/net";
import { learned } from "@/lib/progress/learned";
import { usePendingHighlights } from "./quest-ui";
import { useHud } from "./use-hud";

/** Been in company at some point this visit: the chat stays from then on. */
let hadCompany = false;

/**
 * What the HUD shows so far. A new player gets the stick, the gestures and the pause; the rest comes as
 * it starts to mean something: coins with the first coin, the best combo with the first combo, who's
 * online and the chat when there's someone else, the camera and photo buttons with the first trick.
 */
export function useHudStage(): { coins: boolean; combo: boolean; people: boolean; tools: boolean } {
  const park = useSyncExternalStore(legacy.subscribe, legacy.get, legacy.get);
  const live = useSyncExternalStore(net.subscribe, net.get, net.get);
  const dms = useSyncExternalStore(dm.subscribe, dm.get, dm.get);
  const mine = useSyncExternalStore(crew.subscribe, crew.get, crew.get);
  const tricks = useSyncExternalStore(learned.subscribe, learned.get, learned.get);
  const pending = usePendingHighlights();
  const { bestLine, phase } = useHud();
  if (live.count > 1) hadCompany = true;
  return {
    coins: (park.coins ?? 0) > 0 || park.pending > 0 || park.sessionCoins > 0,
    combo: bestLine > 0,
    // (a full park says so; a mission about the chat, or your crew's, needs it)
    people: hadCompany || live.status === "full" || live.log.length > 0 || dms.chats.length > 0 || !!mine.crew || pending.has("chat") || phase === "watching",
    tools: tricks.length > 0 || park.bestCombo > 0 || pending.has("camera") || pending.has("photo"),
  };
}
