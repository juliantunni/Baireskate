import { clamp, lerp } from "../math";
import { speedo } from "./speedo";

/** World point -> CSS pixels (and how many pixels one world unit covers there), or null when behind the camera. */
export type Projector = (x: number, y: number, h: number) => { x: number; y: number; scale: number } | null;

interface Particle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  max: number;
  color: string;
  size: number;
  gravity: number;
}

interface Floater {
  text: string;
  color: string;
  x: number;
  y: number;
  z: number;
  age: number;
}

const INK = "#181820";
export const PAPER = "#f8f8f0";
export const WARN = "#f8b800";
const GREEN = "#30b830";
const RED = "#e83018";
const SPARKS = ["#f8f8f0", "#f8e078", WARN, "#f88838"] as const;
const DUST = ["#d8d0c0", "#b0a890"] as const;
const DROPS = ["#e6f4ff", "#8fcaf4", "#4a98d8", "#2f78c0"] as const;
const MAX_PARTICLES = 260;
const LABEL_LIFE = 1.1;
const BUBBLE_CHARS = 22;
const BUBBLE_LINES = 3;

/** Another player's name (and chat line) over their head; `h` is the head's height. */
export interface PlayerTag {
  x: number;
  y: number;
  h: number;
  name: string;
  chat: string | null;
  /** The bubble is the game's own (an NPC's), not chat: it does go into a clip. */
  npc?: boolean;
  /** Their level (shown after the name), when over 1. */
  lvl?: number;
  /** The name's colour (red for a zombie); paper otherwise. */
  color?: string;
  /** Last month's champion: a crown before the name. */
  champ?: boolean;
}

/** A chat line broken into at most a few short lines. */
function wrap(text: string): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    const piece = word.length > BUBBLE_CHARS ? `${word.slice(0, BUBBLE_CHARS - 1)}…` : word;
    if (line && line.length + 1 + piece.length > BUBBLE_CHARS) {
      lines.push(line);
      line = piece;
    } else line = line ? `${line} ${piece}` : piece;
  }
  if (line) lines.push(line);
  if (lines.length > BUBBLE_LINES) {
    lines.length = BUBBLE_LINES;
    lines[BUBBLE_LINES - 1] = `${(lines[BUBBLE_LINES - 1] ?? "").slice(0, BUBBLE_CHARS - 1)}…`;
  }
  return lines;
}
/** The balance arc goes this far to each side of straight up (radians). */
const METER_ARC = 0.95;
/** The clean landing's ring: how long (s) and how wide (units) it opens. */
const RING_S = 0.32;
const RING_R = 13;

/**
 * Everything drawn in screen space over the 3D view, on a plain 2D canvas:
 * the balance meter, other players' names and everyone's chat bubbles,
 * floating trick names, dust and grind sparks, and the mouse-flick trail.
 * Crisp at full resolution.
 */
export class Overlay2D {
  readonly canvas = document.createElement("canvas");
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly particles: Particle[] = [];
  private readonly floaters: Floater[] = [];
  private readonly rings: { x: number; y: number; z: number; age: number }[] = [];
  private width = 1;
  private height = 1;
  private dpr = 1;

  /** Rubik, for names and trick names; the body font (Barlow Condensed) stays for speech bubbles. */
  private readonly displayFamily: string;

  constructor(private readonly fontFamily: string) {
    const rubik = typeof document !== "undefined" ? getComputedStyle(document.documentElement).getPropertyValue("--font-rubik").trim() : "";
    this.displayFamily = rubik || fontFamily;
    this.ctx = this.canvas.getContext("2d");
    Object.assign(this.canvas.style, { position: "absolute", inset: "0", width: "100%", height: "100%", pointerEvents: "none" });
  }

  resize(width: number, height: number): void {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = width;
    this.height = height;
    this.canvas.width = Math.round(width * this.dpr);
    this.canvas.height = Math.round(height * this.dpr);
  }

  /** A trick name rising over the skater (`lift`: start this much higher, to stack a few). */
  label(text: string, x: number, y: number, z: number, color = PAPER, lift = 0): void {
    this.floaters.push({ text, color, x, y, z: z + lift, age: 0 });
    if (this.floaters.length > 6) this.floaters.shift();
  }

