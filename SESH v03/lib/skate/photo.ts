/**
 * Photo mode: from the menu round the skater the park stands still (like graffiti mode) and the
 * camera is yours: orbit round your skater and zoom, or look through their eyes (first person: the
 * skater hidden, the camera turning on itself). Two sliders: the focus (how far is sharp) and the
 * fisheye. The Polaroid filter (one use, paid) frames it and gives it an old analogue look. A moderator
 * also comes here from the dictionary's editor, for a word's picture: framed, at its exact size, and back there.
 *
 * The shutter asks the engine for the next frame as it's drawn (`take`); the result is then
 * developed here (cropped to the frame, the filter) and shown on the concrete, to draw on with a
 * marker (nothing says you can), download, share, edit again or throw away. Nothing is uploaded.
 */

import { drawFlare, reflexFilm, type Flare } from "./photo-film";
import { questAction } from "../quests/action-event";
import { diagEnabled } from "./diag";
import { net } from "../multiplayer/net";

/** "free": filming a crew mate or a picture for the dictionary, a camera flown anywhere (sticks to move and turn, the zoom as a field of view). */
export type PhotoView = "orbit" | "first" | "free";

/** Who's in a picture for the dictionary: only your skater, nobody, or everyone in the park (players and regulars). */
export type PhotoCast = "me" | "nobody" | "all";

export type PhotoState =
  | { kind: "idle" }
  /** Framing the shot (the park still, the camera yours). */
  | { kind: "framing" }
  /** The shot, developed: `image` the picture as it goes in the frame (filter on, if Polaroid). */
  | { kind: "result"; image: HTMLCanvasElement; polaroid: boolean; reflex: boolean; at: number };

/** The camera's settings while framing (read by the engine every frame; not React state). */
export interface PhotoCamera {
  view: PhotoView;
  /** Orbit: round the skater (radians), how high (radians over the horizon), how far (game units). */
  yaw: number;
  pitch: number;
  dist: number;
  /** First person: where it looks (radians), and the zoom as a field of view (degrees). */
  lookYaw: number;
  lookPitch: number;
  fov: number;
  /** Sliders, 0..1: the focus (0 = all sharp; then from near to far) and the fisheye. */
  focus: number;
  fisheye: number;
  /** Set when the engine places the camera for the first time (from the chase cam it was on). */
  placed: boolean;
  /** Free camera: where it is (three.js coordinates, y up; null until the engine puts it where the view was). */
  at: { x: number; y: number; z: number } | null;
  /** Free camera: the on-screen sticks (-1..1; move: x sideways, y back; turn: x right, y down). */
  move: { x: number; y: number };
  turn: { x: number; y: number };
}

/** Free camera speeds: game units a second (15 = 1 m), radians a second. */
const FLY_SPEED = 110;
const FLY_TURN = 1.9;

/**
 * Flies the free camera for dt seconds: forward along where it looks (up and down too), sideways
 * level; turning slower the more it's zoomed in. `zoom` > 0 closes in (field of view narrower).
 */
export function flyFree(cam: PhotoCamera, move: { x: number; y: number }, turn: { x: number; y: number }, zoom: number, dt: number): void {
  if (!cam.at) return;
  const k = cam.fov / FOV.base;
  cam.lookYaw += turn.x * FLY_TURN * k * dt;
  cam.lookPitch = Math.min(1.4, Math.max(-1.4, cam.lookPitch - turn.y * FLY_TURN * 0.8 * k * dt));
  const cp = Math.cos(cam.lookPitch);
  const fx = Math.cos(cam.lookYaw) * cp;
  const fy = Math.sin(cam.lookPitch);
  const fz = Math.sin(cam.lookYaw) * cp;
  // (sideways: square to where it looks, on the level)
  const sx = -Math.sin(cam.lookYaw);
  const sz = Math.cos(cam.lookYaw);
  const step = FLY_SPEED * dt;
  cam.at.x += (fx * -move.y + sx * move.x) * step;
  cam.at.y += fy * -move.y * step;
  cam.at.z += (fz * -move.y + sz * move.x) * step;
  if (zoom) cam.fov = Math.min(FOV.max, Math.max(FOV.min, cam.fov * Math.exp(-zoom * 1.2 * dt)));
}

export const ORBIT_DIST = { min: 18, max: 260 };
export const FOV = { min: 22, max: 80, base: 55 };
/** The focus slider's distances (game units: 15 = 1 m), on a log scale. */
const FOCUS_NEAR = 6;
const FOCUS_FAR = 900;

