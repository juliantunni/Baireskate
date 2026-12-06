"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { MessageCircle } from "lucide-react";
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
      <p className="font-display text-[9px] uppercase leading-none text-muted-foreground">{NPC_NAME}</p>
      <p className="text-pretty text-sm leading-snug" aria-live="polite">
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

/** The quest you're on, small, under your coins; and a notice when one is done. */
export function QuestTracker() {
  const view = useSyncExternalStore(quests.subscribe, quests.get, () => QUEST_IDLE);
  const { phase } = useHud();
  const [notice, setNotice] = useState<QuestView["finished"]>(null);
  const [showHow, setShowHow] = useState(true);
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
        <div className="flex max-w-[14rem] flex-col gap-1 rounded-sm border-2 border-ink bg-card/85 px-2 py-1 text-card-foreground" aria-label="Misión actual">
          <span className="font-display text-[8px] uppercase leading-none text-muted-foreground">
            Misión: {active.def.name} · {active.def.objectives.filter((o) => (active.progress[o.id] ?? 0) >= o.goal).length}/{active.def.objectives.length}
          </span>
          <ul className="flex flex-col gap-0.5">
            {/* Only what's left (discreet); how many are done goes in the title. */}
            {active.def.objectives
              .filter((o) => (active.progress[o.id] ?? 0) < o.goal)
              .map((o) => {
                const p = active.progress[o.id] ?? 0;
                const count = o.format ? o.format(p) : o.goal > 1 ? `${Math.floor(p)}/${o.goal}` : null;
                return (
                  <li key={o.id} className="text-[10px] leading-snug">
                    · {o.label}
                    {count ? <span className="tabular-nums text-muted-foreground"> ({count})</span> : null}
                  </li>
                );
              })}
          </ul>
          {(() => {
            // How to do the next thing left, drawn (tap to hide it).
            const next = active.def.objectives.find((o) => (active.progress[o.id] ?? 0) < o.goal && o.tip);
            if (!next?.tip) return null;
            return (
              <div className="pointer-events-auto border-t-2 border-ink/30 pt-1">
                <button type="button" onClick={() => setShowHow((v) => !v)} className="font-display text-[7px] uppercase leading-none text-muted-foreground underline" aria-expanded={showHow}>
                  {showHow ? "Ocultar cómo" : "¿Cómo se hace?"}
                </button>
                {showHow ? (
                  <div className="mt-1">
                    <StickTip tip={next.tip} text />
                  </div>
                ) : null}
              </div>
            );
          })()}
        </div>
      ) : null}
      {notice ? (
        <div key={notice.id} className="combo-pop rounded-sm border-4 border-ink bg-accent px-2 py-1.5 text-accent-foreground" role="status">
          <p className="font-display text-[9px] uppercase leading-tight">¡Misión cumplida! {notice.quest}</p>
          <p className="font-display text-[8px] leading-tight">Ganaste {notice.reward}. Pasá a ver a {NPC_NAME}.</p>
        </div>
      ) : null}
    </>
  );
}
