"use client";

import { useL } from "@/lib/use-lang";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { BookOpen, CalendarDays, Check, ChevronDown, MessageCircle, Target } from "lucide-react";
import { account } from "@/lib/account";
import { glossary } from "@/lib/glossary/store";
import { INVITE_COINS, INVITE_TRICKS } from "@/lib/invite";
import { legacy } from "@/lib/legacy/client";
import { goalsPanel } from "@/lib/quests/goals-panel";
import { npc } from "@/lib/quests/npc";
import { QUEST_DONE, questDef, quests } from "@/lib/quests/tracker";
import { TUTORIAL, TUTOR_NAME } from "@/lib/quests/tutorial";
import type { QuestDef } from "@/lib/quests/types";
import { seshBoard } from "@/lib/sesh-board";
import { forDevice, useDevice } from "@/lib/skate/input-device";
import { menuView } from "@/lib/skate/menu-view";
import { radialMenu } from "@/lib/skate/screen-anchor";
import { cn } from "@/lib/utils";
import { Terms } from "./glossary-ui";
import { useCompeting } from "./quest-ui";
import { useSeshBusy } from "./use-sesh";
import { CloseButton } from "./ui/close-button";
import { GbcPanel, PanelTitle } from "./ui/pixel";
import { useHud } from "./use-hud";

/** The park's on screen this long before the panel comes up (ms), and it doesn't go with a tap for this long (the one that got you in). */
const GREET_MS = 700;
const HOLD_MS = 600;
/** After the tutorial: once its last "Misión cumplida" is gone (ms). */
const AFTER_FIRST_MS = 5_000;
/** The panel shrinking into its button (ms). */
const SHRINK_MS = 420;

const useGoalsOpen = () => useSyncExternalStore(goalsPanel.subscribe, goalsPanel.isOpen, () => false);

/** A notice can come up in the park: the goals are put away, and have been for a moment, you're not reading the board and no SESH is on. */
export const useNoticeTurn = () => {
  const event = useSeshBusy();
  const clear = useSyncExternalStore(goalsPanel.subscribe, goalsPanel.clear, () => false);
  const reading = useSyncExternalStore(seshBoard.subscribe, () => seshBoard.get().open, () => false);
  return clear && !reading && !event;
};

/** The HUD's button the panel comes out of and goes back into. */
export function GoalsButton({ className }: { className: string }) {
  const L = useL();
  const open = useGoalsOpen();
  const { phase } = useHud();
  const competing = useCompeting();
  const [hop, setHop] = useState(0);
  // (one done: it hops, to say where they are)
  useEffect(() => {
    const onDone = () => setHop((n) => n + 1);
    window.addEventListener(QUEST_DONE, onDone);
    return () => window.removeEventListener(QUEST_DONE, onDone);
  }, []);
  if (competing) return null;
  return (
    <button
      key={hop}
      type="button"
      data-goals-button
      className={cn(className, hop > 0 && "goals-hop")}
      onClick={(e) => {
        // (in the park the space bar is the ollie, not this button again)
        e.currentTarget.blur();
        if (goalsPanel.isOpen()) goalsPanel.close();
        else goalsPanel.open();
      }}
      aria-label={L("Misiones y retos", "Missions and challenges")}
      aria-expanded={open}
      title={L("Misiones y retos (O)", "Missions and challenges (O)")}
      disabled={phase !== "playing"}
    >
      <Target className="size-5" aria-hidden="true" />
    </button>
  );
}

/** What a quest asks now: its first step not done. */
const stepOf = (def: QuestDef, progress: Record<string, number> = {}) => def.objectives.find((o) => (progress[o.id] ?? 0) < o.goal) ?? def.objectives[0];

/** Follow it on the HUD (its line and its arrow), or stop (`fixed`: a mission, there's always one followed). */
function FollowButton({ id, name, fixed = false }: { id: string; name: string; fixed?: boolean }) {
  const L = useL();
  const { active } = useSyncExternalStore(quests.subscribe, quests.get, quests.get);
  const on = active?.def.id === id;
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={on && fixed}
      aria-label={on && fixed ? L(`Siguiendo: ${name}`, `Following: ${name}`) : on ? L(`Dejar de seguir: ${name}`, `Stop following: ${name}`) : L(`Seguir: ${name}`, `Follow: ${name}`)}
      onClick={() => quests.follow(on ? null : id)}
      className={cn("tap-area shrink-0 rounded-md border-2 border-ink px-2 py-1.5 font-display text-[11px] uppercase leading-none", on ? "bg-accent text-accent-foreground" : "bg-card")}
    >
      {on ? "Siguiendo" : "Seguir"}
    </button>
  );
}

