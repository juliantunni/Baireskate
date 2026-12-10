"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Download, Play, Scissors, Share2, Square, Trash2 } from "lucide-react";
import { CLIP_MAX_S, clips, type ClipState } from "@/lib/skate/clip";
import { cn } from "@/lib/utils";
import { track } from "@/lib/metrics";
import { GbcPanel, PanelTitle, PixelButton } from "./ui/pixel";

const IDLE: ClipState = { kind: "idle" };
const useClip = () => useSyncExternalStore(clips.subscribe, clips.get, () => IDLE);

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/** In the menu round the skater: record a clip (play), or stop the one recording. */
export function ClipButton({ className, onPick }: { className: string; onPick: () => void }) {
  const state = useClip();
  const recording = state.kind === "recording";
  const busy = state.kind !== "idle" && !recording;
  return (
    <button
      type="button"
      className={cn(className, recording && "bg-primary")}
      onClick={() => {
        onPick();
        if (recording) clips.stop();
        else clips.start();
      }}
      disabled={busy}
      aria-label={recording ? "Terminar el clip" : `Grabar un clip (hasta ${CLIP_MAX_S} segundos)`}
      title={recording ? "Terminar el clip" : "Grabar un clip"}
    >
      {recording ? <Square className="size-4 fill-current" aria-hidden="true" /> : <Play className="size-5 fill-current" aria-hidden="true" />}
    </button>
  );
}

/** While recording: REC and the time, top centre (tap to finish early). */
export function ClipRecording() {
  const state = useClip();
  if (state.kind !== "recording") return null;
  return (
    <button
      type="button"
      onClick={() => clips.stop()}
      className="pointer-events-auto fixed left-1/2 top-[max(0.75rem,env(safe-area-inset-top))] z-30 flex -translate-x-1/2 items-center gap-2 rounded-full border-[3px] border-ink bg-card px-3 py-1 font-display text-sm tabular-nums shadow-[2px_2px_0_0_var(--ink)]"
      aria-label={`Grabando: ${Math.floor(state.elapsed)} de ${CLIP_MAX_S} segundos. Terminar`}
    >
      <span className="size-3 animate-pulse rounded-full bg-[#e8322e]" aria-hidden="true" />
      REC {mmss(state.elapsed)} / {mmss(CLIP_MAX_S)}
      <Square className="size-3.5 fill-current" aria-hidden="true" />
    </button>
  );
}

/**
 * The clip once recorded: watch it, trim it (start and end), then download it,
 * share it or throw it away. Nothing is uploaded or kept.
 */
export function ClipEditor() {
  const state = useClip();
  if (state.kind === "idle" || state.kind === "recording") return null;
  return (
    <div data-pad-menu className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-ink/70 p-3">
      <GbcPanel role="dialog" aria-modal="true" aria-labelledby="clip-title" className="flex max-h-[calc(100dvh-1.5rem)] w-full max-w-md flex-col gap-3 overflow-y-auto p-4">
        <PanelTitle id="clip-title">Tu clip</PanelTitle>
        {state.kind === "editing" ? <Trim state={state} /> : null}
        {state.kind === "trimming" ? (
          <div className="flex flex-col gap-2" role="status">
            <p className="text-sm">Recortando… se reproduce una vez para cortarlo.</p>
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

function Trim({ state }: { state: Extract<ClipState, { kind: "editing" }> }) {
  const video = useRef<HTMLVideoElement>(null);
  const [from, setFrom] = useState(0);
  const [to, setTo] = useState(state.duration);
  useEffect(() => {
    setFrom(0);
    setTo(state.duration);
  }, [state.url, state.duration]);

  // Plays round the chosen stretch.
  useEffect(() => {
    const v = video.current;
    if (!v) return;
    const loop = () => {
      if (v.currentTime >= to - 0.03 || v.currentTime < from - 0.3) v.currentTime = from;
    };
    v.addEventListener("timeupdate", loop);
    return () => v.removeEventListener("timeupdate", loop);
  }, [from, to]);

  const seek = (t: number) => {
    if (video.current) video.current.currentTime = t;
  };
  const step = 0.1;
  return (
    <div className="flex flex-col gap-3">
      <video ref={video} src={state.url} controls playsInline autoPlay loop className="aspect-video w-full rounded-lg border-[3px] border-ink bg-ink object-contain" />
      <div className="flex flex-col gap-2">
        <label className="flex flex-col gap-1 text-sm">
          <span className="flex justify-between">
            <span>Inicio</span>
            <span className="font-display tabular-nums">{from.toFixed(1)} s</span>
          </span>
          <input
            type="range"
            min={0}
            max={state.duration}
            step={step}
            value={from}
            onChange={(e) => {
              const v = Math.min(Number(e.target.value), to - 0.5);
              setFrom(Math.max(0, v));
              seek(Math.max(0, v));
            }}
            className="accent-[var(--primary)]"
          />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="flex justify-between">
            <span>Fin</span>
            <span className="font-display tabular-nums">{to.toFixed(1)} s</span>
          </span>
          <input
            type="range"
            min={0}
            max={state.duration}
            step={step}
            value={to}
            onChange={(e) => {
              const v = Math.max(Number(e.target.value), from + 0.5);
              setTo(Math.min(state.duration, v));
              seek(Math.max(from, Math.min(state.duration, v) - 1));
            }}
            className="accent-[var(--primary)]"
          />
        </label>
        <p className="text-xs text-muted-foreground">
          Queda de {(to - from).toFixed(1)} s. El clip no se sube a ningún lado: al terminar lo bajás o lo compartís.
        </p>
        {state.note ? (
          <p className="text-sm text-destructive" role="alert">
            {state.note}
          </p>
        ) : null}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <PixelButton tone="paper" onClick={() => clips.discard()} className="flex-row gap-2">
          <Trash2 className="size-4" aria-hidden="true" />
          Descartar
        </PixelButton>
        <PixelButton autoFocus onClick={() => void clips.trim(from, to)} className="flex-row gap-2">
          <Scissors className="size-4" aria-hidden="true" />
          Listo
        </PixelButton>
      </div>
    </div>
  );
}

function TakeAway({ state }: { state: Extract<ClipState, { kind: "ready" }> }) {
  const [note, setNote] = useState<string | null>(null);
  const file = () => new File([state.blob], state.name, { type: state.blob.type || state.mime.split(";")[0] });
  const canShare = typeof navigator !== "undefined" && typeof navigator.canShare === "function" && navigator.canShare({ files: [file()] });
  const share = async () => {
    setNote(null);
    try {
      await navigator.share({ files: [file()], title: "SESH", text: "Mi clip en SESH" });
      track("clip_share");
    } catch (e) {
      if ((e as Error).name !== "AbortError") setNote("No se pudo compartir. Bajalo y compartilo desde tu galería.");
    }
  };
  return (
    <div className="flex flex-col gap-3">
      <video src={state.url} controls playsInline className="aspect-video w-full rounded-lg border-[3px] border-ink bg-ink object-contain" />
      <div className={cn("grid gap-2", canShare ? "grid-cols-2" : "grid-cols-1")}>
        <a
          href={state.url}
          download={state.name}
          onClick={() => track("clip_download")}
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
        <PixelButton tone="paper" onClick={() => clips.discard()} className="flex-row gap-2">
          <Trash2 className="size-4" aria-hidden="true" />
          Descartar
        </PixelButton>
      </div>
      <p className="text-xs text-muted-foreground">Al cerrar sin bajarlo, el clip se pierde.</p>
    </div>
  );
}
