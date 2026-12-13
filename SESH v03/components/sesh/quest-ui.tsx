"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { npc, npcName, type NpcView } from "@/lib/quests/npc";
import { quests, type QuestView } from "@/lib/quests/tracker";
import type { QuestHighlight } from "@/lib/quests/types";
import { anchors, radialMenu } from "@/lib/skate/screen-anchor";
import { BoardTuner } from "./board-tuner";
import { StickTip } from "./stick-tip";
import { TapAway } from "./ui/tap-away";
import { GbcPanel, PixelButton } from "./ui/pixel";
import { useHud } from "./use-hud";

const NPC_IDLE: NpcView = { near: null, dialog: null, hasQuest: [], shop: false };
const QUEST_IDLE: QuestView = { active: null, done: [], finished: null };

/**
 * What a regular says: one line at a time (with the moves drawn when they explain
 * one); on the last, the choices. (To start talking: tap the bubble over their
 * head, E, or a gamepad's B.) Christian's boards open from here too.
 */
export function NpcDialog() {
  const view = useSyncExternalStore(npc.subscribe, npc.get, () => NPC_IDLE);
  const { phase } = useHud();
  if (phase !== "playing") return null;
  const d = view.dialog;
  if (!d) return null;
  const last = d.index >= d.lines.length - 1;
  const name = npcName(d.npc);
  return (
    <>
    <TapAway onClose={() => npc.close()} />
    <GbcPanel className="pointer-events-auto relative flex w-[min(26rem,86vw)] flex-col gap-3 p-3" role="dialog" aria-label={`${name} te habla`}>
      <p className="font-display text-[12px] uppercase leading-none text-muted-foreground">{name}</p>
      <p className="text-pretty text-base font-medium leading-snug" aria-live="polite">
        {d.lines[d.index]?.text}
      </p>
      {d.lines[d.index]?.by ? <p className="-mt-1 text-sm italic leading-snug text-muted-foreground">— {d.lines[d.index]!.by}</p> : null}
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
    </>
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
          <p className="text-sm font-semibold leading-tight">
            Ganaste {notice.reward}. Pasá a ver a {npcName(notice.giver)}.
          </p>
        </div>
      ) : null}
    </>
  );
}

/** Christian's boards (the shop and the editor), opened from his talk. */
export function NpcShop() {
  const view = useSyncExternalStore(npc.subscribe, npc.get, () => NPC_IDLE);
  const { phase } = useHud();
  return view.shop && phase === "playing" ? <BoardTuner onClose={() => npc.closeShop()} /> : null;
}

/** What to make pulse on the HUD right now (the step to do of the quest you're on). */
export function usePendingHighlights(): ReadonlySet<QuestHighlight> {
  const view = useSyncExternalStore(quests.subscribe, quests.get, () => QUEST_IDLE);
  void view;
  const h = quests.highlight();
  return new Set(h ? [h] : []);
}

/**
 * A quest step that's "tap your skater": a ring pulsing round them (until the
 * menu opens).
 */
export function SkaterHint() {
  const pending = usePendingHighlights();
  const open = useSyncExternalStore(radialMenu.subscribe, radialMenu.get, () => false);
  const { phase } = useHud();
  const ref = useRef<HTMLDivElement>(null);
  const on = (pending.has("skater") || pending.has("graffiti")) && !open && phase === "playing";
  useEffect(() => {
    if (!on) return;
    const place = () => {
      const p = anchors.get("skater");
      const el = ref.current;
      if (!el) return;
      el.style.visibility = p ? "visible" : "hidden";
      if (p) el.style.transform = `translate(${p.x}px, ${p.y}px)`;
    };
    place();
    return anchors.subscribe(place);
  }, [on]);
  if (!on) return null;
  return (
    <div ref={ref} aria-hidden="true" className="pointer-events-none fixed left-0 top-0 z-20" style={{ visibility: "hidden" }}>
      <span className="tap-ripple absolute -left-12 -top-12 size-24 rounded-full border-[3px] border-accent" />
      <span className="tap-ripple absolute -left-12 -top-12 size-24 rounded-full border-[3px] border-accent [animation-delay:0.6s]" />
      <span className="hud-ink absolute left-1/2 top-12 -translate-x-1/2 whitespace-nowrap font-display text-xs uppercase text-accent">Presioná sobre tu personaje</span>
    </div>
  );
}
