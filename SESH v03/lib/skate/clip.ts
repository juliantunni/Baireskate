import { sfx } from "./audio/sfx";
import { defragmentMp4, isFragmentedMp4 } from "./mp4-defrag";

/**
 * Clips: up to 30 seconds of the game as you play (the 3D view with the names
 * and tricks over it, and the game's sound), recorded in the browser. Then you
 * watch it, trim it, and download or share it. Nothing is uploaded or kept: the
 * clip lives in this page until you take it or throw it away.
 *
 * The engine hands over each frame right after drawing it (`frame`), so the
 * WebGL canvas can be copied while its picture is still there.
 */
export const CLIP_MAX_S = 30;
/** The recording's size: the view scaled down to at most this wide (or tall). */
const MAX_SIDE = 1280;

export type ClipState =
  | { kind: "idle" }
  | { kind: "recording"; startedAt: number; elapsed: number }
  /** A clip to watch and trim (`url` plays it). */
  | { kind: "editing"; blob: Blob; url: string; duration: number; mime: string; note?: string }
  /** Trimming it: re-recording the chosen stretch (it plays through once). */
  | { kind: "trimming"; progress: number }
  /** Ready to take away. */
  | { kind: "ready"; blob: Blob; url: string; mime: string; name: string; duration: number }
  | { kind: "error"; text: string };

