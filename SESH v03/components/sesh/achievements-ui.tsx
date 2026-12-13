"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Award, Lock, Trophy, X } from "lucide-react";
import { legacy } from "@/lib/legacy/client";
import { monthName } from "@/lib/legacy/champion";
import { ACHIEVEMENTS } from "@/lib/achievements-rewards";
import { achievements, type AchievementView } from "@/lib/quests/achievements";
import { diagFlag } from "@/lib/skate/diag";
import { cn } from "@/lib/utils";
import { GbcPanel, PanelTitle } from "./ui/pixel";
import { useHud } from "./use-hud";

const IDLE: AchievementView = { done: {}, fresh: null };

/** The sparkles round the deck: where (% of the deck box), how big (em) and when (s). */
const SPARKLES: ReadonlyArray<{ x: number; y: number; s: number; d: number }> = [
  { x: -4, y: 8, s: 0.9, d: 0.3 },
  { x: 8, y: 92, s: 0.55, d: 0.42 },
  { x: 30, y: -12, s: 0.6, d: 0.5 },
  { x: 62, y: 104, s: 0.7, d: 0.36 },
  { x: 84, y: -8, s: 0.95, d: 0.46 },
  { x: 103, y: 60, s: 0.6, d: 0.33 },
  { x: 47, y: -16, s: 0.45, d: 0.9 },
  { x: 96, y: 14, s: 0.45, d: 1.1 },
  { x: 18, y: 40, s: 0.4, d: 1.3 },
];

