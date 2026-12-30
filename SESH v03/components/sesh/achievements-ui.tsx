"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { CoinIcon } from "./coin-icon";
import { Award, Lock, Trophy } from "lucide-react";
import { legacy } from "@/lib/legacy/client";
import { monthName } from "@/lib/legacy/champion";
import { ACHIEVEMENTS } from "@/lib/achievements-rewards";
import { BOARD_ART_H, BOARD_ART_W, DEFAULT_BOARD } from "@/lib/legacy/types";
import { paintDeck } from "@/lib/skate/board-art";
import { learned } from "@/lib/progress/learned";
import { achievements, type AchievementView } from "@/lib/quests/achievements";
import { DIOGENES_DAYS } from "@/lib/quests/achievements-watch";
import { diagFlag } from "@/lib/skate/diag";
import { CloseButton } from "./ui/close-button";
import { cn } from "@/lib/utils";
import { goalsPanel } from "@/lib/quests/goals-panel";
import { useCompeting } from "./quest-ui";
import { GbcPanel, PanelTitle } from "./ui/pixel";
import { news } from "@/lib/news";
import { RedDot } from "./news-dot";
import { useHud } from "./use-hud";
import { useSeshBusy } from "./use-sesh";

const IDLE: AchievementView = { done: {}, fresh: null, diogenes: 0, diogenesDay: -10 };

/** Your board, grip side up, exactly as the board editor draws it (colour and your drawing). */
function GripDeck() {
  const ref = useRef<HTMLCanvasElement>(null);
  const { boards, activeBoard } = useSyncExternalStore(legacy.subscribe, legacy.get, legacy.get);
  const board = boards.find((b) => b.id === activeBoard) ?? boards[0] ?? DEFAULT_BOARD;
  useEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (!ctx) return;
    paintDeck(ctx, BOARD_ART_W, BOARD_ART_H, board.grip, null, board.shape);
    if (!board.top) return;
    let live = true;
    const img = new Image();
    img.onload = () => live && paintDeck(ctx, BOARD_ART_W, BOARD_ART_H, board.grip, img, board.shape);
    img.src = board.top;
    return () => {
      live = false;
    };
  }, [board.grip, board.top, board.shape]);
  return <canvas ref={ref} width={BOARD_ART_W} height={BOARD_ART_H} aria-hidden="true" className="absolute inset-0 size-full" />;
}

/**
 * "Logro completado" over the game when one unlocks: the words on your board (grip side up), and the
 * achievement's name and what it asked underneath. Centred, under the combo; lettering as big as a
 * banked combo in an exported clip.
 */
export function AchievementNotice() {
  const view = useSyncExternalStore(achievements.subscribe, achievements.get, () => IDLE);
  const { phase } = useHud();
  const [notice, setNotice] = useState<AchievementView["fresh"]>(null);
  const [shown, setShown] = useState(0);
  // (one unlocked while painting waits until you're back on the board; one as you come in, for the goals
  // to come up and be put away: one thing at a time)
  const competing = useCompeting();
  const event = useSeshBusy();
  const goalsUp = useSyncExternalStore(goalsPanel.subscribe, () => goalsPanel.isOpen() || goalsPanel.coming(), () => false);
  const fresh = view.fresh;
  if (fresh && fresh.key !== shown && phase === "playing" && !event && (competing || !goalsUp)) {
    setShown(fresh.key);
    setNotice(fresh);
  }
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 4600);
    return () => clearTimeout(timer);
  }, [notice]);
  // Preview (?diag&logro, local and preview only): a sample notice every 6 s, nothing unlocked.
  const playing = phase === "playing";
  useEffect(() => {
    if (!playing || !diagFlag("logro")) return;
    let key = -1;
    const show = () => setNotice({ key: key--, id: "hubba", name: "Hubba de la pirámide", coins: 15 });
    show();
    const timer = setInterval(show, 6000);
    return () => clearInterval(timer);
  }, [playing]);
  if (!notice) return null;
  const info = ACHIEVEMENTS.find((a) => a.id === notice.id);
  return (
    // 30/360 of the screen's short side: the size of a banked combo in a clip (clip.ts).
    <div key={notice.key} role="status" className="logro-out flex flex-col items-center gap-[0.3em] text-[clamp(20px,8.33vmin,46px)]">
      <div className="combo-pop relative aspect-[512/146] w-[8.4em]">
        <GripDeck />
        <p className="absolute inset-0 flex flex-col items-center justify-center text-white italic leading-[0.9] [font-family:var(--font-display)] [font-weight:900] [paint-order:stroke_fill] [-webkit-text-stroke:0.12em_var(--ink)] [text-shadow:0.07em_0.07em_0_var(--ink)]">
          <span className="text-[0.62em] uppercase">Logro</span>
          <span className="uppercase">completado</span>
        </p>
      </div>
      <div className="flex max-w-[min(86vw,22rem)] flex-col items-center text-center">
        <p className="font-display text-[0.42em] uppercase leading-tight text-hp-warn [text-shadow:2px_2px_0_var(--ink)]">
          {notice.name}{" "}
          {info?.board ? <span className="whitespace-nowrap text-foreground">+ {info.board.name}</span> : <span className="inline-flex items-center gap-[0.15em] align-middle text-foreground">+<CoinIcon className="size-[0.95em]" />{notice.coins}</span>}
        </p>
        {info ? <p className="text-pretty text-[0.38em] font-semibold leading-snug text-foreground [text-shadow:2px_2px_0_var(--ink)]">{info.text}</p> : null}
      </div>
    </div>
  );
}

