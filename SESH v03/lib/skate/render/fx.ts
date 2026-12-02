import { Container, Graphics, Text } from "pixi.js";
import type { Camera, Projected } from "./camera";
import { INK, PAPER, WARN } from "./skater-view";

interface Particle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  max: number;
  color: number;
  size: number;
  gravity: number;
}

interface Floater {
  text: Text;
  x: number;
  y: number;
  z: number;
  age: number;
  life: number;
}

const SPARK_COLORS = [0xf8f8f0, 0xf8e078, WARN, 0xf88838] as const;
const DUST_COLORS = [0xd8d0c0, 0xb0a890] as const;
const MAX_PARTICLES = 260;

/**
 * Grind sparks, pop/landing dust and floating trick names. Particles live in
 * world space (so they stick to the rail as the camera moves) and are drawn
 * as crisp squares in screen space, the same way Ragnarena does its hit sparks.
 */
export class SkateFx {
  readonly layer = new Container();
  private readonly g = new Graphics();
  private readonly trail = new Graphics();
  private readonly particles: Particle[] = [];
  private readonly floaters: Floater[] = [];
  private readonly p: Projected = { x: 0, y: 0, scale: 1, depth: 1 };

  constructor(private readonly fontFamily: string) {
    this.layer.addChild(this.g, this.trail);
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
        color: SPARK_COLORS[Math.floor(Math.random() * SPARK_COLORS.length)] ?? PAPER,
        size: Math.random() < 0.3 ? 2 : 1,
        gravity: 300,
      });
    }
  }

  dust(x: number, y: number, z: number, count: number, strength = 1): void {
    for (let i = 0; i < count && this.particles.length < MAX_PARTICLES; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = (20 + Math.random() * 30) * strength;
      this.particles.push({
        x,
        y,
        z: z + 1,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed * 0.6,
        vz: 8 + Math.random() * 12,
        life: 0,
        max: 0.3 + Math.random() * 0.25,
        color: DUST_COLORS[i % DUST_COLORS.length] ?? PAPER,
        size: 2,
        gravity: 20,
      });
    }
  }

  /** Trick name floating up from the skater's head. */
  label(text: string, x: number, y: number, z: number, color: number = PAPER, size = 13): void {
    const label = new Text({
      text,
      style: { fontFamily: this.fontFamily, fontSize: size, fill: color, stroke: { color: INK, width: 4, join: "round" }, align: "center" },
      resolution: Math.min(window.devicePixelRatio || 1, 2),
    });
    label.anchor.set(0.5, 1);
    this.layer.addChild(label);
    // Stack on top of labels still rising so a fast line stays readable.
    const stacked = this.floaters.filter((f) => f.age < 0.35).length;
    this.floaters.push({ text: label, x, y, z: z + stacked * 6, age: 0, life: 1.1 });
  }

  /** Mouse flick gesture trail, in screen pixels. */
  drawTrail(points: ReadonlyArray<{ x: number; y: number; age: number }>): void {
    const g = this.trail.clear();
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1];
      const b = points[i];
      if (!a || !b) continue;
      const fade = Math.max(0, 1 - b.age / 0.35);
      if (fade <= 0) continue;
      g.moveTo(a.x, a.y)
        .lineTo(b.x, b.y)
        .stroke({ width: 3 + fade * 5, color: WARN, alpha: fade * 0.85, cap: "round" });
    }
  }

  update(dtMs: number, camera: Camera, eyeHeadLift: number): void {
    const dt = dtMs / 1000;
    const g = this.g.clear();
    const p = this.p;
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const part = this.particles[i];
      if (!part) continue;
      part.life += dt;
      if (part.life >= part.max) {
        this.particles.splice(i, 1);
        continue;
      }
      part.x += part.vx * dt;
      part.y += part.vy * dt;
      part.vz -= part.gravity * dt;
      part.z = Math.max(0, part.z + part.vz * dt);
      camera.projectInto(part.x, part.y, part.z, p);
      const size = Math.max(1, Math.round(part.size * p.scale * (part.gravity > 100 ? 0.5 : 0.6)));
      const alpha = part.gravity > 100 ? 1 : 0.7 * (1 - part.life / part.max);
      g.rect(Math.round(p.x - size / 2), Math.round(p.y - size / 2), size, size).fill({ color: part.color, alpha });
    }

    for (let i = this.floaters.length - 1; i >= 0; i--) {
      const f = this.floaters[i];
      if (!f) continue;
      f.age += dt;
      if (f.age >= f.life) {
        f.text.destroy();
        this.floaters.splice(i, 1);
        continue;
      }
      camera.projectInto(f.x, f.y, f.z, p);
      const rise = Math.min(1, f.age / 0.25) * 10 + f.age * 14;
      f.text.position.set(Math.round(p.x), Math.round(p.y - eyeHeadLift * p.scale - rise));
      f.text.alpha = f.age > f.life - 0.3 ? (f.life - f.age) / 0.3 : 1;
      const pop = f.age < 0.1 ? 1.3 - f.age * 3 : 1;
      f.text.scale.set(pop);
    }
  }

  destroy(): void {
    this.floaters.forEach((f) => f.text.destroy());
    this.layer.destroy({ children: true });
  }
}
