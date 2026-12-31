import * as THREE from "three";
import { garmentModel, type GarmentModel } from "./outfit-models";
import { OUTFIT_BY_ID, type OutfitItem } from "../../outfit/catalog";
import type { Outfit } from "../../outfit/types";
import type { SkaterRig } from "./skater3d";
import { toonMaterial } from "./toon";

/**
 * Clothes for the riders made in Blender (the cats): moulded on the rider's own shape. Each piece of
 * clothing is sampled off the body part it's worn on (rays out from the part's axis, or from the
 * skull's middle for hats, to its surface), smoothed, stood off it a little and given a thickness
 * (an outer and an inner skin joined at the edges, like Blender's solidify), so it reads as cloth with
 * body. Each lives in its body part, so it follows it through every posture.
 *
 * Measured once per rider model (collectWrap, when custom-rider bakes it); the shapes are cached per
 * model and piece, so every player wearing the same thing shares them.
 */

type Limb = "frontLeg" | "backLeg" | "frontArm" | "backArm";
type Part = "body" | "head" | Limb;
const PARTS: readonly Part[] = ["body", "head", "frontLeg", "backLeg", "frontArm", "backArm"];

interface Geo {
  geometry: THREE.BufferGeometry;
  matrix: THREE.Matrix4;
}
interface Axis {
  /** Down the limb (to the foot or the paw), to its front (the toes, the chest side) and across. */
  down: THREE.Vector3;
  front: THREE.Vector3;
  side: THREE.Vector3;
  /** From the joint to the limb's end. */
  len: number;
  /** Which side the limb is on (+1: the rider's front side, x > 0). */
  out: number;
}
export interface WrapData {
  /** The model (its body's geometry), for the cache. */
  key: string;
  /** Each part's place in the rider at the pose it's baked in (for the hand-made clothes). */
  bake: Record<Part | "tail", THREE.Matrix4>;
  geos: Record<Part, Geo[]>;
  limbs: Record<Limb, Axis>;
  /** The torso, in the body's frame: its middle (x, z) and its height. */
  torso: { x: number; z: number; minY: number; maxY: number; hip: number };
  /** The skull, in the head's frame: its middle, radius and which way it looks. */
  skull: { c: THREE.Vector3; r: number; front: THREE.Vector3; up: THREE.Vector3; side: THREE.Vector3 };
}

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/** A part's own meshes (not the parts hung under it), in its frame. */
function geosOf(rig: SkaterRig, part: Part): Geo[] {
  const o = rig[part];
  const inv = new THREE.Matrix4().copy(o.matrixWorld).invert();
  const others = new Set<THREE.Object3D>((["body", "head", "tail", "frontLeg", "backLeg", "frontArm", "backArm"] as const).filter((p) => p !== part).map((p) => rig[p]));
  const out: Geo[] = [];
  const walk = (n: THREE.Object3D) => {
    if (others.has(n) || n.name === "fit") return;
    if (n instanceof THREE.Mesh && !n.userData.antenna) out.push({ geometry: n.geometry as THREE.BufferGeometry, matrix: new THREE.Matrix4().multiplyMatrices(inv, n.matrixWorld) });
    n.children.forEach(walk);
  };
  o.children.forEach(walk);
  return out;
}

function pointsOf(geos: Geo[]): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  for (const g of geos) {
    const pos = g.geometry.attributes.position!;
    for (let i = 0; i < pos.count; i++) out.push(V().fromBufferAttribute(pos, i).applyMatrix4(g.matrix));
  }
  return out;
}

/** Measures a model rider (at the pose it's baked in) for its clothes. */
export function collectWrap(rig: SkaterRig, skull: { frame: THREE.Object3D; r: number }): WrapData {
  rig.root.updateMatrixWorld(true);
  const geos = Object.fromEntries(PARTS.map((p) => [p, geosOf(rig, p)])) as Record<Part, Geo[]>;
  const limbs = {} as Record<Limb, Axis>;
  for (const limb of ["frontLeg", "backLeg", "frontArm", "backArm"] as const) {
    const pts = pointsOf(geos[limb]);
    const c = pts.reduce((a, p) => a.add(p), V()).divideScalar(Math.max(1, pts.length));
    const down = c.lengthSq() > 1e-6 ? c.clone().normalize() : V(0, -1, 0);
    // (feet too big for the leg to lean by: straight down)
    if (rig.root.userData.flatFeet && limb.endsWith("Leg")) down.set(0, -1, 0).applyQuaternion(rig[limb].getWorldQuaternion(new THREE.Quaternion()).invert());
    const len = Math.max(0.5, ...pts.map((p) => p.dot(down)));
    const end = pts.filter((p) => p.dot(down) > len * 0.8);
    const toe = end.reduce((a, p) => a.add(p.clone().addScaledVector(down, -p.dot(down))), V());
    // (the chest side, in the limb's frame)
    const chest = V(0, 0, 1).applyQuaternion(rig[limb].getWorldQuaternion(new THREE.Quaternion()).invert());
    let front = limb.endsWith("Leg") && toe.lengthSq() > 1e-4 ? toe.normalize() : chest;
    front = front.addScaledVector(down, -front.dot(down)).normalize();
    const side = V().crossVectors(front, down.clone().negate()).normalize();
    limbs[limb] = { down, front, side, len, out: Math.sign(rig[limb].position.x) || 1 };
  }
  const body = new THREE.Box3().setFromPoints(pointsOf(geos.body));
  const torsoGroup = rig.body.userData.torso as THREE.Object3D | undefined;
  const hip = (torsoGroup?.userData.hip as number | undefined) ?? 0;
  // The skull frame (custom-rider headFrame) is in the head's frame.
  skull.frame.updateMatrix();
  const q = skull.frame.quaternion;
  return {
    key: geos.body[0]?.geometry.uuid ?? "?",
    bake: Object.fromEntries([...PARTS, "tail" as const].map((p) => [p, rig[p].matrixWorld.clone()])) as Record<Part | "tail", THREE.Matrix4>,
    geos,
    limbs,
    torso: { x: (body.min.x + body.max.x) / 2, z: (body.min.z + body.max.z) / 2, minY: body.min.y, maxY: body.max.y, hip },
    skull: { c: skull.frame.position.clone(), r: skull.r, front: V(1, 0, 0).applyQuaternion(q), up: V(0, 1, 0).applyQuaternion(q), side: V(0, 0, 1).applyQuaternion(q) },
  };
}

// ---- Sampling the surface.

const RAY_MAT = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
type Cast = (from: THREE.Vector3, dir: THREE.Vector3, max: number) => number | null;
function caster(geos: Geo[]): Cast {
  const meshes = geos.map((g) => {
    const m = new THREE.Mesh(g.geometry, RAY_MAT);
    m.matrixAutoUpdate = false;
    m.matrix.copy(g.matrix);
    m.matrixWorld.copy(g.matrix);
    return m;
  });
  const rc = new THREE.Raycaster();
  return (from, dir, max) => {
    rc.set(from, dir);
    rc.far = max;
    const hits = rc.intersectObjects(meshes, false);
    // The outermost surface (fur, a belly patch over the body…).
    return hits.length ? hits[hits.length - 1]!.distance : null;
  };
}