/** The best format this browser records: MP4 where it can (it shares everywhere), else WebM. */
function pickMime(): string | null {
  if (typeof MediaRecorder === "undefined") return null;
  for (const m of ["video/mp4;codecs=avc1.42E01E,mp4a.40.2", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"]) {
    if (MediaRecorder.isTypeSupported(m)) return m;
  }
  return null;
}

const extOf = (mime: string) => (mime.startsWith("video/mp4") ? "mp4" : "webm");

class Clips {
  private state: ClipState = { kind: "idle" };
  private listeners = new Set<() => void>();
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;

  get = (): ClipState => this.state;
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  private set(state: ClipState): void {
    this.state = state;
    for (const l of this.listeners) l();
  }

  get supported(): boolean {
    return typeof window !== "undefined" && pickMime() !== null && typeof HTMLCanvasElement.prototype.captureStream === "function";
  }

  get recording(): boolean {
    return this.state.kind === "recording";
  }

  /** Starts recording (it stops by itself after CLIP_MAX_S). */
  start(): void {
    if (this.state.kind !== "idle" && this.state.kind !== "error") return;
    const mime = pickMime();
    if (!mime || !this.supported) {
      this.set({ kind: "error", text: "Este navegador no puede grabar clips." });
      return;
    }
    this.canvas = document.createElement("canvas");
    this.canvas.width = 2;
    this.canvas.height = 2;
    this.ctx = this.canvas.getContext("2d");
    const video = this.canvas.captureStream(30);
    const audio = sfx.recordingStream();
    const stream = new MediaStream([...video.getVideoTracks(), ...(audio?.getAudioTracks() ?? [])]);
    this.record(stream, mime, (blob, duration) => {
      sfx.stopRecordingStream();
      const url = URL.createObjectURL(blob);
      this.set({ kind: "editing", blob, url, duration, mime });
    });
    const startedAt = performance.now();
    this.set({ kind: "recording", startedAt, elapsed: 0 });
    this.timer = setInterval(() => {
      const elapsed = (performance.now() - startedAt) / 1000;
      if (elapsed >= CLIP_MAX_S) this.stop();
      else if (this.state.kind === "recording") this.set({ kind: "recording", startedAt, elapsed });
    }, 250);
  }

  /** Each frame the engine draws, while recording: the 3D view and the overlay over it. */
  frame(view: HTMLCanvasElement, overlay: HTMLCanvasElement | null): void {
    if (this.state.kind !== "recording" || !this.canvas || !this.ctx) return;
    const scale = Math.min(1, MAX_SIDE / Math.max(view.width, view.height));
    // (even sizes: some encoders insist)
    const w = Math.max(2, Math.round((view.width * scale) / 2) * 2);
    const h = Math.max(2, Math.round((view.height * scale) / 2) * 2);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.ctx.drawImage(view, 0, 0, w, h);
    if (overlay) this.ctx.drawImage(overlay, 0, 0, w, h);
  }

  /** Stops early (the clip is what's been recorded so far). */
  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (this.recorder && this.recorder.state !== "inactive") this.recorder.stop();
  }

  /**
   * Keeps only from..to (seconds): the clip is played through once over that
   * stretch and recorded again (browsers can't cut a recording without it).
   */
  async trim(from: number, to: number): Promise<void> {
    const s = this.state;
    if (s.kind !== "editing") return;
    const name = `sesh-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.${extOf(s.mime)}`;
    // The whole clip: nothing to do.
    if (from <= 0.05 && to >= s.duration - 0.05) {
      const blob = await playable(s.blob);
      const url = blob === s.blob ? s.url : URL.createObjectURL(blob);
      if (url !== s.url) URL.revokeObjectURL(s.url);
      this.set({ kind: "ready", blob, url, mime: s.mime, name, duration: s.duration });
      return;
    }
    const mime = pickMime() ?? s.mime;
    const source = s;
    this.set({ kind: "trimming", progress: 0 });
    try {
      const blob = await playable(await this.replay(source.url, from, to, mime));
      URL.revokeObjectURL(source.url);
      this.set({ kind: "ready", blob, url: URL.createObjectURL(blob), mime, name: name.replace(/\.\w+$/, `.${extOf(mime)}`), duration: to - from });
    } catch {
      this.set({ ...source, note: "No se pudo recortar: probá de nuevo, o seguí con el clip entero." });
    }
  }

  /** Back from the take-away step to trimming again (the same clip). */
  edit(): void {
    const s = this.state;
    if (s.kind !== "ready") return;
    this.set({ kind: "editing", blob: s.blob, url: s.url, duration: s.duration, mime: s.mime });
  }

  /** Throws it away. */
  discard(): void {
    const s = this.state;
    if (s.kind === "recording") {
      this.recorder?.removeEventListener("stop", this.onStop);
      this.stop();
      sfx.stopRecordingStream();
    }
    if ("url" in s) URL.revokeObjectURL(s.url);
    this.recorder = null;
    this.set({ kind: "idle" });
  }

  // --- Recording --------------------------------------------------------------

  private onStop = () => {};

  private record(stream: MediaStream, mime: string, done: (blob: Blob, duration: number) => void): void {
    this.chunks = [];
    const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 5_000_000 });
    this.recorder = recorder;
    const startedAt = performance.now();
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) this.chunks.push(e.data);
    };
    this.onStop = () => {
      stream.getTracks().forEach((t) => t.stop());
      const blob = new Blob(this.chunks, { type: mime.split(";")[0] });
      this.recorder = null;
      done(blob, Math.min(CLIP_MAX_S, (performance.now() - startedAt) / 1000));
    };
    recorder.addEventListener("stop", this.onStop);
    recorder.start(500);
  }

  private replay(url: string, from: number, to: number, mime: string): Promise<Blob> {
    return new Promise((resolve, reject) => {
      const video = document.createElement("video");
      video.src = url;
      video.muted = false;
      video.playsInline = true;
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d")!;
      let raf = 0;
      video.onloadedmetadata = () => {
        canvas.width = video.videoWidth || 1280;
        canvas.height = video.videoHeight || 720;
        video.currentTime = from;
      };
      video.onseeked = () => {
        if (this.recorder) return;
        const tracks = [...canvas.captureStream(30).getVideoTracks()];
        // The clip's sound, through an audio graph (a muted element would give silence).
        try {
          const ac = new AudioContext();
          const src = ac.createMediaElementSource(video);
          const dest = ac.createMediaStreamDestination();
          src.connect(dest);
          tracks.push(...dest.stream.getAudioTracks());
        } catch {
          // Without sound, then.
        }
        this.record(new MediaStream(tracks), mime, (blob) => resolve(blob));
        const draw = () => {
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          this.set({ kind: "trimming", progress: Math.min(1, (video.currentTime - from) / Math.max(0.1, to - from)) });
          if (video.currentTime >= to || video.ended) {
            video.pause();
            this.stop();
            return;
          }
          raf = requestAnimationFrame(draw);
        };
        void video.play().then(() => {
          raf = requestAnimationFrame(draw);
        }, (e) => {
          cancelAnimationFrame(raf);
          reject(e);
        });
      };
      video.onerror = () => reject(new Error("video"));
    });
  }
}

/**
 * What apps can play whole: the browser's MP4 comes in fragments (WhatsApp and
 * Instagram stop after the first, ~3 s), so it's rebuilt as a regular MP4.
 */
async function playable(blob: Blob): Promise<Blob> {
  if (!blob.type.startsWith("video/mp4")) return blob;
  try {
    const buf = await blob.arrayBuffer();
    return isFragmentedMp4(buf) ? new Blob([defragmentMp4(buf)], { type: "video/mp4" }) : blob;
  } catch {
    return blob;
  }
}

/** Recorded WebM often says its length is Infinity: fall back. */
export function finiteDuration(d: number, fallback: number): number {
  return Number.isFinite(d) && d > 0 ? d : fallback;
}

export const clips = new Clips();
