"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ChevronLeft, ChevronRight, Download, Pause, Play, Scissors, Share2, Square, Trash2 } from "lucide-react";
import { CLIP_MAX_S, clips, type ClipState } from "@/lib/skate/clip";
import { clipCamera } from "@/lib/skate/clip-camera";
import { useDevice } from "@/lib/skate/input-device";
import { L } from "@/lib/i18n";
import { VhsFilter, vhsSupported } from "@/lib/skate/vhs";
import { CloseButton } from "./ui/close-button";
import { cn } from "@/lib/utils";
import { track } from "@/lib/metrics";
import { questAction } from "@/lib/quests/action-event";
import { achievements } from "@/lib/quests/achievements";
import { GbcPanel, PanelTitle, PixelButton } from "./ui/pixel";
import { CassetteTape, VideoCamera } from "@phosphor-icons/react";
import { FilterBuy, useDiscardGuard } from "./filter-buy";

const IDLE: ClipState = { kind: "idle" };
/** Filming right now: what ends it is the stop button on the right, not your menu. */
export const useFilming = () => useSyncExternalStore(clips.subscribe, () => clips.get().kind === "recording", () => false);
const useClip = () => useSyncExternalStore(clips.subscribe, clips.get, () => IDLE);
const useVhsPaid = () => useSyncExternalStore(clips.subscribe, () => clips.vhsPaid, () => false);

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/** In the menu round the skater: record a clip (play), or stop the one recording. */
export function ClipButton({ className, onPick }: { className: string; onPick: () => void }) {
  const state = useClip();
  const recording = state.kind === "recording";
  const busy = state.kind !== "idle" && !recording;
  const pad = useDevice() === "pad";
  return (
    <button
      type="button"
      className={cn(className, recording && "bg-primary")}
      onClick={() => {
        onPick();
        if (recording) clips.stop();
        // (first, which camera: Julián 31-dic. A pad can't reach the choice: the last one picked)
        else if (pad) clips.start();
        else clipCamera.ask();
      }}
      disabled={busy}
      aria-label={recording ? "Terminar el clip" : `Grabar un clip (hasta ${CLIP_MAX_S} segundos)`}
      title={recording ? "Terminar el clip" : "Grabar un clip"}
    >
      {recording ? <Square className="size-4 fill-current" aria-hidden="true" /> : <VideoCamera className="size-5" weight="bold" aria-hidden="true" />}
    </button>
  );
}

/**
 * Before a clip: the game's camera or the filmer, rolling beside you like someone filming (`pulse`: the
 * tutorial's waiting for it). The last one picked stands out.
 */
export function ClipCameraChoice({ pulse }: { pulse: boolean }) {
  const choosing = useSyncExternalStore(clipCamera.subscribe, clipCamera.choosing, () => false);
  const filmer = useSyncExternalStore(clipCamera.subscribe, clipCamera.filmer, () => false);
  if (!choosing) return null;
  const go = (pick: boolean) => {
    clipCamera.pick(pick);
    clips.start();
  };
  return (
    <GbcPanel className="pointer-events-auto flex w-[min(20rem,88vw)] flex-col gap-2 p-2.5 text-center" role="dialog" aria-label={L("Cámara del clip", "Clip camera")}>
      <div className="flex items-center gap-2">
        <p className="flex-1 font-display text-[13px] uppercase leading-none">{L("¿Con qué cámara?", "Which camera?")}</p>
        <CloseButton onClick={() => clipCamera.cancel()} label={L("No filmar", "Don't film")} className="size-8" />
      </div>
      <div className={cn("grid grid-cols-2 gap-2 rounded-lg", pulse && "quest-pulse")}>
        <PixelButton tone={filmer ? "paper" : undefined} className="px-2 py-2.5" onClick={() => go(false)}>
          {L("Cámara normal", "Normal camera")}
        </PixelButton>
        <PixelButton tone={filmer ? undefined : "paper"} className="px-2 py-2.5" onClick={() => go(true)}>
          Filmer
        </PixelButton>
      </div>
      <p className="text-xs leading-snug text-muted-foreground">{L("Filmer: la cámara va al costado, como si te filmara alguien.", "Filmer: the camera rolls beside you, like someone filming you.")}</p>
    </GbcPanel>
  );
}