/** A grid of surface points (rows × columns, the columns going round) and the way each faces out. */
interface Grid {
  rows: number;
  cols: number;
  /** Where the ray started (the axis or the middle) and its direction, per point. */
  from: THREE.Vector3[];
  dir: THREE.Vector3[];
  r: number[];
}

/** Fills the misses from their neighbours, then smooths the radii (the fur's bumps out). */
function settle(g: Grid, passes: number, fallback: number): void {
  const { rows, cols } = g;
  const at = (i: number, j: number) => i * cols + ((j + cols) % cols);
  for (let k = 0; k < rows * cols; k++) if (!Number.isFinite(g.r[k]!)) g.r[k] = NaN;
  for (let pass = 0; pass < 4; pass++)
    for (let i = 0; i < rows; i++)
      for (let j = 0; j < cols; j++) {
        if (!Number.isNaN(g.r[at(i, j)]!)) continue;
        const near = [at(i, j - 1), at(i, j + 1), i > 0 ? at(i - 1, j) : -1, i < rows - 1 ? at(i + 1, j) : -1].map((n) => (n >= 0 ? g.r[n]! : NaN)).filter((v) => !Number.isNaN(v));
        if (near.length) g.r[at(i, j)] = near.reduce((a, b) => a + b, 0) / near.length;
      }
  for (let k = 0; k < rows * cols; k++) if (Number.isNaN(g.r[k]!)) g.r[k] = fallback;
  for (let pass = 0; pass < passes; pass++) {
    const next = g.r.slice();
    for (let i = 0; i < rows; i++)
      for (let j = 0; j < cols; j++) {
        let s = g.r[at(i, j)]! * 2;
        let n = 2;
        for (const [di, dj] of [[0, -1], [0, 1], [-1, 0], [1, 0]] as const) {
          const ii = i + di;
          if (ii < 0 || ii >= rows) continue;
          s += g.r[at(ii, j + dj)]!;
          n++;
        }
        next[at(i, j)] = s / n;
      }
    g.r = next;
  }
}

/** Round an axis, from `t0` to `t1` along it: rings of rays out to the surface. */
function tube(cast: Cast, origin: THREE.Vector3, down: THREE.Vector3, front: THREE.Vector3, side: THREE.Vector3, t0: number, t1: number, rows: number, cols: number, max: number, centre?: (t: number) => THREE.Vector3): Grid {
  const g: Grid = { rows, cols, from: [], dir: [], r: [] };
  for (let i = 0; i < rows; i++) {
    const t = t0 + ((t1 - t0) * i) / (rows - 1);
    const o = origin.clone().addScaledVector(down, t);
    if (centre) o.add(centre(t));
    for (let j = 0; j < cols; j++) {
      const a = (j / cols) * Math.PI * 2;
      const d = front.clone().multiplyScalar(Math.cos(a)).addScaledVector(side, Math.sin(a)).normalize();
      g.from.push(o);
      g.dir.push(d);
      g.r.push(cast(o, d, max) ?? NaN);
    }
  }
  return g;
}

/** Round a middle point, from the latitude `lat0` to `lat1` (0: straight up `up`). */
function shell(cast: Cast, c: THREE.Vector3, up: THREE.Vector3, front: THREE.Vector3, side: THREE.Vector3, lat0: number, lat1: number | ((a: number) => number), rows: number, cols: number, max: number, clamp = Infinity): Grid {
  const g: Grid = { rows, cols, from: [], dir: [], r: [] };
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) {
      const a = (j / cols) * Math.PI * 2;
      const end = typeof lat1 === "number" ? lat1 : lat1(a);
      const lat = lat0 + ((end - lat0) * i) / (rows - 1);
      const ring = front.clone().multiplyScalar(Math.cos(a)).addScaledVector(side, Math.sin(a));
      const d = up.clone().multiplyScalar(Math.cos(lat)).addScaledVector(ring, Math.sin(lat)).normalize();
      g.from.push(c);
      g.dir.push(d);
      const hit = cast(c, d, max);
      g.r.push(hit === null ? NaN : Math.min(hit, clamp));
    }
  }
  return g;
}

/**
 * The solid: the rows from `i0` to `i1` stood `gap` off the surface (plus `extra(i, j)`), `thick`
 * thick, both skins joined at the open edges. `capEnd`: closes the last row to a point (a seat).
 */
function solid(g: Grid, gap: number, thick: number, opts: { i0?: number; i1?: number; extra?: (i: number, j: number) => number; capEnd?: THREE.Vector3 | null; arc?: [number, number]; flat?: { dir: THREE.Vector3; max: number } } = {}): THREE.BufferGeometry {
  const { cols } = g;
  const i0 = opts.i0 ?? 0;
  const i1 = opts.i1 ?? g.rows - 1;
  // The columns: all the way round (closed), or an arc of them (a stripe).
  const J: number[] = [];
  if (opts.arc) for (let j = opts.arc[0]; j <= opts.arc[1]; j++) J.push(((j % cols) + cols) % cols);
  else for (let j = 0; j <= cols; j++) J.push(j % cols);
  const n = J.length;
  const pos: number[] = [];
  const point = (i: number, j: number, off: number) => {
    const k = i * cols + j;
    const e = opts.extra ? opts.extra(i, j) : 0;
    const p = g.from[k]!.clone().addScaledVector(g.dir[k]!, g.r[k]! + off + e);
    // (a flat bottom: nothing past `max` along `dir`, the inner skin a sole's thickness short of it)
    if (opts.flat) {
      const lim = opts.flat.max - (off < gap + thick - 1e-6 ? thick : 0);
      const over = p.dot(opts.flat.dir) - lim;
      if (over > 0) p.addScaledVector(opts.flat.dir, -over);
    }
    return p;
  };
  const rows = i1 - i0 + 1;
  // Outer skin, then inner.
  for (const off of [gap + thick, gap])
    for (let i = i0; i <= i1; i++)
      for (const j of J) {
        const p = point(i, j, off);
        pos.push(p.x, p.y, p.z);
      }
  const index: number[] = [];
  const O = (i: number, c: number) => (i - i0) * n + c;
  const I = (i: number, c: number) => rows * n + (i - i0) * n + c;
  for (let i = i0; i < i1; i++)
    for (let c = 0; c < n - 1; c++) {
      index.push(O(i, c), O(i + 1, c), O(i + 1, c + 1), O(i, c), O(i + 1, c + 1), O(i, c + 1));
      index.push(I(i, c), I(i + 1, c + 1), I(i + 1, c), I(i, c), I(i, c + 1), I(i + 1, c + 1));
    }
  // The edges: outer to inner.
  const edge = (i: number) => {
    for (let c = 0; c < n - 1; c++) index.push(O(i, c), I(i, c), I(i, c + 1), O(i, c), I(i, c + 1), O(i, c + 1));
  };
  edge(i0);
  if (opts.capEnd) {
    // Closed at the end: both skins to a point under it.
    const base = pos.length / 3;
    pos.push(opts.capEnd.x, opts.capEnd.y, opts.capEnd.z);
    for (let c = 0; c < n - 1; c++) index.push(O(i1, c), base, O(i1, c + 1));
  } else edge(i1);
  if (opts.arc)
    for (const c of [0, n - 1]) for (let i = i0; i < i1; i++) index.push(O(i, c), I(i, c), I(i + 1, c), O(i, c), I(i + 1, c), O(i + 1, c));
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
}