/** The day's three, crossed off as they're done. */
export function DailyList({ follow = false }: { follow?: boolean }) {
  const L = useL();
  useSyncExternalStore(quests.subscribe, quests.get, quests.get);
  const device = useDevice();
  const list = quests.dailyStatus();
  return (
    <ul className="flex flex-col gap-2.5">
      {list.map(({ def, status }) => {
        const done = status === "completed";
        const label = forDevice(def.objectives[0]?.label ?? def.name, device);
        return (
          <li key={def.id} className="flex items-center gap-2 text-base leading-snug">
            <span className={cn("flex size-5 shrink-0 items-center justify-center rounded border-2 border-ink", done && "bg-accent")}>
              {done ? <Check className="size-3.5" strokeWidth={4} aria-label={L("Hecho", "Done")} /> : null}
            </span>
            <span className={cn("min-w-0 flex-1 text-pretty font-medium", done && "text-muted-foreground line-through")}>
              {done ? label : <Terms>{label}</Terms>} <span className="whitespace-nowrap font-display text-[13px] tabular-nums">{def.rewardText}</span>
            </span>
            {follow && !done ? <FollowButton id={def.id} name={label} /> : null}
          </li>
        );
      })}
    </ul>
  );
}

/** The missions in progress, and who to talk to: what goes first. */
function useMissions() {
  const { ongoing } = useSyncExternalStore(quests.subscribe, quests.get, quests.get);
  const tutor = useSyncExternalStore(npc.subscribe, () => npc.get().tutor, () => null);
  const { inviteTricks } = useSyncExternalStore(legacy.subscribe, legacy.get, legacy.get);
  const missions = ongoing.map((o) => questDef(o.id)).filter((def): def is QuestDef => !!def && !def.daily);
  return { missions, tutor, inviteTricks, any: missions.length > 0 || tutor !== null || inviteTricks !== null };
}

/** How far into the tutorial you are ("2/6"), or null once it's over. */
const lessonNow = (): string | null =>
  quests.tutorialOver() ? null : `${Math.min(TUTORIAL.length, TUTORIAL.filter((q) => quests.status(q) === "completed").length + 1)}/${TUTORIAL.length}`;
const useLesson = () => useSyncExternalStore(quests.subscribe, lessonNow, () => null);

/** Your missions (the tutorial's, whoever's in the park gives them): what each asks now, or who to talk to. */
function Missions() {
  const L = useL();
  const { missions, tutor, inviteTricks, any } = useMissions();
  const device = useDevice();
  if (!any) return null;
  return (
    <section aria-label={L("Misiones", "Missions")} className="flex flex-col gap-2.5 text-base leading-snug">
      {missions.map((def) => (
        <div key={def.id} className="flex items-center gap-2">
          <p className="min-w-0 flex-1">
            <span className="block font-display text-[11px] uppercase leading-tight text-muted-foreground">{def.name}</span>
            <span className="font-medium">
              <Terms>{forDevice(stepOf(def, quests.progressOf(def.id))?.label ?? def.name, device)}</Terms>
            </span>
          </p>
          <FollowButton id={def.id} name={def.name} fixed />
        </div>
      ))}
      {tutor ? (
        <p className="flex items-center gap-2 font-medium">
          <MessageCircle className="size-5 shrink-0 fill-[#7fd8ff]" aria-hidden="true" />
          <span>{L(`Hablá con ${TUTOR_NAME[tutor]}: la flecha celeste te lleva.`, `Talk to ${TUTOR_NAME[tutor]}: the blue arrow takes you there.`)}</span>
        </p>
      ) : null}
      {inviteTricks !== null ? (
        <p className="font-medium">
          {L(`Invitación: ${Math.min(inviteTricks, INVITE_TRICKS)} de ${INVITE_TRICKS} trucos distintos para los $${INVITE_COINS}.`, `Invite: ${Math.min(inviteTricks, INVITE_TRICKS)} of ${INVITE_TRICKS} different tricks for the $${INVITE_COINS}.`)}
        </p>
      ) : null}
    </section>
  );
}

/** The day's three, or, in the tutorial, when they start. */
function Daily() {
  const L = useL();
  const lesson = useLesson();
  if (!lesson) return <DailyList follow />;
  return <p className="text-pretty text-base leading-snug text-muted-foreground">{L("Se activan cuando terminás el tutorial.", "They start once you finish the tutorial.")}</p>;
}

/**
 * What there is to do, over the park as you get in (once a visit) and from the target button. The game goes
 * on underneath: the X, or starting to skate, puts it away into the button.
 */