/** The slider's 0..1 as the distance in focus (null = all sharp). */
export function focusDistance(v: number): number | null {
  if (v < 0.04) return null;
  const k = (v - 0.04) / 0.96;
  return FOCUS_NEAR * Math.pow(FOCUS_FAR / FOCUS_NEAR, k);
}
/** A distance as the slider's 0..1. */
export function focusSlider(d: number): number {
  const k = Math.log(Math.max(FOCUS_NEAR, Math.min(FOCUS_FAR, d)) / FOCUS_NEAR) / Math.log(FOCUS_FAR / FOCUS_NEAR);
  return 0.04 + k * 0.96;
}

const freshCamera = (): PhotoCamera => ({ view: "orbit", yaw: 0, pitch: 0.35, dist: 70, lookYaw: 0, lookPitch: 0, fov: FOV.base, focus: 0, fisheye: 0, placed: false, at: null, move: { x: 0, y: 0 }, turn: { x: 0, y: 0 } });

export class Photo {
  private state: PhotoState = { kind: "idle" };
  private listeners = new Set<() => void>();
  camera: PhotoCamera = freshCamera();
  /** Polaroid: being looked at (the frame over the view), and bought for this photo (one use). */
  polaroid = false;
  polaroidPaid = false;
  /** The reflex camera's film for the developed photo (free; not with the Polaroid). */
  reflex = false;
  /** Taking a picture for this word of the dictionary (its editor): framed 5:3, at exactly DICTIONARY's size, and handed back. */
  dictionary: { word: string; shot: (image: HTMLCanvasElement) => void } | null = null;
  /** What the dictionary's pictures show, kept from one to the next: who's in them, and the park's graffiti. */
  cast: PhotoCast = "me";
  graffiti = true;
  /** Hidden from the picture right now (only for the dictionary). */
  get hides(): { me: boolean; others: boolean; graffiti: boolean } {
    const on = this.dictionary !== null;
    return { me: on && this.cast === "nobody", others: on && this.cast !== "all", graffiti: on && !this.graffiti };
  }
  /** The sun's lens flare right now (the engine, each frame while framing), or none. */
  flare: Flare | null = null;
  /** The frame's window on the screen (0..1 of the view), while the Polaroid is on or it's for the dictionary: what the photo keeps. */
  frame: { x: number; y: number; w: number; h: number } | null = null;
  private shot: ((canvas: HTMLCanvasElement) => void) | null = null;
  /**
   * Filming a crew mate (the crew panel's "Filmar"): the same free camera, anchored on them instead
   * of you, and a clip recorded instead of a photo. `lost`: they left the park (or can't be seen).
   */
  film: { id: string; name: string; lost: boolean } | null = null;

  get = (): PhotoState => this.state;
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  private set(state: PhotoState): void {
    this.state = state;
    this.changed();
  }
  changed(): void {
    for (const l of this.listeners) l();
  }

  open(film: { id: string; name: string } | null = null, dictionary: Photo["dictionary"] = null): void {
    this.film = film ? { ...film, lost: false } : null;
    this.camera = freshCamera();
    this.polaroid = false;
    this.polaroidPaid = false;
    this.reflex = false;
    this.dictionary = dictionary;
    this.flare = null;
    this.set({ kind: "framing" });
  }
  close(): void {
    this.shot = null;
    this.film = null;
    this.dictionary = null;
    this.set({ kind: "idle" });
  }
  /** Back from the result to framing, the same camera and the filter as it was (still paid). */
  edit(): void {
    if (this.state.kind === "result") this.set({ kind: "framing" });
  }
  setPolaroid(on: boolean): void {
    this.polaroid = on;
    if (on) this.reflex = false;
    this.changed();
  }
  setReflex(on: boolean): void {
    this.reflex = on;
    if (on) this.polaroid = false;
    this.changed();
  }
  /**
   * The pixels per CSS px the shot needs so the dictionary's window has its full size (a phone's window
   * is smaller than the picture), for the engine to draw that one frame at; null = as the screen.
   */
  shotRatio(viewW: number): number | null {
    return this.shot && this.dictionary && this.frame ? DICTIONARY.w / (this.frame.w * viewW) : null;
  }
  paidPolaroid(): void {
    this.polaroidPaid = true;
    this.changed();
  }