// ---- The clothes.

const materials = new Map<number, THREE.Material>();
function mat(color: number): THREE.Material {
  let m = materials.get(color);
  if (!m) {
    m = toonMaterial(color, { side: THREE.DoubleSide });
    materials.set(color, m);
  }
  return m;
}
function mesh(geometry: THREE.BufferGeometry, color: number): THREE.Mesh {
  const m = new THREE.Mesh(geometry, mat(color));
  m.castShadow = true;
  m.receiveShadow = true;
  // (shared: applyOutfit's taking-off mustn't dispose of it)
  m.userData.keepGeometry = true;
  return m;
}

const cache = new Map<string, { geometry: THREE.BufferGeometry; color: "main" | "accent" | "white" }[]>();

type Piece = { geometry: THREE.BufferGeometry; color: "main" | "accent" | "white" };
const smooth = (t: number) => t * t * (3 - 2 * t);

/** The torso's part of a top (or of the trousers): rings down the body, from `top` to `bottom` (0: its top, 1: its bottom). */
function torsoGrid(w: WrapData, top: number, bottom: number, rows: number): Grid {
  const { x, z, minY, maxY } = w.torso;
  const h = maxY - minY;
  return tube(caster(w.geos.body), V(x, maxY, z), V(0, -1, 0), V(0, 0, 1), V(1, 0, 0), h * top, h * bottom, rows, 36, h * 2);
}

function limbGrid(w: WrapData, limb: Limb, t0: number, t1: number, rows: number): Grid {
  const a = w.limbs[limb];
  return tube(caster(w.geos[limb]), V(), a.down, a.front, a.side, a.len * t0, a.len * t1, rows, 24, a.len, limbCentre(w, limb));
}

/** Where a limb's middle is, off its straight axis, along it: its pivot isn't on it (a cat's
 * shoulder is inside the body), so rings round the axis alone come out lopsided and wide. */
const centres = new WeakMap<WrapData, Partial<Record<Limb, (t: number) => THREE.Vector3>>>();
function limbCentre(w: WrapData, limb: Limb): (t: number) => THREE.Vector3 {
  const known = centres.get(w) ?? {};
  centres.set(w, known);
  const hit = known[limb];
  if (hit) return hit;
  const a = w.limbs[limb];
  const bins = 16;
  const sum = Array.from({ length: bins }, () => V());
  const count = new Array<number>(bins).fill(0);
  for (const p of pointsOf(w.geos[limb])) {
    const t = p.dot(a.down);
    const k = Math.floor((t / a.len) * bins);
    if (k < 0 || k >= bins) continue;
    sum[k]!.add(p.clone().addScaledVector(a.down, -t));
    count[k]!++;
  }
  let at: (THREE.Vector3 | null)[] = sum.map((s, k) => (count[k]! > 8 ? s.divideScalar(count[k]!) : null));
  // (the empty slices, near the pivot: the nearest full one's)
  const firstFull = at.findIndex((v) => v);
  if (firstFull < 0) at = at.map(() => V());
  for (let k = 0; k < bins; k++) if (!at[k]) at[k] = (at[k - 1] ?? at[firstFull])!.clone();
  let mid = at as THREE.Vector3[];
  for (let pass = 0; pass < 2; pass++) mid = mid.map((v, k) => v.clone().multiplyScalar(2).add(mid[Math.max(0, k - 1)]!).add(mid[Math.min(bins - 1, k + 1)]!).multiplyScalar(0.25));
  const fn = (t: number) => {
    const x = Math.min(bins - 1, Math.max(0, (t / a.len) * bins - 0.5));
    const k = Math.floor(x);
    return mid[k]!.clone().lerp(mid[Math.min(bins - 1, k + 1)]!, x - k);
  };
  known[limb] = fn;
  return fn;
}

/** A leg (or an arm) closed at its top: a dome over the round top of it (a knee when it's out of
 * the seat), then rings down it. One grid, the dome's rows first. */
function cappedLimbGrid(w: WrapData, limb: Limb, tc: number, t1: number, capRows: number, rows: number): Grid {
  const a = w.limbs[limb];
  const cast = caster(w.geos[limb]);
  const centre = limbCentre(w, limb);
  const c = a.down.clone().multiplyScalar(a.len * tc).add(centre(a.len * tc));
  const up = a.down.clone().negate();
  const dome = shell(cast, c, up, a.front, a.side, 0.08, Math.PI / 2, capRows, 24, a.len);
  const body = tube(cast, V(), a.down, a.front, a.side, a.len * tc, a.len * t1, rows, 24, a.len, centre);
  // (the dome's last ring is the tube's first: dropped)
  const n = (capRows - 1) * 24;
  return { rows: capRows - 1 + rows, cols: 24, from: [...dome.from.slice(0, n), ...body.from], dir: [...dome.dir.slice(0, n), ...body.dir], r: [...dome.r.slice(0, n), ...body.r] };
}

/** Keeps a trouser leg clear of the shoe: rings where the shoe is only a little proud of the
 * cloth push out over it; from the first ring where it sticks out a lot (the shoe's upper, its
 * toe) the leg stops. Returns how many rows to keep. */
function clearOf(g: Grid, shoe: THREE.BufferGeometry[], gap: number, from: number): number {
  if (!shoe.length) return g.rows;
  const cast = caster(shoe.map((geometry) => ({ geometry, matrix: new THREE.Matrix4() })));
  const most = 0.35;
  for (let i = from; i < g.rows; i++) {
    let far = 0;
    const push: number[] = [];
    for (let j = 0; j < g.cols; j++) {
      const k = i * g.cols + j;
      const hit = cast(g.from[k]!, g.dir[k]!, 20);
      const need = hit === null ? 0 : hit + 0.05 - gap - g.r[k]!;
      if (need > most) far++;
      push.push(Math.max(0, Math.min(most, need)));
    }
    if (far > g.cols * 0.1) return Math.max(from + 4, i);
    for (let j = 0; j < g.cols; j++) g.r[i * g.cols + j] += push[j]!;
  }
  return g.rows;
}

function trim(g: Grid, rows: number): Grid {
  if (rows >= g.rows) return g;
  const n = rows * g.cols;
  return { rows, cols: g.cols, from: g.from.slice(0, n), dir: g.dir.slice(0, n), r: g.r.slice(0, n) };
}

/** Where a top ends down the torso (0: its top, 1: its bottom). */
const hemOf = (item: OutfitItem) => (item.style === "puffer" || item.style === "hoodie" ? 0.8 : 0.72);