/** A four-pointed sparkle. */
function Sparkle({ x, y, s, d }: (typeof SPARKLES)[number]) {
  return (
    <svg
      viewBox="-10 -10 20 20"
      aria-hidden="true"
      className="logro-sparkle absolute"
      style={{ left: `${x}%`, top: `${y}%`, width: `${s * 1.7}em`, height: `${s * 1.7}em`, animationDelay: `${d}s` }}
    >
      <path d="M0 -10 C1 -2 2 -1 10 0 C2 1 1 2 0 10 C-1 2 -2 1 -10 0 C-2 -1 -1 -2 0 -10Z" fill="#fff7c2" stroke="#1c1a22" strokeWidth="1.6" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * A deck seen from the griptape side, a bit beaten up: the nose chipped (a bite out of it, the plies
 * showing), the tail razored, a crack, scuffed grip where the feet pop. Drawn in the game's ink.
 */
function GripDeck() {
  // A popsicle 400 x 140, its ends round; the nose (right) has a bite out of its top corner.
  const outline =
    "M70 10 H300 L309 13 L314 9 L322 17 L331 12 L337 22 Q390 30 390 70 Q390 130 330 130 H70 Q10 130 10 70 Q10 10 70 10Z";
  return (
    <svg viewBox="0 0 400 140" className="absolute inset-0 size-full overflow-visible" aria-hidden="true">
      <defs>
        <filter id="logro-grain" x="0" y="0" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="1.4" numOctaves="2" seed="7" result="n" />
          <feColorMatrix in="n" type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 0.22 0" />
          <feComposite in2="SourceGraphic" operator="in" />
        </filter>
        <clipPath id="logro-deck">
          <path d={outline} />
        </clipPath>
        <linearGradient id="logro-shine" x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor="#fff" stopOpacity="0" />
          <stop offset="0.5" stopColor="#fff" stopOpacity="0.38" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
      {/* The deck's edge, its wood showing under the grip, and the hard ink shadow. */}
      <path d={outline} transform="translate(5 6)" fill="#1c1a22" />
      <path d={outline} fill="#d9a066" stroke="#1c1a22" strokeWidth="5" strokeLinejoin="round" />
      <g clipPath="url(#logro-deck)">
        {/* Grip, set in from the edge (the plies show round it). */}
        <path d="M72 17 H298 L306 20 L313 17 L320 24 L330 20 L334 29 Q383 36 383 70 Q383 123 330 123 H72 Q17 123 17 70 Q17 17 72 17Z" fill="#232129" />
        <rect width="400" height="140" filter="url(#logro-grain)" fill="#fff" />
        {/* Scuffs where the feet pop and slide. */}
        <ellipse cx="62" cy="82" rx="38" ry="22" fill="#4a4752" opacity="0.55" />
        <ellipse cx="300" cy="58" rx="30" ry="18" fill="#4a4752" opacity="0.4" />
        <path d="M120 112 l40 -6 M228 26 l36 4 M150 30 l22 -3" stroke="#5c5966" strokeWidth="3" strokeLinecap="round" opacity="0.6" />
        {/* The razor tail: grip worn through to the wood at the end. */}
        <path d="M17 70 Q17 30 52 20 Q36 48 38 70 Q36 96 52 120 Q17 110 17 70Z" fill="#c98f58" opacity="0.85" />
        {/* The crack from the bite in the nose. */}
        <path d="M322 17 L316 34 L324 44 L318 58" fill="none" stroke="#d9a066" strokeWidth="2.5" strokeLinejoin="round" />
        <path d="M322 17 L316 34 L324 44 L318 58" fill="none" stroke="#1c1a22" strokeWidth="1" strokeLinejoin="round" />
        {/* Truck bolts. */}
        {[100, 300].map((bx) =>
          [-14, 14].map((dx) =>
            [-13, 13].map((dy) => <circle key={`${bx}${dx}${dy}`} cx={bx + dx} cy={70 + dy} r="3.6" fill="#b9bcc6" stroke="#1c1a22" strokeWidth="1.5" />),
          ),
        )}
        {/* A shine sweeping across. */}
        <rect className="logro-shine" x="-160" y="-20" width="120" height="180" fill="url(#logro-shine)" transform="skewX(-20)" />
      </g>
      {/* The bite in the nose: its plies. */}
      <path d="M300 10 L309 13 L314 9 L322 17 L331 12 L337 22" fill="none" stroke="#f1c48c" strokeWidth="2" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * "Logro completado" over the game when one unlocks: a beaten-up deck slams in grip side up with the
 * words on it, sparkles burst round it, and the achievement's name and what it asked go underneath.
 * Centred, under the combo; lettering as big as a banked combo in an exported clip.
 */
export function AchievementNotice() {
  const view = useSyncExternalStore(achievements.subscribe, achievements.get, () => IDLE);
  const { phase } = useHud();
  const [notice, setNotice] = useState<AchievementView["fresh"]>(null);
  const [shown, setShown] = useState(0);
  // (one unlocked while painting waits until you're back on the board)
  const fresh = view.fresh;
  if (fresh && fresh.key !== shown && phase === "playing") {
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
    <div key={notice.key} role="status" className="logro-out flex flex-col items-center gap-[0.35em] text-[clamp(20px,8.33vmin,46px)]">
      <div className="logro-in relative h-[3em] w-[8.6em]">
        <GripDeck />
        <p className="absolute inset-0 flex -rotate-[4deg] flex-col items-center justify-center font-sans text-white italic leading-[0.9] [font-family:var(--font-display)] [font-weight:900] [text-shadow:0.06em_0.06em_0_#1c1a22]">
          <span className="text-[0.78em] uppercase">Logro</span>
          <span className="uppercase">completado</span>
        </p>
        {SPARKLES.map((s, i) => (
          <Sparkle key={i} {...s} />
        ))}
      </div>
      <div className="logro-caption flex max-w-[min(86vw,22rem)] flex-col items-center text-center">
        <p className="font-display text-[0.5em] uppercase leading-tight text-hp-warn hud-ink">
          {notice.name} <span className="text-foreground">+${notice.coins}</span>
        </p>
        {info ? <p className="text-pretty text-[0.42em] font-semibold leading-snug text-foreground hud-ink">{info.text}</p> : null}
      </div>
    </div>
  );
}

/** Every achievement of the park: the ones you have, and what's left (with how). */
export function AchievementsPanel({ onClose }: { onClose: () => void }) {
  const view = useSyncExternalStore(achievements.subscribe, achievements.get, () => IDLE);
  const count = ACHIEVEMENTS.filter((a) => view.done[a.id]).length;
  const { champion: won } = useSyncExternalStore(legacy.subscribe, legacy.get, legacy.get);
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
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            autoFocus
            className="flex size-9 shrink-0 items-center justify-center rounded-lg border-[3px] border-ink bg-card focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-trim shadow-[3px_3px_0_0_var(--ink)]"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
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
            return (
              <li key={a.id} className={cn("flex items-center gap-2 rounded-lg border-2 border-ink px-2 py-1.5", got ? "bg-secondary text-secondary-foreground" : "bg-card text-card-foreground")}>
                {got ? <Award className="size-5 shrink-0" aria-label="Conseguido" /> : <Lock className="size-4 shrink-0 opacity-50" aria-label="Falta" />}
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="text-sm font-bold leading-snug">{a.name}</span>
                  <span className={cn("text-xs leading-snug", got ? "opacity-80" : "text-muted-foreground")}>{a.text}</span>
                </span>
                <span className="shrink-0 font-display text-[12px] leading-none tabular-nums">${a.coins}</span>
              </li>
            );
          })}
        </ul>
      </GbcPanel>
    </div>
  );
}
