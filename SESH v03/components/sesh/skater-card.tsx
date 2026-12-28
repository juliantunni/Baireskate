"use client";

import { useEffect, useRef, useState } from "react";
import { Award, ChevronRight, Share2, Star, Swords, Trophy } from "lucide-react";
import { UsersThree } from "@phosphor-icons/react";
import { ACHIEVEMENTS } from "@/lib/achievements-rewards";
import { monthName } from "@/lib/legacy/champion";
import { BOARD_ART_H, BOARD_ART_W, type BoardDesign, type PublicCard } from "@/lib/legacy/types";
import type { Outfit } from "@/lib/outfit/types";
import { TRICK_TOTAL, trickLevel } from "@/lib/progress/catalog";
import type { CharacterId } from "@/lib/skate/prefs";
import type { Preview } from "@/lib/skate/render3d/preview";
import { CARD_PARK, cardPicture, shareCard, warmCard } from "@/lib/progress/share-card";
import { CloseButton } from "./ui/close-button";
import { cn } from "@/lib/utils";
import { DeviceText } from "./device-text";
import { press } from "@/lib/skate/device-words";
import { NewsDot } from "./news-dot";
import { RiderPreview } from "./rider-preview";
import { GbcPanel, PanelTitle, PixelButton } from "./ui/pixel";

/** What can be looked at closer on your own card. */
export type CardPart = "nivel" | "logros" | "compes" | "trucos" | "placas" | "crew";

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

const BOX = "rounded-lg border-[3px] border-ink shadow-[3px_3px_0_0_var(--ink)]";
const PRESS =
  "relative bg-primary text-primary-foreground active:translate-x-[3px] active:translate-y-[3px] active:shadow-none focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-trim";

/** A box of the card: only to read on someone else's (white), a button on yours (orange). */
function Part({ onClick, label, className, children }: { onClick?: () => void; label: string; className?: string; children: React.ReactNode }) {
  if (!onClick) return <div className={cn(BOX, "bg-card", className)}>{children}</div>;
  return (
    <button type="button" onClick={onClick} aria-label={label} className={cn(BOX, PRESS, className)}>
      {children}
    </button>
  );
}

/** A number and what it counts, in a little box. */
function Stat({ icon, value, label, onClick, dot }: { icon: React.ReactNode; value: React.ReactNode; label: string; onClick?: () => void; dot?: React.ReactNode }) {
  return (
    <Part onClick={onClick} label={`${label}: ver el detalle`} className="flex flex-col items-center gap-1 px-1 py-2 text-center">
      {icon}
      <span className="font-display text-lg leading-none tabular-nums">{value}</span>
      <span className={cn("text-[11px] font-semibold leading-tight", !onClick && "text-muted-foreground")}>{label}</span>
      {dot}
    </Part>
  );
}

const SHARE_NOTE = {
  shared: null,
  saved: "Listo: se descargó la imagen para que la compartas.",
  failed: "No se pudo armar la imagen. Probá de nuevo.",
} as const;

interface SkaterCardProps {
  title: string;
  /** For screen readers. */
  label: string;
  character: CharacterId | null;
  outfit?: Outfit;
  board: BoardDesign;
  level: number;
  /** (undefined: not known, or not yet) */
  achievements?: number;
  compWins?: number;
  tricks?: number;
  plaques?: PublicCard["plaques"];
  crew?: string;
  loading: boolean;
  onClose: () => void;
  /** Your own card: each part is a button to its detail. */
  onPick?: (part: CardPart) => void;
}

/**
 * A skater up close: "Chusmear" (someone else, player-menu.tsx) and "Progreso" (you, progress-ui.tsx).
 * Their rider and board turning, level, achievements, competitions won, tricks, plaques, and the board flat.
 */
