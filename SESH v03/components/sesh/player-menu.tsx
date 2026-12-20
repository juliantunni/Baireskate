"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Award, Ban, Eye, MessageCircle, Star, Swords, Trophy, UserPlus, Video, X } from "lucide-react";
import { crew } from "@/lib/multiplayer/crew";
import { UsersThree } from "@phosphor-icons/react";
import { session } from "@/lib/skate/session";
import { ACHIEVEMENTS } from "@/lib/achievements-rewards";
import { TRICK_TOTAL, trickLevel } from "@/lib/progress/catalog";
import { levelOf } from "@/lib/comp/prestige";
import { monthName } from "@/lib/legacy/champion";
import { track } from "@/lib/metrics";
import { decodeOutfit, type Outfit } from "@/lib/outfit/types";
import type { CharacterId } from "@/lib/skate/prefs";
import { legacy } from "@/lib/legacy/client";
import { BOARD_ART_H, BOARD_ART_W, DEFAULT_BOARD, type BoardDesign, type PublicCard } from "@/lib/legacy/types";
import { blocked } from "@/lib/multiplayer/block";
import { comp } from "@/lib/multiplayer/comp";
import { dm } from "@/lib/multiplayer/dm";
import { duel } from "@/lib/multiplayer/duel";
import { net } from "@/lib/multiplayer/net";
import { playerMenu } from "@/lib/multiplayer/player-menu";
import { voice } from "@/lib/multiplayer/voice";
import { cn } from "@/lib/utils";
import { RiderPreview } from "./rider-preview";
import { TapAway } from "./ui/tap-away";
import { GbcPanel, PanelTitle, PixelButton } from "./ui/pixel";
import { useHud } from "./use-hud";

const ACTION =
  "flex items-center gap-2 rounded-lg border-[3px] border-ink bg-card px-3 py-2 text-left font-display text-[13px] uppercase leading-none shadow-[3px_3px_0_0_var(--ink)] enabled:active:translate-x-[3px] enabled:active:translate-y-[3px] enabled:active:shadow-none disabled:opacity-40 focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-trim";

/** Esc closes (and only this). */
function useEscape(on: boolean, close: () => void): void {
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    if (!on) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      latest.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [on]);
}

