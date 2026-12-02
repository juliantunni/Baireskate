import { clamp } from "../math";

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
const PAPER = "#f8f8f0";
export const WARN = "#f8b800";
const GREEN = "#30b830";
const RED = "#e83018";
const SPARKS = ["#f8f8f0", "#f8e078", WARN, "#f88838"] as const;
const DUST = ["#d8d0c0", "#b0a890"] as const;
const MAX_PARTICLES = 260;
const LABEL_LIFE = 1.1;
const METER_W = 46;

/**
 * Everything drawn in screen space over the 3D view, on a plain 2D canvas:
 * the name tag, the balance meter, floating trick names, dust and grind
 * sparks, and the mouse-flick trail. Crisp at full resolution.
 */
export class Overlay2D {
  readonly canvas = document.createElement("canvas");
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly particles: Particle[] = [];
  private readonly floaters: Floater[] = [];
  private width = 1;
  private height = 1;
  private dpr = 1;

  constructor(private readonly fontFamily: string) {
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

  label(text: string, x: number, y: number, z: number, color = PAPER): void {
    this.floaters.push({ text, color, x, y, z, age: 0 });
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
    skater: { x: number; y: number; z: number; name: string; headHeight: number; balance: number | null },
    trail: ReadonlyArray<{ x: number; y: number; age: number }>,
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

    // Balance meter over the skater's head (no name tag).
    const head = project(skater.x, skater.y, skater.z + skater.headHeight);
    if (head && skater.balance !== null) this.meter(ctx, head.x, head.y - 12, skater.balance);

    // Floating trick names rise and fade.
    ctx.font = `16px ${this.fontFamily}`;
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
      ctx.lineWidth = 5;
      ctx.strokeStyle = INK;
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
