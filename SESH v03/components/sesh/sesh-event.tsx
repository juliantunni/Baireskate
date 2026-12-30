"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Download, Share2, Trash2 } from "lucide-react";
import { legacy } from "@/lib/legacy/client";
import { track } from "@/lib/metrics";
import { SESH_BOARD } from "@/lib/quests/rewards";
import { diagFlag } from "@/lib/skate/diag";
import { sesh, type SeshRank } from "@/lib/multiplayer/sesh";
import { seshDay, seshPodium } from "@/lib/multiplayer/sesh-podium";
import { goalsPanel } from "@/lib/quests/goals-panel";
import { npc } from "@/lib/quests/npc";
import { seshBoard } from "@/lib/sesh-board";
import { sfx } from "@/lib/skate/audio/sfx";
import { hud } from "@/lib/skate/hud-store";
import { radialMenu } from "@/lib/skate/screen-anchor";
import { session } from "@/lib/skate/session";
import { cn } from "@/lib/utils";
import { chatPanel } from "./chat-box";
import { RiderPreview } from "./rider-preview";
import { CloseButton } from "./ui/close-button";
import { GbcPanel, PixelButton } from "./ui/pixel";
import { formatPoints, useHud } from "./use-hud";

/**
 * The SESH on the screen (Julián 30-dic: as little as possible). One small yellow sign at the top, for what happens; the countdown to
 * your turn at the bottom, by the controls; your turn's clock under the buttons at the right (red, bigger and with a peep a second from
 * 5 on); and the ranking only in the pause between phases and at the end. Its first three also get the podium's Polaroid.
 */

/** How long a line stays on the sign: the automatic ones, and a host's (longer to read). */
const LINE_MS = { auto: 6000, host: 9000 } as const;
/** The final ranking puts itself away (not for the podium: they've a photo to see). */
const RANK_MS = 15_000;
const HURRY_S = 5;
const RANK_ROWS = 5;

const secs = (ms: number) => Math.max(0, Math.ceil(ms / 1000));

const useSesh = () => useSyncExternalStore(sesh.subscribe, sesh.get, sesh.get);
const usePodium = () => useSyncExternalStore(seshPodium.subscribe, seshPodium.get, seshPodium.get);

/** Re-renders while something on screen counts down. */
function useTicker(on: boolean): number {
  const [, set] = useState(0);
  useEffect(() => {
    if (!on) return;
    const id = window.setInterval(() => set((n) => n + 1), 100);
    return () => window.clearInterval(id);
  }, [on]);
  return Date.now();
}

/** The one sign: small, yellow, top middle (as the competitions'). */
export function SeshLine() {
  const { line, turn, countdown, pause } = useSesh();
  const { phase } = useHud();
  const [old, setOld] = useState(0);
  useEffect(() => {
    if (!line) return;
    const timer = setTimeout(() => setOld(line.key), Math.max(0, line.at + LINE_MS[line.kind] - Date.now()));
    return () => clearTimeout(timer);
  }, [line]);
  if (!line || old >= line.key || (phase !== "playing" && phase !== "watching")) return null;
  // (your countdown or your turn say it already, and the pause has its own)
  const self = sesh.me();
  if (line.kind === "auto" && (countdown?.id === self || turn?.id === self || pause !== null)) return null;
  return (
    <p key={line.key} role="status" className="combo-pop w-max max-w-[min(20rem,calc(100vw-8.5rem))] rounded-lg border-[3px] border-ink bg-accent px-3 py-2 text-center text-sm font-semibold leading-snug text-accent-foreground max-sm:mt-10 short:mt-0">
      {line.kind === "host" ? `${line.name}: ` : ""}
      {line.text}
    </p>
  );
}

/** "Tu turno comienza en… 5" and, already at the start of the run, "Arrancás en… 4": over the stick (`stick`: there's one on the screen). */
export function SeshCountdown({ stick }: { stick: boolean }) {
  const { countdown } = useSesh();
  const mine = !!countdown && countdown.id === sesh.me();
  const ready = mine && countdown.ready;
  const now = useTicker(mine);
  // Your turn comes whatever you're doing: back on the board.
  useEffect(() => {
    if (!mine) return;
    const { phase } = hud.getSnapshot();
    if (phase === "paused") session.resume();
    else if (phase === "photo") session.closePhoto();
    else if (phase === "graffiti") session.closeGraffiti();
    radialMenu.set(false);
    goalsPanel.close();
    seshBoard.close();
    npc.close();
    chatPanel.set(false);
  }, [mine, ready]);
  if (!mine) return null;
  return (
    <div
      role="status"
      className={cn(
        "pointer-events-none absolute inset-x-6 z-20 flex justify-center short:bottom-4",
        // (the stick's own size and place: move-stick.tsx)
        stick ? "bottom-[calc(max(1.25rem,env(safe-area-inset-bottom))+min(11.875rem,51vw-max(1rem,7vw))+1.5rem)]" : "bottom-[max(2rem,env(safe-area-inset-bottom))]",
      )}
    >
      <p className="w-full max-w-md bg-accent px-3 py-2 text-center font-display text-[clamp(15px,4.6vw,20px)] uppercase leading-none text-accent-foreground short:max-w-xs short:text-[14px]">
        {countdown.ready ? "Arrancás en…" : "Tu turno comienza en…"} <span className="inline-block min-w-[1ch] tabular-nums">{Math.max(1, secs(countdown.at - now))}</span>
      </p>
    </div>
  );
}