function topPieces(item: OutfitItem, w: WrapData): Record<"body" | Limb, Piece[]> {
  const out: Record<"body" | Limb, Piece[]> = { body: [], frontLeg: [], backLeg: [], frontArm: [], backArm: [] };
  const puffer = item.style === "puffer";
  const gap = puffer ? 0.18 : 0.1;
  const thick = puffer ? 0.34 : 0.22;
  const neck = item.style === "tank" ? 0.16 : 0.07;
  const hem = hemOf(item);
  const g = torsoGrid(w, neck, hem, 16);
  settle(g, 3, 1.5);
  const rows = g.rows;
  // A puffer's quilting: swells between the seams.
  const quilt = puffer ? (i: number) => Math.max(0, Math.sin((i / (rows - 1)) * Math.PI * 4)) * 0.16 : () => 0;
  out.body.push({ geometry: solid(g, gap, thick, { extra: (i) => quilt(i) + smooth(i / (rows - 1)) * 0.12 }), color: "main" });
  // The collar and the hem: a rolled edge, a touch proud.
  out.body.push({ geometry: solid(g, gap + thick * 0.6, thick * 0.9, { i0: 0, i1: 1 }), color: item.accent === item.color ? "main" : "accent" });
  out.body.push({ geometry: solid(g, gap + thick * 0.5, thick * 0.8, { i0: rows - 2, i1: rows - 1, extra: () => 0.12 }), color: "main" });
  if (puffer) {
    // The zip down the front.
    const zip = new THREE.BoxGeometry(0.18, (w.torso.maxY - w.torso.minY) * (hem - neck), 0.14);
    const front = g.r[Math.floor(rows / 2) * g.cols]! + gap + thick + 0.25;
    zip.translate(w.torso.x, w.torso.maxY - (w.torso.maxY - w.torso.minY) * ((neck + hem) / 2), w.torso.z + front);
    out.body.push({ geometry: zip, color: "accent" });
  }
  if (item.style === "hoodie") {
    // The hood down on the back, and its strings.
    const h = w.torso.maxY - w.torso.minY;
    // A thick pouch lying on the back below the collar (the big head hides the top of the back),
    // rounder in the middle; its open lip at the top, lined, and its sides closed (solid()'s arc).
    const mid = Math.floor(g.cols / 2);
    const span = Math.round(g.cols * 0.26);
    const from = 2;
    const deep = Math.min(rows - 1, 11) - from;
    const hood = solid(g, gap + thick * 0.8, 0.26, {
      i0: from,
      i1: from + deep,
      arc: [mid - span, mid + span],
      extra: (i, j) => {
        let dj = Math.abs(j - mid);
        dj = Math.min(dj, g.cols - dj);
        const fall = Math.cos((Math.min(dj, span) / span) * (Math.PI / 2));
        // (not a shelf: bent over in a crouch it shows end on)
        return (0.5 + 0.95 * Math.sin(((Math.PI * (i - from)) / deep) * 0.85 + 0.3)) * (0.25 + 0.75 * fall);
      },
    });
    out.body.push({ geometry: hood, color: "main" });
    // The hood's inner lining showing at its lip (a darker accent strip).
    out.body.push({ geometry: solid(g, gap + thick * 0.8, 0.3, { i0: from, i1: from + 1, arc: [mid - span + 1, mid + span - 1], extra: () => 0.75 }), color: "accent" });
    for (const s of [-1, 1]) {
      const str = new THREE.CapsuleGeometry(0.08, h * 0.25, 2, 6);
      // (down the chest from the collar, on the shirt's front)
      const k = Math.round((rows - 1) * ((0.3 - neck) / (hem - neck)));
      str.translate(w.torso.x + s * 0.35, w.torso.maxY - h * 0.3, w.torso.z + g.r[k * g.cols]! + gap + thick + 0.1);
      out.body.push({ geometry: str, color: "accent" });
    }
  }
  const sleeve = item.style === "tank" ? 0 : item.style === "tee" ? 0.42 : puffer ? 0.8 : 0.74;
  if (sleeve)
    for (const arm of ["frontArm", "backArm"] as const) {
      const s = limbGrid(w, arm, 0.02, sleeve, 9);
      settle(s, 2, 0.5);
      // Straight down the arm: no wider than its upper half (the cats' arms widen into the paw).
      const upper = s.r.slice(s.cols, Math.ceil(s.rows / 2) * s.cols).sort((a, b) => a - b);
      const cap = (upper[Math.floor(upper.length * 0.8)] ?? 0.5) * 1.08;
      s.r = s.r.map((v) => Math.min(v, cap));
      // (a tee's sleeve opens a little at the end; a puffer's swells in three)
      const tee = item.style === "tee";
      const last = s.rows - 1;
      // A tee's sleeve opens a little at the end; a long one swells (a puffer's in three) and comes
      // in to its cuff, which hugs the wrist (not a flared bell round the paw).
      const swell = (i: number) => {
        const t = i / last;
        if (tee) return t * 0.12;
        const puff = puffer ? Math.max(0, Math.sin(t * Math.PI * 3)) * 0.12 : 0.04;
        return puff - smooth(Math.max(0, (t - 0.7) / 0.3)) * 0.12;
      };
      const sGap = puffer ? 0.06 : gap;
      const sThick = puffer ? 0.22 : thick;
      out[arm].push({ geometry: solid(s, sGap, sThick, { extra: swell }), color: "main" });
      out[arm].push({ geometry: tee ? solid(s, gap + thick * 0.5, thick * 0.9, { i0: last - 1, i1: last, extra: swell }) : solid(s, 0.03, sThick * 0.8, { i0: last - 1, i1: last }), color: tee ? "main" : "accent" });
    }
  return out;
}

