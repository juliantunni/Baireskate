"use client";

import { L } from "@/lib/i18n";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Menu } from "lucide-react";
import { graphics } from "@/lib/skate/graphics";
import { npc } from "@/lib/quests/npc";
import { useNoticeTurn } from "./goals-ui";
import { useCompeting } from "./quest-ui";
import { CloseButton } from "./ui/close-button";
import { SwipeAway } from "./ui/swipe-away";
import { useHud } from "./use-hud";

/** On screen this long, it's been seen: it goes on its own. */
const SEEN_MS = 20_000;

/**
 * "Puede que necesites bajar la resolución" (Julián, 26-dic): in the park, once, when the device looks weak
 * for its graphics level or the game ran slow at it (lib/skate/graphics.ts `lower`).
 */
export function GraphicsNotice() {
  const { phase } = useHud();
  const competing = useCompeting();
  const talking = useSyncExternalStore(npc.subscribe, () => npc.talking, () => false);
  const turn = useNoticeTurn();
  const lower = useSyncExternalStore(graphics.subscribe, graphics.lower, () => false);
  // (told already, it stays till it has slid out)
  const [leaving, setLeaving] = useState(false);
  if (phase !== "playing" || !turn || competing || talking || !(lower || leaving)) return null;
  return (
    <SwipeAway
      onClose={() => {
        setLeaving(true);
        graphics.told();
      }}
      onGone={() => setLeaving(false)}
    >
      {(close) => <GraphicsCard close={close} />}
    </SwipeAway>
  );
}

function GraphicsCard({ close }: { close: () => void }) {
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    const timer = setTimeout(() => latest.current(), SEEN_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <section role="status" aria-label={L("Resolución", "Resolution")} className="flex items-start gap-2 rounded-lg border-[3px] border-ink bg-card p-2 text-ink shadow-[3px_3px_0_0_var(--ink)]">
      <p className="min-w-0 flex-1 text-[13px] leading-snug">
        <span className="font-display uppercase">{L("Puede que necesites bajar la resolución.", "You might need to lower the resolution.")}</span> {L("Encontrá los ajustes de gráficos en el menú", "Find the graphics settings in the menu")}{" "}
        <span className="inline-flex size-6 translate-y-1 items-center justify-center rounded-md border-2 border-ink bg-card" aria-label={L("(el ícono de rayitas)", "(the lines icon)")}>
          <Menu className="size-3.5" aria-hidden="true" />
        </span>
        .
      </p>
      <CloseButton onClick={close} label={L("Cerrar el aviso", "Close")} className="size-8" />
    </section>
  );
}
