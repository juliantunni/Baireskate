"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { MessageCircle, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { NPC_NAME, npc, type NpcView } from "@/lib/quests/npc";
import { quests, type QuestView } from "@/lib/quests/tracker";
import { StickTip } from "./stick-tip";
import { GbcPanel, PixelButton } from "./ui/pixel";
import { useHud } from "./use-hud";

const NPC_IDLE: NpcView = { near: false, dialog: null, hasQuest: false };
const QUEST_IDLE: QuestView = { active: null, done: [], finished: null };

/** What Christian says: one line at a time (with the stick moves drawn when he explains one); on the last, the choices. */
export function NpcDialog() {
  const view = useSyncExternalStore(npc.subscribe, npc.get, () => NPC_IDLE);
  const { phase } = useHud();
  if (phase !== "playing") return null;
  const d = view.dialog;
  if (!d) {
    // Next to him on a phone: a button to talk (on a computer, E or a gamepad's A).
    return view.near ? (
      <PixelButton tone="accent" className="pointer-events-auto px-3 py-2" onClick={() => npc.interact()} aria-label={`Hablar con ${NPC_NAME}`}>
        <MessageCircle className="size-4" aria-hidden="true" />
        Hablar
      </PixelButton>
    ) : null;
  }
  const last = d.index >= d.lines.length - 1;
  return (
    <GbcPanel className="pointer-events-auto flex w-[min(26rem,86vw)] flex-col gap-3 p-3" role="dialog" aria-label={`${NPC_NAME} te habla`}>
      <p className="font-display text-[12px] uppercase leading-none text-muted-foreground">{NPC_NAME}</p>
      <p className="text-pretty text-base font-medium leading-snug" aria-live="polite">
        {d.lines[d.index]?.text}
      </p>
      {d.lines[d.index]?.tip ? <StickTip tip={d.lines[d.index]!.tip!} /> : null}
      <div className="flex flex-wrap justify-end gap-2">
        {last ? (
          d.options.map((o, i) => (
            <PixelButton key={o.id} tone={i === 0 ? "primary" : "paper"} className="px-3 py-2" onClick={() => npc.choose(o.id)}>
              {o.label}
            </PixelButton>
          ))
        ) : (
          <PixelButton tone="paper" className="px-3 py-2" onClick={() => npc.interact()}>
            Seguir ▸
          </PixelButton>
        )}
      </div>
    </GbcPanel>
  );
}

/**
 * The quest you're on: just what's left, as bare lines over the game (the one
 * to do now bright, the rest faded). Its "?" opens how to do it, drawn; and a
 * notice when a quest is done.
 */
export function QuestTracker() {
  const view = useSyncExternalStore(quests.subscribe, quests.get, () => QUEST_IDLE);
  const { phase } = useHud();
  const [notice, setNotice] = useState<QuestView["finished"]>(null);
  const [howFor, setHowFor] = useState<string | null>(null);
  useEffect(() => {
    if (!view.finished) return;
    setNotice(view.finished);
    const timer = setTimeout(() => setNotice(null), 5000);
    return () => clearTimeout(timer);
  }, [view.finished]);
  if (phase !== "playing") return null;
  const active = view.active;
  const left = active ? active.def.objectives.filter((o) => (active.progress[o.id] ?? 0) < o.goal) : [];
  const current = left[0];
  // The "how" popup belongs to the objective it was opened for: it closes by itself once that one is done.
  const showing = current?.tip && howFor === current.id ? current.tip : null;
  return (
    <>
      {active && left.length ? (
        <div className="flex max-w-[min(15rem,60vw)] flex-col items-start gap-1.5">
          <ul className="flex flex-col gap-0.5" aria-label={`Misión: ${active.def.name}`}>
            {left.map((o, i) => {
              const p = active.progress[o.id] ?? 0;
              const count = o.format ? o.format(p) : o.goal > 1 ? `${Math.floor(p)}/${o.goal}` : null;
              return (
                <li key={o.id} className={cn("hud-ink flex items-center gap-1.5 text-base font-semibold leading-tight text-card", i > 0 && "opacity-55")}>
                  <span>
                    {o.label}
                    {count && i === 0 ? <span className="tabular-nums text-secondary"> ({count})</span> : null}
                  </span>
                  {i === 0 && o.tip ? (
                    <button
                      type="button"
                      onClick={() => setHowFor((id) => (id === o.id ? null : o.id))}
                      className="pointer-events-auto flex size-5 shrink-0 items-center justify-center rounded-lg border-2 border-ink bg-card font-display text-[12px] leading-none text-card-foreground [text-shadow:none] [-webkit-text-stroke:0] focus-visible:outline-2 focus-visible:outline-trim"
                      aria-expanded={showing !== null}
                      aria-label={`Cómo se hace: ${o.label}`}
                    >
                      ?
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ul>
          {showing ? (
            <GbcPanel className="pointer-events-auto relative w-[min(18rem,80vw)] p-2 pr-7" role="dialog" aria-label="Cómo se hace">
              <button
                type="button"
                onClick={() => setHowFor(null)}
                className="absolute right-1.5 top-1.5 flex size-5 items-center justify-center text-card-foreground"
                aria-label="Cerrar"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
              <StickTip tip={showing} text />
            </GbcPanel>
          ) : null}
        </div>
      ) : null}
      {notice ? (
        <div key={notice.id} className="combo-pop rounded-lg border-2 border-ink bg-accent px-2 py-1.5 text-accent-foreground" role="status">
          <p className="font-display text-[12px] uppercase leading-tight">¡Misión cumplida! {notice.quest}</p>
          <p className="text-sm font-semibold leading-tight">Ganaste {notice.reward}. Pasá a ver a {NPC_NAME}.</p>
        </div>
      ) : null}
    </>
  );
}