function bottomPieces(item: OutfitItem, w: WrapData, top: OutfitItem | undefined, shoes?: Record<Limb, Piece[]>): Record<"body" | Limb, Piece[]> {
  const tucked = !!top;
  const out: Record<"body" | Limb, Piece[]> = { body: [], frontLeg: [], backLeg: [], frontArm: [], backArm: [] };
  // Thick cloth, all of it outward of the body (the gap, then the thickness out from there).
  const gap = 0.1;
  const thick = 0.36;
  // The seat: from the waist down round the hips, closed underneath. Under a top it starts just
  // above the top's hem (cut there: no cloth under the top to bulge it out).
  const waist = top ? Math.max(0.5, hemOf(top) - 0.04) : 0.5;
  const g = torsoGrid(w, waist, 0.97, 9);
  settle(g, 3, 1.2);
  out.body.push({ geometry: solid(g, gap, thick, { capEnd: V(w.torso.x, w.torso.minY - 0.15, w.torso.z) }), color: "main" });
  if (!tucked) out.body.push({ geometry: solid(g, gap + thick * 0.6, thick * 0.8, { i0: 0, i1: 1 }), color: "accent" });
  const length = item.style === "shorts" ? 0.42 : 0.76;
  const flare = item.style === "baggy" ? 0.55 : item.style === "cargo" ? 0.25 : item.style === "shorts" ? 0.3 : 0;
  for (const leg of ["frontLeg", "backLeg"] as const) {
    const a = w.limbs[leg];
    // Closed and round at the top (a knee out of the seat when the leg swings), then down the leg.
    const capRows = 6;
    let s = cappedLimbGrid(w, leg, 0.2, length, capRows, 11);
    settle(s, 2, 0.6);
    // Over the shoe, never through it (the flare's part of the cloth there too).
    if (shoes) {
      const keep = clearOf(s, shoes[leg].map((p) => p.geometry), gap + 0, capRows);
      s = trim(s, keep);
    }
    const loose = (i: number) => flare * smooth(Math.max(0, i - capRows + 1) / (s.rows - capRows)) + (item.style === "jogger" || item.style === "track" ? 0 : 0.08);
    out[leg].push({ geometry: solid(s, gap, thick, { extra: (i) => loose(i) }), color: "main" });
    if (item.style === "jogger" || item.style === "track") out[leg].push({ geometry: solid(s, gap + thick * 0.5, thick, { i0: s.rows - 2, i1: s.rows - 1 }), color: item.style === "jogger" ? "accent" : "main" });
    else out[leg].push({ geometry: solid(s, gap + thick * 0.4, thick * 0.8, { i0: s.rows - 2, i1: s.rows - 1, extra: (i) => loose(i) }), color: "main" });
    // The outside of the leg (its column round the axis).
    const outDir = V(a.out, 0, 0).addScaledVector(a.down, -a.down.x * a.out).normalize();
    const col = Math.round(((Math.atan2(outDir.dot(a.side), outDir.dot(a.front)) / (Math.PI * 2) + 1) % 1) * s.cols) % s.cols;
    if (item.style === "track") {
      // A stripe down the outside: the columns there, proud of the rest.
      out[leg].push({ geometry: solid(s, gap + thick, 0.07, { arc: [col - 1, col + 1], extra: (i) => loose(i) }), color: "accent" });
    }
    if (item.style === "cargo") {
      const i = capRows - 1 + Math.round((s.rows - capRows) * 0.55);
      const k = i * s.cols + col;
      const p = s.from[k]!.clone().addScaledVector(s.dir[k]!, s.r[k]! + gap + thick + loose(i) + 0.15);
      const pocket = new THREE.BoxGeometry(0.3, a.len * 0.22, a.len * 0.2);
      const m = new THREE.Matrix4().makeBasis(s.dir[k]!, a.down.clone().negate(), V().crossVectors(s.dir[k]!, a.down.clone().negate()).normalize()).setPosition(p);
      pocket.applyMatrix4(m);
      out[leg].push({ geometry: pocket, color: "accent" });
    }
  }
  return out;
}

/** A shoe's sole: the footprint (the convex outline of the foot's bottom, grown by `margin`, its
 * corners rounded) extruded `thick` up from just under the foot. In the leg's frame. */
function soleSlab(pts: THREE.Vector3[], a: Axis, bottom: number, thick: number, margin: number): THREE.BufferGeometry {
  const back = a.side.clone().negate();
  const flat = pts.filter((p) => p.dot(a.down) > bottom - 0.7).map((p) => new THREE.Vector2(p.dot(a.front), p.dot(back)));
  // Convex hull (monotone chain).
  flat.sort((p, q) => p.x - q.x || p.y - q.y);
  const cross = (o: THREE.Vector2, p: THREE.Vector2, q: THREE.Vector2) => (p.x - o.x) * (q.y - o.y) - (p.y - o.y) * (q.x - o.x);
  const lower: THREE.Vector2[] = [];
  for (const p of flat) {
    while (lower.length >= 2 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: THREE.Vector2[] = [];
  for (let i = flat.length - 1; i >= 0; i--) {
    const p = flat[i]!;
    while (upper.length >= 2 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, p) <= 0) upper.pop();
    upper.push(p);
  }
  let hull = [...lower.slice(0, -1), ...upper.slice(0, -1)];
  if (hull.length < 3) hull = [new THREE.Vector2(-0.6, -0.5), new THREE.Vector2(0.9, -0.5), new THREE.Vector2(0.9, 0.5), new THREE.Vector2(-0.6, 0.5)];
  const mid = hull.reduce((s, p) => s.add(p), new THREE.Vector2()).divideScalar(hull.length);
  const grown = hull.map((p) => {
    const d = p.clone().sub(mid);
    return p.clone().add(d.normalize().multiplyScalar(margin));
  });
  // Rounded: a smooth closed curve through the grown outline.
  const curve = new THREE.CatmullRomCurve3(grown.map((p) => new THREE.Vector3(p.x, p.y, 0)), true, "centripetal");
  const shape = new THREE.Shape(curve.getSpacedPoints(48).slice(0, -1).map((p) => new THREE.Vector2(p.x, p.y)));
  const bevel = Math.min(0.08, thick * 0.25);
  const geo = new THREE.ExtrudeGeometry(shape, { depth: thick - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 4 });
  geo.translate(0, 0, bevel);
  // Its x along the toes, y across (to the back), z up the leg; the bottom just under the foot.
  const up = a.down.clone().negate();
  geo.applyMatrix4(new THREE.Matrix4().makeBasis(a.front, back, up).setPosition(a.down.clone().multiplyScalar(bottom + 0.1)));
  geo.computeVertexNormals();
  return geo;
}

function shoePieces(item: OutfitItem, w: WrapData): Record<Limb, Piece[]> {
  const out: Record<Limb, Piece[]> = { frontLeg: [], backLeg: [], frontArm: [], backArm: [] };
  const chunky = item.style === "chunky";
  for (const leg of ["frontLeg", "backLeg"] as const) {
    const a = w.limbs[leg];
    const cast = caster(w.geos[leg]);
    // The foot's middle: the leg's last bit, toward the toes.
    const pts = pointsOf(w.geos[leg]).filter((p) => p.dot(a.down) > a.len * 0.8);
    const c = pts.reduce((s, p) => s.add(p), V()).divideScalar(Math.max(1, pts.length));
    const up = a.down.clone().negate();
    const top = item.style === "hightop" ? 0.18 : 0.3;
    const g = shell(cast, c, up, a.front, a.side, Math.PI * top, Math.PI, 13, 28, a.len);
    settle(g, 2, a.len * 0.15);
    // The foot's bottom (its lowest point along the leg).
    const bottom = Math.max(...pts.map((p) => p.dot(a.down)));
    const soleT = chunky ? 0.6 : 0.34;
    // The upper: all round the foot, its underside flattened just above the bottom (inside the sole).
    out[leg].push({ geometry: solid(g, 0.06, 0.2, { flat: { dir: a.down, max: bottom + 0.02 } }), color: "main" });
    // The sole: a flat slab the shape of the foot's footprint (its outline, a bit bigger than the
    // upper), from under the foot up round the upper's bottom edge.
    out[leg].push({ geometry: soleSlab(pts, a, bottom, soleT, chunky ? 0.46 : 0.32), color: item.accent === item.color ? "white" : "accent" });
    if (item.style === "slipon") out[leg].push({ geometry: solid(g, 0.24, 0.06, { i0: 7, i1: 8 }), color: "accent" });
    if (item.style === "hightop") {
      const s = limbGrid(w, leg, 0.58, 0.8, 5);
      settle(s, 2, 0.6);
      out[leg].push({ geometry: solid(s, 0.06, 0.24), color: "main" });
    }
  }
  return out;
}

/**
 * The head under a hat: long fur sticking out at the sides right where the hat's edge goes (a Persian's
 * top tufts) lies flat on the skull, or it'd come through the brim. The cheeks' fur, below the hat, stays
 * as it is. Per mesh of the head, its flattened copy (none on a head without tufts there).
 */
const flattened = new WeakMap<WrapData, Map<THREE.BufferGeometry, THREE.BufferGeometry>>();
function flattenedHair(w: WrapData): Map<THREE.BufferGeometry, THREE.BufferGeometry> {
  const known = flattened.get(w);
  if (known) return known;
  const out = new Map<THREE.BufferGeometry, THREE.BufferGeometry>();
  flattened.set(w, out);
  const { c, r, up, side } = w.skull;
  for (const { geometry, matrix } of w.geos.head) {
    const pos = geometry.attributes.position!;
    const back = matrix.clone().invert();
    const moved = new Map<number, THREE.Vector3>();
    for (let i = 0; i < pos.count; i++) {
      const d = V().fromBufferAttribute(pos, i).applyMatrix4(matrix).sub(c);
      const h = d.dot(up);
      // (from the ears' base down to just under the hat's edge, farther out than the skull gets there)
      if (h > 0 || h < -0.16 * r || Math.abs(d.dot(side)) < 1.1 * r) continue;
      // The skull's radius there: it widens downward.
      const R = 1.015 * r - 0.68 * h;
      if (d.length() > R) moved.set(i, d.setLength(R).add(c).applyMatrix4(back));
    }
    if (!moved.size) continue;
    const flat = geometry.clone();
    const to = flat.attributes.position!;
    for (const [i, p] of moved) to.setXYZ(i, p.x, p.y, p.z);
    // The normals, only of the faces that changed (the rest keeps the file's).
    if (geometry.attributes.normal) {
      flat.computeVertexNormals();
      const n = flat.attributes.normal!;
      const was = geometry.attributes.normal;
      const touched = new Set<number>();
      const index = flat.index;
      const count = index ? index.count : to.count;
      for (let t = 0; t < count; t += 3) {
        const tri = [0, 1, 2].map((k) => (index ? index.getX(t + k) : t + k));
        if (tri.some((i) => moved.has(i))) tri.forEach((i) => touched.add(i));
      }
      for (let i = 0; i < n.count; i++) if (!touched.has(i)) n.setXYZ(i, was.getX(i), was.getY(i), was.getZ(i));
    }
    out.set(geometry, flat);
  }
  return out;
}

/** The head's surface as the hats are moulded on it (its hair flattened). */
function hatCaster(w: WrapData): Cast {
  const hair = flattenedHair(w);
  return caster(w.geos.head.map((g) => ({ geometry: hair.get(g.geometry) ?? g.geometry, matrix: g.matrix })));
}

/** Puts the head's flattened hair on a rider (with a hat) or its own back (without). */
function wearHair(rig: SkaterRig, w: WrapData, hat: boolean): void {
  const hair = flattenedHair(w);
  if (!hair.size) return;
  rig.head.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    for (const [own, flat] of hair) if (o.geometry === own || o.geometry === flat) o.geometry = hat ? flat : own;
  });
}