/** Tapped another player: Desafiar, Chusmear, Mensaje, Bloquear. Sits in the HUD's centre column. */
export function PlayerMenuPanel() {
  const target = useSyncExternalStore(playerMenu.subscribe, playerMenu.get, () => null);
  const blockedList = useSyncExternalStore(blocked.subscribe, blocked.get, blocked.get);
  // (re-render when a competition or duel starts or ends: challenging turns off meanwhile)
  useSyncExternalStore(comp.subscribe, comp.get, comp.get);
  useSyncExternalStore(duel.subscribe, duel.get, duel.get);
  const crewView = useSyncExternalStore(crew.subscribe, crew.get, crew.get);
  const [crewNote, setCrewNote] = useState<string | null>(null);
  useEffect(() => setCrewNote(null), [target?.id]);
  const { phase } = useHud();
  useEscape(!!target, () => playerMenu.close());
  if (!target || phase === "intro") return null;
  const player = net.players.get(target.id);
  // Gone from the park meanwhile.
  if (!player) return null;
  const isBlocked = blockedList.includes(target.tag);
  // (an older live server can't do challenges or private messages yet)
  const canChallenge = net.features.includes("challenge");
  const canMessage = net.features.includes("dm");
  const close = () => playerMenu.close();

  return (
    <>
    <TapAway onClose={close} />
    <GbcPanel role="dialog" aria-label={`Opciones para ${target.name}`} className="pointer-events-auto relative flex w-[min(18rem,80vw)] flex-col gap-2 p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="min-w-0 truncate font-display text-sm uppercase leading-none">{target.name}</p>
        <button type="button" onClick={close} aria-label="Cerrar" className="flex size-7 shrink-0 items-center justify-center rounded-lg border-2 border-ink">
          <X className="size-4" aria-hidden="true" />
        </button>
      </div>
      <button
        type="button"
        className={ACTION}
        disabled={comp.busy || duel.busy || isBlocked || !canChallenge}
        title={canChallenge ? undefined : "Todavía no disponible en este server"}
        onClick={() => {
          comp.pick({ id: target.id, name: target.name });
          close();
        }}
      >
        <Swords className="size-4 shrink-0" aria-hidden="true" /> Desafiar
      </button>
      {crew.isMate(target.tag) ? (
        <button
          type="button"
          className={ACTION}
          disabled={phase !== "playing"}
          onClick={() => {
            close();
            session.film({ id: target.id, name: target.name });
          }}
        >
          <Video className="size-4 shrink-0" aria-hidden="true" /> Filmar
        </button>
      ) : crewView.crew?.boss && !isBlocked && net.features.includes("crew") ? (
        <button
          type="button"
          className={ACTION}
          disabled={crewView.busy || crewView.crew.invited.some((i) => i.tag === target.tag)}
          onClick={() => {
            setCrewNote(null);
            void crew.invite(target).then((ok) => setCrewNote(ok ? "Invitación mandada" : crew.get().error));
          }}
        >
          <UserPlus className="size-4 shrink-0" aria-hidden="true" /> {crewView.crew.invited.some((i) => i.tag === target.tag) ? "Invitado a la crew" : "Invitar a la crew"}
        </button>
      ) : null}
      {crewNote ? <p className="text-xs leading-snug text-muted-foreground">{crewNote}</p> : null}
      <button type="button" className={ACTION} onClick={() => playerMenu.showBoard(target)}>
        <Eye className="size-4 shrink-0" aria-hidden="true" /> Chusmear
      </button>
      <button
        type="button"
        className={ACTION}
        disabled={isBlocked || !canMessage}
        title={canMessage ? undefined : "Todavía no disponible en este server"}
        onClick={() => {
          dm.open(target.id, target.name, target.tag);
          close();
        }}
      >
        <MessageCircle className="size-4 shrink-0" aria-hidden="true" /> Mensaje
      </button>
      <button
        type="button"
        className={cn(ACTION, isBlocked ? "bg-primary text-primary-foreground" : "")}
        disabled={!target.tag}
        onClick={() => {
          blocked.set(target.tag, !isBlocked);
          // Blocking mutes their voice too (unblocking leaves it as you set it).
          if (!isBlocked && !voice.isMuted(target.tag)) voice.toggleMute(target.tag);
          if (!isBlocked) {
            const open = dm.get().chats.find((c) => c.id === target.id);
            if (open) dm.close(open.id);
          }
        }}
      >
        <Ban className="size-4 shrink-0" aria-hidden="true" /> {isBlocked ? "Desbloquear" : "Bloquear"}
      </button>
      {isBlocked ? <p className="text-xs leading-snug text-muted-foreground">No ves su chat ni te llegan sus desafíos ni mensajes.</p> : null}
    </GbcPanel>
    </>
  );
}

/** One side of a board, flat: its colour and the drawing on it. */
function BoardSide({ label, color, drawing }: { label: string; color: string; drawing: string | null }) {
  return (
    <figure className="flex flex-col gap-1">
      <figcaption className="font-display text-[11px] uppercase leading-none text-muted-foreground">{label}</figcaption>
      <div className="relative w-full overflow-hidden rounded-full border-[3px] border-ink" style={{ aspectRatio: `${BOARD_ART_W} / ${BOARD_ART_H}`, backgroundColor: color }}>
        {drawing ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={drawing} alt="" className="absolute inset-0 size-full" />
        ) : null}
      </div>
    </figure>
  );
}

const PLACE_STYLE: Record<number, string> = {
  1: "bg-hp-warn text-ink",
  2: "bg-card text-card-foreground",
  3: "bg-[#c98a4b] text-ink",
};

/** A number and what it counts, in a little box. */
function Stat({ icon, value, label }: { icon: React.ReactNode; value: React.ReactNode; label: string }) {
  return (
    <div className="flex flex-col items-center gap-1 rounded-lg border-[3px] border-ink bg-card px-1 py-2 text-center shadow-[3px_3px_0_0_var(--ink)]">
      {icon}
      <span className="font-display text-lg leading-none tabular-nums">{value}</span>
      <span className="text-[11px] font-semibold leading-tight text-muted-foreground">{label}</span>
    </div>
  );
}

/**
 * "Chusmear": someone up close. Their rider (with what they wear) and their board turning beside them,
 * their level, achievements, competitions won and ranking plaques, and both sides of the board flat.
 */
