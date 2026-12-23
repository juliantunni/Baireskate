"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ChevronLeft, ChevronRight, MessageCircle } from "lucide-react";
import { CloseButton } from "./ui/close-button";
import { cn } from "@/lib/utils";
import { TUTOR_NAME } from "@/lib/quests/tutorial";
import { npc, npcName, type NpcView } from "@/lib/quests/npc";
import { OBJECTIVE_DONE, QUEST_DONE, quests, type ObjectiveDoneEvent, type QuestView } from "@/lib/quests/tracker";
import { account } from "@/lib/account";
import { tanda } from "@/lib/skate/tanda";
import { ghostRun } from "@/lib/skate/ghost-run";
import { diagFlag } from "@/lib/skate/diag";
import { comp } from "@/lib/multiplayer/comp";
import { DEFAULT_PREFS, prefs } from "@/lib/skate/prefs";
import type { QuestHighlight } from "@/lib/quests/types";
import { anchors, questGuide, radialMenu, tutorGuide } from "@/lib/skate/screen-anchor";
import { BoardTuner } from "./board-tuner";
import { StickDrawing, StickTip, goofyMove, moveLabel } from "./stick-tip";
import { TapAway } from "./ui/tap-away";
import { GbcPanel, PixelButton } from "./ui/pixel";
import { useHud } from "./use-hud";
import { by } from "@/lib/skate/device-words";
import { forDevice, useDevice } from "@/lib/skate/input-device";

const NPC_IDLE: NpcView = { near: null, dialog: null, hasQuest: [], tutor: null, shop: false };
const QUEST_IDLE: QuestView = { active: null, ongoing: [], done: [], daily: null, finished: null };

/** In a competition (or skating a ghost): the quests and the tutorial step aside till it's over. */
export const useCompeting = () => {
  const inComp = useSyncExternalStore(comp.subscribe, () => comp.playing, () => false);
  const inGhost = useSyncExternalStore(ghostRun.subscribe, () => ghostRun.busy, () => false);
  return inComp || inGhost;
};

/**
 * What a regular says: one line at a time (with the moves drawn when they explain
 * one); on the last, the choices. (To start talking: tap the bubble over their
 * head, E, or a gamepad's B.) Christian's boards open from here too.
 */