  /** A clean landing: a ring of light opening on the floor round the board. */
  ring(x: number, y: number, z: number): void {
    this.rings.push({ x, y, z, age: 0 });
    if (this.rings.length > 3) this.rings.shift();
  }

  dust(x: number, y: number, z: number, count: number, power: number, size = 1.6): void {
    for (let i = 0; i < count && this.particles.length < MAX_PARTICLES; i++) {
      const a = Math.random() * Math.PI * 2;
      const speed = (20 + Math.random() * 40) * power;
      this.particles.push({
        x,
        y,
        z: z + 0.5,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        vz: 10 + Math.random() * 25 * power,
        life: 0,
        max: 0.35 + Math.random() * 0.3,
        color: DUST[i % DUST.length] ?? DUST[0],
        size,
        gravity: 60,
      });
    }
  }

  /** Water thrown up by the wheels in a puddle: drops flung out to the sides and back, higher the faster you go. */
  splash(x: number, y: number, z: number, dirX: number, dirY: number, count: number, power: number): void {
    for (let i = 0; i < count && this.particles.length < MAX_PARTICLES; i++) {
      const side = Math.random() < 0.5 ? -1 : 1;
      const out = (25 + Math.random() * 45) * power;
      const back = (10 + Math.random() * 40) * power;
      this.particles.push({
        x: x - dirY * side * 1.4,
        y: y + dirX * side * 1.4,
        z: z + 0.3,
        vx: -dirX * back - dirY * side * out,
        vy: -dirY * back + dirX * side * out,
        vz: (20 + Math.random() * 35) * power,
        life: 0,
        max: 0.25 + Math.random() * 0.25 * power,
        color: DROPS[Math.floor(Math.random() * DROPS.length)] ?? DROPS[0],
        size: 0.8,
        gravity: 240,
      });
    }
  }

  sparks(x: number, y: number, z: number, dirX: number, dirY: number, count: number): void {
    for (let i = 0; i < count && this.particles.length < MAX_PARTICLES; i++) {
      const spread = (Math.random() - 0.5) * 70;
      this.particles.push({
        x,
        y,
        z,
        vx: -dirX * (40 + Math.random() * 70) + -dirY * spread,
        vy: -dirY * (40 + Math.random() * 70) + dirX * spread,
        vz: 30 + Math.random() * 60,
        life: 0,
        max: 0.18 + Math.random() * 0.22,
        color: SPARKS[Math.floor(Math.random() * SPARKS.length)] ?? SPARKS[0],
        size: 0.4,
        gravity: 260,
      });
    }
  }

  /** What players are saying this frame, drawn last (`bubbles`). */
  private readonly said: { x: number; bottom: number; text: string }[] = [];

  /**
   * What players are saying, over their heads. On its own, after `update`: a clip copies the overlay in
   * between, so the chat is on screen while you record but never in the video.
   */
  bubbles(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    for (const b of this.said) this.bubble(ctx, b.x, b.bottom, b.text);
    ctx.textAlign = "start";
  }

  update(
    dt: number,
    project: Projector,
    skater: {
      x: number;
      y: number;
      z: number;
      name: string;
      headHeight: number;
      balance: number | null;
      chat?: string | null;
      /** How fast, 1 = top push speed (more: off a ramp or on nitro); null hides the speedometer. */
      speed?: number | null;
    },
    trail: ReadonlyArray<{ x: number; y: number; age: number }>,
    players: readonly PlayerTag[] = [],
  ): void {
    const ctx = this.ctx;
    if (!ctx) return;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);
    this.said.length = 0;
    ctx.imageSmoothingEnabled = false;