export function GoalsPanel() {
  const { phase } = useHud();
  const open = useGoalsOpen();
  const competing = useCompeting();
  const talking = useSyncExternalStore(npc.subscribe, () => npc.talking, () => false);
  const reading = useSyncExternalStore(seshBoard.subscribe, () => seshBoard.get().open, () => false);
  const busy = talking || reading;
  const drawn = useSyncExternalStore(menuView.subscribe, menuView.ready, () => false);
  const riding = phase === "playing" && drawn && !competing;

  // By itself, once: unless today's are all done, or somebody's talking to you. Someone new does the
  // tutorial before (it goes on by itself): the challenges start with it over.
  const learning = useSyncExternalStore(quests.subscribe, () => !quests.tutorialOver(), () => false);
  const menu = useSyncExternalStore(radialMenu.subscribe, radialMenu.get, () => false);
  const event = useSeshBusy();
  useEffect(() => {
    if (!riding || !goalsPanel.pending()) return;
    if (learning) {
      const timer = setTimeout(() => goalsPanel.postpone(), GREET_MS);
      return () => clearTimeout(timer);
    }
    if (menu || event) return;
    const timer = setTimeout(() => {
      if (npc.talking || quests.dailyStatus().every((d) => d.status === "completed")) goalsPanel.skip();
      else goalsPanel.open();
    }, goalsPanel.postponed() ? AFTER_FIRST_MS : GREET_MS);
    return () => clearTimeout(timer);
  }, [riding, learning, menu, event]);

  useEffect(() => {
    if (!riding) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.code !== "KeyO" || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.target instanceof HTMLElement && /^(INPUT|TEXTAREA)$/.test(event.target.tagName)) return;
      if (goalsPanel.isOpen()) goalsPanel.close();
      else if (!npc.talking) goalsPanel.open();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [riding]);

  // (a talk, a competition or the pause takes its place)
  useEffect(() => {
    if (open && (!riding || busy)) goalsPanel.close();
  }, [open, riding, busy]);

  return open && riding && !busy ? <Panel /> : null;
}

function Panel() {
  const L = useL();
  const box = useRef<HTMLDivElement>(null);
  const lesson = useLesson();
  const { missions, any } = useMissions();
  const list = quests.dailyStatus();
  const all = list.every((d) => d.status === "completed");

  // Skating (a tap outside, a key, the joystick) puts it away, without taking that from the game.
  useEffect(() => {
    const since = performance.now();
    const away = () => {
      if (performance.now() - since > HOLD_MS && !glossary.get().word && !glossary.get().list) goalsPanel.close();
    };
    const onDown = (event: PointerEvent) => {
      if (event.target instanceof Element && event.target.closest("[data-goals],[data-goals-button],[data-glossary]")) return;
      away();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.code === "Escape" && !glossary.get().word && !glossary.get().list) {
        event.preventDefault();
        event.stopPropagation();
        goalsPanel.close();
      } else if (/^(Key[WASDEB]|Arrow|Space|Pad)/.test(event.code)) away();
    };
    let frame = 0;
    const pads = () => {
      const pad = navigator.getGamepads?.().find((p) => p?.connected);
      if (pad && (pad.buttons.some((b) => b.pressed) || pad.axes.slice(0, 4).some((a) => Math.abs(a) > 0.5))) away();
      frame = requestAnimationFrame(pads);
    };
    frame = requestAnimationFrame(pads);
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey, true);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, []);

  // Put away (by whatever did it): a paper copy of its box shrinks and flies into the button.
  useLayoutEffect(() => {
    const el = box.current;
    return () => {
      if (el && !goalsPanel.isOpen()) shrinkInto(el);
    };
  }, []);

  return (
    <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center p-4">
      <GbcPanel ref={box} data-goals role="dialog" aria-labelledby="goals-title" className="radial-pop pointer-events-auto flex max-h-full w-full max-w-[21rem] flex-col gap-3 overflow-y-auto p-4 short:max-w-lg short:gap-2 short:p-3">
        {/* What you're on goes first; the day's challenges, under it, with the same weight. */}
        <div className="flex items-center justify-between gap-3">
          <PanelTitle id="goals-title" className="flex items-center gap-2">
            {any ? <Target className="size-5" aria-hidden="true" /> : <CalendarDays className="size-5" aria-hidden="true" />}
            {lesson ? `Tutorial ${lesson}` : any ? (missions.length > 1 ? L("Misiones", "Missions") : L("Misión", "Mission")) : L("Retos de hoy", "Today's challenges")}
          </PanelTitle>
          <CloseButton onClick={() => goalsPanel.close()} label={L("Cerrar las misiones", "Close the missions")} />
        </div>
        {any ? (
          <>
            <Missions />
            <PanelTitle className="flex items-center gap-2 border-t-2 border-ink/25 pt-3">
              <CalendarDays className="size-5" aria-hidden="true" />
              {L("Retos de hoy", "Today's challenges")}
            </PanelTitle>
          </>
        ) : null}
        <Daily />
        <div className="flex items-end justify-between gap-3 text-sm leading-snug text-muted-foreground">
          <p className="text-pretty">
            {lesson ? "" : all ? L("¡Los tres! Mañana hay 3 nuevos.", "All three! 3 new ones tomorrow.") : account.earns() ? L("Mañana hay 3 nuevos.", "3 new ones tomorrow.") : L("Entrando con Google, pagan monedas.", "Signed in with Google, they pay coins.")}
          </p>
          <button type="button" onClick={() => glossary.openList()} className="tap-area flex shrink-0 items-center gap-1 font-semibold text-card-foreground underline underline-offset-2">
            <BookOpen className="size-4" aria-hidden="true" />
            Diccionario
          </button>
        </div>
      </GbcPanel>
    </div>
  );
}