export function NpcDialog() {
  const view = useSyncExternalStore(npc.subscribe, npc.get, () => NPC_IDLE);
  const { phase } = useHud();
  const device = useDevice();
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
        {forDevice(d.lines[d.index]?.text ?? "", device)}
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
const ARROW =
  "relative before:absolute before:-inset-2.5 before:content-[''] flex size-6 shrink-0 items-center justify-center rounded-md border-2 border-ink bg-card text-card-foreground shadow-[2px_2px_0_0_var(--ink)] active:translate-x-[2px] active:translate-y-[2px] active:shadow-none";

export function QuestTracker() {
  const view = useSyncExternalStore(quests.subscribe, quests.get, () => QUEST_IDLE);
  const { phase } = useHud();
  const competing = useCompeting();
  const device = useDevice();
  const [howFor, setHowFor] = useState<string | null>(null);
  // Tasks just done: they stay a moment, struck out by a line drawn across, then fade away.
  const [struck, setStruck] = useState<{ key: string; label: string }[]>([]);
  useEffect(() => {
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const strike = (label: string) => {
      const key = `${label}-${Math.random()}`;
      setStruck((list) => [...list, { key, label }]);
      const t = setTimeout(() => {
        timers.delete(t);
        setStruck((list) => list.filter((s) => s.key !== key));
      }, 1600);
      timers.add(t);
    };
    const onDone = (event: Event) => strike((event as CustomEvent<ObjectiveDoneEvent>).detail.label);
    window.addEventListener(OBJECTIVE_DONE, onDone);
    // Preview (?diag&mision, local and preview only): a task struck out every 8 s.
    // (as an event, so the big one in the middle shows it too; then "Misión cumplida" follows, every 8 s)
    const fake = () => window.dispatchEvent(new CustomEvent<ObjectiveDoneEvent>(OBJECTIVE_DONE, { detail: { quest: "demo", objective: "ollie", label: "Hacé un ollie" } }));
    let demo: ReturnType<typeof setInterval> | null = null;
    const start = diagFlag("mision") ? setTimeout(() => { fake(); demo = setInterval(fake, 8000); }, 700) : null;
    return () => {
      window.removeEventListener(OBJECTIVE_DONE, onDone);
      for (const t of timers) clearTimeout(t);
      if (start) clearTimeout(start);
      if (demo) clearInterval(demo);
    };
  }, []);
  if (phase !== "playing" || competing) return null;
  const active = view.active;
  const left = active ? active.def.objectives.filter((o) => (active.progress[o.id] ?? 0) < o.goal) : [];
  const current = left[0];
  // The "how" popup belongs to the objective it was opened for: it closes by itself once that one is done.
  const showing = current?.tip && howFor === current.id ? current.tip : null;
  return (
    <>
      {(active && left.length) || struck.length ? (
        <div className="flex max-w-[min(15rem,60vw)] flex-col items-start gap-1.5">
          {active && view.ongoing.length > 1 ? (
            // Several in progress: the arrows pick the one to follow (only it moves forward).
            <div className="pointer-events-auto flex items-center gap-1">
              <button type="button" onClick={() => quests.select(-1)} className={ARROW} aria-label="Misión anterior">
                <ChevronLeft className="size-4" aria-hidden="true" />
              </button>
              <span className="hud-ink min-w-0 truncate font-display text-[11px] uppercase leading-none text-secondary">
                {active.def.name} <span className="tabular-nums">({view.ongoing.findIndex((o) => o.id === active.def.id) + 1}/{view.ongoing.length})</span>
              </span>
              <button type="button" onClick={() => quests.select(1)} className={ARROW} aria-label="Misión siguiente">
                <ChevronRight className="size-4" aria-hidden="true" />
              </button>
            </div>
          ) : null}
          <ul className="flex flex-col gap-0.5" aria-label={active ? `Misión: ${active.def.name}` : "Misión"}>
            {struck.map((s) => (
              <li key={s.key} className="task-done hud-ink text-base font-semibold leading-tight text-card">
                <span className="task-strike">{forDevice(s.label, device)}</span>
              </li>
            ))}
            {left.map((o, i) => {
              const p = active?.progress[o.id] ?? 0;
              const count = o.format ? o.format(p) : o.goal > 1 ? `${Math.floor(p)}/${o.goal}` : null;
              return (
                <li key={o.id} className={cn("hud-ink flex items-center gap-1.5 text-base font-semibold leading-tight text-card", (i > 0 || struck.length > 0) && "opacity-55")}>
                  <span>
                    {forDevice(o.label, device)}
                    {count && i === 0 ? <span className="tabular-nums text-secondary"> ({count})</span> : null}
                  </span>
                  {i === 0 && o.tip ? (
                    <button
                      type="button"
                      onClick={() => setHowFor((id) => (id === o.id ? null : o.id))}
                      className="pointer-events-auto relative before:absolute before:-inset-2.5 before:content-[''] flex size-5 shrink-0 items-center justify-center rounded-lg border-2 border-ink bg-card font-display text-[12px] leading-none text-card-foreground [text-shadow:none] [-webkit-text-stroke:0] focus-visible:outline-2 focus-visible:outline-trim"
                      aria-expanded={showing !== null}
                      aria-label={`Cómo se hace: ${forDevice(o.label, device)}`}
                    >
                      ?
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ul>
          {showing ? (
            <GbcPanel className="pointer-events-auto relative w-[min(18rem,80vw)] p-2 pr-10" role="dialog" aria-label="Cómo se hace">
              <CloseButton onClick={() => setHowFor(null)} className="absolute right-1 top-1 size-7" />
              <StickTip tip={showing} text />
            </GbcPanel>
          ) : null}
        </div>
      ) : null}
    </>
  );
}

/**
 * "Misión cumplida" over the game when a quest is done: lettered like "Logro completado" (white, black
 * italic, outlined), without the board behind; the quest, its reward and who to see underneath.
 * Centred under the combo, where the achievements show.
 */
export function MissionNotice() {
  const view = useSyncExternalStore(quests.subscribe, quests.get, () => QUEST_IDLE);
  const { phase } = useHud();
  const [notice, setNotice] = useState<QuestView["finished"]>(null);
  const [shown, setShown] = useState(0);
  const fresh = view.finished;
  if (fresh && fresh.id !== shown && phase === "playing") {
    setShown(fresh.id);
    setNotice(fresh);
  }
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 4600);
    return () => clearTimeout(timer);
  }, [notice]);
  // Preview (?diag&mision): a sample every 8 s, right after the demo task is struck.
  const playing = phase === "playing";
  useEffect(() => {
    if (!playing || !diagFlag("mision")) return;
    let id = -1;
    const show = () => setNotice({ id: id--, quest: "Primeros pasos", reward: "una lata de aerosol", giver: "christian", talk: true });
    let timer: ReturnType<typeof setInterval> | undefined;
    const first = setTimeout(() => {
      show();
      timer = setInterval(show, 8000);
    }, 3200);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [playing]);
  if (!notice) return null;
  return (
    // As big as "Logro completado" (a banked combo in a clip).
    <div key={notice.id} role="status" className="logro-out flex flex-col items-center gap-[0.25em] text-[clamp(20px,8.33vmin,46px)]">
      <p className="combo-pop flex flex-col items-center text-white italic leading-[0.9] [font-family:var(--font-display)] [font-weight:900] [paint-order:stroke_fill] [-webkit-text-stroke:0.12em_var(--ink)] [text-shadow:0.07em_0.07em_0_var(--ink)]">
        <span className="text-[0.62em] uppercase">Misión</span>
        <span className="uppercase">cumplida</span>
      </p>
      <div className="flex max-w-[min(86vw,22rem)] flex-col items-center text-center">
        <p className="font-display text-[0.42em] uppercase leading-tight text-hp-warn [text-shadow:2px_2px_0_var(--ink)]">{notice.quest}</p>
        <p className="text-pretty text-[0.38em] font-semibold leading-snug text-foreground [text-shadow:2px_2px_0_var(--ink)]">
          {!notice.talk && !account.earns() ? "Con Google, los retos pagan monedas." : `Ganaste ${notice.reward}.`}{notice.talk ? ` Andá a hablar con ${TUTOR_NAME[npc.tutorialAt() ?? notice.giver] ?? npcName(notice.giver)}.` : ""}
        </p>
      </div>
    </div>
  );
}

/**
 * A quest's task done: the task itself, big in the middle of the screen (where "Misión cumplida"
 * shows), struck out by a line drawn across, then gone. The last one of a quest gives way to
 * "Misión cumplida".
 */
export function TaskNotice() {
  const { phase } = useHud();
  const device = useDevice();
  const [notice, setNotice] = useState<{ key: number; label: string } | null>(null);
  useEffect(() => {
    let n = 0;
    const onDone = (event: Event) => setNotice({ key: ++n, label: (event as CustomEvent<ObjectiveDoneEvent>).detail.label });
    const onQuest = () => setNotice(null);
    window.addEventListener(OBJECTIVE_DONE, onDone);
    window.addEventListener(QUEST_DONE, onQuest);
    return () => {
      window.removeEventListener(OBJECTIVE_DONE, onDone);
      window.removeEventListener(QUEST_DONE, onQuest);
    };
  }, []);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 2300);
    return () => clearTimeout(timer);
  }, [notice]);
  if (!notice || phase !== "playing") return null;
  return (
    <div key={notice.key} role="status" className="task-out flex max-w-[min(86vw,26rem)] justify-center text-center text-[clamp(18px,6.6vmin,38px)]">
      <p className="combo-pop text-white italic leading-[1.05] [font-family:var(--font-display)] [font-weight:900] [paint-order:stroke_fill] [-webkit-text-stroke:0.12em_var(--ink)] [text-shadow:0.07em_0.07em_0_var(--ink)]">
        <span className="task-strike task-strike-big">{forDevice(notice.label, device)}</span>
      </p>
    </div>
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

/** Over your skater, while a step needs your menu. */
const TO_MENU = by("Presioná sobre tu personaje", "Click en tu personaje (o M)", "%menu%: tu menú");

/**
 * A quest step that's "tap your skater": a ring pulsing round them (until the
 * menu opens).
 */
export function SkaterHint() {
  const pending = usePendingHighlights();
  const open = useSyncExternalStore(radialMenu.subscribe, radialMenu.get, () => false);
  const { phase } = useHud();
  const device = useDevice();
  const ref = useRef<HTMLDivElement>(null);
  // (anything in your menu: open it first)
  const on = (pending.has("skater") || pending.has("graffiti") || pending.has("shop") || pending.has("chat") || pending.has("comp") || pending.has("photo")) && !open && phase === "playing";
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
      <span className="hud-ink absolute left-1/2 top-12 -translate-x-1/2 whitespace-nowrap font-display text-xs uppercase text-accent">{forDevice(TO_MENU, device)}</span>
    </div>
  );
}

/**
 * The move to copy, drawn big over where you do it: the step you're on's stick moves (the right ones over
 * the trick zone, the left ones over the left stick), a thumb doing them over and over, one after the other.
 * Without opening its "?".
 */
export function QuestGesture() {
  const view = useSyncExternalStore(quests.subscribe, quests.get, () => QUEST_IDLE);
  const talk = useSyncExternalStore(npc.subscribe, npc.get, npc.get);
  const goofy = useSyncExternalStore(prefs.subscribe, prefs.get, () => DEFAULT_PREFS).stance === "goofy";
  const { phase } = useHud();
  const device = useDevice();
  const [beat, setBeat] = useState(0);
  const active = view.active;
  const current = active?.def.objectives.find((o) => (active.progress[o.id] ?? 0) < o.goal);
  const moves = (current?.tip?.moves ?? []).map((m) => (goofy ? goofyMove(m) : m));
  // (in a competition you have something else to do; S.K.A.T.E draws its own trick)
  const competing = useCompeting();
  const on = phase === "playing" && !talk.dialog && moves.length > 0 && !competing;
  useEffect(() => {
    if (!on) return;
    const timer = setInterval(() => setBeat((b) => b + 1), GESTURE_EACH_S * 1000);
    return () => clearInterval(timer);
  }, [on]);
  if (!on) return null;
  const move = moves[beat % moves.length]!;
  return (
    <div
      aria-hidden="true"
      key={`${current?.id}-${beat % moves.length}`}
      className={cn(
        "pointer-events-none absolute z-[5] opacity-80",
        move.stick === "der" ? "bottom-[30%] right-[12%]" : "bottom-[calc(max(1.25rem,env(safe-area-inset-bottom))+11rem)] left-[max(1.5rem,9vw)]",
      )}
    >
      <div className="flex flex-col items-center gap-1">
        <StickDrawing move={move} size="size-28" caption={false} />
        {move.label ? <span className="hud-ink font-display text-[12px] uppercase leading-none text-card">{moveLabel(move, device)}</span> : null}
      </div>
    </div>
  );
}
/** Seconds each move of a step is shown before the next (two loops of the thumb). */
const GESTURE_EACH_S = 3.6;

/**
 * Where to go for the quest step you're on, when it's done somewhere in particular (only the quest being
 * followed: the HUD's arrows choose it); and, in light blue, who to talk to next in the tutorial.
 */
export function QuestGuide() {
  const view = useSyncExternalStore(quests.subscribe, quests.get, () => QUEST_IDLE);
  const { tutor } = useSyncExternalStore(npc.subscribe, npc.get, () => NPC_IDLE);
  const { phase } = useHud();
  void view;
  // (the menu round the skater goes in the same place)
  const menu = useSyncExternalStore(radialMenu.subscribe, radialMenu.get, () => false);
  const competing = useCompeting();
  // (against the clock: points, not errands)
  const timed = useSyncExternalStore(tanda.subscribe, () => tanda.on, () => false);
  if (phase !== "playing" || competing || timed || menu) return null;
  return (
    <>
      {quests.target() ? <Guide guide={questGuide} color="var(--accent)" /> : null}
      {tutor ? <Guide key={tutor} guide={tutorGuide} color={TUTORIAL_COLOR} label={`Hablar con ${TUTOR_NAME[tutor]}`} /> : null}
    </>
  );
}

/**
 * A spot in the park: a pin with the distance over it while it's in view, an arrow at the screen's edge
 * pointing to it when it isn't. Re-placed every frame; React only mounts it.
 */
function Guide({ guide, color, label }: { guide: typeof questGuide; color: string; label?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const arrow = useRef<HTMLDivElement>(null);
  const pin = useRef<HTMLDivElement>(null);
  const text = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const place = () => {
      const g = guide.at;
      const el = ref.current;
      if (!el || !arrow.current || !pin.current || !text.current) return;
      el.style.visibility = g ? "visible" : "hidden";
      if (!g) return;
      el.style.transform = `translate(${g.x}px, ${g.y}px)`;
      arrow.current.style.display = g.onScreen ? "none" : "block";
      arrow.current.style.transform = `translate(-50%, -50%) rotate(${g.angle}rad)`;
      pin.current.style.display = g.onScreen ? "flex" : "none";
      text.current.textContent = g.dist < 1 ? "acá" : `${Math.round(g.dist)} m`;
    };
    place();
    return anchors.subscribe(place);
  }, [guide]);
  return (
    <div ref={ref} aria-hidden="true" className="pointer-events-none fixed left-0 top-0 z-[9]" style={{ visibility: "hidden", color }}>
      <div ref={arrow} className="absolute left-0 top-0">
        <svg width="34" height="34" viewBox="0 0 34 34" className="drop-shadow-[2px_2px_0_var(--ink)]">
          <path d="M17 2 L31 28 L17 21 L3 28 Z" fill="currentColor" stroke="var(--ink)" strokeWidth="3" strokeLinejoin="round" />
        </svg>
      </div>
      <div ref={pin} className="absolute left-0 top-0 -translate-x-1/2 -translate-y-full flex-col items-center gap-0.5">
        {label ? <span className="hud-ink whitespace-nowrap font-display text-[11px] uppercase leading-none">{label}</span> : null}
        <span ref={text} className="hud-ink whitespace-nowrap font-display text-[11px] leading-none" />
        <svg width="22" height="24" viewBox="0 0 22 24" className="quest-bob">
          <path d="M3 3 L19 3 L11 21 Z" fill="currentColor" stroke="var(--ink)" strokeWidth="3" strokeLinejoin="round" />
        </svg>
      </div>
    </div>
  );
}

/** The tutorial's light blue (the quests' own marks are yellow). */
const TUTORIAL_COLOR = "#7fd8ff";

/** Who to talk to next in the tutorial, in the HUD's left column with the quest's steps. */
export function TutorialStep() {
  const { tutor, dialog } = useSyncExternalStore(npc.subscribe, npc.get, () => NPC_IDLE);
  const { phase } = useHud();
  const competing = useCompeting();
  if (phase !== "playing" || !tutor || dialog || competing) return null;
  return (
    <p className="hud-ink flex max-w-[min(15rem,60vw)] items-center gap-1.5 text-base font-semibold leading-tight" style={{ color: TUTORIAL_COLOR }} role="status">
      <MessageCircle className="size-4 shrink-0" aria-hidden="true" />
      Hablar con {TUTOR_NAME[tutor]}
    </p>
  );
}
