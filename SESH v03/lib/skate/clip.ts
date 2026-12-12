import { VhsFilter } from "./vhs";
import { sfx } from "./audio/sfx";
import { hud } from "./hud-store";
import { defragmentMp4, isFragmentedMp4 } from "./mp4-defrag";
import { track } from "../metrics";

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
  | { kind: "ready"; blob: Blob; url: string; mime: string; name: string; duration: number; original?: { blob: Blob; url: string; duration: number; mime: string } }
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

  /** When the clip being edited was recorded (wall clock, ms): the VHS date. */
  recordedAt = Date.now();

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
    track("clip_rec");
    // Only what happens from now on pops up in the clip.
    const st = hud.getSnapshot();
    this.seen = { banked: st.banked?.id ?? -1, bail: st.bail?.id ?? -1 };
    this.flash = null;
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
    this.recordedAt = Date.now();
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
    this.drawCombo(this.ctx, w, h);
  }

  // --- The combo in the clip ------------------------------------------------------
  // The HUD's combo isn't part of the 3D view (it's HTML), so the clip draws its
  // own: the running line (tricks, points x multiplier) at the top while you
  // build it, then the total when it's banked, or what the fall cost.

  private flash: { kind: "banked" | "bail"; id: number; at: number } | null = null;
  private seen = { banked: -1, bail: -1 };
  private fonts: { display: string; body: string } | null = null;

  private drawCombo(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const state = hud.getSnapshot();
    const now = performance.now();
    if (state.banked && state.banked.id !== this.seen.banked) {
      this.seen.banked = state.banked.id;
      this.flash = { kind: "banked", id: state.banked.id, at: now };
    }
    if (state.bail && state.bail.id !== this.seen.bail) {
      this.seen.bail = state.bail.id;
      this.flash = { kind: "bail", id: state.bail.id, at: now };
    }
    if (!this.fonts) {
      const css = getComputedStyle(document.documentElement);
      this.fonts = {
        display: css.getPropertyValue("--font-rubik").trim() || "Rubik, sans-serif",
        body: css.getPropertyValue("--font-barlow").trim() || "'Barlow Condensed', sans-serif",
      };
    }
    const u = Math.min(w, h) / 360;
    const cx = w / 2;
    const top = 22 * u;
    const INK = "#1c1a22";
    const WARN = "#f8b800";
    const RED = "#e8322e";
    const outline = (text: string, x: number, y: number, fill: string, size: number) => {
      ctx.lineJoin = "round";
      ctx.lineWidth = Math.max(3, size * 0.22);
      ctx.strokeStyle = INK;
      ctx.strokeText(text, x, y);
      ctx.fillStyle = fill;
      ctx.fillText(text, x, y);
    };
    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    const combo = state.combo;
    if (combo) {
      const names = combo.names.length > 4 ? ["…", ...combo.names.slice(-4)] : [...combo.names];
      const line = names.join(" + ");
      const points = `${fmt(combo.base)}  x${fmtX(combo.multiplier)}`;
      const nameSize = 13 * u;
      const pointSize = 15 * u;
      ctx.font = `600 ${nameSize}px ${this.fonts.body}`;
      const nameW = Math.min(w * 0.9, ctx.measureText(line).width);
      ctx.font = `800 ${pointSize}px ${this.fonts.display}`;
      const pointW = ctx.measureText(points).width;
      const boxW = Math.max(nameW, pointW) + 24 * u;
      const boxH = nameSize + pointSize + 22 * u;
      ctx.fillStyle = "rgba(28,26,34,0.8)";
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3 * u;
      roundRect(ctx, cx - boxW / 2, top, boxW, boxH, 8 * u);
      ctx.fill();
      ctx.stroke();
      ctx.font = `600 ${nameSize}px ${this.fonts.body}`;
      ctx.fillStyle = "#f8f8f0";
      ctx.fillText(line, cx, top + 8 * u, w * 0.9);
      ctx.font = `800 ${pointSize}px ${this.fonts.display}`;
      ctx.fillStyle = WARN;
      ctx.fillText(points, cx, top + 12 * u + nameSize);
    } else if (this.flash && now - this.flash.at < BANK_SHOW_MS) {
      // A pop: big, then settling.
      const k = (now - this.flash.at) / BANK_SHOW_MS;
      const pop = k < 0.12 ? 0.6 + (k / 0.12) * 0.55 : 1.15 - Math.min(0.15, (k - 0.12) * 0.6);
      if (this.flash.kind === "banked" && state.banked) {
        const b = state.banked;
        const size = 30 * u * pop;
        ctx.font = `900 ${size}px ${this.fonts.display}`;
        outline(`+${fmt(b.points)}`, cx, top, WARN, size);
        const small = 12 * u;
        ctx.font = `700 ${small}px ${this.fonts.body}`;
        const detail = `${b.names.length} truco${b.names.length === 1 ? "" : "s"} · ${fmt(b.base)} x${fmtX(b.multiplier)}`;
        outline(detail, cx, top + size + 6 * u, "#f8f8f0", small);
      } else if (this.flash.kind === "bail" && state.bail) {
        const size = 22 * u * pop;
        ctx.font = `900 ${size}px ${this.fonts.display}`;
        let y = top;
        if (state.bail.lost) {
          outline(`-${fmt(state.bail.lost)}`, cx, y, RED, size);
          y += size + 4 * u;
        }
        const small = 14 * u;
        ctx.font = `700 ${small}px ${this.fonts.body}`;
        outline(state.bail.text, cx, y, RED, small);
      }
    }
    ctx.restore();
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
  async trim(from: number, to: number, vhs = false): Promise<void> {
    const s = this.state;
    if (s.kind !== "editing") return;
    const name = `sesh-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.${extOf(s.mime)}`;
    // Even the whole clip is played through once: that's where the SESH logo (and the VHS look) go on.
    const mime = pickMime() ?? s.mime;
    const source = s;
    // The sound's audio graph, made here, still inside the tap on "listo": made later (after the
    // awaits) the browser leaves it suspended and the clip comes out silent.
    const ac = newAudioContext();
    void ac?.resume().catch(() => undefined);
    this.set({ kind: "trimming", progress: 0 });
    try {
      const blob = await playable(await this.replay(source.url, from, to, mime, vhs, await loadLogo(), ac));
      // The recording as it came stays, to trim it again from scratch (not the logo'd, filtered copy).
      const original = { blob: source.blob, url: source.url, duration: source.duration, mime: source.mime };
      this.set({ kind: "ready", blob, url: URL.createObjectURL(blob), mime, name: name.replace(/\.\w+$/, `.${extOf(mime)}`), duration: to - from, original });
    } catch {
      this.set({ ...source, note: "No se pudo recortar: probá de nuevo, o seguí con el clip entero." });
    } finally {
      // Browsers allow only a few open at once.
      void ac?.close().catch(() => undefined);
    }
  }

  /** Back from the take-away step to trimming again (the same clip). */
  edit(): void {
    const s = this.state;
    if (s.kind !== "ready") return;
    if (s.original) {
      URL.revokeObjectURL(s.url);
      this.set({ kind: "editing", ...s.original });
      return;
    }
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
    if (s.kind === "ready" && s.original) URL.revokeObjectURL(s.original.url);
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

  private replay(url: string, from: number, to: number, mime: string, vhs: boolean, logo: HTMLImageElement | null, ac: AudioContext | null): Promise<Blob> {
    return new Promise((resolve, reject) => {
      const video = document.createElement("video");
      video.src = url;
      video.muted = false;
      video.playsInline = true;
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d")!;
      let raf = 0;
      // The VHS look (vhs.ts), drawn over each frame as it's recorded.
      let filter: VhsFilter | null = null;
      if (vhs) {
        try {
          filter = new VhsFilter(new Date(this.recordedAt));
        } catch {
          filter = null;
        }
      }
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
          if (!ac) throw new Error("no audio");
          if (ac.state === "suspended") void ac.resume().catch(() => undefined);
          const src = ac.createMediaElementSource(video);
          const dest = ac.createMediaStreamDestination();
          src.connect(dest);
          tracks.push(...dest.stream.getAudioTracks());
        } catch {
          // Without sound, then.
        }
        this.record(new MediaStream(tracks), mime, (blob) => resolve(blob));
        const draw = () => {
          ctx.drawImage(filter ? filter.render(video, video.currentTime - from) : video, 0, 0, canvas.width, canvas.height);
          if (logo) stampLogo(ctx, logo, canvas.width, canvas.height);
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

function newAudioContext(): AudioContext | null {
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  try {
    return Ctor ? new Ctor() : null;
  } catch {
    return null;
  }
}

let logoImage: Promise<HTMLImageElement | null> | null = null;
/** The SESH logo (public/sesh-logo.svg), loaded once. */
function loadLogo(): Promise<HTMLImageElement | null> {
  logoImage ??= new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = "/sesh-logo.svg";
  });
  return logoImage;
}

/** The logo as a sticker, bottom right: white inside its pill so it reads over any picture. */
function stampLogo(ctx: CanvasRenderingContext2D, logo: HTMLImageElement, w: number, h: number): void {
  const lw = Math.round(w * 0.24);
  const lh = Math.round(lw * (208.88 / 623.04));
  const m = Math.round(w * 0.04);
  ctx.save();
  ctx.globalAlpha = 0.32;
  ctx.drawImage(whiteLogo(logo, lw, lh), m, h - lh - m);
  ctx.restore();
}

let whiteCache: HTMLCanvasElement | null = null;
/** The logo as a plain white silhouette at this size (made once per size). */
function whiteLogo(logo: HTMLImageElement, w: number, h: number): HTMLCanvasElement {
  if (whiteCache?.width === w && whiteCache.height === h) return whiteCache;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d");
  if (g) {
    g.drawImage(logo, 0, 0, w, h);
    g.globalCompositeOperation = "source-in";
    g.fillStyle = "#fff";
    g.fillRect(0, 0, w, h);
  }
  whiteCache = c;
  return c;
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

/** How long the banked total (or the fall) stays in the clip. */
const BANK_SHOW_MS = 2200;
const fmt = (n: number) => Math.round(n).toLocaleString("es-AR");
const fmtX = (m: number) => (Number.isInteger(m) ? String(m) : m.toFixed(1).replace(".", ","));

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Recorded WebM often says its length is Infinity: fall back. */
export function finiteDuration(d: number, fallback: number): number {
  return Number.isFinite(d) && d > 0 ? d : fallback;
}

export const clips = new Clips();
