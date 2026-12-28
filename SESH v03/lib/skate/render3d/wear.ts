import * as THREE from "three";
import { legacy, type WearUpdate } from "../../legacy/client";
import { WEAR_PX, type WearKind, type WearMark } from "../../legacy/types";
import type { Skater } from "../physics";
import { WORLD_H, WORLD_W, heightAt, slopeAt } from "../world";
import { GRAIN_GLSL, WEAR_SHADE_GLSL, grainShader, setWearTiles } from "./concrete-grain";
import { NO_INK_LAYER } from "./toon";

/**
 * Floor wear (Legacy): the concrete greys a little wherever wheels roll, and
 * powerslides, foot brakes and slams leave rubber and scuff marks. All of it is
 * painted, seen from above, onto canvases laid over the ground (multiplied
 * over it, so white = clean concrete), and kept on the park server. The same
 * layer lays the concrete's grain over the floor.
 *
 * The floor is split into tiles so a new mark only re-uploads the tile it's on.
 */

const TILES_X = 4;
const TILES_Y = 2;
/** Each tile also covers this much of its neighbours (triangles across a seam take the tile of their centre). */
const TILE_PAD = 8;
/** Uploads to the GPU at most this often. */
const UPLOAD_S = 0.2;

/** Dirt from rolling: a faint band under the board (passes over it build up, to a ceiling). */
const DIRT = { step: 5, w: 3.2, a: 0.05 };
/** Powerslide rubber: one thin line per truck (wheels about 0.6 units wide; the trucks sit 3 either side of the middle). */
const SKID = { step: 1, w: 0.6, a: 0.16, truck: 3 };
/** Foot brake: the shoe's scuff, beside the board. */
const SCUFF = { step: 1.5, w: 0.9, a: 0.07, side: 2.6 };
/** Slams and hard landings: a faint scrape. */
const SCRAPE = { w: 0.9, a: 0.12 };
/** Marks are sent in pieces of at most this many points. */
const MAX_MARK_POINTS = 80;
/** Too steep (the deep end's walls): marks seen from above would smear down them. */
const MAX_MARK_SLOPE = 1.6;

/**
 * The texture has one channel: how much has been laid there, marks multiplied over each other (so
 * passes over the same line build up, the way grime does). Drawn, it eases into a ceiling (WEAR_CAP, concrete-grain.ts)
 * instead of going black: a line ridden back and forth a hundred times is a deep grey, never a black
 * band. A little warmer than grey (the dirt's brown), and over it the concrete's grain (concrete-grain.ts).
 */
const GREY_MAP = /* glsl */ `
#ifdef USE_MAP
  diffuseColor.rgb *= wearShade(texture2D(map, vMapUv).r);
#endif
${GRAIN_GLSL}
`;
const INK: Record<WearKind, string> = {
  dirt: "74,68,60",
  skid: "22,20,20",
  scuff: "64,58,52",
  clean: "255,255,255",
};

/** A mark's colour once laid on clean (white) concrete: ink at its strength over white. */
function toneOf(kind: WearKind, a: number): string {
  const ink = INK[kind].split(",").map(Number);
  const k = Math.max(0, Math.min(1, a));
  const c = ink.map((v) => Math.round(255 * (1 - k) + v * k));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}

/** One mark drawn on a picture of the floor (`px` pixels a unit, its corner at x0, y0), from point `from` on. */
export function strokeMark(ctx: CanvasRenderingContext2D, m: Pick<WearMark, "kind" | "w" | "a" | "pts">, px: number, x0: number, y0: number, from = 0): void {
  const n = m.pts.length / 2;
  if (n - from < 2) return;
  ctx.save();
  ctx.setTransform(px, 0, 0, px, -x0 * px, -y0 * px);
  ctx.globalAlpha = 1;
  if (m.kind === "clean") ctx.strokeStyle = `rgba(${INK.clean},${m.a})`;
  else {
    // The mark's own tone (its ink over clean concrete), multiplied: going over the same line builds
    // it up (the shader eases that into a ceiling, so it never ends a black band).
    ctx.globalCompositeOperation = "multiply";
    ctx.strokeStyle = toneOf(m.kind, m.a);
  }
  ctx.lineWidth = m.w;
  // Butt ends: pieces drawn one after another don't stack darker dots where they meet.
  ctx.lineCap = "butt";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(m.pts[from * 2] ?? 0, m.pts[from * 2 + 1] ?? 0);
  for (let i = from + 1; i < n; i++) ctx.lineTo(m.pts[i * 2] ?? 0, m.pts[i * 2 + 1] ?? 0);
  ctx.stroke();
  ctx.restore();
}

interface Tile {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  texture: THREE.CanvasTexture;
  dirty: boolean;
}