/** A Santa hat's tip: a cone along a curve that falls over to a side; and where it ends. */
function floppyTip(w: WrapData): { geometry: THREE.BufferGeometry; end: THREE.Vector3 } {
  const { c, r, front, up, side } = w.skull;
  // (up, to the front, to the side, how fat; in skull radii)
  const path = [
    [0.1, -0.05, 0, 0.84],
    [0.5, -0.05, 0, 0.7],
    [0.86, -0.06, 0.02, 0.54],
    [1.16, -0.1, 0.1, 0.41],
    [1.38, -0.15, 0.33, 0.31],
    [1.4, -0.2, 0.64, 0.22],
    [1.24, -0.24, 0.92, 0.15],
    [1.03, -0.26, 1.1, 0.09],
  ] as const;
  const at = path.map(([u, f, s]) => c.clone().addScaledVector(up, u * r).addScaledVector(front, f * r).addScaledVector(side, s * r));
  const curve = new THREE.CatmullRomCurve3(at);
  const rows = 22;
  const cols = 18;
  const pos: number[] = [];
  const index: number[] = [];
  for (let i = 0; i < rows; i++) {
    const t = i / (rows - 1);
    const p = curve.getPoint(t);
    const along = curve.getTangent(t);
    // (the curve stays in one plane, near enough: `front` is always across it)
    const a = front.clone().addScaledVector(along, -front.dot(along)).normalize();
    const b = V().crossVectors(along, a);
    const k = Math.min(path.length - 2, Math.floor(t * (path.length - 1)));
    const x = t * (path.length - 1) - k;
    // A couple of soft folds where it bends.
    const fat = r * (path[k]![3] + (path[k + 1]![3] - path[k]![3]) * x) * (1 + 0.05 * Math.sin(t * 26) * Math.min(1, t * 3));
    for (let j = 0; j < cols; j++) {
      const q = (j / cols) * Math.PI * 2;
      const v = p.clone().addScaledVector(a, Math.cos(q) * fat).addScaledVector(b, Math.sin(q) * fat);
      pos.push(v.x, v.y, v.z);
      if (i < rows - 1) {
        const n = (j + 1) % cols;
        index.push(i * cols + j, i * cols + n, (i + 1) * cols + n, i * cols + j, (i + 1) * cols + n, (i + 1) * cols + j);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return { geometry, end: at[at.length - 1]!.clone().addScaledVector(up, -0.1 * r) };
}

function hatPieces(item: OutfitItem, w: WrapData): Piece[] {
  const { c, r, front, up, side } = w.skull;
  const cast = hatCaster(w);
  const out: Piece[] = [];
  // The crown: as far down as the hat comes; the ears pass through (they're clamped out of it).
  // (lower at the back and the sides than over the big eyes in front)
  const edge = item.style === "beanie" || item.style === "santa" ? [0.5, 0.62] : item.style === "bucket" ? [0.47, 0.6] : [0.44, 0.58];
  const g = shell(cast, c, up, front, side, 0, (a) => Math.PI * (edge[0]! + (edge[1]! - edge[0]!) * (0.5 - 0.5 * Math.cos(a))), 12, 40, r * 3);
  // A smooth dome, not the ears: each ring no farther out than the head's own round there.
  for (let i = 0; i < g.rows; i++) {
    const ring = g.r.slice(i * g.cols, (i + 1) * g.cols).filter((v) => !Number.isNaN(v)).sort((a, b) => a - b);
    const low = ring.length ? ring[Math.floor(ring.length * 0.3)]! : r;
    for (let j = 0; j < g.cols; j++) {
      const k = i * g.cols + j;
      g.r[k] = Number.isNaN(g.r[k]!) ? low : Math.min(g.r[k]!, low * 1.04);
    }
  }
  settle(g, 6, r);
  // Below the ears' base there's nothing to keep out: a bucket hat's edge goes over the skull there, wider
  // at the sides than the dome above, and a beanie's a little (or a sliver of head shows by the ears). A
  // cap's edge hugs the dome: opened there it'd look like a bell.
  const open = item.style === "bucket" ? 1.2 : item.style === "beanie" || item.style === "santa" ? 1.04 : 0;
  for (let pass = 0; open && pass < 2; pass++) {
    const most = g.r.map((v) => (item.style === "bucket" ? r : v) * open);
    for (let k = 0; k < g.r.length; k++) {
      if (g.dir[k]!.dot(up) > 0.02) continue;
      const hit = cast(c, g.dir[k]!, r * 3);
      if (hit !== null) g.r[k] = Math.max(g.r[k]!, Math.min(hit, most[k]!));
    }
    if (pass === 0) settle(g, 1, r);
  }
  out.push({ geometry: solid(g, 0.1, 0.24), color: "main" });
  const rim = (j: number) => g.from[(g.rows - 1) * g.cols + j]!.clone().addScaledVector(g.dir[(g.rows - 1) * g.cols + j]!, g.r[(g.rows - 1) * g.cols + j]! + 0.3);
  if (item.style === "beanie") out.push({ geometry: solid(g, 0.3, 0.32, { i0: g.rows - 3, i1: g.rows - 1 }), color: "accent" });
  if (item.style === "santa") {
    // The fur round it: fat, a little lumpy.
    out.push({ geometry: solid(g, 0.26, 0.6, { i0: g.rows - 4, i1: g.rows - 1, extra: (i, j) => (i === g.rows - 4 || i === g.rows - 1 ? -0.16 : 0.06) + 0.05 * Math.sin((j / g.cols) * Math.PI * 30 + i * 2) }), color: "accent" });
    // The long tip: up out of the crown between the ears, then folded over to a side, its pompom hanging over the ear.
    const { geometry, end } = floppyTip(w);
    out.push({ geometry, color: "main" });
    const pom = new THREE.IcosahedronGeometry(r * 0.21, 2);
    pom.translate(end.x, end.y, end.z);
    out.push({ geometry: pom, color: "accent" });
  }
  if (item.style === "cap" || item.style === "cap-back") {
    // The visor: a thick curved peak out from the crown's front edge (or the back).
    const at = item.style === "cap" ? 0 : Math.floor(g.cols / 2);
    const dir = item.style === "cap" ? front : front.clone().negate();
    const base = rim(at);
    // (half a disc on +x, its flat edge along the crown; tipped down a little)
    const visor = new THREE.CylinderGeometry(r * 0.8, r * 0.8, 0.32, 24, 1, false, 0, Math.PI);
    visor.scale(1.1, 1, 1.15);
    visor.rotateZ(item.style === "cap" ? -0.22 : 0.3);
    const across = V().crossVectors(dir, up).normalize();
    visor.applyMatrix4(new THREE.Matrix4().makeBasis(dir, up, across).setPosition(base.clone().addScaledVector(dir, -r * 0.35)));
    out.push({ geometry: visor, color: "accent" });
    const button = new THREE.SphereGeometry(r * 0.12, 10, 8);
    const topAt = c.clone().addScaledVector(up, g.r[0]! + 0.34);
    button.translate(topAt.x, topAt.y, topAt.z);
    out.push({ geometry: button, color: "accent" });
  }
  if (item.style === "bucket") {
    // The brim all round, sloping down and out.
    const b: Grid = { rows: 2, cols: g.cols, from: [], dir: [], r: [] };
    for (const k of [0, 1])
      for (let j = 0; j < g.cols; j++) {
        const p = rim(j);
        const out2 = p.clone().sub(c).addScaledVector(up, -p.clone().sub(c).dot(up)).normalize();
        b.from.push(k === 0 ? p : p.clone().addScaledVector(out2, r * 0.5).addScaledVector(up, -r * 0.22));
        b.dir.push(up.clone());
        b.r.push(0);
      }
    out.push({ geometry: solid(b, 0, 0.18), color: "accent" });
  }
  return out;
}

/**
 * The champion's crown: small, sat on top of the head between the ears and a touch to one side; five points
 * with a ball each, a thick band with stones.
 */
function crownPieces(w: WrapData): Piece[] {
  const { c, r, front, up, side } = w.skull;
  const cast = caster(w.geos.head);
  const POINTS = 5;
  const COLS = POINTS * 8;
  const R = r * 0.5;
  const thick = r * 0.09;
  // (the band stands out this much: less, and its ink line breaks into dots)
  const rim = r * 0.12;
  // Leaned a little, as worn: its own up, front and side.
  const tilt = new THREE.Quaternion().setFromAxisAngle(front, 0.13).multiply(new THREE.Quaternion().setFromAxisAngle(side, 0.1));
  const [u, f, s] = [up, front, side].map((v) => v.clone().applyQuaternion(tilt)) as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
  // How high the skull is under its rim (the ears, higher, don't count): it sits there, sunk in a little.
  const under: number[] = [];
  for (let j = 0; j < COLS; j++) {
    const a = (j / COLS) * Math.PI * 2;
    const hit = cast(c.clone().addScaledVector(f, Math.cos(a) * R).addScaledVector(s, Math.sin(a) * R), u, r * 3);
    if (hit !== null) under.push(hit);
  }
  under.sort((a, b) => a - b);
  const base = (under.length ? under[Math.floor(under.length * 0.35)]! : r * 0.85) - r * 0.1;
  const at = (a: number, out: number, h: number) => c.clone().addScaledVector(f, Math.cos(a) * out).addScaledVector(s, Math.sin(a) * out).addScaledVector(u, base + h);
  const band = r * 0.3;
  const peak = r * 0.42;
  const flare = 0.16;
  // The wall: the band, then the points; opening out a little as it goes up.
  const g: Grid = { rows: 3, cols: COLS, from: [], dir: [], r: [] };
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < COLS; j++) {
      const a = (j / COLS) * Math.PI * 2;
      // (1 at each point, 0 halfway to the next)
      const p = Math.abs(((j / 8) % 1) - 0.5) * 2;
      const h = i === 0 ? 0 : i === 1 ? band * 0.75 : band + peak * p;
      g.from.push(at(a, 0, h));
      g.dir.push(f.clone().multiplyScalar(Math.cos(a)).addScaledVector(s, Math.sin(a)));
      g.r.push(R + h * flare);
    }
  const out: Piece[] = [
    { geometry: solid(g, 0, thick), color: "main" },
    { geometry: solid(g, thick * 0.5, thick * 0.5 + rim, { i0: 0, i1: 1 }), color: "main" },
  ];
  for (let k = 0; k < POINTS; k++) {
    const a = (k / POINTS) * Math.PI * 2;
    const tip = at(a, R + (band + peak) * flare + thick / 2, band + peak);
    const ball = new THREE.IcosahedronGeometry(r * 0.1, 1);
    ball.translate(tip.x, tip.y, tip.z);
    // A stone under each point (one right in front).
    const stone = new THREE.IcosahedronGeometry(r * 0.09, 1);
    const on = at(a, R + thick + rim + r * 0.03, band * 0.4);
    stone.translate(on.x, on.y, on.z);
    out.push({ geometry: ball, color: "main" }, { geometry: stone, color: "accent" });
  }
  return out;
}

/** Headphones: a band hugging the skull ear to ear (a little behind the ears), and a cup on each side. */
function phonesPieces(item: OutfitItem, w: WrapData): Piece[] {
  const { c, r, front, up, side } = w.skull;
  const cast = hatCaster(w);
  // The band's plane: up and side, leaned back so it passes behind the ears.
  const lean = 0.32;
  const top = up.clone().multiplyScalar(Math.cos(lean)).addScaledVector(front, -Math.sin(lean)).normalize();
  const n = 25;
  const dirs: THREE.Vector3[] = [];
  const hits: number[] = [];
  for (let k = 0; k < n; k++) {
    const a = -Math.PI / 2 + (Math.PI * k) / (n - 1);
    const d = top.clone().multiplyScalar(Math.cos(a)).addScaledVector(side, Math.sin(a)).normalize();
    dirs.push(d);
    hits.push(cast(c, d, r * 3) ?? NaN);
  }
  // (the skull isn't round about its middle: no clamping, only the misses filled and smoothed)
  const known = hits.filter((v) => !Number.isNaN(v));
  const mean = known.length ? known.reduce((x, y) => x + y, 0) / known.length : r;
  let rr = hits.map((h) => (Number.isNaN(h) ? mean : h));
  for (let pass = 0; pass < 4; pass++) rr = rr.map((v, k) => (rr[Math.max(0, k - 1)]! + v * 2 + rr[Math.min(n - 1, k + 1)]!) / 4);
  const pts = dirs.map((d, k) => c.clone().addScaledVector(d, rr[k]! + 0.3));
  const out: Piece[] = [];
  out.push({ geometry: new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, 0.26, 10, false), color: "main" });
  for (const s of [-1, 1]) {
    // The cup: on the side of the head, square to it, where the band comes down.
    const end = pts[s < 0 ? 0 : n - 1]!;
    const outward = side.clone().multiplyScalar(s);
    const at = end.clone().addScaledVector(top, -r * 0.08);
    const q = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), outward);
    const cup = new THREE.CylinderGeometry(r * 0.38, r * 0.42, 0.7, 20);
    cup.applyQuaternion(q);
    cup.translate(at.x, at.y, at.z);
    out.push({ geometry: cup, color: "main" });
    const pad = new THREE.CylinderGeometry(r * 0.28, r * 0.28, 0.2, 20);
    pad.applyQuaternion(q);
    const pAt = at.clone().addScaledVector(outward, 0.42);
    pad.translate(pAt.x, pAt.y, pAt.z);
    out.push({ geometry: pad, color: "accent" });
  }
  return out;
}

