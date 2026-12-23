"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Check, ChevronDown } from "lucide-react";
import { account } from "@/lib/account";
import { quests } from "@/lib/quests/tracker";
import { forDevice, useDevice } from "@/lib/skate/input-device";
import { cn } from "@/lib/utils";
import { useCompeting } from "./quest-ui";
import { CloseButton } from "./ui/close-button";
import { useHud } from "./use-hud";

const SHOWN_MS = 9000;
const PAPER = "rounded-lg border-[3px] border-ink bg-card text-card-foreground shadow-[3px_3px_0_0_var(--ink)]";

/** The day's three, crossed off as they're done, and what comes next. */
function DailyList() {
  const device = useDevice();
  const list = quests.dailyStatus();
  const all = list.every((d) => d.status === "completed");
  return (
    <>
      <ul className="flex flex-col gap-1">
        {list.map(({ def, status }) => {
          const done = status === "completed";
          return (
            <li key={def.id} className="flex items-start gap-1.5 text-[13px] leading-snug">
              <span className={cn("mt-0.5 flex size-4 shrink-0 items-center justify-center rounded border-2 border-ink", done && "bg-accent")}>
                {done ? <Check className="size-3" strokeWidth={4} aria-label="Hecho" /> : null}
              </span>
              <span className={cn("flex-1", done && "text-muted-foreground line-through")}>{forDevice(def.objectives[0]?.label ?? def.name, device)}</span>
              <span className="font-display text-[12px] leading-snug tabular-nums">{def.rewardText}</span>
            </li>
          );
        })}
      </ul>
      <p className="text-xs leading-snug text-muted-foreground">
        {all ? "¡Los tres! Mañana hay 3 nuevos." : "Mañana hay 3 nuevos."}
        {account.earns() ? "" : " Entrando con Google, pagan monedas."}
      </p>
    </>
  );
}

/** The day's challenges, for a moment: as they come up with the first combo, and each time one's done. */
export function DailyNotice() {
  const view = useSyncExternalStore(quests.subscribe, quests.get, quests.get);
  const { phase } = useHud();
  const competing = useCompeting();
  const key = view.daily?.key ?? 0;
  const [closed, setClosed] = useState(0);
  useEffect(() => {
    if (!key) return;
    const timer = setTimeout(() => setClosed(key), SHOWN_MS);
    return () => clearTimeout(timer);
  }, [key]);
  if (key <= closed || phase !== "playing" || competing) return null;
  return (
    <section aria-label="Retos de hoy" role="status" className={cn(PAPER, "pointer-events-auto relative flex w-[min(17rem,calc(100vw-5.5rem))] flex-col gap-1.5 p-2.5")}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-display text-[13px] uppercase leading-none">Retos de hoy</h2>
        <CloseButton onClick={() => setClosed(key)} label="Cerrar los retos" className="-mr-1 -mt-1 size-7" />
      </div>
      <DailyList />
    </section>
  );
}

/** In the pause: one line until it's tapped. */
export function DailyCard() {
  useSyncExternalStore(quests.subscribe, quests.get, quests.get);
  const [open, setOpen] = useState(false);
  const list = quests.dailyStatus();
  return (
    <section aria-label="Retos de hoy" className={cn(PAPER, "shrink-0")}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-11 w-full items-center gap-2 px-2.5 text-left focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-trim">
        <span className="flex-1 font-display text-[13px] uppercase leading-none">Retos de hoy</span>
        <span className="font-display text-[13px] leading-none tabular-nums">
          {list.filter((d) => d.status === "completed").length}/{list.length}
        </span>
        <ChevronDown className={cn("size-5 shrink-0 transition-transform", open && "rotate-180")} aria-hidden="true" />
      </button>
      {open ? (
        <div className="flex flex-col gap-1.5 border-t-2 border-ink px-2.5 py-2">
          <DailyList />
        </div>
      ) : null}
    </section>
  );
}