/** A mark being laid down right now (it grows point by point). */
interface Open {
  kind: WearKind;
  w: number;
  a: number;
  pts: number[];
}

const round = (v: number) => Math.round(v * 10) / 10;

export class WearLayer {
  readonly group = new THREE.Group();
  private tiles: Tile[] = [];
  private sinceUpload = 0;
  private chain: Promise<void> = Promise.resolve();
  private open = new Map<string, Open>();
  private unsubscribe: () => void;

  constructor(ground: THREE.Mesh) {
    const tw = WORLD_W / TILES_X;
    const th = WORLD_H / TILES_Y;
    const geo = ground.geometry;
    const pos = geo.getAttribute("position") as THREE.BufferAttribute;
    const index = geo.getIndex();
    if (!index) throw new Error("ground without index");
    const buckets: number[][] = Array.from({ length: TILES_X * TILES_Y }, () => []);
    for (let i = 0; i < index.count; i += 3) {
      const a = index.getX(i);
      const b = index.getX(i + 1);
      const c = index.getX(i + 2);
      // three space: x = park x, z = park y.
      const cx = (pos.getX(a) + pos.getX(b) + pos.getX(c)) / 3;
      const cy = (pos.getZ(a) + pos.getZ(b) + pos.getZ(c)) / 3;
      if (cx < 0 || cy < 0 || cx > WORLD_W || cy > WORLD_H) continue;
      const tx = Math.min(TILES_X - 1, Math.floor(cx / tw));
      const ty = Math.min(TILES_Y - 1, Math.floor(cy / th));
      buckets[ty * TILES_X + tx]?.push(a, b, c);
    }
    for (let ty = 0; ty < TILES_Y; ty++) {
      for (let tx = 0; tx < TILES_X; tx++) {
        const x0 = tx * tw - TILE_PAD;
        const y0 = ty * th - TILE_PAD;
        const x1 = (tx + 1) * tw + TILE_PAD;
        const y1 = (ty + 1) * th + TILE_PAD;
        const canvas = document.createElement("canvas");
        canvas.width = Math.ceil((x1 - x0) * WEAR_PX);
        canvas.height = Math.ceil((y1 - y0) * WEAR_PX);
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) throw new Error("no 2d canvas");
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        const texture = new THREE.CanvasTexture(canvas);
        // Canvas rows run down the park's y: no flip, v = (y - y0) / height.
        texture.flipY = false;
        texture.colorSpace = THREE.NoColorSpace;
        // One channel on the GPU (how dark), a quarter of the memory: every mark is a near-grey.
        texture.format = THREE.RedFormat;
        texture.anisotropy = 8;
        const tile: Tile = { x0, y0, x1, y1, canvas, ctx, texture, dirty: false };
        this.tiles.push(tile);
        // The ground's triangles under this tile, with their own UVs.
        const tri = buckets[ty * TILES_X + tx] ?? [];
        if (tri.length === 0) continue;
        const remap = new Map<number, number>();
        const positions: number[] = [];
        const uvs: number[] = [];
        const indices: number[] = [];
        for (const v of tri) {
          let n = remap.get(v);
          if (n === undefined) {
            n = positions.length / 3;
            remap.set(v, n);
            const x = pos.getX(v);
            const y = pos.getZ(v);
            positions.push(x, pos.getY(v), y);
            uvs.push((x - x0) / (x1 - x0), (y - y0) / (y1 - y0));
          }
          indices.push(n);
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
        g.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
        g.setIndex(indices);
        g.computeVertexNormals();
        g.computeBoundingSphere();
        // Multiplied over what's already drawn: white leaves the floor as it is, grey darkens it.
        const material = new THREE.MeshBasicMaterial({
          map: texture,
          transparent: true,
          depthWrite: false,
          fog: false,
          side: THREE.DoubleSide,
          blending: THREE.CustomBlending,
          blendEquation: THREE.AddEquation,
          blendSrc: THREE.DstColorFactor,
          blendDst: THREE.ZeroFactor,
          polygonOffset: true,
          polygonOffsetFactor: -1,
          polygonOffsetUnits: -2,
        });
        material.toneMapped = false;
        material.onBeforeCompile = (shader) => {
          grainShader(shader);
          shader.fragmentShader = shader.fragmentShader
            .replace("void main() {", WEAR_SHADE_GLSL + "void main() {")
            .replace("#include <map_fragment>", GREY_MAP);
        };
        const mesh = new THREE.Mesh(g, material);
        mesh.layers.set(NO_INK_LAYER);
        mesh.renderOrder = 1;
        mesh.name = "wear";
        this.group.add(mesh);
      }
    }
    this.group.name = "wear";
    // The obstacles' concrete reads the same tiles (their tops gather the same grime).
    setWearTiles(this.tiles, TILES_X, TILES_Y, tw, th);
    legacy.closeMarks = () => this.settle();
    this.unsubscribe = legacy.onWear((update) => this.apply(update));
  }

