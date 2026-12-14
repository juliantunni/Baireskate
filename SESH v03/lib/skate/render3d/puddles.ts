import * as THREE from "three";
import { FOUNTAINS, FOUNTAIN_R } from "../maps/villa-luro";
import type { Skater } from "../physics";
import { OBSTACLES, terrainAt } from "../world";
import { NO_INK_LAYER } from "./toon";

/**
 * Water round the drinking fountains: a puddle at each one's foot, spilling out to one side. Ride or walk
 * through one and you carry the water on: wet marks behind you (two unbroken wheel lines on the board,
 * steps on foot) that dry up as you go and fade away where you left them.
 */

const WATER = new THREE.Color(0x5f7a92);
/** How long a mark takes to dry, seconds. */
const DRY_S = 7;
/** Units travelled between marks, and how much water you lose per unit (about 6 m of trail). */
const STEP = 1.2;
const DRIP_PER_UNIT = 1 / 90;
const MAX_MARKS = 600;

interface Puddle {
  x: number;
  y: number;
  r: number;
}

/** A soft-edged blob: a circle with its edge pushed in and out (seeded, so every load looks the same). */
function blob(r: number, seed: number, wobble = 0.22): THREE.Shape {
  const shape = new THREE.Shape();
  const n = 28;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    const k = 1 + wobble * (Math.sin(a * 2 + seed) * 0.6 + Math.sin(a * 3 + seed * 1.7) * 0.4 + Math.sin(a * 5 + seed * 2.3) * 0.25);
    const x = Math.cos(a) * r * k;
    const y = Math.sin(a) * r * k;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  return shape;
}

export class Puddles {
  readonly group = new THREE.Group();
  private readonly puddles: Puddle[] = [];
  private readonly marks: THREE.Mesh;
  private readonly alpha: Float32Array;
  private readonly born: Float32Array;
  private readonly strength: Float32Array;
  private next = 0;
  private wet = 0;
  private sinceMark = 0;
  private lastX = 0;
  private lastY = 0;
  private time = 0;
  private footSide = 1;
  /** Each wheel line's last edge (its two corners), to carry the ribbon on from; null: start afresh. */
  private wheels: ([number, number, number, number] | null)[] = [null, null];

