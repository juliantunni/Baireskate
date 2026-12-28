"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Ban, Eye, Hand, MessageCircle, PenLine, Swords, UserPlus, Video } from "lucide-react";
import { renamePlayer } from "@/lib/admin/renames";
import { crew } from "@/lib/multiplayer/crew";
import { session } from "@/lib/skate/session";
import { levelOf } from "@/lib/comp/prestige";
import { track } from "@/lib/metrics";
import { decodeOutfit, type Outfit } from "@/lib/outfit/types";
import type { CharacterId } from "@/lib/skate/prefs";
import { legacy } from "@/lib/legacy/client";
import { DEFAULT_BOARD, type BoardDesign, type PublicCard } from "@/lib/legacy/types";
import { blocked } from "@/lib/multiplayer/block";
import { comp } from "@/lib/multiplayer/comp";
import { dm } from "@/lib/multiplayer/dm";
import { duel } from "@/lib/multiplayer/duel";
import { net } from "@/lib/multiplayer/net";
import { playerMenu } from "@/lib/multiplayer/player-menu";
import { voice } from "@/lib/multiplayer/voice";
import { CloseButton } from "./ui/close-button";
import { cn } from "@/lib/utils";
import { SkaterCard } from "./skater-card";
import { TapAway } from "./ui/tap-away";
import { GbcPanel } from "./ui/pixel";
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

/** Tapped another player: Saludar, Desafiar, Chusmear, Mensaje, Bloquear. Sits in the HUD's centre column. */
export function PlayerMenuPanel() {
  const target = useSyncExternalStore(playerMenu.subscribe, playerMenu.get, () => null);
  const blockedList = useSyncExternalStore(blocked.subscribe, blocked.get, blocked.get);
  // (re-render when a competition or duel starts or ends: challenging turns off meanwhile)
  useSyncExternalStore(comp.subscribe, comp.get, comp.get);
  useSyncExternalStore(duel.subscribe, duel.get, duel.get);
  const crewView = useSyncExternalStore(crew.subscribe, crew.get, crew.get);
  const [crewNote, setCrewNote] = useState<string | null>(null);
  // Moderators: a name for them in place of theirs (null: closed).
  const { admin } = useSyncExternalStore(legacy.subscribe, legacy.get, legacy.get);
  const [newName, setNewName] = useState<string | null>(null);
  const [renameNote, setRenameNote] = useState<string | null>(null);
  useEffect(() => {
    setCrewNote(null);
    setNewName(null);
    setRenameNote(null);
  }, [target?.id]);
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
        <CloseButton onClick={close} />
      </div>
      {net.features.includes("wave") && !isBlocked ? (
        <button
          type="button"
          className={cn(ACTION, "bg-primary text-primary-foreground")}
          onClick={() => {
            net.wave(target.id);
            close();
          }}
        >
          <Hand className="size-4 shrink-0" aria-hidden="true" /> Saludar
        </button>
      ) : null}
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
      {admin && target.tag ? (
        newName === null ? (
          <button type="button" className={cn(ACTION, "border-dashed")} onClick={() => setNewName("")}>
            <PenLine className="size-4 shrink-0" aria-hidden="true" /> Cambiarle el nombre (mod)
          </button>
        ) : (
          <form
            className="flex flex-col gap-1.5 rounded-lg border-2 border-dashed border-ink/40 p-2"
            onSubmit={(event) => {
              event.preventDefault();
              setRenameNote(null);
              void renamePlayer(target.tag, newName, target.name).then((r) => {
                setRenameNote(r.ok ? "Listo: en el park cambia en menos de un minuto" : r.error);
                if (r.ok) setNewName(null);
              });
            }}
          >
            <input
              value={newName}
              autoFocus
              maxLength={16}
              placeholder="Nombre nuevo"
              aria-label={`Nombre nuevo para ${target.name}`}
              onChange={(event) => setNewName(event.target.value)}
              onKeyDown={(event) => event.stopPropagation()}
              className="rounded-md border-2 border-ink bg-card px-2 py-1.5 text-sm outline-none focus-visible:outline-4 focus-visible:outline-trim"
            />
            <button type="submit" className={ACTION} disabled={!newName.trim()}>
              Guardar nombre
            </button>
          </form>
        )
      ) : null}
      {renameNote ? <p className="text-xs leading-snug text-muted-foreground">{renameNote}</p> : null}
    </GbcPanel>
    </>
  );
}

/**
 * "Chusmear": someone up close. Their rider (with what they wear) and their board turning beside them,
 * their level, achievements, competitions won and ranking plaques, and both sides of the board flat (skater-card.tsx).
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
  return (
    <SkaterCard
      title={target.name}
      label={`Chusmeando a ${target.name}`}
      character={look?.char ?? null}
      outfit={look?.fit}
      board={shown}
      level={level}
      achievements={loaded?.achievements}
      compWins={loaded?.compWins}
      tricks={loaded ? (loaded.tricks ?? 0) : undefined}
      plaques={loaded?.plaques}
      crew={loaded?.crew}
      loading={card === "loading"}
      onClose={close}
    />
  );
}
