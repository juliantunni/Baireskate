"use client";

import { L } from "@/lib/i18n";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { glossary } from "@/lib/glossary/store";
import { Terms } from "./glossary-ui";
import { CloseButton } from "./ui/close-button";
import { cn } from "@/lib/utils";
import { useFilming } from "./clip-ui";
import { goalsPanel } from "@/lib/quests/goals-panel";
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
import { pushHint } from "@/lib/skate/push-hint";
import { anchors, questGuide, radialMenu, tutorGuide } from "@/lib/skate/screen-anchor";
import { BoardTuner } from "./board-tuner";
import { StickDrawing, StickTip, goofyMove, moveLabel } from "./stick-tip";
import { TapAway } from "./ui/tap-away";
import { GbcPanel, PixelButton } from "./ui/pixel";
import { useHud } from "./use-hud";
import { useSeshBusy } from "./use-sesh";
import { by } from "@/lib/skate/device-words";
import { forDevice, useDevice } from "@/lib/skate/input-device";
import { clipCamera } from "@/lib/skate/clip-camera";

const NPC_IDLE: NpcView = { near: null, dialog: null, hasQuest: [], tutor: null, shop: false, chillHint: false };
const QUEST_IDLE: QuestView = { active: null, ongoing: [], done: [], finished: null };

/** In a competition (or skating a ghost): the quests and the tutorial step aside till it's over. */
export const useCompeting = () => {
  const inComp = useSyncExternalStore(comp.subscribe, () => comp.playing, () => false);
  const inGhost = useSyncExternalStore(ghostRun.subscribe, () => ghostRun.busy, () => false);
  return inComp || inGhost;
};

/**
 * What a regular says: one line at a time; on the last, the way out. (To start talking: tap the bubble over their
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
    <GbcPanel className="pointer-events-auto relative flex w-[min(26rem,86vw)] flex-col gap-3 p-3" role="dialog" aria-label={L(`${name} te habla`, `${name} is talking to you`)}>
      <p className="font-display text-[12px] uppercase leading-none text-muted-foreground">{name}</p>
      <p className="text-pretty text-base font-medium leading-snug" aria-live="polite">
        <Terms>{forDevice(d.lines[d.index]?.text ?? "", device)}</Terms>
      </p>
      {d.lines[d.index]?.by ? <p className="-mt-1 text-sm italic leading-snug text-muted-foreground">— {d.lines[d.index]!.by}</p> : null}
      <div className="flex flex-wrap justify-end gap-2">
        {last ? (
          d.options.map((o, i) => (
            <PixelButton key={o.id} tone={i === 0 ? "primary" : "paper"} className="px-3 py-2" onClick={() => npc.choose(o.id)}>
              {o.label}
            </PixelButton>
          ))
        ) : (
          <PixelButton tone="paper" className="px-3 py-2" onClick={() => npc.interact()}>
            {L("Seguir", "Next")} ▸
          </PixelButton>
        )}
      </div>
    </GbcPanel>
    </>
  );
}

/**
 * The quest you're following: its step to do now, one bare line over the game (the rest is in the goals
 * panel, goals-ui.tsx). Its "?" opens how to do it, drawn.
 */
export function QuestTracker() {
  const { active } = useSyncExternalStore(quests.subscribe, quests.get, () => QUEST_IDLE);
  const { phase } = useHud();
  const competing = useCompeting();
  const device = useDevice();
  const [howFor, setHowFor] = useState<string | null>(null);
  const progress = (id: string) => active?.progress[id] ?? 0;
  const current = active?.def.objectives.find((o) => progress(o.id) < o.goal);
  if (phase !== "playing" || competing || !active || !current) return null;
  // The "how" popup belongs to the objective it was opened for: it closes by itself once that one is done.
  const showing = current.tip && howFor === current.id ? current.tip : null;
  const label = forDevice(current.label, device);
  const p = progress(current.id);
  const count = current.format ? current.format(p) : current.goal > 1 ? `${Math.floor(p)}/${current.goal}` : null;
  return (
    <div className="flex max-w-[min(15rem,60vw)] flex-col items-start gap-1.5">
      <p aria-label={`${active.def.name}: ${label}`} className="hud-ink flex items-center gap-1.5 text-base font-semibold leading-tight text-card">
        <span>
          <Terms>{label}</Terms>
          {count ? <span className="tabular-nums text-secondary"> ({count})</span> : null}
        </span>
        {current.tip ? (
          <button
            type="button"
            onClick={() => setHowFor((id) => (id === current.id ? null : current.id))}
            className="pointer-events-auto relative before:absolute before:-inset-2.5 before:content-[''] flex size-5 shrink-0 items-center justify-center rounded-lg border-2 border-ink bg-card font-display text-[12px] leading-none text-card-foreground [text-shadow:none] [-webkit-text-stroke:0] focus-visible:outline-2 focus-visible:outline-trim"
            aria-expanded={showing !== null}
            aria-label={L(`Cómo se hace: ${label}`, `How to do it: ${label}`)}
          >
            ?
          </button>
        ) : null}
      </p>
      {showing ? (
        <GbcPanel className="pointer-events-auto relative w-[min(18rem,80vw)] p-2 pr-10" role="dialog" aria-label={L("Cómo se hace", "How to do it")}>
          <CloseButton onClick={() => setHowFor(null)} className="absolute right-1 top-1 size-7" />
          <StickTip tip={showing} text />
        </GbcPanel>
      ) : null}
    </div>
  );
}

