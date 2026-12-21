"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { X } from "lucide-react";
import { ACHIEVEMENT_BY_ID } from "@/lib/achievements-rewards";
import { PRESTIGE_PER_LEVEL, levelOf, levelProgress } from "@/lib/comp/prestige";
import { legacy } from "@/lib/legacy/client";
import type { PublicCard } from "@/lib/legacy/types";
import { crew, crewPanel } from "@/lib/multiplayer/crew";
import { learned } from "@/lib/progress/learned";
import { achievements } from "@/lib/quests/achievements";
import { DEFAULT_PREFS, prefs } from "@/lib/skate/prefs";
import { AchievementsPanel } from "./achievements-ui";
import { Plaques, SkaterCard, type CardPart } from "./skater-card";
import { TricksPanel } from "./tricks-ui";
import { GbcPanel, PanelTitle, PixelButton } from "./ui/pixel";
import { WeeklyTop } from "./weekly-top";

/**
 * "Progreso" (pause menu): the same card others see when they look you up, with your own skater. Each
 * part is a button to its detail: the tricks notebook, the achievements, your level, the podium, the crew.
 */
export function ProgressPanel({ onClose }: { onClose: () => void }) {
  const me = useSyncExternalStore(legacy.subscribe, legacy.get, legacy.get);
  const pref = useSyncExternalStore(prefs.subscribe, prefs.get, () => DEFAULT_PREFS);
  const tricks = useSyncExternalStore(learned.subscribe, learned.get, learned.get);
  const done = useSyncExternalStore(achievements.subscribe, achievements.get, achievements.get).done;
  const { crew: mine } = useSyncExternalStore(crew.subscribe, crew.get, crew.get);
  const [part, setPart] = useState<Exclude<CardPart, "crew"> | null>(null);
  // Competitions won and plaques, as the server has them (the rest is known here, and newer).
  const [card, setCard] = useState<PublicCard | null | "loading">("loading");
  const tag = legacy.myTag;

  useEffect(() => {
    learned.start();
    if (!tag) return;
    let live = true;
    void legacy.publicCard(tag).then((c) => {
      if (live) setCard(c);
    });
    return () => {
      live = false;
    };
  }, [tag]);

  // Esc goes back one: the detail first (those on top close themselves).
  const back = useRef(() => {});
  back.current = () => {
    if (crewPanel.get() || part === "trucos" || part === "logros") return;
    if (part) setPart(null);
    else onClose();
  };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      event.preventDefault();
      back.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  // (no tag: nothing of yours on the server yet, a guest)
  const loaded = !tag ? { compWins: 0, plaques: [] } : card && card !== "loading" ? card : null;
  const loading = !!tag && card === "loading";
  const board = me.boards.find((b) => b.id === me.activeBoard) ?? legacy.activeBoard();

  return (
    <>
      <SkaterCard
        title={pref.name.trim() || "Skater"}
        label="Tu progreso"
        character={pref.character}
        outfit={me.outfit}
        board={board}
        level={levelOf(me.prestige)}
        achievements={Object.keys(done).filter((id) => ACHIEVEMENT_BY_ID.has(id)).length}
        compWins={loaded?.compWins}
        tricks={tricks.length}
        plaques={loaded?.plaques}
        crew={mine?.name}
        loading={loading}
        onClose={onClose}
        onPick={(p) => (p === "crew" ? crewPanel.set(true) : setPart(p))}
      />
      {part === "trucos" ? <TricksPanel onClose={() => setPart(null)} /> : null}
      {part === "logros" ? <AchievementsPanel onClose={() => setPart(null)} /> : null}
      {part === "nivel" ? (
        <Detail title={`Nivel ${levelOf(me.prestige)}`} onClose={() => setPart(null)}>
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between text-xs font-semibold leading-none">
              <span>Para el nivel {levelOf(me.prestige) + 1}</span>
              <span className="tabular-nums">
                {levelProgress(me.prestige)}/{PRESTIGE_PER_LEVEL} de prestigio
              </span>
            </div>
            <div className="h-3 overflow-hidden rounded-full border-2 border-ink bg-card">
              <div className="h-full bg-primary" style={{ width: `${(levelProgress(me.prestige) / PRESTIGE_PER_LEVEL) * 100}%` }} />
            </div>
          </div>
          <p className="text-sm leading-snug">El prestigio se gana en las compes grupales y en el podio del mes (50, 30 y 20 para los tres primeros).</p>
          <p className="text-xs leading-snug text-muted-foreground">Prestigio total: {me.prestige}. El nivel es para mostrar: no cambia cómo patinás.</p>
        </Detail>
      ) : null}
      {part === "compes" ? (
        <Detail title="Compes ganadas" onClose={() => setPart(null)}>
          <p className="font-display text-4xl leading-none tabular-nums">{loaded ? loaded.compWins : loading ? "…" : "–"}</p>
          <p className="text-sm leading-snug">
            {loaded ? (loaded.compWins ? "Cada una te sumó prestigio para subir de nivel." : "Todavía ninguna. La primera te suma prestigio para subir de nivel.") : loading ? "Cargando…" : "No se pudo cargar: probá de nuevo en un rato."}
          </p>
          <p className="text-xs leading-snug text-muted-foreground">Para armar una, tocá a alguien en el park y elegí Desafiar.</p>
        </Detail>
      ) : null}
      {part === "placas" ? (
        <Detail title="Placas de ranking" onClose={() => setPart(null)}>
          <Plaques plaques={loaded?.plaques} loading={loading} />
          <WeeklyTop variant="menu" initial="month" />
        </Detail>
      ) : null}
    </>
  );
}

/** One part of the card, up close. */
function Detail({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div data-pad-menu className="pointer-events-auto absolute inset-0 z-30 flex items-center justify-center bg-ink/80 p-4" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <GbcPanel role="dialog" aria-modal="true" aria-label={title} className="flex max-h-[calc(100dvh-2rem)] w-full max-w-sm flex-col gap-3 overflow-y-auto p-4 *:shrink-0">
        <div className="flex items-center justify-between gap-2">
          <PanelTitle className="min-w-0 truncate">{title}</PanelTitle>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="flex size-8 shrink-0 items-center justify-center rounded-lg border-2 border-ink">
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
        {children}
        <PixelButton autoFocus onClick={onClose}>
          Volver
        </PixelButton>
      </GbcPanel>
    </div>
  );
}