/** The panel's box turned into its button: it shrinks and slides over to it, the target showing as it goes. */
function shrinkInto(panel: HTMLElement): void {
  const button = document.querySelector<HTMLElement>("[data-goals-button]");
  if (!button || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const from = panel.getBoundingClientRect();
  const to = button.getBoundingClientRect();
  if (!from.width || !to.width) return;
  const ghost = document.createElement("div");
  ghost.setAttribute("aria-hidden", "true");
  ghost.className = "pointer-events-none fixed z-40 flex items-center justify-center overflow-hidden rounded-lg border-[3px] border-ink bg-card text-card-foreground shadow-[3px_3px_0_0_var(--ink)]";
  const icon = button.querySelector("svg")?.cloneNode(true) as SVGElement | undefined;
  if (icon) ghost.append(icon);
  document.body.append(ghost);
  const at = (r: DOMRect) => ({ left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
  button.style.visibility = "hidden";
  const timing = { duration: SHRINK_MS, easing: "cubic-bezier(0.5, 0, 0.2, 1)", fill: "both" } as const;
  icon?.animate([{ opacity: 0, transform: "scale(3.2)" }, { opacity: 1, offset: 0.45 }, { opacity: 1, transform: "scale(1)" }], timing);
  const flight = ghost.animate([at(from), at(to)], timing);
  const land = () => {
    ghost.remove();
    button.style.visibility = "";
    button.animate([{ transform: "scale(1.25)" }, { transform: "scale(0.94)" }, { transform: "scale(1)" }], { duration: 240, easing: "ease-out" });
  };
  flight.onfinish = land;
  flight.oncancel = land;
}

const PAPER = "rounded-lg border-[3px] border-ink bg-card text-card-foreground shadow-[3px_3px_0_0_var(--ink)]";

/** In the pause: one line until it's tapped. */
export function DailyCard() {
  const L = useL();
  useSyncExternalStore(quests.subscribe, quests.get, quests.get);
  const [open, setOpen] = useState(false);
  const lesson = useLesson();
  const { any } = useMissions();
  const list = quests.dailyStatus();
  return (
    <section aria-label={L("Misiones y retos", "Missions and challenges")} className={cn(PAPER, "shrink-0")}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-11 w-full items-center gap-2 px-2.5 text-left focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-trim">
        <span className="flex-1 font-display text-[13px] uppercase leading-none">{lesson ? "Tutorial" : any ? L("Misiones y retos", "Missions and challenges") : L("Retos de hoy", "Today's challenges")}</span>
        <span className="font-display text-[13px] leading-none tabular-nums">
          {lesson ?? `${list.filter((d) => d.status === "completed").length}/${list.length}`}
        </span>
        <ChevronDown className={cn("size-5 shrink-0 transition-transform", open && "rotate-180")} aria-hidden="true" />
      </button>
      {open ? (
        <div className="flex flex-col gap-3 border-t-2 border-ink px-2.5 py-2.5">
          <Missions />
          {any ? (
            <p className="flex items-center gap-1.5 font-display text-[13px] uppercase leading-none">
              <CalendarDays className="size-4" aria-hidden="true" />
              {L("Retos de hoy", "Today's challenges")}
            </p>
          ) : null}
          <Daily />
        </div>
      ) : null}
    </section>
  );
}