/**
 * While recording, under the ☰ on the right: a little camera with a blinking
 * red light, and below it a round stop button (`pulse`: the tutorial's waiting for it).
 */
export function ClipRecording({ pulse }: { pulse: boolean }) {
  const state = useClip();
  if (state.kind !== "recording") return null;
  return (
    <div className="flex flex-col items-center gap-1.5">
      <span role="status" aria-label={`Grabando: ${Math.floor(state.elapsed)} de ${CLIP_MAX_S} segundos`} title={`Grabando ${mmss(state.elapsed)}`}>
        <svg viewBox="0 0 40 24" className="h-7 w-11 drop-shadow-[1px_1px_0_var(--ink)]" aria-hidden="true">
          <path d="M2 6.5 L12 10 V15 L2 18.5 Z" fill="#3a3b4a" stroke="var(--ink)" strokeWidth="2.5" strokeLinejoin="round" />
          <rect x="12" y="2" width="26" height="20" rx="4" fill="#3a3b4a" stroke="var(--ink)" strokeWidth="2.5" />
          <rect x="16" y="6" width="4" height="4" fill="#e8322e" className="animate-[rec-blink_1s_steps(1)_infinite]" />
        </svg>
      </span>
      <button
        type="button"
        onClick={() => clips.stop()}
        className={cn("pointer-events-auto flex size-12 items-center justify-center rounded-full border-[3px] border-ink bg-primary shadow-[3px_3px_0_0_var(--ink)] active:scale-95", pulse && "quest-pulse")}
        aria-label="Terminar el clip"
        title="Terminar el clip"
      >
        <span className="size-4 bg-ink" aria-hidden="true" />
      </button>
    </div>
  );
}

/**
 * The clip once recorded: watch it, trim it (drag the brackets at the ends of
 * the timeline, scrub along it to see a moment), the VHS look if you want it,
 * then download it, share it or throw it away. Nothing is uploaded or kept.
 */
export function ClipEditor() {
  const state = useClip();
  if (state.kind === "idle" || state.kind === "recording") return null;
  if (state.kind === "editing") return <Trim state={state} />;
  return (
    <div data-pad-menu className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-ink/80 p-3">
      <GbcPanel role="dialog" aria-modal="true" aria-labelledby="clip-title" className="flex max-h-[calc(100dvh-1.5rem)] w-full max-w-lg flex-col gap-3 overflow-y-auto p-4">
        <PanelTitle id="clip-title">Tu clip</PanelTitle>
        {state.kind === "trimming" ? (
          <div className="flex flex-col gap-2" role="status">
            <p className="text-sm">Preparando el clip… se reproduce una vez para cortarlo.</p>
            <div className="h-3 overflow-hidden rounded-full border-2 border-ink">
              <div className="h-full bg-primary transition-[width]" style={{ width: `${Math.round(state.progress * 100)}%` }} />
            </div>
          </div>
        ) : null}
        {state.kind === "ready" ? <TakeAway state={state} /> : null}
        {state.kind === "error" ? (
          <>
            <p className="text-sm leading-snug" role="alert">
              {state.text}
            </p>
            <PixelButton onClick={() => clips.discard()}>Cerrar</PixelButton>
          </>
        ) : null}
      </GbcPanel>
    </div>
  );
}

/** Shortest clip the brackets leave (seconds). */
const MIN_CLIP_S = 0.5;
const mmssFine = (s: number) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

