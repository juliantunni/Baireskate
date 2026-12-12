import { clamp, lerp } from "../math";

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
  /** Their level (shown after the name), when over 1. */
  lvl?: number;
  /** The name's colour (red for a zombie); paper otherwise. */
  color?: string;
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
const METER_W = 46;
/** The speedometer beside the skater: a quarter pipe's profile that fills up from its flat to its top. */
const SPEED_LEVELS = [GREEN, "#a8d020", WARN, "#f88838", RED] as const;
const SPEED_SAMPLES = 36;
const SPEED_H = 46;
const SPEED_R = 22;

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

  dust(x: number, y: number, z: number, count: number, power: number): void {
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
        size: 1.6,
        gravity: 60,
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
        size: 1,
        gravity: 260,
      });
    }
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
    ctx.imageSmoothingEnabled = false;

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
      const size = Math.max(2, Math.round(p.size * s.scale));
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
      }
      if (p.chat) this.bubble(ctx, s.x, p.name ? y - 14 : y, p.chat);
    }

    // Balance meter over your head (no name tag), and what you just said.
    const head = project(skater.x, skater.y, skater.z + skater.headHeight);
    if (head && skater.balance !== null) this.meter(ctx, head.x, head.y - 12, skater.balance);
    this.speedShown = lerp(this.speedShown, skater.speed ?? 0, 1 - Math.exp(-dt * 10));
    this.speedAge += dt;
    // (stopped: out of the way)
    if (skater.speed != null && this.speedShown > 0.03) {
      const mid = project(skater.x, skater.y, skater.z + skater.headHeight * 0.5);
      if (mid) this.speedometer(ctx, mid.x + 18 + mid.scale * 4, mid.y + SPEED_H / 2, this.speedShown);
    }
    if (head && skater.chat) this.bubble(ctx, head.x, head.y - (skater.balance !== null ? 22 : 8), skater.chat);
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
  private speedAge = 0;

  /**
   * Speed beside the skater: a quarter pipe's profile (its flat, the curve, the vert) filling up through
   * five levels, green to red, with the deck's edge beside it. Full (top push speed or more): it flashes, MAX.
   */
  private speedometer(ctx: CanvasRenderingContext2D, left: number, bottom: number, speed: number): void {
    const x0 = Math.round(left);
    const y0 = Math.round(bottom);
    const vert = x0 + SPEED_R;
    // The path: flat bit, quarter circle up to vertical, straight up to the top.
    const pts: { x: number; y: number }[] = [];
    const arcEnd = Math.round(SPEED_SAMPLES * 0.6);
    for (let i = 0; i <= SPEED_SAMPLES; i++) {
      if (i <= arcEnd) {
        const a = (i / arcEnd) * (Math.PI / 2);
        pts.push({ x: vert - SPEED_R * Math.cos(a), y: y0 - SPEED_R * Math.sin(a) });
      } else {
        const u = (i - arcEnd) / (SPEED_SAMPLES - arcEnd);
        pts.push({ x: vert, y: y0 - SPEED_R - u * (SPEED_H - SPEED_R) });
      }
    }
    const line = (from: number, to: number) => {
      ctx.beginPath();
      ctx.moveTo(pts[from]!.x, pts[from]!.y);
      for (let i = from + 1; i <= to; i++) ctx.lineTo(pts[i]!.x, pts[i]!.y);
      ctx.stroke();
    };
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    // Track: ink outline, paper inside.
    ctx.strokeStyle = INK;
    ctx.lineWidth = 9;
    line(0, SPEED_SAMPLES);
    ctx.strokeStyle = PAPER;
    ctx.lineWidth = 5;
    line(0, SPEED_SAMPLES);
    // Fill, level by level.
    const full = speed >= 0.97;
    const flash = full && Math.floor(this.speedAge * 8) % 2 === 0;
    const filled = Math.round(clamp(speed, 0, 1) * SPEED_SAMPLES);
    const per = SPEED_SAMPLES / SPEED_LEVELS.length;
    ctx.lineWidth = 5;
    for (let l = 0; l < SPEED_LEVELS.length; l++) {
      const from = Math.round(l * per);
      const to = Math.min(filled, Math.round((l + 1) * per));
      if (to <= from) break;
      ctx.strokeStyle = full ? (flash ? PAPER : RED) : SPEED_LEVELS[l]!;
      line(from, to);
    }
    // The deck's edge beside it, with a notch per level.
    const ex = vert + 8;
    ctx.fillStyle = INK;
    ctx.fillRect(ex, y0 - SPEED_H - 1, 3, SPEED_H + 2);
    for (let l = 1; l < SPEED_LEVELS.length; l++) {
      const p = pts[Math.round(l * per)]!;
      ctx.fillRect(ex - 3, Math.round(p.y) - 1, 4, 2);
    }
    if (full) {
      ctx.font = `italic 900 11px ${this.displayFamily}`;
      ctx.textAlign = "center";
      ctx.lineWidth = 3;
      ctx.strokeStyle = INK;
      ctx.strokeText("MAX", vert + 1, y0 - SPEED_H - 6);
      ctx.fillStyle = flash ? WARN : RED;
      ctx.fillText("MAX", vert + 1, y0 - SPEED_H - 6);
    }
  }

  private meter(ctx: CanvasRenderingContext2D, centerX: number, y: number, balance: number): void {
    const left = Math.round(centerX - METER_W / 2);
    const top = Math.round(y);
    const b = clamp(balance, -1, 1);
    const danger = Math.abs(b);
    ctx.fillStyle = INK;
    ctx.fillRect(left - 2, top - 2, METER_W + 4, 10);
    ctx.fillStyle = PAPER;
    ctx.fillRect(left, top, METER_W, 6);
    ctx.fillStyle = RED;
    ctx.fillRect(left, top, 8, 6);
    ctx.fillRect(left + METER_W - 8, top, 8, 6);
    ctx.fillStyle = WARN;
    ctx.fillRect(left + 8, top, 8, 6);
    ctx.fillRect(left + METER_W - 16, top, 8, 6);
    ctx.fillStyle = GREEN;
    ctx.fillRect(left + 16, top, METER_W - 32, 6);
    const markerX = Math.round(centerX + b * (METER_W / 2 - 2));
    ctx.fillStyle = danger > 0.66 ? RED : danger > 0.33 ? WARN : INK;
    ctx.fillRect(markerX - 2, top - 5, 4, 3);
    ctx.fillRect(markerX - 2, top + 8, 4, 3);
    ctx.fillStyle = INK;
    ctx.fillRect(markerX - 1, top - 2, 2, 10);
  }

  destroy(): void {
    this.canvas.remove();
  }
}