    for (let i = this.rings.length - 1; i >= 0; i--) {
      const o = this.rings[i]!;
      o.age += dt;
      const k = o.age / RING_S;
      if (k >= 1) {
        this.rings.splice(i, 1);
        continue;
      }
      const r = RING_R * (0.25 + 0.75 * (1 - (1 - k) ** 3));
      ctx.beginPath();
      let drawn = 0;
      for (let j = 0; j < 28; j++) {
        const a = (j / 28) * Math.PI * 2;
        const p = project(o.x + Math.cos(a) * r, o.y + Math.sin(a) * r, o.z + 0.4);
        if (!p) continue;
        if (drawn++) ctx.lineTo(p.x, p.y);
        else ctx.moveTo(p.x, p.y);
      }
      if (drawn < 28) continue;
      ctx.closePath();
      ctx.globalAlpha = 1 - k;
      ctx.lineWidth = 7 * (1 - k) + 2;
      ctx.strokeStyle = INK;
      ctx.stroke();
      ctx.lineWidth = 4 * (1 - k) + 1;
      ctx.strokeStyle = WARN;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // Particles live in world space.
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      if (!p) continue;
      p.life += dt;
      if (p.life >= p.max) {
        this.particles.splice(i, 1);
        continue;
      }
      p.vz -= p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z = Math.max(p.z + p.vz * dt, p.z - 50);
      const s = project(p.x, p.y, p.z);
      if (!s) continue;
      const size = Math.max(p.size < 0.5 ? 1 : 2, Math.round(p.size * s.scale));
      ctx.globalAlpha = 1 - p.life / p.max;
      ctx.fillStyle = p.color;
      ctx.fillRect(Math.round(s.x - size / 2), Math.round(s.y - size / 2), size, size);
    }
    ctx.globalAlpha = 1;

    // Other players: name over the head, their chat line above it.
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    for (const p of players) {
      const s = project(p.x, p.y, p.h);
      if (!s || s.x < -80 || s.x > this.width + 80 || s.y < -40 || s.y > this.height + 40) continue;
      const y = Math.round(s.y - 6);
      // (an empty name shows no tag, just the bubble: Christian)
      if (p.name) {
        const label = p.lvl && p.lvl > 1 ? `${p.name} · Nv ${p.lvl}` : p.name;
        ctx.font = `700 12px ${this.displayFamily}`;
        ctx.lineWidth = 4;
        ctx.strokeStyle = INK;
        ctx.strokeText(label, Math.round(s.x), y);
        ctx.fillStyle = p.color ?? PAPER;
        ctx.fillText(label, Math.round(s.x), y);
        if (p.champ) this.crown(ctx, Math.round(s.x - ctx.measureText(label).width / 2 - 9), y - 5);
      }
      if (p.chat) {
        const bottom = p.name ? y - 14 : y;
        if (p.npc) this.bubble(ctx, s.x, bottom, p.chat);
        else this.said.push({ x: s.x, bottom, text: p.chat });
      }
    }

    // Balance meter over your head (no name tag), and what you just said.
    const head = project(skater.x, skater.y, skater.z + skater.headHeight);
    if (head && skater.balance !== null) this.meter(ctx, head.x, head.y, skater.balance);
    this.speedShown = lerp(this.speedShown, skater.speed ?? 0, 1 - Math.exp(-dt * 10));
    // (drawn by the HUD, over the left stick: components/sesh/speedometer.tsx)
    speedo.value = skater.speed != null ? this.speedShown : null;
    if (head && skater.chat) this.said.push({ x: head.x, bottom: head.y - (skater.balance !== null ? 54 : 8), text: skater.chat });
    ctx.textAlign = "start";