  // --- Drawing ----------------------------------------------------------------

  private apply(update: WearUpdate): void {
    this.chain = this.chain.then(async () => {
      if (update.reset) {
        for (const t of this.tiles) {
          t.ctx.globalAlpha = 1;
          t.ctx.fillStyle = "#fff";
          t.ctx.fillRect(0, 0, t.canvas.width, t.canvas.height);
          t.dirty = true;
        }
        if (update.base) await this.drawBase(update.base);
        // Marks being laid down right now restart from here.
        for (const o of this.open.values()) o.pts = o.pts.slice(-2);
      }
      for (const m of update.marks) this.drawMark(m);
    });
  }

  private async drawBase(url: string): Promise<void> {
    const img = new Image();
    img.src = url;
    try {
      await img.decode();
    } catch {
      return;
    }
    for (const t of this.tiles) {
      t.ctx.globalAlpha = 1;
      // (scaled to the park, whatever resolution it was saved at)
      t.ctx.drawImage(img, -t.x0 * WEAR_PX, -t.y0 * WEAR_PX, WORLD_W * WEAR_PX, WORLD_H * WEAR_PX);
      t.dirty = true;
    }
  }

  /** A whole mark (or, while it's being laid down, its newest piece). */
  private drawMark(m: Pick<WearMark, "kind" | "w" | "a" | "pts">, from = 0): void {
    const n = m.pts.length / 2;
    if (n - from < 2) return;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let i = from; i < n; i++) {
      const x = m.pts[i * 2] ?? 0;
      const y = m.pts[i * 2 + 1] ?? 0;
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
    const r = m.w;
    for (const t of this.tiles) {
      if (maxX + r < t.x0 || minX - r > t.x1 || maxY + r < t.y0 || minY - r > t.y1) continue;
      strokeMark(t.ctx, m, WEAR_PX, t.x0, t.y0, from);
      t.dirty = true;
    }
  }

  // --- Marks from riding -----------------------------------------------------

  /** Extends (or starts) the mark `key`; closes it if `on` is false. */
  private lay(key: string, on: boolean, kind: WearKind, x: number, y: number, step: number, w: number, a: number): void {
    let o = this.open.get(key);
    if (!on) {
      if (o) this.close(key);
      return;
    }
    if (!o) {
      o = { kind, w, a, pts: [round(x), round(y)] };
      this.open.set(key, o);
      return;
    }
    const lx = o.pts[o.pts.length - 2] ?? x;
    const ly = o.pts[o.pts.length - 1] ?? y;
    const d = Math.hypot(x - lx, y - ly);
    // A jump (respawn, teleport): start over.
    if (d > 40) {
      this.close(key);
      this.lay(key, on, kind, x, y, step, w, a);
      return;
    }
    if (d < step) return;
    o.pts.push(round(x), round(y));
    this.drawMark(o, o.pts.length / 2 - 2);
    if (o.pts.length / 2 >= MAX_MARK_POINTS) {
      this.close(key);
      // Carry on from the same point.
      this.open.set(key, { kind, w, a, pts: [round(x), round(y)] });
    }
  }

  private close(key: string): void {
    const o = this.open.get(key);
    this.open.delete(key);
    // A single tap of the eraser still scrubs a spot.
    if (o && o.kind === "clean" && o.pts.length === 2) {
      o.pts.push(round((o.pts[0] ?? 0) + 0.5), o.pts[1] ?? 0);
      this.drawMark(o);
    }
    if (o && o.pts.length >= 4) legacy.addMark({ kind: o.kind, w: o.w, a: o.a, pts: o.pts });
  }

  /** Called every frame while playing: what the skater is doing leaves marks. */
  track(s: Skater, speed: number, dt: number): void {
    // (on the floor or on top of an obstacle, a ramp, a hubba: their concrete shows the same grime)
    const onFloor = s.mode === "ride" && !s.shell && !s.wall && s.z < heightAt(s.x, s.y) + 1 && s.x > 0 && s.y > 0 && s.x < WORLD_W && s.y < WORLD_H;
    const g = onFloor ? slopeAt(s.x, s.y) : { x: 0, y: 0 };
    const flat = Math.hypot(g.x, g.y) < MAX_MARK_SLOPE;
    const ok = onFloor && flat;
    const hx = Math.cos(s.heading);
    const hy = Math.sin(s.heading);
    this.lay("dirt", ok && speed > 6 && !s.manual, "dirt", s.x, s.y, DIRT.step, DIRT.w, DIRT.a);
    const sliding = ok && s.powerslide && speed > 12;
    // Powersliding the board is across the way you're going: its two trucks leave two lines side by side.
    const v = Math.hypot(s.vx, s.vy) || 1;
    const px = -s.vy / v;
    const py = s.vx / v;
    this.lay("skidA", sliding, "skid", s.x + px * SKID.truck, s.y + py * SKID.truck, SKID.step, SKID.w, SKID.a);
    this.lay("skidB", sliding, "skid", s.x - px * SKID.truck, s.y - py * SKID.truck, SKID.step, SKID.w, SKID.a);
    const braking = ok && s.braking && !s.powerslide && speed > 8;
    // The back foot drags beside the board (regular or goofy doesn't matter much from above).
    this.lay("scuff", braking, "scuff", s.x - hy * SCUFF.side, s.y + hx * SCUFF.side, SCUFF.step, SCUFF.w, SCUFF.a);
    this.upload(dt);
  }

