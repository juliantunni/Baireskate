"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Ban, Eye, MessageCircle, Swords, X } from "lucide-react";
import { legacy } from "@/lib/legacy/client";
import { BOARD_ART_H, BOARD_ART_W, DEFAULT_BOARD, type BoardDesign } from "@/lib/legacy/types";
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

/** Tapped another player: Desafiar, Ver tabla, Mensaje, Bloquear. Sits in the HUD's centre column. */
export function PlayerMenuPanel() {
  const target = useSyncExternalStore(playerMenu.subscribe, playerMenu.get, () => null);
  const blockedList = useSyncExternalStore(blocked.subscribe, blocked.get, blocked.get);
  // (re-render when a competition or duel starts or ends: challenging turns off meanwhile)
  useSyncExternalStore(comp.subscribe, comp.get, comp.get);
  useSyncExternalStore(duel.subscribe, duel.get, duel.get);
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
  const shows = player.pub !== false;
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
      <button type="button" className={ACTION} disabled={!shows} title={shows ? undefined : "No muestra su tabla"} onClick={() => playerMenu.showBoard(target)}>
        <Eye className="size-4 shrink-0" aria-hidden="true" /> Ver tabla
        {shows ? null : <span className="ml-auto text-[10px] normal-case text-muted-foreground">privada</span>}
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

/** Someone's board up close: turning in 3D, and both sides flat. */
export function BoardViewer() {
  const target = useSyncExternalStore(playerMenu.subscribe, playerMenu.getBoard, () => null);
  const [board, setBoard] = useState<BoardDesign | null | "loading">("loading");
  const close = () => playerMenu.showBoard(null);
  useEscape(!!target, close);

  useEffect(() => {
    if (!target) return;
    let live = true;
    setBoard("loading");
    void legacy.publicBoard(target.tag).then((b) => {
      if (live) setBoard(b);
    });
    return () => {
      live = false;
    };
  }, [target]);

  if (!target) return null;
  // Colours are public anyway (everyone sees them riding): shown while the drawings load.
  const colours = net.players.get(target.id)?.board;
  const shown: BoardDesign = board && board !== "loading" ? board : { ...DEFAULT_BOARD, ...colours, top: null, bottom: null };

  return (
    <div className="pointer-events-auto absolute inset-0 z-30 flex items-center justify-center bg-ink/70 p-3" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <GbcPanel role="dialog" aria-modal="true" aria-label={`La tabla de ${target.name}`} className="flex max-h-[calc(100dvh-1.5rem)] w-full max-w-md flex-col gap-3 overflow-y-auto p-4 *:shrink-0">
        <div className="flex items-center justify-between gap-2">
          <PanelTitle>La tabla de {target.name}</PanelTitle>
          <button type="button" onClick={close} aria-label="Cerrar" className="flex size-8 items-center justify-center rounded-lg border-2 border-ink">
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
        <RiderPreview character={null} board={shown} className="h-48 rounded-lg border-[3px] border-ink bg-card shadow-[3px_3px_0_0_var(--ink)]" />
        {board === null ? <p className="text-sm leading-snug text-muted-foreground">No muestra su tabla (o no se pudo cargar).</p> : null}
        {board === "loading" ? <p className="text-sm leading-snug text-muted-foreground">Cargando…</p> : null}
        <BoardSide label="Lija" color={shown.grip} drawing={shown.top} />
        <BoardSide label="Abajo" color={shown.deck} drawing={shown.bottom} />
        <PixelButton onClick={close}>Listo</PixelButton>
      </GbcPanel>
    </div>
  );
}