/** How long it stays up (ms). */
const MISSION_MS = 4600;

/**
 * "Misión cumplida" over the game when a quest is done: lettered like "Logro completado" (white, black
 * italic, outlined), without the board behind; the quest, its reward and who to see underneath.
 * Centred under the combo, where the achievements show.
 */
export function MissionNotice() {
  const view = useSyncExternalStore(quests.subscribe, quests.get, () => QUEST_IDLE);
  const { phase } = useHud();
  const event = useSeshBusy();
  const [notice, setNotice] = useState<QuestView["finished"]>(null);
  const [shown, setShown] = useState(0);
  const fresh = view.finished;
  // (the first mission ends on opening your menu: not over it)
  const menu = useSyncExternalStore(radialMenu.subscribe, radialMenu.get, () => false);
  if (fresh && fresh.id !== shown && phase === "playing" && !event && !menu) {
    setShown(fresh.id);
    setNotice(fresh);
  }
  useEffect(() => {
    if (!notice) return;
    goalsPanel.hold(MISSION_MS);
    const timer = setTimeout(() => setNotice(null), MISSION_MS);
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
        <span className="text-[0.62em] uppercase">{L("Misión", "Mission")}</span>
        <span className="uppercase">{L("cumplida", "complete")}</span>
      </p>
      <div className="flex max-w-[min(86vw,22rem)] flex-col items-center text-center">
        <p className="font-display text-[0.42em] uppercase leading-tight text-hp-warn [text-shadow:2px_2px_0_var(--ink)]">{notice.quest}</p>
        <p className="text-pretty text-[0.38em] font-semibold leading-snug text-foreground [text-shadow:2px_2px_0_var(--ink)]">
          {!notice.talk && !notice.next && !account.earns() ? L("Con Google, los retos pagan monedas.", "Signed in with Google, challenges pay coins.") : notice.reward ? L(`Ganaste ${notice.reward}.`, `You got ${notice.reward}.`) : ""}{notice.talk ? L(` Andá a hablar con ${TUTOR_NAME[notice.giver] ?? npcName(notice.giver)}.`, ` Go talk to ${TUTOR_NAME[notice.giver] ?? npcName(notice.giver)}.`) : notice.next ? L(` Ahora: ${notice.next}.`, ` Next: ${notice.next}.`) : ""}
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
  const event = useSeshBusy();
  const [notice, setNotice] = useState<{ key: number; label: string } | null>(null);
  useEffect(() => {
    let n = 0;
    const onDone = (event: Event) => setNotice({ key: ++n, label: (event as CustomEvent<ObjectiveDoneEvent>).detail.label });
    const onQuest = () => setNotice(null);
    window.addEventListener(OBJECTIVE_DONE, onDone);
    window.addEventListener(QUEST_DONE, onQuest);
    // Preview (?diag&mision, local and preview only): a task struck out every 8 s, then "Misión cumplida".
    const fake = () => window.dispatchEvent(new CustomEvent<ObjectiveDoneEvent>(OBJECTIVE_DONE, { detail: { quest: "demo", objective: "ollie", label: "Hacé un ollie" } }));
    let demo: ReturnType<typeof setInterval> | undefined;
    const start = diagFlag("mision") ? setTimeout(() => { fake(); demo = setInterval(fake, 8000); }, 700) : undefined;
    return () => {
      clearTimeout(start);
      clearInterval(demo);
      window.removeEventListener(OBJECTIVE_DONE, onDone);
      window.removeEventListener(QUEST_DONE, onQuest);
    };
  }, []);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 2300);
    return () => clearTimeout(timer);
  }, [notice]);
  if (!notice || phase !== "playing" || event) return null;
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
const TO_MENU = L(by("Doble tap en tu personaje", "Doble click en tu personaje (o M)", "%menu%: tu menú"), by("Double-tap your character", "Double-click your character (or M)", "%menu%: your menu"));