/** Every achievement of the park: the ones you have, and what's left (with how). */
export function AchievementsPanel({ onClose }: { onClose: () => void }) {
  const view = useSyncExternalStore(achievements.subscribe, achievements.get, () => IDLE);
  const tricks = useSyncExternalStore(learned.subscribe, learned.get, learned.get);
  const count = ACHIEVEMENTS.filter((a) => view.done[a.id]).length;
  const { champion: won } = useSyncExternalStore(legacy.subscribe, legacy.get, legacy.get);
  // What's new glows while the list is open; closing it, they're seen.
  const [fresh] = useState(() => new Set(ACHIEVEMENTS.filter((a) => news.isNew("logro", a.id)).map((a) => a.id)));
  useEffect(() => () => news.seen("logro", [...fresh]), [fresh]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      event.preventDefault();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);
  return (
    <div
      data-pad-menu
      className="pointer-events-auto absolute inset-0 z-30 flex items-center justify-center bg-ink/70 p-4"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <GbcPanel role="dialog" aria-modal="true" aria-labelledby="logros-title" className="flex max-h-full w-full max-w-sm flex-col gap-3 overflow-y-auto p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex flex-col gap-1">
            <PanelTitle id="logros-title">Logros</PanelTitle>
            <p className="text-xs leading-snug text-muted-foreground">
              {count} de {ACHIEVEMENTS.length}. Cada uno paga una sola vez (entrando con Google).
            </p>
          </div>
          <CloseButton onClick={onClose} autoFocus />
        </div>
        {won.length ? (
          <div className="flex items-center gap-2 rounded-lg border-[3px] border-ink bg-accent px-2 py-2 text-accent-foreground shadow-[3px_3px_0_0_var(--ink)]">
            <Trophy className="size-6 shrink-0 fill-card text-ink" aria-hidden="true" />
            <span className="flex flex-col">
              <span className="font-display text-[12px] uppercase leading-tight">Placa campeón del mes</span>
              <span className="text-xs leading-snug">{won.map(monthName).join(", ")}</span>
            </span>
          </div>
        ) : null}
        <ul className="flex flex-col gap-1.5">
          {ACHIEVEMENTS.map((a) => {
            const got = !!view.done[a.id];
            // Hidden until you get it: no name, no hint.
            const secret = a.hidden && !got;
            const learnedSoFar = a.tricks && !got ? ` (${Math.min(tricks.length, a.tricks)}/${a.tricks})` : "";
            const streak = a.id === "diogenes-30" && !got && view.diogenes > 0 ? ` (${view.diogenes}/${DIOGENES_DAYS})` : "";
            return (
              <li key={a.id} className={cn("relative flex items-center gap-2 rounded-lg border-2 border-ink px-2 py-1.5", got ? "bg-secondary text-secondary-foreground" : "bg-card text-card-foreground", got && fresh.has(a.id) && "news-glow")}>
                {got && fresh.has(a.id) ? <RedDot className="-right-1 -top-1" /> : null}
                {got ? <Award className="size-5 shrink-0" aria-label="Conseguido" /> : <Lock className="size-4 shrink-0 opacity-50" aria-label="Falta" />}
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="text-sm font-bold leading-snug">{secret ? "???" : a.name}</span>
                  <span className={cn("text-xs leading-snug", got ? "opacity-80" : "text-muted-foreground")}>{secret ? "Logro oculto." : (got ? a.text : (a.how ?? a.text)) + streak + learnedSoFar}</span>
                </span>
                <span className="flex shrink-0 items-center gap-0.5 font-display text-[12px] leading-none tabular-nums">{a.board ? a.board.name : <><CoinIcon className="size-3.5" />{a.coins}</>}</span>
              </li>
            );
          })}
        </ul>
      </GbcPanel>
    </div>
  );
}