    // Floating trick names rise and fade.
    ctx.font = `italic 900 12.5px ${this.displayFamily}`;
    for (let i = this.floaters.length - 1; i >= 0; i--) {
      const f = this.floaters[i];
      if (!f) continue;
      f.age += dt;
      if (f.age >= LABEL_LIFE) {
        this.floaters.splice(i, 1);
        continue;
      }
      const s = project(f.x, f.y, f.z + skater.headHeight + 8 + f.age * 22);
      if (!s) continue;
      ctx.globalAlpha = f.age > LABEL_LIFE * 0.7 ? 1 - (f.age - LABEL_LIFE * 0.7) / (LABEL_LIFE * 0.3) : 1;
      ctx.lineWidth = 3.5;
      ctx.lineJoin = "round";
      ctx.strokeStyle = INK;
      ctx.strokeText(f.text, Math.round(s.x) + 1.5, Math.round(s.y) + 1.5);
      ctx.strokeText(f.text, Math.round(s.x), Math.round(s.y));
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, Math.round(s.x), Math.round(s.y));
    }
    ctx.globalAlpha = 1;

    // Mouse-flick trail.
    if (trail.length > 1) {
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      for (let i = 1; i < trail.length; i++) {
        const a = trail[i - 1];
        const b = trail[i];
        if (!a || !b) continue;
        ctx.globalAlpha = clamp(1 - b.age / 0.35, 0, 1) * 0.8;
        ctx.strokeStyle = WARN;
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
  }

  /** A speech bubble whose tail points down at (x, bottom). */
  /** A small gold crown centred on (x, y): the monthly champion's, by their name. */
  private crown(ctx: CanvasRenderingContext2D, x: number, y: number): void {
    ctx.beginPath();
    ctx.moveTo(x - 6, y + 4);
    ctx.lineTo(x - 6, y - 3);
    ctx.lineTo(x - 3, y);
    ctx.lineTo(x, y - 5);
    ctx.lineTo(x + 3, y);
    ctx.lineTo(x + 6, y - 3);
    ctx.lineTo(x + 6, y + 4);
    ctx.closePath();
    ctx.lineWidth = 3;
    ctx.lineJoin = "round";
    ctx.strokeStyle = INK;
    ctx.stroke();
    ctx.fillStyle = "#f8c838";
    ctx.fill();
  }

  private bubble(ctx: CanvasRenderingContext2D, x: number, bottom: number, text: string): void {
    const lines = wrap(text);
    ctx.font = `600 15px ${this.fontFamily}`;
    const lineH = 16;
    const width = Math.ceil(Math.max(...lines.map((l) => ctx.measureText(l).width))) + 16;
    const height = lines.length * lineH + 8;
    const left = Math.round(Math.min(Math.max(x - width / 2, 4), this.width - width - 4));
    const top = Math.round(bottom - 6 - height);
    const cx = Math.round(x);
    // A comic speech balloon: rounded, ink outline with a hard offset shadow, a tail down to the speaker.
    const balloon = (dx: number, dy: number) => {
      ctx.beginPath();
      ctx.roundRect(left + dx, top + dy, width, height, 8);
      ctx.moveTo(cx - 6 + dx, top + height + dy);
      ctx.lineTo(cx - 1 + dx, top + height + 8 + dy);
      ctx.lineTo(cx + 5 + dx, top + height + dy);
    };
    ctx.fillStyle = INK;
    balloon(2, 2);
    ctx.fill();
    ctx.fillStyle = PAPER;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.lineJoin = "round";
    balloon(0, 0);
    ctx.fill();
    ctx.stroke();
    // (repaint the seam where the tail meets the balloon)
    ctx.fillRect(cx - 5, top + height - 2, 9, 3);
    ctx.fillStyle = INK;
    ctx.textAlign = "center";
    lines.forEach((line, i) => ctx.fillText(line, left + width / 2, top + 4 + lineH * (i + 1) - 4));
  }

  private speedShown = 0;

  /**
   * Grind or manual balance: an arc over your head, like a gauge. Thick and big enough to read without
   * looking at it: all of it goes green, yellow, red as you tip over, and the needle says to which side.
   */
  private meter(ctx: CanvasRenderingContext2D, x: number, headY: number, balance: number): void {
    const b = clamp(balance, -1, 1);
    const danger = Math.abs(b);
    const r = clamp(Math.min(this.width, this.height) * 0.11, 42, 60);
    const cx = Math.round(x);
    // (its middle a little over the head; the ends come down at the sides)
    const cy = Math.round(headY - 12 + r * 0.45);
    const top = -Math.PI / 2;
    const color = danger > 0.66 ? RED : danger > 0.33 ? WARN : GREEN;
    // Close to falling it throbs a little.
    const w = 9 + (danger > 0.66 ? 2 + Math.sin(performance.now() / 45) * 1.5 : 0);
    const arc = (from: number, to: number, width: number, style: string) => {
      ctx.beginPath();
      ctx.arc(cx, cy, r, top + from * METER_ARC, top + to * METER_ARC);
      ctx.lineWidth = width;
      ctx.strokeStyle = style;
      ctx.stroke();
    };
    ctx.lineCap = "round";
    arc(-1, 1, w + 6, INK);
    ctx.globalAlpha = 0.45;
    arc(-1, 1, w, PAPER);
    ctx.globalAlpha = 1;
    // Filled from the middle to where you're leaning.
    arc(Math.min(0, b), Math.max(0, b), w, color);
    ctx.lineCap = "butt";
    const a = top + b * METER_ARC;
    const px = cx + Math.cos(a) * r;
    const py = cy + Math.sin(a) * r;
    ctx.beginPath();
    ctx.arc(px, py, w * 0.5 + 4, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = INK;
    ctx.stroke();
  }

  destroy(): void {
    this.canvas.remove();
  }
}