/**
 * A quest step that's "tap your skater twice": a ring pulsing round them (until the
 * menu opens).
 */
export function SkaterHint() {
  const pending = usePendingHighlights();
  const open = useSyncExternalStore(radialMenu.subscribe, radialMenu.get, () => false);
  const { phase } = useHud();
  const device = useDevice();
  const filming = useFilming();
  const ref = useRef<HTMLDivElement>(null);
  // (filming: the stop button is on screen, and pulses. A pad can only get to it from the menu)
  // (nor while the clip's camera is being picked: that pulses itself)
  const choosing = useSyncExternalStore(clipCamera.subscribe, clipCamera.choosing, () => false);
  const clip = pending.has("clip") && (!filming || device === "pad") && !choosing;
  // (anything in your menu: open it first)
  // (not for the photo: its button is on screen, on the right, and that one pulses)
  const on = (pending.has("skater") || pending.has("graffiti") || pending.has("shop") || pending.has("board") || clip || pending.has("chat") || pending.has("comp")) && !open && phase === "playing";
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
    <div ref={ref} aria-hidden="true" className="pointer-events-none fixed left-0 top-0 z-10" style={{ visibility: "hidden" }}>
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
  // (pushing off comes first)
  const pushing = useSyncExternalStore(pushHint.subscribe, pushHint.get, () => false);
  const on = phase === "playing" && !talk.dialog && moves.length > 0 && !competing && !pushing;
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
 * followed: the goals panel chooses it), or to the place asked for in the dictionary; and, in light blue, who to talk to next in the tutorial.
 */
export function QuestGuide() {
  const view = useSyncExternalStore(quests.subscribe, quests.get, () => QUEST_IDLE);
  const { tutor } = useSyncExternalStore(npc.subscribe, npc.get, () => NPC_IDLE);
  const { going } = useSyncExternalStore(glossary.subscribe, glossary.get, glossary.get);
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
      {going ? <Guide key={going.name} guide={questGuide} color="var(--accent)" label={going.name} edge={going.name} /> : quests.target() ? <Guide guide={questGuide} color="var(--accent)" /> : null}
      {/* (one arrow at a time: what you chose goes first) */}
      {tutor && !going && !quests.target() ? <Guide key={tutor} guide={tutorGuide} color={TUTORIAL_COLOR} label={L(`Hablar con ${TUTOR_NAME[tutor]}`, `Talk to ${TUTOR_NAME[tutor]}`)} edge={TUTOR_NAME[tutor]} /> : null}
    </>
  );
}

/**
 * A spot in the park: a pin with the distance over it while it's in view, an arrow at the screen's edge
 * pointing to it when it isn't (`edge`: what's written under that one, short). Re-placed every frame; React only mounts it.
 */
function Guide({ guide, color, label, edge }: { guide: typeof questGuide; color: string; label?: string; edge?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const arrow = useRef<HTMLDivElement>(null);
  const pin = useRef<HTMLDivElement>(null);
  const under = useRef<HTMLSpanElement>(null);
  const words = useRef<HTMLSpanElement>(null);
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
      if (under.current) under.current.style.display = g.onScreen ? "none" : "block";
      pin.current.style.display = g.onScreen ? "flex" : "none";
      // (the words never go off the side of the screen)
      const half = (words.current?.offsetWidth ?? 0) / 2 + 8;
      if (words.current) words.current.style.transform = `translateX(${Math.max(half, Math.min(window.innerWidth - half, g.x)) - g.x}px)`;
      text.current.textContent = g.dist < 1 ? L("acá", "here") : `${Math.round(g.dist)} m`;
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
      {edge ? (
        <span ref={under} className="hud-ink absolute left-0 top-5 -translate-x-1/2 whitespace-nowrap font-display text-[11px] uppercase leading-none">
          {edge}
        </span>
      ) : null}
      <div ref={pin} className="absolute left-0 top-0 -translate-x-1/2 -translate-y-full flex-col items-center gap-0.5">
        {label ? <span ref={words} className="hud-ink whitespace-nowrap font-display text-[11px] uppercase leading-none">{label}</span> : null}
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