export function SkaterCard({ title, label, character, outfit, board, level, achievements, compWins, tricks, plaques, crew, loading, onClose, onPick }: SkaterCardProps) {
  const dash = loading ? "…" : "–";
  const preview = useRef<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const mine = !!onPick;
  useEffect(() => {
    if (mine) void warmCard();
  }, [mine]);
  const share = async () => {
    setNote(null);
    setBusy(true);
    try {
      const picture = await cardPicture((w, h) => preview.current?.snapshot(w, h) ?? null, { name: title, crew, level, achievements, compWins, tricks });
      setNote(SHARE_NOTE[await shareCard(picture)]);
    } catch {
      setNote(SHARE_NOTE.failed);
    } finally {
      setBusy(false);
    }
  };
  const pick = (part: CardPart) => (onPick ? () => onPick(part) : undefined);
  return (
    <div data-pad-menu className="pointer-events-auto absolute inset-0 z-30 flex items-center justify-center bg-ink/70 p-3" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <GbcPanel role="dialog" aria-modal="true" aria-label={label} className="flex max-h-[calc(100dvh-1.5rem)] w-full max-w-md flex-col gap-3 overflow-y-auto p-4 *:shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 flex-col gap-0.5">
            <PanelTitle className="min-w-0 truncate">{title}</PanelTitle>
            {onPick ? <p className="font-sans text-sm font-semibold leading-tight text-muted-foreground">Tu progreso: <DeviceText>{press}</DeviceText> cada parte para ver más</p> : null}
            {crew && !onPick ? (
              <p className="flex min-w-0 items-center gap-1 font-sans text-sm font-semibold leading-tight text-muted-foreground">
                <UsersThree className="size-4 shrink-0" weight="bold" aria-hidden="true" />
                <span className="truncate">{crew}</span>
              </p>
            ) : null}
          </div>
          <div className="flex shrink-0 items-center gap-3">
            {onPick ? (
              <button
                type="button"
                aria-label="Compartir tu progreso"
                title="Compartir"
                disabled={loading || busy}
                onClick={() => void share()}
                className="relative flex size-9 items-center justify-center rounded-lg border-[3px] border-ink bg-primary text-primary-foreground active:scale-95 disabled:opacity-60 after:absolute after:-inset-[7px] after:content-[''] focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-trim"
              >
                <Share2 className="size-5" strokeWidth={2.75} aria-hidden="true" />
              </button>
            ) : null}
            <CloseButton onClick={onClose} />
          </div>
        </div>
        {note ? (
          <p role="status" className="text-sm font-semibold leading-snug">
            {note}
          </p>
        ) : null}
        {/* On the home's park, the size they have there. */}
        <div className={cn(BOX, "h-[clamp(11rem,34dvh,17rem)] overflow-hidden bg-[#8d6f66] bg-[length:auto_100%] bg-center")} style={{ backgroundImage: `url(${CARD_PARK})` }}>
          <RiderPreview ref={preview} park character={character} outfit={outfit} board={board} label={`${title} y su tabla`} className="h-full" />
        </div>
        <div className="grid grid-cols-3 gap-2">
          <Stat icon={<Star className="size-5" aria-hidden="true" />} value={level} label="Nivel" onClick={pick("nivel")} />
          <Stat icon={<Award className="size-5" aria-hidden="true" />} value={achievements === undefined ? dash : `${achievements}/${ACHIEVEMENTS.length}`} label="Logros" onClick={pick("logros")} dot={onPick ? <NewsDot spot="logro" /> : null} />
          <Stat icon={<Swords className="size-5" aria-hidden="true" />} value={compWins ?? dash} label="Compes ganadas" onClick={pick("compes")} />
        </div>
        {/* Tricks learned, of all of them, and what that makes them. */}
        <Part onClick={pick("trucos")} label="Trucos aprendidos: ver la lista" className="flex items-center justify-between gap-2 px-3 py-2 text-left">
          <span className="text-sm font-semibold leading-tight">
            Trucos aprendidos: <span className="font-display tabular-nums">{tricks === undefined ? dash : `${tricks}/${TRICK_TOTAL}`}</span>
          </span>
          <span className="flex shrink-0 items-center gap-1">
            {tricks === undefined ? null : <span className="rounded-md border-2 border-ink bg-secondary px-1.5 py-0.5 font-display text-[11px] uppercase leading-none text-secondary-foreground">{trickLevel(tricks)}</span>}
            {onPick ? <ChevronRight className="size-5" aria-hidden="true" /> : null}
          </span>
          {onPick ? <NewsDot spot="truco" /> : null}
        </Part>
        {onPick ? (
          <Part onClick={pick("crew")} label="Tu crew" className="flex items-center gap-2 px-3 py-2 text-left">
            <UsersThree className="size-5 shrink-0" weight="bold" aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate text-sm font-semibold leading-tight">{crew ? `Crew: ${crew}` : "Crew: todavía ninguna"}</span>
            <ChevronRight className="size-5 shrink-0" aria-hidden="true" />
          </Part>
        ) : null}
        {onPick ? (
          <Part onClick={pick("placas")} label="Placas de ranking: ver el detalle" className="flex items-center gap-2 px-3 py-2 text-left">
            <Trophy className="size-5 shrink-0" aria-hidden="true" />
            <span className="min-w-0 flex-1 text-sm font-semibold leading-tight">
              Placas de ranking: <span className="font-display tabular-nums">{plaques?.length ?? dash}</span>
            </span>
            <ChevronRight className="size-5 shrink-0" aria-hidden="true" />
          </Part>
        ) : (
          <section className="flex flex-col gap-1.5">
            <h3 className="font-display text-[11px] uppercase leading-none text-muted-foreground">Placas de ranking</h3>
            <Plaques plaques={plaques} loading={loading} />
          </section>
        )}
        <div className="grid grid-cols-2 gap-2">
          <BoardSide label="Lija" color={board.grip} drawing={board.top} />
          <BoardSide label="Abajo" color={board.deck} drawing={board.bottom} />
        </div>
        <PixelButton onClick={onClose}>Listo</PixelButton>
      </GbcPanel>
    </div>
  );
}

/** The months on the podium. */
export function Plaques({ plaques, loading }: { plaques?: PublicCard["plaques"]; loading: boolean }) {
  if (!plaques?.length) return <p className="text-xs leading-snug text-muted-foreground">{loading ? "Cargando…" : plaques ? "Todavía ninguna: el podio del mes la da." : "No se pudo cargar."}</p>;
  return (
    <ul className="flex flex-wrap gap-1.5">
      {plaques.map((p) => (
        <li key={p.month} className={cn("flex items-center gap-1 rounded-lg border-2 border-ink px-2 py-1 text-xs font-bold leading-none shadow-[2px_2px_0_0_var(--ink)]", PLACE_STYLE[p.place])}>
          <Trophy className="size-3.5 shrink-0" aria-hidden="true" />
          {p.place}º · {monthName(p.month)}
        </li>
      ))}
    </ul>
  );
}
