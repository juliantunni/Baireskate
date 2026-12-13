"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Award, Lock, Trophy, X } from "lucide-react";
import { legacy } from "@/lib/legacy/client";
import { monthName } from "@/lib/legacy/champion";
import { ACHIEVEMENTS } from "@/lib/achievements-rewards";
import { achievements, type AchievementView } from "@/lib/quests/achievements";
import { cn } from "@/lib/utils";
import { GbcPanel, PanelTitle } from "./ui/pixel";
import { useHud } from "./use-hud";

const IDLE: AchievementView = { done: {}, fresh: null };

/** "¡Logro!" over the game when one unlocks. */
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
    const timer = setTimeout(() => setNotice(null), 4500);
    return () => clearTimeout(timer);
  }, [notice]);
  if (!notice) return null;
  return (
    <div key={notice.key} className="combo-pop flex items-center gap-2 rounded-lg border-2 border-ink bg-secondary px-2 py-1.5 text-secondary-foreground" role="status">
      <Award className="size-5 shrink-0" aria-hidden="true" />
      <div>
        <p className="font-display text-[12px] uppercase leading-tight">¡Logro! {notice.name}</p>
        <p className="text-sm font-semibold leading-tight">+${notice.coins}</p>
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