  /** The shutter: the engine's next frame becomes the photo. */
  shoot(): void {
    if (this.state.kind !== "framing" || this.shot || this.film) return;
    const polaroid = this.polaroid;
    const reflex = this.reflex;
    const dictionary = this.dictionary;
    const frame = this.frame;
    this.shot = (canvas) => {
      this.shot = null;
      // (the flare as it is at the shutter, into the photo)
      const image = develop(canvas, polaroid || dictionary ? frame : null, polaroid, reflex, this.flare, dictionary ? DICTIONARY : null);
      if (dictionary) {
        // (out of the engine's frame first)
        setTimeout(() => dictionary.shot(image));
        return;
      }
      this.set({ kind: "result", image, polaroid, reflex, at: Date.now() });
      questAction("photoShot");
    };
    // (the others in the park see the flash over your head)
    if (!dictionary) net.photo();
  }
  get wantsShot(): boolean {
    return this.shot !== null;
  }
  /** The engine, right after drawing a frame (the WebGL picture still there to copy). */
  take(canvas: HTMLCanvasElement): void {
    this.shot?.(canvas);
  }
}

/** The glossary's pictures (px, 5:3), and the margin to leave clear round what's shown. */
export const DICTIONARY = { w: 1200, h: 720, margin: 60 };

/** Longest side of a photo (px). */
const MAX_SIDE = 2048;

/**
 * The frame as a picture: the whole view, or (Polaroid) the window's square cropped out and given
 * the instant-film look: lifted blacks, cooled shadows and warm highlights, a little washed out,
 * soft, darker in the corners, and grain. `size`: developed at exactly this size.
 */
function develop(view: HTMLCanvasElement, frame: { x: number; y: number; w: number; h: number } | null, polaroid: boolean, reflex: boolean, flare: Flare | null, size: { w: number; h: number } | null = null): HTMLCanvasElement {
  const sx = frame ? frame.x * view.width : 0;
  const sy = frame ? frame.y * view.height : 0;
  const sw = frame ? frame.w * view.width : view.width;
  const sh = frame ? frame.h * view.height : view.height;
  const scale = Math.min(1, MAX_SIDE / Math.max(sw, sh));
  const w = size?.w ?? Math.max(2, Math.round(sw * scale));
  const h = size?.h ?? Math.max(2, Math.round(sh * scale));
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");
  if (!ctx) return c;
  ctx.imageSmoothingQuality = "high";
  if (polaroid) ctx.filter = "blur(0.6px)";
  ctx.drawImage(view, sx, sy, sw, sh, 0, 0, w, h);
  ctx.filter = "none";
  // The sun's flare, where it is on this crop.
  if (flare) drawFlare(ctx, w, h, { ...flare, x: (flare.x * view.width - sx) / sw, y: (flare.y * view.height - sy) / sh });
  if (polaroid) instantFilm(ctx, w, h);
  else if (reflex) reflexFilm(ctx, w, h);
  return c;
}

export function instantFilm(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const cx = w / 2;
  const cy = h / 2;
  const maxR = Math.hypot(cx, cy);
  let seed = 1234567;
  const rand = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      let r = d[i]! / 255;
      let g = d[i + 1]! / 255;
      let b = d[i + 2]! / 255;
      const l = 0.3 * r + 0.59 * g + 0.11 * b;
      // A little washed out.
      r = l + (r - l) * 0.78;
      g = l + (g - l) * 0.78;
      b = l + (b - l) * 0.78;
      // Shadows to teal, highlights to cream.
      const sh = 1 - l;
      r += -0.035 * sh + 0.05 * l;
      g += 0.025 * sh + 0.03 * l;
      b += 0.05 * sh - 0.03 * l;
      // Soft contrast: blacks lifted, whites a touch down.
      r = 0.08 + r * 0.86;
      g = 0.08 + g * 0.86;
      b = 0.09 + b * 0.84;
      // Darker towards the corners.
      const v = 1 - 0.32 * Math.pow(Math.hypot(x - cx, y - cy) / maxR, 2.2);
      const n = (rand() - 0.5) * 0.06;
      d[i] = clamp255((r * v + n) * 255);
      d[i + 1] = clamp255((g * v + n) * 255);
      d[i + 2] = clamp255((b * v + n) * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
}

const clamp255 = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);

export const photo = new Photo();
// Diag (?diag, local and preview only): on window, for tests.
if (diagEnabled()) Object.assign(window as unknown as Record<string, unknown>, { __photo: photo });