export function ChusmearPanel() {
  const target = useSyncExternalStore(playerMenu.subscribe, playerMenu.getBoard, () => null);
  const [card, setCard] = useState<PublicCard | null | "loading">("loading");
  // How they look, taken when it opens (it stays if they leave the park meanwhile).
  const [look, setLook] = useState<{ char: CharacterId; fit: Outfit; lvl: number; colours: Partial<BoardDesign> } | null>(null);
  const close = () => playerMenu.showBoard(null);
  useEscape(!!target, close);

  useEffect(() => {
    if (!target) return;
    let live = true;
    const player = net.players.get(target.id);
    setLook(player ? { char: player.char, fit: decodeOutfit(player.fit), lvl: player.lvl, colours: player.board } : null);
    setCard("loading");
    track("chusmear");
    void legacy.publicCard(target.tag).then((c) => {
      if (live) setCard(c);
    });
    return () => {
      live = false;
    };
  }, [target]);

  if (!target) return null;
  const loaded = card && card !== "loading" ? card : null;
  // Colours are public anyway (everyone sees them riding): shown while the drawings load.
  const shown: BoardDesign = loaded?.board ?? { ...DEFAULT_BOARD, ...look?.colours, top: null, bottom: null };
  const level = loaded ? levelOf(loaded.prestige) : (look?.lvl ?? 1);
  const dash = card === "loading" ? "…" : "–";

  return (
    <div className="pointer-events-auto absolute inset-0 z-30 flex items-center justify-center bg-ink/70 p-3" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <GbcPanel role="dialog" aria-modal="true" aria-label={`Chusmeando a ${target.name}`} className="flex max-h-[calc(100dvh-1.5rem)] w-full max-w-md flex-col gap-3 overflow-y-auto p-4 *:shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 flex-col gap-0.5">
            <PanelTitle className="min-w-0 truncate">{target.name}</PanelTitle>
            {loaded?.crew ? (
              <p className="flex min-w-0 items-center gap-1 font-sans text-sm font-semibold leading-tight text-muted-foreground">
                <UsersThree className="size-4 shrink-0" weight="bold" aria-hidden="true" />
                <span className="truncate">{loaded.crew}</span>
              </p>
            ) : null}
          </div>
          <button type="button" onClick={close} aria-label="Cerrar" className="flex size-8 shrink-0 items-center justify-center rounded-lg border-2 border-ink">
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
        <RiderPreview character={look?.char ?? null} outfit={look?.fit} board={shown} label={`${target.name} y su tabla`} className="h-56 rounded-lg border-[3px] border-ink bg-card shadow-[3px_3px_0_0_var(--ink)]" />
        <div className="grid grid-cols-3 gap-2">
          <Stat icon={<Star className="size-5" aria-hidden="true" />} value={level} label="Nivel" />
          <Stat icon={<Award className="size-5" aria-hidden="true" />} value={loaded ? `${loaded.achievements}/${ACHIEVEMENTS.length}` : dash} label="Logros" />
          <Stat icon={<Swords className="size-5" aria-hidden="true" />} value={loaded ? loaded.compWins : dash} label="Compes ganadas" />
        </div>
        {/* Tricks learned, of all of them, and what that makes them. */}
        <div className="flex items-center justify-between gap-2 rounded-lg border-[3px] border-ink bg-card px-3 py-2 shadow-[3px_3px_0_0_var(--ink)]">
          <span className="text-sm font-semibold leading-tight">
            Trucos aprendidos: <span className="font-display tabular-nums">{loaded ? `${loaded.tricks ?? 0}/${TRICK_TOTAL}` : dash}</span>
          </span>
          {loaded ? <span className="shrink-0 rounded-md border-2 border-ink bg-secondary px-1.5 py-0.5 font-display text-[11px] uppercase leading-none text-secondary-foreground">{trickLevel(loaded.tricks ?? 0)}</span> : null}
        </div>
        <section className="flex flex-col gap-1.5">
          <h3 className="font-display text-[11px] uppercase leading-none text-muted-foreground">Placas de ranking</h3>
          {loaded?.plaques.length ? (
            <ul className="flex flex-wrap gap-1.5">
              {loaded.plaques.map((p) => (
                <li key={p.month} className={cn("flex items-center gap-1 rounded-lg border-2 border-ink px-2 py-1 text-xs font-bold leading-none shadow-[2px_2px_0_0_var(--ink)]", PLACE_STYLE[p.place])}>
                  <Trophy className="size-3.5 shrink-0" aria-hidden="true" />
                  {p.place}º · {monthName(p.month)}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs leading-snug text-muted-foreground">{card === "loading" ? "Cargando…" : card === null ? "No se pudo cargar." : "Todavía ninguna: el podio del mes la da."}</p>
          )}
        </section>
        <div className="grid grid-cols-2 gap-2">
          <BoardSide label="Lija" color={shown.grip} drawing={shown.top} />
          <BoardSide label="Abajo" color={shown.deck} drawing={shown.bottom} />
        </div>
        <PixelButton onClick={close}>Listo</PixelButton>
      </GbcPanel>
    </div>
  );
}