function Trim({ state }: { state: Extract<ClipState, { kind: "editing" }> }) {
  const video = useRef<HTMLVideoElement>(null);
  const screen = useRef<HTMLCanvasElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const filter = useRef<VhsFilter | null>(null);
  const duration = state.duration;
  const [from, setFrom] = useState(0);
  const [to, setTo] = useState(duration);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [vhs, setVhs] = useState(false);
  /** What's being dragged on the timeline: a bracket, or the playhead (scrubbing). */
  const [drag, setDrag] = useState<"in" | "out" | "scrub" | null>(null);
  const range = useRef({ from: 0, to: duration });
  range.current = { from, to };
  const canVhs = useState(() => vhsSupported())[0];
  const vhsPaid = useVhsPaid();
  const guard = useDiscardGuard(vhsPaid, "el VHS", () => clips.discard());
  /** Tapped "listo" with the VHS look on but not bought: the buy button shakes (each tap again). */
  const [nudge, setNudge] = useState(0);

  useEffect(() => {
    setFrom(0);
    setTo(state.duration);
  }, [state.url, state.duration]);

  // Plays round the chosen stretch; the VHS look is drawn over each frame while it's on.
  useEffect(() => {
    const v = video.current;
    if (!v) return;
    let raf = 0;
    const frame = () => {
      const { from: a, to: b } = range.current;
      if (!v.paused && (v.currentTime >= b - 0.03 || v.currentTime < a - 0.05)) v.currentTime = a;
      setTime(v.currentTime);
      if (vhs && screen.current && v.readyState >= 2) {
        try {
          filter.current ??= new VhsFilter(new Date(clips.recordedAt));
          const out = filter.current.render(v, v.currentTime - a);
          const c = screen.current;
          if (c.width !== out.width || c.height !== out.height) {
            c.width = out.width;
            c.height = out.height;
          }
          c.getContext("2d")?.drawImage(out, 0, 0);
        } catch {
          setVhs(false);
        }
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [vhs]);

  const seek = (t: number) => {
    const v = video.current;
    if (!v) return;
    v.currentTime = t;
    setTime(t);
  };
  const toggle = () => {
    const v = video.current;
    if (!v) return;
    if (v.paused) {
      if (v.currentTime >= to - 0.05 || v.currentTime < from) v.currentTime = from;
      void v.play();
      setPlaying(true);
    } else {
      v.pause();
      setPlaying(false);
    }
  };

  /** Seconds at this point of the timeline. */
  const timeAt = (clientX: number) => {
    const r = bar.current?.getBoundingClientRect();
    if (!r) return 0;
    return Math.min(duration, Math.max(0, ((clientX - r.left) / r.width) * duration));
  };
  const move = (kind: "in" | "out" | "scrub", clientX: number) => {
    const t = timeAt(clientX);
    if (kind === "in") {
      const v = Math.min(t, to - MIN_CLIP_S);
      setFrom(Math.max(0, v));
      seek(Math.max(0, v));
    } else if (kind === "out") {
      const v = Math.max(t, from + MIN_CLIP_S);
      setTo(Math.min(duration, v));
      seek(Math.min(duration, v));
    } else {
      seek(Math.min(to, Math.max(from, t)));
    }
  };
  const start = (kind: "in" | "out" | "scrub") => (event: React.PointerEvent) => {
    event.stopPropagation();
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    // Scrubbing or trimming, the picture stands still on that moment.
    video.current?.pause();
    setPlaying(false);
    setDrag(kind);
    move(kind, event.clientX);
  };
  const onMove = (event: React.PointerEvent) => {
    if (drag) move(drag, event.clientX);
  };
  const end = () => setDrag(null);

  const pct = (t: number) => `${(t / Math.max(0.01, duration)) * 100}%`;
  const trimmed = from > 0.05 || to < duration - 0.05;
  const ticks = Array.from({ length: 7 }, (_, i) => (duration * i) / 6);
  const shown = drag === "in" ? from : drag === "out" ? to : time;

  return (
    <div data-pad-menu role="dialog" aria-modal="true" aria-label="Editar tu clip" className="pointer-events-auto fixed inset-0 z-40 flex flex-col bg-black text-white">
      <div className="flex items-center justify-between px-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-2">
        <CloseButton onClick={guard.ask} label="Descartar el clip" />
        {canVhs ? (
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-pressed={vhs}
              onClick={() => setVhs((v) => !v)}
              className={cn("flex items-center gap-1.5 rounded-full border-2 px-3 py-1.5 font-display text-xs uppercase", vhs ? "border-primary bg-primary text-primary-foreground" : "border-white/40 text-white")}
            >
              <CassetteTape className="size-4" weight="bold" aria-hidden="true" />
              VHS
            </button>
            {vhs && !vhsPaid ? <FilterBuy item="filter:vhs" nudge={nudge} onPaid={() => clips.paidVhs()} /> : null}
          </div>
        ) : null}
        <button
          type="button"
          autoFocus
          onClick={() => {
            // The VHS look is paid (one use): on without paying, the buy button asks for it.
            if (vhs && !vhsPaid) {
              setNudge((n) => n + 1);
              return;
            }
            void clips.trim(from, to, vhs);
          }}
          className="flex items-center gap-2 rounded-full bg-primary px-5 py-2 font-display text-sm uppercase text-primary-foreground"
        >
          <Scissors className="size-4" aria-hidden="true" />
          Listo
        </button>
      </div>

      <div className="min-h-0 flex-1 px-3">
        <div className="relative size-full">
          <video
            ref={video}
            src={state.url}
            playsInline
            autoPlay
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onClick={toggle}
            className={cn("absolute inset-0 size-full rounded-xl bg-black object-contain", vhs && "invisible")}
          />
          {vhs ? <canvas ref={screen} onClick={toggle} className="absolute inset-0 size-full object-contain" /> : null}
        </div>
      </div>

      <div className="flex flex-col gap-3 px-3 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
        {drag ? (
          // While dragging: the clip's seconds, and a chip at the moment you're on.
          <div className="relative flex h-10 items-center justify-between px-1 text-xs tabular-nums text-white/60" aria-hidden="true">
            {ticks.map((t, i) =>
              i % 3 === 0 ? <span key={i}>{mmss(t)}</span> : <span key={i} className="size-1 rounded-full bg-white/40" />,
            )}
            <span className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary px-2 py-1 text-xs text-primary-foreground" style={{ left: pct(shown) }}>
              {mmss(shown)}
            </span>
          </div>
        ) : (
          <div className="flex items-center justify-between">
            <button type="button" onClick={toggle} className="flex size-10 items-center justify-center rounded-full hover:bg-white/10" aria-label={playing ? "Pausa" : "Reproducir"}>
              {playing ? <Pause className="size-6 fill-current" aria-hidden="true" /> : <Play className="size-6 fill-current" aria-hidden="true" />}
            </button>
            <span className="rounded-full bg-white/10 px-3 py-1 text-sm tabular-nums">
              {mmssFine(Math.max(0, shown - (drag === "in" || drag === "out" ? 0 : from)))} / {mmssFine(drag === "in" || drag === "out" ? duration : to - from)}
            </span>
            <span className="w-10" />
          </div>
        )}
        {/* The timeline: the kept stretch in colour framed between its brackets, the rest grey; the line is where you are. */}
        <div
          ref={bar}
          onPointerDown={start("scrub")}
          onPointerMove={onMove}
          onPointerUp={end}
          onPointerCancel={end}
          className="relative h-14 touch-none select-none"
          role="slider"
          aria-label="Momento del clip"
          aria-valuemin={0}
          aria-valuemax={Math.round(duration * 10) / 10}
          aria-valuenow={Math.round(time * 10) / 10}
          tabIndex={0}
          onKeyDown={(event) => {
            if (event.key === "ArrowLeft") seek(Math.max(from, time - 0.2));
            if (event.key === "ArrowRight") seek(Math.min(to, time + 0.2));
          }}
        >
          <div className="absolute inset-0 rounded-xl bg-white/20" />
          <div
            className="pointer-events-none absolute inset-y-0 rounded-xl bg-primary/70"
            style={{ left: pct(from), width: pct(to - from) }}
          />
          <div
            className={cn("pointer-events-none absolute inset-y-0 rounded-xl border-[3px]", trimmed ? "border-primary" : "border-white")}
            style={{ left: pct(from), width: pct(to - from) }}
          />
          <button
            type="button"
            onPointerDown={start("in")}
            onPointerMove={onMove}
            onPointerUp={end}
            onPointerCancel={end}
            aria-label={`Inicio del clip: ${from.toFixed(1)} s`}
            className={cn("absolute inset-y-0 flex w-6 touch-none items-center justify-center rounded-l-xl", trimmed ? "bg-primary text-primary-foreground" : "bg-white text-black")}
            style={{ left: pct(from) }}
          >
            <ChevronLeft className="size-5" strokeWidth={3} aria-hidden="true" />
          </button>
          <button
            type="button"
            onPointerDown={start("out")}
            onPointerMove={onMove}
            onPointerUp={end}
            onPointerCancel={end}
            aria-label={`Fin del clip: ${to.toFixed(1)} s`}
            className={cn("absolute inset-y-0 flex w-6 -translate-x-full touch-none items-center justify-center rounded-r-xl", trimmed ? "bg-primary text-primary-foreground" : "bg-white text-black")}
            style={{ left: pct(to) }}
          >
            <ChevronRight className="size-5" strokeWidth={3} aria-hidden="true" />
          </button>
          <div className="pointer-events-none absolute -inset-y-1 w-[3px] -translate-x-1/2 rounded-full bg-white shadow-[0_0_4px_rgba(0,0,0,0.6)]" style={{ left: pct(Math.min(to, Math.max(from, time))) }} />
        </div>
        {state.note ? (
          <p className="text-sm text-[#ff8a80]" role="alert">
            {state.note}
          </p>
        ) : (
          <p className="text-xs text-white/60">Arrastrá los extremos para recortar. El clip no se sube a ningún lado.</p>
        )}
      </div>
      {guard.dialog}
    </div>
  );
}

/** One clip, for the metrics (its file's blob address ends in a random id): shared twice still counts once. */
const shareId = (url: string) => url.slice(-12);

function TakeAway({ state }: { state: Extract<ClipState, { kind: "ready" }> }) {
  const [note, setNote] = useState<string | null>(null);
  const guard = useDiscardGuard(useVhsPaid(), "el VHS", () => clips.discard());
  const file = () => new File([state.blob], state.name, { type: state.blob.type || state.mime.split(";")[0] });
  const canShare = typeof navigator !== "undefined" && typeof navigator.canShare === "function" && navigator.canShare({ files: [file()] });
  const share = async () => {
    setNote(null);
    try {
      await navigator.share({ files: [file()], title: "SESH", text: "Mi clip en SESH" });
      track("clip_share", { kind: "clip", id: shareId(state.url) });
      questAction("clipShare");
      achievements.unlock("clip");
    } catch (e) {
      if ((e as Error).name !== "AbortError") setNote("No se pudo compartir. Bajalo y compartilo desde tu galería.");
    }
  };
  return (
    <div className="flex flex-col gap-3">
      <video src={state.url} controls playsInline className="max-h-[60dvh] w-full rounded-lg border-[3px] border-ink bg-ink object-contain" />
      <div className={cn("grid gap-2", canShare ? "grid-cols-2" : "grid-cols-1")}>
        <a
          href={state.url}
          download={state.name}
          onClick={() => {
            track("clip_download", { kind: "clip", id: shareId(state.url) });
            questAction("clipShare");
          }}
          className="flex items-center justify-center gap-2 rounded-lg border-[3px] border-ink bg-primary px-3 py-2.5 font-display text-[13px] uppercase leading-none shadow-[3px_3px_0_0_var(--ink)]"
        >
          <Download className="size-4" aria-hidden="true" />
          Descargar
        </a>
        {canShare ? (
          <PixelButton tone="accent" onClick={() => void share()} className="flex-row gap-2">
            <Share2 className="size-4" aria-hidden="true" />
            Compartir
          </PixelButton>
        ) : null}
      </div>
      {note ? <p className="text-sm text-destructive">{note}</p> : null}
      <div className="grid grid-cols-2 gap-2">
        <PixelButton tone="paper" onClick={() => clips.edit()} className="flex-row gap-2">
          <Scissors className="size-4" aria-hidden="true" />
          Recortar
        </PixelButton>
        <PixelButton tone="paper" onClick={guard.ask} className="flex-row gap-2">
          <Trash2 className="size-4" aria-hidden="true" />
          Descartar
        </PixelButton>
      </div>
      <p className="text-xs text-muted-foreground">Al cerrar sin bajarlo, el clip se pierde.</p>
      {guard.dialog}
    </div>
  );
}