  constructor() {
    const water = new THREE.MeshBasicMaterial({ color: WATER, transparent: true, opacity: 0.6, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    FOUNTAINS.forEach((f, i) => {
      // Spilled out away from the column it stands by (a little to one side), reaching well past the foot.
      let near = { x: f.x, y: f.y - 1, d: Infinity };
      for (const o of OBSTACLES) {
        if (o.kind !== "box" || o.side !== "pillar") continue;
        const cx = (o.x0 + o.x1) / 2;
        const cy = (o.y0 + o.y1) / 2;
        const d = Math.hypot(cx - f.x, cy - f.y);
        if (d < near.d) near = { x: cx, y: cy, d };
      }
      // The one by the pigeon (index 1) is a small one, spilled toward the steps: in front of it runs the
      // bowl's green line, which it mustn't reach.
      const small = i === 1;
      const a = small ? 0 : Math.atan2(f.y - near.y, f.x - near.x) + (i % 2 ? 0.45 : -0.45);
      const r = FOUNTAIN_R * (small ? 1.15 : 1.6);
      const cx = f.x + Math.cos(a) * FOUNTAIN_R * (small ? 0.45 : 0.9);
      const cy = f.y + Math.sin(a) * FOUNTAIN_R * (small ? 0.45 : 0.9);
      this.puddles.push({ x: cx, y: cy, r: r * 0.95 });
      const g = new THREE.Group();
      // (the fountains stand on the flat deck)
      g.position.set(cx, 0.08, cy);
      g.rotation.x = -Math.PI / 2;
      g.rotation.z = -a;
      const pool = new THREE.Mesh(new THREE.ShapeGeometry(blob(r, i * 3.1 + 1)), water);
      pool.scale.set(1.25, 0.85, 1);
      g.add(pool);
      this.group.add(g);
    });

    // The marks: one buffer of little quads (each its own alpha), laid flat on the floor.
    const pos = new Float32Array(MAX_MARKS * 4 * 3);
    const idx: number[] = [];
    for (let i = 0; i < MAX_MARKS; i++) idx.push(i * 4, i * 4 + 2, i * 4 + 1, i * 4, i * 4 + 3, i * 4 + 2);
    this.alpha = new Float32Array(MAX_MARKS * 4);
    this.born = new Float32Array(MAX_MARKS).fill(-1e9);
    this.strength = new Float32Array(MAX_MARKS);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute("alpha", new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setIndex(idx);
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
    const mat = new THREE.ShaderMaterial({
      uniforms: { color: { value: WATER } },
      vertexShader: "attribute float alpha; varying float vA; void main() { vA = alpha; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: "uniform vec3 color; varying float vA; void main() { if (vA <= 0.0) discard; gl_FragColor = vec4(color, vA); }",
      // (riding backwards turns the quads over)
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.marks = new THREE.Mesh(geo, mat);
    this.marks.frustumCulled = false;
    this.group.add(this.marks);
    this.group.traverse((o) => o.layers.set(NO_INK_LAYER));
  }

  /** Rolling (or walking) through one right now. */
  inPuddle(s: Skater): boolean {
    return s.z < terrainAt(s.x, s.y) + 1 && !s.shell && this.puddles.some((p) => Math.hypot(s.x - p.x, s.y - p.y) < p.r);
  }

  /** Every frame while playing: soak up water in a puddle, leave marks while wet, and dry the old ones. */
  update(s: Skater, dt: number): void {
    this.time += dt;
    const floor = terrainAt(s.x, s.y);
    const onFloor = s.z < floor + 1 && !s.shell;
    if (onFloor && this.puddles.some((p) => Math.hypot(s.x - p.x, s.y - p.y) < p.r)) this.wet = 1;
    const moved = Math.hypot(s.x - this.lastX, s.y - this.lastY);
    this.lastX = s.x;
    this.lastY = s.y;
    // (a respawn or a teleport: no trail across the park)
    if (moved < 20 && this.wet > 0) {
      this.sinceMark += moved;
      this.wet = Math.max(0, this.wet - moved * DRIP_PER_UNIT);
      const step = s.onFoot ? STEP * 1.6 : STEP;
      if (this.sinceMark >= step) {
        if (onFloor) this.lay(s, floor);
        else this.wheels = [null, null];
        this.sinceMark = 0;
      }
    } else this.wheels = [null, null];
    this.fade();
  }

  private lay(s: Skater, floor: number): void {
    const hx = Math.cos(s.heading);
    const hy = Math.sin(s.heading);
    const z = floor + 0.1;
    const strength = 0.6 * Math.min(1, this.wet * 1.6);
    const pos = this.marks.geometry.getAttribute("position") as THREE.BufferAttribute;
    // One quad from four corners (in order round it).
    const put = (c: readonly number[]) => {
      const i = this.next;
      this.next = (this.next + 1) % MAX_MARKS;
      for (let k = 0; k < 4; k++) pos.setXYZ(i * 4 + k, c[k * 2]!, z, c[k * 2 + 1]!);
      pos.needsUpdate = true;
      this.born[i] = this.time;
      this.strength[i] = strength;
    };
    const quad = (cx: number, cy: number, len: number, w: number) => {
      const ax = hx * len * 0.5;
      const ay = hy * len * 0.5;
      const bx = -hy * w * 0.5;
      const by = hx * w * 0.5;
      put([cx - ax - bx, cy - ay - by, cx + ax - bx, cy + ay - by, cx + ax + bx, cy + ay + by, cx - ax + bx, cy - ay + by]);
    };
    if (s.onFoot) {
      // A step, left and right in turn.
      this.wheels = [null, null];
      this.footSide = -this.footSide;
      quad(s.x - hy * 0.9 * this.footSide, s.y + hx * 0.9 * this.footSide, 1.5, 0.8);
      return;
    }
    // The wheels: two unbroken lines a truck's width apart, each carried on from its last edge (so a
    // turn bends the line instead of breaking it into dashes).
    const w = 0.4;
    [-1, 1].forEach((side, k) => {
      const cx = s.x - hy * 1.4 * side;
      const cy = s.y + hx * 1.4 * side;
      const edge: [number, number, number, number] = [cx + hy * w, cy - hx * w, cx - hy * w, cy + hx * w];
      const last = this.wheels[k];
      if (last) put([last[0], last[1], edge[0], edge[1], edge[2], edge[3], last[2], last[3]]);
      this.wheels[k] = edge;
    });
  }

  private fade(): void {
    const attr = this.marks.geometry.getAttribute("alpha") as THREE.BufferAttribute;
    let changed = false;
    for (let i = 0; i < MAX_MARKS; i++) {
      const age = this.time - this.born[i]!;
      const a = age < DRY_S ? this.strength[i]! * (1 - age / DRY_S) : 0;
      if (a === 0 && this.alpha[i * 4] === 0) continue;
      this.alpha.fill(a, i * 4, i * 4 + 4);
      changed = true;
    }
    if (changed) attr.needsUpdate = true;
  }
}