/** Dresses a model rider (applyOutfit hands it `add`, that keeps what it puts on to take off later). */
export function dressWrapped(rig: SkaterRig, w: WrapData, outfit: Outfit, add: (parent: THREE.Object3D, o: THREE.Object3D) => void, kind = ""): boolean {
  const get = (id: string | undefined) => (id ? OUTFIT_BY_ID.get(id) : undefined);
  const torso = rig.body.userData.torso as THREE.Object3D | undefined;
  // The torso's clothes in the torso (it turns on its own): the body's frame there is its rest, less the hip.
  const bodyParent = torso ?? rig.body;
  const put = (part: Part, pieces: Piece[], item: OutfitItem) => {
    if (!pieces.length) return;
    const g = new THREE.Group();
    g.name = "clothes";
    g.userData.notTorso = true;
    if (part === "body" && torso) g.position.set(0, -w.torso.hip, 0);
    for (const p of pieces) g.add(mesh(p.geometry, p.color === "main" ? item.color : p.color === "white" ? 0xf4f2ec : item.accent));
    add(part === "body" ? bodyParent : rig[part], g);
  };
  const made = <T extends Record<string, Piece[]>>(id: string, build: () => T): T => {
    const key = `${w.key}|${id}`;
    const hit = cache.get(key) as unknown as T | undefined;
    if (hit) return hit;
    const built = build();
    cache.set(key, built as unknown as Piece[]);
    return built;
  };
  // Made by hand (outfit-models.ts): its meshes in each part's frame as baked, the moulded one not made.
  const handMade = (item: OutfitItem | undefined): boolean => {
    const model = item ? garmentModel(item, kind) : null;
    if (!model) return false;
    for (const [part, meshes] of Object.entries(model) as [Part | "tail", NonNullable<GarmentModel[Part]>][]) {
      const g = new THREE.Group();
      g.name = "clothes";
      g.userData.notTorso = true;
      if (part === "body" && torso) g.position.set(0, -w.torso.hip, 0);
      const inv = w.bake[part].clone().invert();
      for (const m of meshes) {
        const o = mesh(m.geometry, m.color);
        new THREE.Matrix4().multiplyMatrices(inv, m.matrix).decompose(o.position, o.quaternion, o.scale);
        g.add(o);
      }
      add(part === "body" ? bodyParent : rig[part], g);
    }
    return true;
  };
  const shirtAny = get(outfit.remera);
  const pantsAny = get(outfit.pantalon);
  const kicksAny = get(outfit.zapas);
  const shirt = handMade(shirtAny) ? undefined : shirtAny;
  const pants = handMade(pantsAny) ? undefined : pantsAny;
  const kicks = handMade(kicksAny) ? undefined : kicksAny;
  const shoes = kicks?.category === "zapas" ? made(kicks.id, () => shoePieces(kicks, w)) : undefined;
  if (pants?.category === "pantalon") {
    const top = shirtAny?.category === "remera" ? shirtAny : undefined;
    const p = made(`${pants.id}|${top?.id ?? "-"}|${kicks?.id ?? "-"}`, () => bottomPieces(pants, w, top, shoes));
    for (const part of ["body", "frontLeg", "backLeg"] as const) put(part, p[part], pants);
  }
  if (shirt?.category === "remera") {
    const p = made(shirt.id, () => topPieces(shirt, w));
    for (const part of ["body", "frontArm", "backArm"] as const) put(part, p[part], shirt);
  }
  if (kicks?.category === "zapas" && shoes) {
    for (const part of ["frontLeg", "backLeg"] as const) put(part, shoes[part], kicks);
  }
  const hat = get(outfit.gorra);
  // (a crown sits on top: the hair stays as it is)
  wearHair(rig, w, hat?.category === "gorra" && hat.style !== "crown");
  if (handMade(hat)) return true;
  if (hat?.category === "gorra") {
    const p = made(hat.id, () => ({ head: hat.style === "crown" ? crownPieces(w) : hat.style === "headphones" ? phonesPieces(hat, w) : hatPieces(hat, w) }));
    put("head", p.head, hat);
    return true;
  }
  return false;
}
