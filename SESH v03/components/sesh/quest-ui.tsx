"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { MessageCircle } from "lucide-react";
import { NPC_NAME, npc, type NpcView } from "@/lib/quests/npc";
import { quests, type QuestView } from "@/lib/quests/tracker";
import { GbcPanel, PixelButton } from "./ui/pixel";
import { useHud } from "./use-hud";

const NPC_IDLE: NpcView = { near: false, dialog: null, hasQuest: false };
const QUEST_IDLE: QuestView = { active: null, done: [], finished: null };

/** What the Profe says: one line at a time; on the last one, the choices. */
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
      <p className="font-display text-[9px] uppercase leading-none text-muted-foreground">{NPC_NAME}</p>
      <p className="text-pretty text-sm leading-snug" aria-live="polite">
        {d.lines[d.index]}
      </p>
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

/** The quest you're on, small, under your coins; and a notice when one is done. */
export function QuestTracker() {
  const view = useSyncExternalStore(quests.subscribe, quests.get, () => QUEST_IDLE);
  const { phase } = useHud();
  const [notice, setNotice] = useState<QuestView["finished"]>(null);
  useEffect(() => {
    if (!view.finished) return;
    setNotice(view.finished);
    const timer = setTimeout(() => setNotice(null), 5000);
    return () => clearTimeout(timer);
  }, [view.finished]);
  if (phase !== "playing") return null;
  const active = view.active;
  return (
    <>
      {active ? (
        <div className="flex max-w-[15rem] flex-col gap-1 rounded-sm border-4 border-ink bg-card/90 px-2 py-1.5 text-card-foreground" aria-label="Misión actual">
          <span className="font-display text-[8px] uppercase leading-none text-muted-foreground">Misión: {active.def.name}</span>
          <ul className="flex flex-col gap-0.5">
            {active.def.objectives.map((o) => {
              const p = active.progress[o.id] ?? 0;
              const done = p >= o.goal;
              const count = o.format ? o.format(p) : o.goal > 1 ? `${Math.floor(p)}/${o.goal}` : null;
              return (
                <li key={o.id} className={done ? "text-[11px] leading-snug text-muted-foreground line-through" : "text-[11px] leading-snug"}>
                  {done ? "✓ " : "· "}
                  {o.label}
                  {count && !done ? <span className="tabular-nums text-muted-foreground"> ({count})</span> : null}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
      {notice ? (
        <div key={notice.id} className="combo-pop rounded-sm border-4 border-ink bg-accent px-2 py-1.5 text-accent-foreground" role="status">
          <p className="font-display text-[9px] uppercase leading-tight">¡Misión cumplida! {notice.quest}</p>
          <p className="font-display text-[8px] leading-tight">Ganaste {notice.reward}. Pasá a ver al Profe.</p>
        </div>
      ) : null}
    </>
  );
}