/** Your turn's seconds, under the buttons at the right. */
export function SeshTimer() {
  const { turn } = useSesh();
  const mine = !!turn && turn.id === sesh.me();
  const now = useTicker(mine);
  const left = mine ? secs(turn.endsAt - now) : null;
  const hurry = left !== null && left <= HURRY_S;
  useEffect(() => {
    if (left !== null && left <= HURRY_S) sfx.peep(left === 0);
  }, [left]);
  if (left === null) return null;
  return (
    <p
      role="timer"
      aria-label={`Quedan ${left} segundos de tu turno`}
      className={cn(
        "pointer-events-none mt-2 w-11 text-center font-display leading-none tabular-nums [paint-order:stroke_fill] [-webkit-text-stroke:6px_var(--ink)]",
        hurry ? "text-[40px] text-[#ff3b3b]" : "text-[30px] text-accent",
      )}
    >
      <span key={hurry ? left : "calm"} className={cn("inline-block", hurry && "combo-pop")}>
        {left}
      </span>
    </p>
  );
}

function Rows({ rank }: { rank: readonly SeshRank[] }) {
  const me = legacy.myTag;
  const at = rank.findIndex((r) => r.tag === me);
  const rows = rank.slice(0, RANK_ROWS).map((r, i) => ({ ...r, place: i + 1 }));
  if (at >= RANK_ROWS) rows.push({ ...rank[at]!, place: at + 1 });
  if (!rows.length) return <p className="text-center text-base leading-snug">Todavía nadie cayó un combo.</p>;
  return (
    <ol className="flex w-full flex-col gap-1">
      {rows.map((r) => (
        <li key={r.tag} className={cn("flex items-baseline gap-2 rounded-md px-2 py-1 text-base leading-snug", r.tag === me && "bg-accent font-bold text-accent-foreground")}>
          <span className="w-7 shrink-0 font-display text-[13px] tabular-nums">{r.place}.º</span>
          <span className="min-w-0 flex-1 truncate">{r.name}</span>
          <span className="font-display text-[13px] tabular-nums">{formatPoints(r.best)}</span>
        </li>
      ))}
    </ol>
  );
}

/** The ranking: in the "pausa de deshidratación", and at the end (with the podium's sign for its three). */
export function SeshRanking() {
  const { pause, phase: stage, phases, rank, ended } = useSesh();
  const { podium, photo, failed, open } = usePodium();
  const { phase } = useHud();
  const now = useTicker(pause !== null);
  const won = podium !== null;
  useEffect(() => {
    if (!ended || won) return;
    const timer = setTimeout(() => sesh.close(), RANK_MS);
    return () => clearTimeout(timer);
  }, [ended, won]);
  if (open || (phase !== "playing" && phase !== "watching")) return null;
  const box = "flex max-h-full w-[min(20rem,calc(100vw-6rem))] flex-col items-center gap-2 overflow-y-auto p-3 short:gap-1.5 short:p-2";
  const place = "pointer-events-none absolute inset-x-0 top-[max(6.5rem,16vh)] z-20 flex justify-center short:inset-y-2 short:items-center";
  if (pause !== null) {
    return (
      <div className={place}>
        <GbcPanel role="status" className={box}>
          <p className="font-display text-[15px] uppercase leading-tight">
            Pausa de deshidratación <span className="tabular-nums">{secs(pause - now)}</span>
          </p>
          <p className="text-sm leading-none text-muted-foreground">
            Fase {stage} de {phases}
          </p>
          <Rows rank={rank} />
        </GbcPanel>
      </div>
    );
  }
  if (!ended && !podium) return null;
  const close = () => {
    sesh.close();
    seshPodium.discard();
  };
  return (
    <div className={place}>
      <GbcPanel role="dialog" aria-label="Terminó la SESH" className={cn(box, "pointer-events-auto")}>
        <div className="flex w-full items-start gap-2">
          <p className="min-w-0 flex-1 text-pretty font-display text-[15px] uppercase leading-tight">{podium ? `¡Felicidades! Saliste ${podium.place}.º en la Sesh.` : "Terminó la Sesh"}</p>
          <CloseButton onClick={close} className="size-7" />
        </div>
        {ended ? <Rows rank={ended.rank} /> : null}
        {podium ? (
          <PixelButton className="w-full px-3 py-2.5" disabled={!photo} onClick={() => seshPodium.open()}>
            {failed ? "La foto no salió" : photo ? "Ver foto del podio" : "Revelando la foto…"}
          </PixelButton>
        ) : null}
      </GbcPanel>
    </div>
  );
}