  /** A slam or a hard landing: a short scrape along the way you were going. */
  scrape(x: number, y: number, vx: number, vy: number, strength: number): void {
    if (x < 0 || y < 0 || x > WORLD_W || y > WORLD_H) return;
    const g = slopeAt(x, y);
    if (Math.hypot(g.x, g.y) > MAX_MARK_SLOPE) return;
    const v = Math.hypot(vx, vy) || 1;
    const len = Math.min(9, 2 + v * 0.03) * strength;
    const m = { kind: "skid" as const, w: SCRAPE.w, a: SCRAPE.a * strength, pts: [round(x - (vx / v) * len * 0.3), round(y - (vy / v) * len * 0.3), round(x + (vx / v) * len), round(y + (vy / v) * len)] };
    this.drawMark(m);
    legacy.addMark(m);
  }

  /**
   * New paint on what faces up: the wear under it cleared (sent like any mark, so it keeps its place in
   * order: marks laid later go over the paint, concrete-grain.ts wearOver). `pts` as a graffiti
   * stroke's (three space and normals, 6 per point). A little inside the paint's width, and spray
   * (soft, see-through) only partly, so its edge doesn't leave a clean outline round it.
   */
  cover(pts: number[], width: number, tool: string, breaks: number[] = []): void {
    const w = Math.min(40, width * 0.85);
    const a = tool === "spray" ? 0.6 : 1;
    let run: number[] = [];
    const flush = () => {
      if (run.length === 2) run.push(round((run[0] ?? 0) + 0.3), run[1] ?? 0);
      if (run.length >= 4) {
        // (the paint's ends are round, half its width past its first and last points: the cover reaches as far)
        const stretch = (i: number, j: number) => {
          const dx = (run[i] ?? 0) - (run[j] ?? 0);
          const dy = (run[i + 1] ?? 0) - (run[j + 1] ?? 0);
          const d = Math.hypot(dx, dy) || 1;
          run[i] = round((run[i] ?? 0) + (dx / d) * w * 0.5);
          run[i + 1] = round((run[i + 1] ?? 0) + (dy / d) * w * 0.5);
        };
        stretch(0, 2);
        stretch(run.length - 2, run.length - 4);
        const m = { kind: "clean" as const, w, a, pts: run };
        this.drawMark(m);
        legacy.addMark(m);
      }
      run = [];
    };
    for (let k = 0; k + 5 < pts.length; k += 6) {
      const up = Math.abs(pts[k + 4] ?? 0) > 0.8;
      // (a jump to another surface: no line across)
      if (breaks.includes(k / 6)) flush();
      if (!up) {
        flush();
        continue;
      }
      run.push(round(pts[k] ?? 0), round(pts[k + 2] ?? 0));
      if (run.length / 2 >= MAX_MARK_POINTS) {
        const last = run.slice(-2);
        flush();
        run = last;
      }
    }
    flush();
    this.upload(0, true);
  }

  /** Scrubs the floor clean along a drag (the graffiti eraser); `done` closes the mark at the end of the drag. */
  scrub(x: number, y: number, done = false): void {
    if (done) {
      this.close("clean");
      return;
    }
    this.lay("clean", true, "clean", x, y, 1, 6, 0.5);
  }

  /** Re-uploads changed tiles (at most every UPLOAD_S). */
  upload(dt: number, now = false): void {
    this.sinceUpload += dt;
    if (!now && this.sinceUpload < UPLOAD_S) return;
    this.sinceUpload = 0;
    for (const t of this.tiles) {
      if (!t.dirty) continue;
      t.dirty = false;
      t.texture.needsUpdate = true;
    }
  }

  /** Stops laying the riding marks (pause, graffiti mode): what's open is sent. */
  settle(): void {
    for (const key of [...this.open.keys()]) if (key !== "clean") this.close(key);
  }

  dispose(): void {
    this.settle();
    this.close("clean");
    this.unsubscribe();
    legacy.closeMarks = null;
    for (const t of this.tiles) t.texture.dispose();
  }
}