/** The winner's board, once the podium's sign and photo are put away: turning, and a button to ride it right away. */
export function SeshPrize() {
  const { podium, prize } = usePodium();
  const { ended } = useSesh();
  const { phase } = useHud();
  // Preview (?diag&tabla, local and preview only): the sign, without winning.
  const [demo, setDemo] = useState(false);
  useEffect(() => setDemo(diagFlag("tabla")), []);
  const [note, setNote] = useState<string | null>(null);
  if (!(prize || demo) || podium || ended || phase !== "playing") return null;
  const close = () => {
    setDemo(false);
    seshPodium.prizeSeen();
  };
  const ride = async () => {
    if (!prize) {
      legacy.tryBoard(SESH_BOARD);
      return close();
    }
    const error = await legacy.selectBoard(SESH_BOARD.id);
    if (error) setNote(error);
    else close();
  };
  return (
    <div data-pad-menu className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-ink/70 p-4 short:p-2">
      <GbcPanel role="dialog" aria-modal="true" aria-labelledby="sesh-prize" className="flex max-h-full w-full max-w-xs flex-col items-center gap-3 overflow-y-auto p-4 text-center short:grid short:max-w-lg short:grid-cols-[1fr_1.2fr] short:gap-x-4">
        <div className="flex w-full items-start gap-2 short:order-2">
          <h2 id="sesh-prize" className="min-w-0 flex-1 text-balance font-display text-xl uppercase leading-tight">
            ¡Ganaste la Tabla SESH!
          </h2>
          <CloseButton onClick={close} />
        </div>
        <RiderPreview character={null} board={SESH_BOARD} spinBoard label="La Tabla SESH" className="h-[min(18rem,42dvh)] w-full short:order-1 short:row-span-3 short:h-[70dvh]" />
        <p className="text-pretty text-base leading-snug short:order-3">Solo la tienen los que salieron primeros en una Sesh. Queda en Tus cosas, Tablas, y ahí le cambiás los colores.</p>
        <PixelButton autoFocus className="w-full short:order-4" onClick={() => void ride()}>
          Usarla ahora
        </PixelButton>
        {note ? <p className="text-sm text-destructive short:order-5">{note}</p> : null}
      </GbcPanel>
    </div>
  );
}

/** The podium's Polaroid, for its three: to download, share or throw away. */
export function SeshPolaroid() {
  const { open, photo, podium } = usePodium();
  return open && photo && podium ? <Polaroid photo={photo} at={podium.at} /> : null;
}

function Polaroid({ photo, at }: { photo: HTMLCanvasElement; at: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    canvas.current?.getContext("2d")?.drawImage(photo, 0, 0);
  }, [photo]);
  const discard = () => {
    sesh.close();
    seshPodium.discard();
  };
  const file = async () => {
    const blob = await new Promise<Blob | null>((done) => photo.toBlob(done, "image/png"));
    return blob && new File([blob], `sesh-podio-${new Date(at).toISOString().slice(0, 10)}.png`, { type: "image/png" });
  };
  const download = async () => {
    const picture = await file();
    if (!picture) return;
    const url = URL.createObjectURL(picture);
    const a = document.createElement("a");
    a.href = url;
    a.download = picture.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    track("clip_download", { kind: "photo", id: at });
  };
  const share = async () => {
    setNote(null);
    const picture = await file();
    if (!picture) return;
    try {
      if (!navigator.canShare({ files: [picture] })) throw new Error("no");
      await navigator.share({ files: [picture], title: "SESH", text: `Salí en el podio de la Sesh del ${seshDay(at)}. seshplay.com` });
      track("clip_share", { kind: "photo", id: at });
    } catch (e) {
      if ((e as Error).name !== "AbortError") setNote("No se pudo compartir. Bajala y compartila desde tu galería.");
    }
  };
  const canShare = typeof navigator !== "undefined" && typeof navigator.canShare === "function";
  return (
    <div data-pad-menu role="dialog" aria-modal="true" aria-label="Foto del podio" className="pointer-events-auto fixed inset-0 z-40 flex flex-col items-center gap-4 bg-ink/80 px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-[max(1.25rem,env(safe-area-inset-top))] short:flex-row short:justify-center">
      <div className="flex min-h-0 w-full flex-1 items-center justify-center short:h-full short:w-auto short:flex-none">
        <canvas ref={canvas} width={photo.width} height={photo.height} role="img" aria-label={`Podio de la Sesh del ${seshDay(at)}`} className="max-h-full max-w-full -rotate-1 shadow-[3px_4px_3px_rgba(0,0,0,0.55)] short:max-h-[86dvh]" />
      </div>
      <div className="flex w-full max-w-sm shrink-0 flex-col gap-2 short:w-52">
        <PixelButton onClick={() => void download()}>
          <Download className="size-4" aria-hidden="true" />
          Descargar
        </PixelButton>
        {canShare ? (
          <PixelButton tone="accent" onClick={() => void share()}>
            <Share2 className="size-4" aria-hidden="true" />
            Compartir
          </PixelButton>
        ) : null}
        <PixelButton tone="paper" onClick={discard}>
          <Trash2 className="size-4" aria-hidden="true" />
          Descartar
        </PixelButton>
        {note ? <p className="text-sm text-[#ffd0c8]">{note}</p> : null}
      </div>
    </div>
  );
}
