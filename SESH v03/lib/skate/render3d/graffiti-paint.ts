import * as THREE from "three";
import { quests } from "../../quests/tracker";
import { legacy } from "../../legacy/client";
import { graffitiMode } from "../../legacy/graffiti-mode";
import { PAINT_BELOW, PAINT_HALF, PAINT_UP, inPaintZone } from "../../legacy/paint";
import type { GraffitiStroke, GraffitiTool } from "../../legacy/types";
import { MAX_STROKE_POINTS } from "../../legacy/types";
import { WORLD_H, WORLD_W, terrainAt } from "../world";
import { sfx } from "../audio/sfx";
import { NO_INK_LAYER, toonMaterial } from "./toon";
import { wearOver } from "./concrete-grain";
import type { WearLayer } from "./wear";
import { fadedSlots, paintHostAt } from "./scenery";

/**
 * Graffiti (Legacy): paint anywhere in the park. In graffiti mode the game
 * stands still and the camera orbits the skater; a drag on the screen is cast
 * onto whatever is under the finger (floor, bowls, walls, ramps, rails, the
 * pipe…) and laid there as a ribbon of paint that follows the surface.
 *
 * Every stroke is kept on the park server (see legacy/client).
 */

/** Paint floats this far off the surface. */
const LIFT = 0.1;
/** Two samples further apart than this (or turning a sharp corner) start a new piece: the line jumped surfaces. */
const JUMP = 4;
const SHARP = Math.cos((70 * Math.PI) / 180);
/** New samples every this many screen pixels along a drag. */
const SAMPLE_PX = 3;
/** Ground ray-march step (world units) and how far it looks. */
const MARCH_STEP = 0.6;
const MARCH_FAR = 700;
/** The terrain stays between these heights (the deep end's floor, the highest hump). */
const TERRAIN_TOP = 56;
const TERRAIN_BOTTOM = -64;
/** Orbit camera limits. */
const ORBIT_MIN = 6;
const ORBIT_MAX = 160;
const PITCH_MIN = 0.04;
const PITCH_MAX = 1.5;
/** A moderator's camera (see `free`): it also looks up from below (the ceiling), and flies with WASD / Q E. */
const FREE_PITCH_MIN = -1.45;
const FREE_ORBIT_MIN = 2;
const FREE_SPEED = 140;
const FLY_KEYS: Record<string, [number, number, number]> = {
  KeyW: [1, 0, 0],
  KeyS: [-1, 0, 0],
  KeyD: [0, 1, 0],
  KeyA: [0, -1, 0],
  KeyE: [0, 0, 1],
  Space: [0, 0, 1],
  KeyQ: [0, 0, -1],
  KeyC: [0, 0, -1],
};

/** Across the line (u), the paint's coverage: hard-edged for a marker, soft and speckled for a spray can. */
export function alphaTexture(tool: GraffitiTool): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no 2d canvas");
  const img = ctx.createImageData(size, size);
  let seed = 7;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size;
      let a: number;
      if (tool === "marker") {
        const edge = Math.min(u, 1 - u);
        a = Math.min(1, edge / 0.06);
      } else {
        const d = (u - 0.5) / 0.26;
        a = Math.exp(-d * d);
        // Overspray: specks thinning toward the edges.
        if (rand() > a * 1.6) a *= 0.35;
        a = Math.min(1, a * 1.15);
      }
      const v = Math.round(a * 255);
      const i = (y * size + x) * 4;
      img.data[i] = v;
      img.data[i + 1] = v;
      img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.NoColorSpace;
  return texture;
}

/**
 * Each paint vertex carries the slot of the fadeable piece it was painted on (scenery.ts
 * paintHostAt), found once per stroke point and kept here: strokes don't change once painted, and
 * the one being painted only grows.
 */
const hostCache = new Map<string, number[]>();
function hostsOf(stroke: GraffitiStroke): number[] {
  const n = stroke.pts.length / 6;
  let hosts = hostCache.get(stroke.id);
  if (!hosts || hosts.length > n) {
    hosts = [];
    hostCache.set(stroke.id, hosts);
  }
  const pts = stroke.pts;
  for (let i = hosts.length; i < n; i++) {
    const k = i * 6;
    hosts.push(paintHostAt(pts[k]!, pts[k + 1]!, pts[k + 2]!, pts[k + 3]!, pts[k + 4]!, pts[k + 5]!));
  }
  return hosts;
}

function paintMaterial(tool: GraffitiTool): THREE.MeshToonMaterial {
  const material = toonMaterial(0xffffff, { vertexColors: true, transparent: true, side: THREE.DoubleSide });
  material.onBeforeCompile = (shader) => {
    // Paint on a piece that's see-through right now isn't drawn (it would hang in the air). The flag is a
    // plain vertex attribute set on the CPU (syncFade): no textures read in the vertex shader, which some
    // phones' GPUs don't handle.
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float hidden;\nvarying float vHidden;")
      .replace("#include <project_vertex>", "#include <project_vertex>\nvHidden = hidden;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vHidden;")
      .replace("void main() {", "void main() {\n  if (vHidden > 0.5) discard;");
  };
  material.alphaMap = alphaTexture(tool);
  // (the grime laid after it goes over it: concrete-grain.ts)
  wearOver(material);
  material.depthWrite = false;
  material.polygonOffset = true;
  material.polygonOffsetFactor = -2;
  material.polygonOffsetUnits = -4;
  return material;
}

interface RibbonData {
  positions: number[];
  normals: number[];
  colors: number[];
  uvs: number[];
  /** Slot of the fadeable piece under each vertex (0: none). */
  hosts: number[];
  indices: number[];
}

const tmpColor = new THREE.Color();

/** Across-the-line direction at point i (the same one used to measure reach while painting). */
function sideAt(pts: readonly THREE.Vector3[], normals: readonly THREE.Vector3[], i: number, a: number, b: number): THREE.Vector3 {
  const prev = pts[Math.max(a, i - 1)]!;
  const next = pts[Math.min(b - 1, i + 1)]!;
  const nrm = normals[i]!;
  const tangent = next.clone().sub(prev);
  const side = new THREE.Vector3().crossVectors(nrm, tangent);
  if (side.lengthSq() < 1e-8) side.crossVectors(nrm, new THREE.Vector3(1, 0, 0));
  if (side.lengthSq() < 1e-8) side.set(0, 0, 1);
  return side.normalize();
}

/**
 * Across-the-line direction for drawing, from the line's direction over about `span` either side of
 * point i (not just its neighbours): points painted close together turn sharply from one to the next,
 * and their sides swung the paint's edges out into thin spikes on curves.
 */
function smoothSideAt(pts: readonly THREE.Vector3[], normals: readonly THREE.Vector3[], i: number, a: number, b: number, span: number): THREE.Vector3 {
  const reach = (dir: number) => {
    let k = i;
    let d = 0;
    while (k + dir >= a && k + dir < b && d < span) {
      d += pts[k + dir]!.distanceTo(pts[k]!);
      k += dir;
    }
    return pts[k]!;
  };
  const tangent = reach(1).clone().sub(reach(-1));
  const nrm = normals[i]!;
  tangent.addScaledVector(nrm, -tangent.dot(nrm));
  if (tangent.lengthSq() < 1e-8) return sideAt(pts, normals, i, a, b);
  return new THREE.Vector3().crossVectors(nrm, tangent).normalize();
}

/** Along-the-surface direction from `from` toward `to`. */
function along(from: THREE.Vector3, to: THREE.Vector3, nrm: THREE.Vector3): THREE.Vector3 {
  const d = to.clone().sub(from);
  d.addScaledVector(nrm, -d.dot(nrm));
  if (d.lengthSq() < 1e-6) {
    // A dot: any direction along the surface.
    d.set(1, 0, 0).addScaledVector(nrm, -nrm.x);
    if (d.lengthSq() < 1e-6) d.set(0, 0, 1);
  }
  return d.normalize();
}

/** The pieces of a stroke: [first, end) point ranges between its breaks. */
function pieces(stroke: GraffitiStroke): [number, number][] {
  const n = stroke.pts.length / 6;
  const starts = [0, ...stroke.breaks.filter((b) => b > 0 && b < n), n];
  const out: [number, number][] = [];
  for (let s = 0; s < starts.length - 1; s++) out.push([starts[s] ?? 0, starts[s + 1] ?? n]);
  return out;
}

function strokePoints(stroke: GraffitiStroke): { pts: THREE.Vector3[]; normals: THREE.Vector3[] } {
  const pts: THREE.Vector3[] = [];
  const normals: THREE.Vector3[] = [];
  for (let k = 0; k < stroke.pts.length; k += 6) {
    pts.push(new THREE.Vector3(stroke.pts[k], stroke.pts[k + 1], stroke.pts[k + 2]));
    normals.push(new THREE.Vector3(stroke.pts[k + 3], stroke.pts[k + 4], stroke.pts[k + 5]).normalize());
  }
  return { pts, normals };
}

/**
 * Lays one stroke into `into` as ribbons over the surface, piece by piece. Each
 * side stops where the surface did when it was painted (reach), so paint never
 * hangs off an edge; the paint's soft edge is cut there, like real paint.
 */
function addRibbon(into: RibbonData, stroke: GraffitiStroke, lift: number): void {
  tmpColor.setStyle(stroke.color);
  const { pts, normals } = strokePoints(stroke);
  const hosts = hostsOf(stroke);
  const half = stroke.width / 2;
  const fadeEnds = stroke.tool === "spray";
  const all = pieces(stroke);
  const last = pts.length - 1;
  for (const [a, b] of all) {
    if (b - a < 1) continue;
    // Rows across the line: the points, plus a rounded end before the first and after the last
    // (only at the stroke's own ends: a piece that starts or stops at an edge stops square there).
    const rows: { p: THREE.Vector3; nrm: THREE.Vector3; side: THREE.Vector3; left: number; right: number; alpha: number; host: number }[] = [];
    for (let i = a; i < b; i++) {
      const left = Math.min(half, stroke.reach?.[i * 2] ?? half);
      const right = Math.min(half, stroke.reach?.[i * 2 + 1] ?? half);
      rows.push({ p: pts[i]!, nrm: normals[i]!, side: smoothSideAt(pts, normals, i, a, b, half), left, right, alpha: 1, host: hosts[i] ?? 0 });
    }
    const first = rows[0]!;
    const end = rows[rows.length - 1]!;
    const capStart = a === 0 ? Math.min(half, stroke.caps?.[0] ?? half) : 0;
    const capEnd = b - 1 === last ? Math.min(half, stroke.caps?.[1] ?? half) : 0;
    if (capStart > 0.01) {
      const dir = b - a > 1 ? along(pts[a + 1]!, first.p, first.nrm) : along(first.p, first.p, first.nrm);
      rows.unshift({ ...first, p: first.p.clone().addScaledVector(dir, capStart), alpha: fadeEnds ? 0 : 1 });
    }
    if (capEnd > 0.01) {
      const dir = b - a > 1 ? along(pts[b - 2]!, end.p, end.nrm) : along(end.p, end.p, end.nrm).negate();
      rows.push({ ...end, p: end.p.clone().addScaledVector(dir, capEnd), alpha: fadeEnds ? 0 : 1 });
    }

    const base = into.positions.length / 3;
    let dist = 0;
    // Each edge's last corner: on the inside of a curve tighter than the paint is wide, an edge would run
    // backwards and fold the paint over itself (a spike); there it waits where it was instead.
    const lastEdge: (THREE.Vector3 | null)[] = [null, null];
    rows.forEach((row, i) => {
      if (i > 0) dist += row.p.distanceTo(rows[i - 1]!.p);
      const lifted = row.p.clone().addScaledVector(row.nrm, lift);
      const ahead = i > 0 ? row.p.clone().sub(rows[i - 1]!.p) : null;
      for (const sign of [-1, 1]) {
        const w = sign < 0 ? row.left : row.right;
        const corner = lifted.clone().addScaledVector(row.side, w * sign);
        const prev = lastEdge[sign < 0 ? 0 : 1];
        if (prev && ahead && corner.clone().sub(prev).dot(ahead) < 0) corner.copy(prev);
        lastEdge[sign < 0 ? 0 : 1] = corner;
        into.positions.push(corner.x, corner.y, corner.z);
        into.normals.push(row.nrm.x, row.nrm.y, row.nrm.z);
        into.colors.push(tmpColor.r, tmpColor.g, tmpColor.b, row.alpha);
        into.hosts.push(row.host);
        // Cut, not squeezed: a clipped side ends partway across the paint's profile.
        into.uvs.push(0.5 + (sign * w) / (2 * half), dist / Math.max(1, stroke.width * 3));
      }
      if (i > 0) {
        const v = base + i * 2;
        into.indices.push(v - 2, v, v - 1, v - 1, v, v + 1);
      }
    });
  }
}

/** How far off the surface the game lays its `layer`-th stroke (the draw order does the rest). */
const liftOf = (layer: number) => LIFT + (layer % 40) * 0.004;

/** `lifts`: how far off the surface each one goes (the export to Blender, which has no draw order). */
export function ribbonGeometry(strokes: readonly GraffitiStroke[], offset = 0, lifts?: readonly number[]): THREE.BufferGeometry {
  const data: RibbonData = { positions: [], normals: [], colors: [], uvs: [], hosts: [], indices: [] };
  strokes.forEach((s, i) => addRibbon(data, s, lifts?.[i] ?? liftOf(i + offset)));
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(data.positions, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(data.normals, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(data.colors, 4));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(data.uvs, 2));
  g.setAttribute("host", new THREE.Float32BufferAttribute(data.hosts, 1));
  g.setAttribute("hidden", new THREE.Float32BufferAttribute(new Float32Array(data.hosts.length), 1));
  g.setIndex(data.indices);
  g.computeBoundingSphere();
  return g;
}

interface Hit {
  p: THREE.Vector3;
  n: THREE.Vector3;
  ground: boolean;
  /** The mesh it's on (null on the ground). */
  obj: THREE.Object3D | null;
}

const r2 = (v: number) => Math.round(v * 100) / 100;

/** The floor's height (three space: x, z = park x, y). */
const groundAt = (x: number, z: number) => (x >= 0 && z >= 0 && x <= WORLD_W && z <= WORLD_H ? terrainAt(x, z) : 0);

function groundNormal(x: number, z: number): THREE.Vector3 {
  const e = 0.3;
  return new THREE.Vector3(groundAt(x - e, z) - groundAt(x + e, z), 2 * e, groundAt(x, z - e) - groundAt(x, z + e)).normalize();
}

/** Same surface if its normal is within this of the stroke's. */
const SAME_FACE = 0.8;

export interface GraffitiPainterOptions {
  scene: THREE.Scene;
  canvas: HTMLCanvasElement;
  camera: THREE.PerspectiveCamera;
  /** What can be painted on (besides the ground, which is found from the terrain). */
  targets: THREE.Object3D[];
  wear: WearLayer;
}

const segA = new THREE.Vector3();
const segB = new THREE.Vector3();
const segP = new THREE.Vector3();
const segLine = new THREE.Line3();

/** Strokes per batch. */
const CHUNK = 200;
interface Chunk {
  ids: string[];
  marker: THREE.Mesh;
  spray: THREE.Mesh;
}

export class GraffitiPainter {
  readonly group = new THREE.Group();
  private readonly materials: Record<GraffitiTool, THREE.MeshToonMaterial> = { marker: paintMaterial("marker"), spray: paintMaterial("spray") };
  /** The park's graffiti in batches, in painting order: a new or erased stroke rebuilds only its batch. */
  private chunks: Chunk[] = [];
  private chunkOf = new Map<string, Chunk>();
  private readonly live: THREE.Mesh;
  private strokes: GraffitiStroke[] = [];
  private active = false;
  private readonly raycaster = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  // Orbit camera.
  private readonly pivot = new THREE.Vector3();
  private dist = 40;
  private yaw = 0;
  private pitch = 0.6;
  // Pointers.
  private pointers = new Map<number, { x: number; y: number }>();
  private pinch: { d: number; mx: number; my: number } | null = null;
  /** `ink`: paint the line has used so far; `left`: what the can had when it started. */
  private drawing: { stroke: GraffitiStroke; lastX: number; lastY: number; last: Hit | null; hits: Hit[]; ink: number; left: number } | null = null;
  /** The skater's feet while painting: you only paint in the box round them (shown as a frame). */
  private readonly base = new THREE.Vector3();
  private readonly zone: THREE.LineSegments;
  private readonly probe = new THREE.Raycaster();
  private erasing: { lastX: number; lastY: number; last: Hit | null } | null = null;
  private orbiting: { x: number; y: number; pan: boolean } | null = null;
  /** This session's strokes, newest last (for undo). */
  private mine: string[] = [];
  private unsubscribe: (() => void)[] = [];
  /** Fly keys held (moderators), and when the camera last moved. */
  private flying = new Set<string>();
  private lastFly = 0;

  /**
   * A logged-in moderator (at /admin) paints and erases anywhere: no box round the skater, and a free
   * camera (any height, looking up too, flying with WASD and Q / E) to reach the whole park, ceiling included.
   */
  private get free(): boolean {
    return legacy.get().admin;
  }

  constructor(private readonly opts: GraffitiPainterOptions) {
    const box = new THREE.BoxGeometry(PAINT_HALF * 2, PAINT_UP + PAINT_BELOW, PAINT_HALF * 2);
    box.translate(0, (PAINT_UP - PAINT_BELOW) / 2, 0);
    this.zone = new THREE.LineSegments(new THREE.EdgesGeometry(box), new THREE.LineBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.85, depthTest: false }));
    this.zone.layers.set(NO_INK_LAYER);
    this.zone.renderOrder = 4;
    this.zone.visible = false;
    this.group.add(this.zone);
    this.live = this.paintMesh("marker");
    // (the line being painted shows over everything already there)
    this.live.renderOrder = 3;
    this.group.name = "graffiti";
    this.raycaster.layers.enableAll();
    this.unsubscribe.push(legacy.onStrokes((list) => this.setStrokes(list)));
    this.unsubscribe.push(
      graffitiMode.onCommand((command) => {
        if (command === "undo") this.undo();
        else if (command === "askClear") graffitiMode.askClear(this.inBox().length);
        else this.clearView();
      }),
    );
    const c = opts.canvas;
    c.addEventListener("pointerdown", this.onDown);
    c.addEventListener("pointermove", this.onMove);
    c.addEventListener("pointerup", this.onUp);
    c.addEventListener("pointercancel", this.onUp);
    c.addEventListener("wheel", this.onWheel, { passive: false });
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.onBlur);
  }

  private onKeyDown = (event: KeyboardEvent) => {
    if (!this.active || !this.free || !(event.code in FLY_KEYS)) return;
    const target = event.target as HTMLElement | null;
    if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;
    event.preventDefault();
    this.flying.add(event.code);
  };
  private onKeyUp = (event: KeyboardEvent) => {
    this.flying.delete(event.code);
  };
  private onBlur = () => this.flying.clear();

  private paintMesh(tool: GraffitiTool): THREE.Mesh {
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.materials[tool]);
    mesh.layers.set(NO_INK_LAYER);
    mesh.renderOrder = 2;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    this.group.add(mesh);
    return mesh;
  }

  private setStrokes(list: GraffitiStroke[]): void {
    this.strokes = list;
    const byId = new Map(list.map((s) => [s.id, s]));
    const dirty = new Set<Chunk>();
    // Gone (erased, or the park reloaded without them).
    for (const chunk of this.chunks) {
      const kept = chunk.ids.filter((id) => byId.has(id));
      if (kept.length === chunk.ids.length) continue;
      for (const id of chunk.ids) if (!byId.has(id)) this.chunkOf.delete(id);
      chunk.ids = kept;
      dirty.add(chunk);
    }
    // New ones go on top, into the newest batch while it has room.
    for (const s of list) {
      if (this.chunkOf.has(s.id)) continue;
      let chunk = this.chunks.at(-1);
      if (!chunk || chunk.ids.length >= CHUNK) {
        chunk = { ids: [], marker: this.paintMesh("marker"), spray: this.paintMesh("spray") };
        this.chunks.push(chunk);
      }
      chunk.ids.push(s.id);
      this.chunkOf.set(s.id, chunk);
      dirty.add(chunk);
    }
    for (const chunk of dirty) {
      const strokes = chunk.ids.map((id) => byId.get(id)!).sort((a, b) => a.at - b.at);
      const layer = this.chunks.indexOf(chunk) * CHUNK;
      for (const tool of ["marker", "spray"] as const) {
        chunk[tool].geometry.dispose();
        chunk[tool].geometry = ribbonGeometry(
          strokes.filter((s) => s.tool === tool),
          layer,
        );
      }
    }
    // Empty batches go; the rest draw oldest first, so newer paint covers older.
    this.chunks = this.chunks.filter((chunk) => {
      if (chunk.ids.length > 0) return true;
      for (const mesh of [chunk.marker, chunk.spray]) {
        mesh.geometry.dispose();
        this.group.remove(mesh);
      }
      return false;
    });
    this.chunks.forEach((chunk, i) => {
      chunk.marker.renderOrder = 2 + i * 0.001;
      chunk.spray.renderOrder = 2 + i * 0.001 + 0.0005;
    });
  }

  /** Hides the paint on pieces that are see-through right now (call each frame, after the fade check). */
  syncFade(): void {
    const { slots, version } = fadedSlots();
    const meshes = [this.live, ...this.chunks.flatMap((c) => [c.marker, c.spray])];
    for (const mesh of meshes) {
      const g = mesh.geometry;
      if (g.userData.fadeSeen === version) continue;
      g.userData.fadeSeen = version;
      const host = g.getAttribute("host") as THREE.BufferAttribute | undefined;
      const hidden = g.getAttribute("hidden") as THREE.BufferAttribute | undefined;
      if (!host || !hidden) continue;
      const h = host.array;
      const out = hidden.array;
      let changed = false;
      for (let i = 0; i < h.length; i++) {
        const v = slots[h[i]!] ? 1 : 0;
        if (out[i] !== v) {
          out[i] = v;
          changed = true;
        }
      }
      if (changed) hidden.needsUpdate = true;
    }
  }

  // --- Mode -------------------------------------------------------------------

  /** Into graffiti mode: the camera starts where it is, orbiting the skater. */
  /** `pivot`: where the camera orbits (over the skater); `feet`: the skater's base (the paint zone's floor). */
  enter(pivot: THREE.Vector3, feet: THREE.Vector3): void {
    this.active = true;
    this.pivot.copy(pivot);
    this.base.copy(feet);
    this.zone.position.copy(feet);
    this.zone.visible = !this.free;
    this.lastFly = performance.now();
    const off = this.opts.camera.position.clone().sub(pivot);
    this.dist = Math.min(70, Math.max(ORBIT_MIN, off.length()));
    this.yaw = Math.atan2(off.z, off.x);
    this.pitch = Math.min(PITCH_MAX, Math.max(PITCH_MIN, Math.asin(Math.min(1, Math.max(-1, off.y / (off.length() || 1))))));
  }

  exit(): void {
    this.active = false;
    this.zone.visible = false;
    graffitiMode.askClear(null);
    this.flying.clear();
    this.cancel();
    this.pointers.clear();
    this.pinch = null;
  }

  /** Puts the camera on its orbit (call each frame while in graffiti mode). */
  updateCamera(): void {
    const cam = this.opts.camera;
    // A moderator flies the camera's centre: W S along the view, A D across it, E / Space up, Q / C down.
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.lastFly) / 1000);
    this.lastFly = now;
    this.zone.visible = this.active && !this.free;
    if (this.free && this.flying.size) {
      let ahead = 0;
      let side = 0;
      let up = 0;
      for (const code of this.flying) {
        const [a, b, c] = FLY_KEYS[code] ?? [0, 0, 0];
        ahead += a;
        side += b;
        up += c;
      }
      const step = FREE_SPEED * dt * (this.dist > 60 ? this.dist / 60 : 1);
      // (the camera sits at yaw round the centre, so ahead is the other way)
      this.pivot.x += (-Math.cos(this.yaw) * ahead + Math.sin(this.yaw) * side) * step;
      this.pivot.z += (-Math.sin(this.yaw) * ahead - Math.cos(this.yaw) * side) * step;
      this.pivot.y += up * step;
      this.pivot.x = Math.min(WORLD_W + 40, Math.max(-40, this.pivot.x));
      this.pivot.z = Math.min(WORLD_H + 40, Math.max(-40, this.pivot.z));
      this.pivot.y = Math.min(400, Math.max(-80, this.pivot.y));
    }
    const cp = Math.cos(this.pitch);
    cam.position.set(this.pivot.x + Math.cos(this.yaw) * cp * this.dist, this.pivot.y + Math.sin(this.pitch) * this.dist, this.pivot.z + Math.sin(this.yaw) * cp * this.dist);
    cam.lookAt(this.pivot);
    cam.updateMatrixWorld();
  }

  // --- Picking ----------------------------------------------------------------

  private visible(object: THREE.Object3D): boolean {
    for (let o: THREE.Object3D | null = object; o; o = o.parent) if (!o.visible) return false;
    return true;
  }

  /** What's under a screen point: position and surface normal (facing the camera). */
  private hitAt(clientX: number, clientY: number): Hit | null {
    const rect = this.opts.canvas.getBoundingClientRect();
    this.ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    const cam = this.opts.camera;
    this.raycaster.setFromCamera(this.ndc, cam);
    this.raycaster.camera = cam;
    const ray = this.raycaster.ray;
    let best: Hit | null = null;
    let bestT = MARCH_FAR;
    const hits = this.raycaster.intersectObjects(this.opts.targets, true);
    for (const h of hits) {
      const obj = h.object as THREE.Mesh;
      if (!(obj as THREE.Mesh).isMesh || !h.face || !this.visible(obj)) continue;
      const material = obj.material as THREE.Material | THREE.Material[];
      const mat = Array.isArray(material) ? material[0] : material;
      // See-through things that aren't there right now (an open shell, glass) aren't painted.
      if (mat && mat.transparent && mat.opacity < 0.5) continue;
      const n = h.face.normal.clone();
      const m = obj.matrixWorld.clone();
      if ((obj as THREE.InstancedMesh).isInstancedMesh && h.instanceId !== undefined) {
        const im = new THREE.Matrix4();
        (obj as THREE.InstancedMesh).getMatrixAt(h.instanceId, im);
        m.multiply(im);
      }
      n.transformDirection(m);
      if (n.dot(ray.direction) > 0) n.negate();
      best = { p: h.point.clone(), n, ground: false, obj };
      bestT = h.distance;
      break;
    }
    // The floor and bowls, from the terrain itself (faster and smoother than its mesh).
    const o = ray.origin;
    const d = ray.direction;
    // Only where the ray is within the terrain's height range; steps shrink as it nears the surface.
    let t = d.y < 0 ? Math.max(0, (TERRAIN_TOP - o.y) / d.y) : 0;
    const end = Math.min(bestT, d.y < 0 ? (TERRAIN_BOTTOM - o.y) / d.y : MARCH_FAR);
    let prevT = t;
    for (; t < end; ) {
      const x = o.x + d.x * t;
      const y = o.y + d.y * t;
      const z = o.z + d.z * t;
      const h = groundAt(x, z);
      if (y <= h) {
        let lo = prevT;
        let hi = t;
        for (let k = 0; k < 10; k++) {
          const mid = (lo + hi) / 2;
          if (o.y + d.y * mid <= groundAt(o.x + d.x * mid, o.z + d.z * mid)) hi = mid;
          else lo = mid;
        }
        const px = o.x + d.x * hi;
        const pz = o.z + d.z * hi;
        const n = groundNormal(px, pz);
        if (n.dot(d) > 0) n.negate();
        return { p: new THREE.Vector3(px, groundAt(px, pz), pz), n, ground: true, obj: null };
      }
      prevT = t;
      t += Math.min(3, Math.max(MARCH_STEP, (y - h) * 0.5));
    }
    return best;
  }

  // --- Strokes ----------------------------------------------------------------

  private push(stroke: GraffitiStroke, hit: Hit, prev: Hit | null, hits: Hit[]): void {
    const n = stroke.pts.length / 6;
    if (n >= MAX_STROKE_POINTS) return;
    let broke = false;
    // Back in after leaving the paint zone (or the can's edge): a new piece.
    if (!prev && n > 0) {
      broke = true;
      stroke.breaks.push(n);
    } else if (prev) {
      broke = hit.p.distanceTo(prev.p) > Math.max(JUMP, stroke.width * 2.5) || hit.n.dot(prev.n) < SHARP;
      if (broke) stroke.breaks.push(n);
    }
    stroke.pts.push(r2(hit.p.x), r2(hit.p.y), r2(hit.p.z), r2(hit.n.x), r2(hit.n.y), r2(hit.n.z));
    const half = stroke.width / 2;
    (stroke.reach ??= []).push(r2(half), r2(half));
    hits.push(hit);
    // The point before now knows which way the line goes there: measure its sides.
    if (n > 0) this.measure(stroke, hits, n - 1, broke ? n : n + 1);
  }

  /** Is there still the same surface at q (a point beside the stroke on its surface)? */
  private present(hit: Hit, q: THREE.Vector3, n: THREE.Vector3): boolean {
    if (hit.ground || !hit.obj) {
      return Math.abs(q.y - groundAt(q.x, q.z)) < 0.4 && groundNormal(q.x, q.z).dot(n) > SAME_FACE;
    }
    const probe = this.probe;
    probe.layers.enableAll();
    probe.set(q.clone().addScaledVector(n, 0.4), n.clone().negate());
    probe.near = 0;
    probe.far = 0.9;
    const found = probe.intersectObject(hit.obj, false)[0];
    if (!found?.face) return false;
    const fn = found.face.normal.clone().transformDirection(hit.obj.matrixWorld);
    return Math.abs(fn.dot(n)) > SAME_FACE;
  }

  /** How far the surface goes from p along dir, up to max (a few probes). */
  private reachAlong(hit: Hit, p: THREE.Vector3, n: THREE.Vector3, dir: THREE.Vector3, max: number): number {
    const q = new THREE.Vector3();
    if (this.present(hit, q.copy(p).addScaledVector(dir, max), n)) return max;
    let lo = 0;
    let hi = max;
    for (let k = 0; k < 4; k++) {
      const mid = (lo + hi) / 2;
      if (this.present(hit, q.copy(p).addScaledVector(dir, mid), n)) lo = mid;
      else hi = mid;
    }
    return lo;
  }

  /** Measures point i's reach to each side (its piece runs to b). */
  private measure(stroke: GraffitiStroke, hits: Hit[], i: number, b: number): void {
    const hit = hits[i];
    if (!hit || !stroke.reach) return;
    const a = [0, ...stroke.breaks].filter((s) => s <= i).pop() ?? 0;
    const lo = Math.max(a, i - 1);
    const hi = Math.min(b - 1, i + 1);
    const { pts, normals } = strokePoints({ ...stroke, pts: stroke.pts.slice(lo * 6, (hi + 1) * 6) });
    const side = sideAt(pts, normals, i - lo, 0, pts.length);
    const p = pts[i - lo]!;
    const n = normals[i - lo]!;
    const half = stroke.width / 2;
    stroke.reach[i * 2] = r2(this.reachAlong(hit, p, n, side.clone().negate(), half));
    stroke.reach[i * 2 + 1] = r2(this.reachAlong(hit, p, n, side, half));
  }

  /** At the end of a stroke: the last point's sides, and how far its rounded ends can go. */
  private finish(stroke: GraffitiStroke, hits: Hit[]): void {
    const n = stroke.pts.length / 6;
    if (n === 0) return;
    this.measure(stroke, hits, n - 1, n);
    const { pts, normals } = strokePoints(stroke);
    const half = stroke.width / 2;
    const first = pts[0]!;
    const last = pts[n - 1]!;
    const firstEnd = stroke.breaks.find((x) => x > 0) ?? n;
    const lastStart = stroke.breaks.filter((x) => x < n).pop() ?? 0;
    const startDir = firstEnd > 1 ? along(pts[1]!, first, normals[0]!) : along(first, first, normals[0]!);
    const endDir = n - lastStart > 1 ? along(pts[n - 2]!, last, normals[n - 1]!) : startDir.clone().negate();
    stroke.caps = [
      r2(hits[0] ? this.reachAlong(hits[0], first, normals[0]!, startDir, half) : half),
      r2(hits[n - 1] ? this.reachAlong(hits[n - 1]!, last, normals[n - 1]!, endDir, half) : half),
    ];
  }

  private redrawLive(): void {
    const d = this.drawing;
    this.live.geometry.dispose();
    this.live.geometry = d && d.stroke.pts.length >= 6 ? ribbonGeometry([d.stroke], this.strokes.length) : new THREE.BufferGeometry();
    if (d) this.live.material = this.materials[d.stroke.tool];
  }

  /** Samples along the drag from the last point to (x, y), every few pixels. */
  private follow(x: number, y: number, each: (hit: Hit) => void, from: { lastX: number; lastY: number }): void {
    const dx = x - from.lastX;
    const dy = y - from.lastY;
    const len = Math.hypot(dx, dy);
    if (len < SAMPLE_PX) return;
    const steps = Math.min(40, Math.ceil(len / SAMPLE_PX));
    for (let i = 1; i <= steps; i++) {
      const hit = this.hitAt(from.lastX + (dx * i) / steps, from.lastY + (dy * i) / steps);
      if (hit) each(hit);
    }
    from.lastX = x;
    from.lastY = y;
  }

  private sprayOff(): void {
    sfx.setSampleLoop("sprayFine", 0);
    sfx.setSampleLoop("sprayMid", 0);
  }

  private commit(): void {
    this.sprayOff();
    const d = this.drawing;
    this.drawing = null;
    if (!d) return;
    const stroke = d.stroke;
    if (stroke.pts.length === 6) {
      // A tap: a dot.
      stroke.pts.push(...stroke.pts.slice(0, 6));
      stroke.reach?.push(...stroke.reach.slice(0, 2));
      if (d.hits[0]) d.hits.push(d.hits[0]);
    }
    const tap = stroke.pts.length === 12 && stroke.pts.slice(0, 6).every((v, i) => v === stroke.pts[i + 6]);
    this.finish(stroke, d.hits);
    if (tap && stroke.reach) stroke.reach.splice(0, 2, stroke.reach[2] ?? 0, stroke.reach[3] ?? 0);
    if (stroke.pts.length >= 12) {
      legacy.addStroke(stroke);
      // New paint covers the marks under it (the ones laid after go over it).
      this.opts.wear.cover(stroke.pts, stroke.width, stroke.tool, stroke.breaks);
      // (a quest step: the rat's "paint something")
      quests.action("paint");
      this.mine.push(stroke.id);
    }
    this.redrawLive();
  }

  private cancel(): void {
    this.sprayOff();
    this.drawing = null;
    this.erasing = null;
    this.orbiting = null;
    this.redrawLive();
  }

  /** Tapped a graffiti with the report tool: the piece (its painter's strokes around there). */
  private reportAt(hit: Hit): void {
    const touched = this.touching(hit, 1.5).filter((s) => !legacy.isMine(s));
    const top = touched.at(-1);
    if (!top) {
      graffitiMode.pickToReport(null);
      return;
    }
    // The rest of that painter's piece: their strokes within a few metres.
    const near = 45 ** 2;
    const ids = this.strokes
      .filter((s) => s.author === top.author && s.pts.length >= 3)
      .filter((s) => {
        for (let i = 0; i < s.pts.length; i += 6) {
          const dx = (s.pts[i] ?? 0) - hit.p.x;
          const dy = (s.pts[i + 1] ?? 0) - hit.p.y;
          const dz = (s.pts[i + 2] ?? 0) - hit.p.z;
          if (dx * dx + dy * dy + dz * dz < near) return true;
        }
        return false;
      })
      .map((s) => s.id)
      .slice(-50);
    graffitiMode.pickToReport({ target: top.author, ids, spot: { x: hit.p.x, y: hit.p.z } });
  }

  /** The strokes touching a spot (within r, plus their width). */
  private touching(hit: Hit, r: number): GraffitiStroke[] {
    const out: GraffitiStroke[] = [];
    for (const s of this.strokes) {
      const reach = (r + s.width / 2) ** 2;
      const touches = pieces(s).some(([a, b]) => {
        for (let i = a; i < b; i++) {
          const j = Math.min(i + 1, b - 1);
          segA.set(s.pts[i * 6]!, s.pts[i * 6 + 1]!, s.pts[i * 6 + 2]!);
          segB.set(s.pts[j * 6]!, s.pts[j * 6 + 1]!, s.pts[j * 6 + 2]!);
          if (segLine.set(segA, segB).closestPointToPoint(hit.p, true, segP).distanceToSquared(hit.p) < reach) return true;
        }
        return false;
      });
      if (touches) out.push(s);
    }
    return out;
  }

  /** Erases every stroke touching the spot (and scrubs the floor's wear there). */
  private eraseAt(hit: Hit, prev: Hit | null): void {
    const r = 1.5;
    const ids: string[] = [];
    for (const s of this.strokes) {
      const reach = (r + s.width / 2) ** 2;
      // Along the line, not only at its points (thinned strokes have long straight runs).
      const touches = pieces(s).some(([a, b]) => {
        for (let i = a; i < b; i++) {
          const j = Math.min(i + 1, b - 1);
          segA.set(s.pts[i * 6]!, s.pts[i * 6 + 1]!, s.pts[i * 6 + 2]!);
          segB.set(s.pts[j * 6]!, s.pts[j * 6 + 1]!, s.pts[j * 6 + 2]!);
          if (segLine.set(segA, segB).closestPointToPoint(hit.p, true, segP).distanceToSquared(hit.p) < reach) return true;
        }
        return false;
      });
      if (touches) ids.push(s.id);
    }
    if (ids.length) legacy.erase(ids);
    if (hit.ground) this.opts.wear.scrub(hit.p.x, hit.p.z);
    else if (prev?.ground) this.opts.wear.scrub(0, 0, true);
  }

  private undo(): void {
    const id = this.mine.pop();
    if (id) legacy.erase([id]);
  }

  /**
   * Your graffiti in the box round you (the frame you paint in) and on screen: what "clean" erases.
   * A moderator (no box) gets what's in view and fairly near.
   */
  private inBox(): string[] {
    const cam = this.opts.camera;
    const v = new THREE.Vector3();
    const ids: string[] = [];
    const near = Math.max(80, this.dist * 2.2);
    for (const s of this.strokes) {
      if (!legacy.erasable(s)) continue;
      for (let i = 0; i < s.pts.length; i += 6) {
        v.set(s.pts[i] ?? 0, s.pts[i + 1] ?? 0, s.pts[i + 2] ?? 0);
        if (this.free ? v.distanceTo(cam.position) > near : !inPaintZone(v, this.base)) continue;
        v.project(cam);
        if (Math.abs(v.x) <= 1 && Math.abs(v.y) <= 1 && v.z < 1) {
          ids.push(s.id);
          break;
        }
      }
    }
    return ids;
  }

  /** Erases them (after the panel's "yes"). */
  private clearView(): void {
    graffitiMode.askClear(null);
    const ids = this.inBox();
    if (ids.length) legacy.erase(ids);
  }

  // --- Input ------------------------------------------------------------------

  private onDown = (event: PointerEvent) => {
    if (!this.active) return;
    event.preventDefault();
    this.opts.canvas.setPointerCapture(event.pointerId);
    this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (this.pointers.size === 2) {
      // Two fingers: pinch to zoom, drag to move around (whatever the tool).
      this.cancel();
      const [a, b] = [...this.pointers.values()];
      if (a && b) this.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
      return;
    }
    if (this.pointers.size > 2) return;
    const { action, color } = graffitiMode.get();
    const pan = event.button === 2 || event.shiftKey;
    if (action === "move" || pan || event.button === 1) {
      this.orbiting = { x: event.clientX, y: event.clientY, pan: pan || event.button === 1 };
      return;
    }
    const hit = this.hitAt(event.clientX, event.clientY);
    if (action === "report") {
      if (hit) this.reportAt(hit);
      return;
    }
    if (action === "erase") {
      this.erasing = { lastX: event.clientX, lastY: event.clientY, last: hit };
      if (hit) this.eraseAt(hit, null);
      return;
    }
    const brush = graffitiMode.brush();
    // An empty can paints nothing (the panel offers a new one): just its sputter.
    const left = legacy.paintLeft(color);
    if (left <= 0) {
      sfx.playSample("sprayOut");
      sfx.playSample("emptyCan", { delay: 0.25 });
      return;
    }
    // The spray hisses while the nozzle's held (markers are silent).
    if (brush.tool === "spray") sfx.setSampleLoop(brush.width <= 2.5 ? "sprayFine" : "sprayMid", 1);
    const stroke: GraffitiStroke = {
      id: `g-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      author: legacy.player,
      tool: brush.tool,
      color,
      width: brush.width,
      pts: [],
      breaks: [],
      at: Date.now(),
    };
    this.drawing = { stroke, lastX: event.clientX, lastY: event.clientY, last: null, hits: [], ink: 0, left };
    if (hit && (this.free || inPaintZone(hit.p, this.base))) {
      this.push(stroke, hit, null, this.drawing.hits);
      this.drawing.last = hit;
    }
    this.redrawLive();
  };

  private onMove = (event: PointerEvent) => {
    if (!this.active) return;
    const p = this.pointers.get(event.pointerId);
    if (!p) return;
    p.x = event.clientX;
    p.y = event.clientY;
    if (this.pinch && this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      if (!a || !b) return;
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      if (d > 0 && this.pinch.d > 0) this.dist = Math.min(ORBIT_MAX, Math.max(this.free ? FREE_ORBIT_MIN : ORBIT_MIN, (this.dist * this.pinch.d) / d));
      this.panBy(mx - this.pinch.mx, my - this.pinch.my);
      this.pinch = { d, mx, my };
      return;
    }
    if (this.orbiting) {
      const dx = event.clientX - this.orbiting.x;
      const dy = event.clientY - this.orbiting.y;
      this.orbiting.x = event.clientX;
      this.orbiting.y = event.clientY;
      if (this.orbiting.pan) this.panBy(dx, dy);
      else {
        this.yaw += dx * 0.006;
        this.pitch = Math.min(PITCH_MAX, Math.max(this.free ? FREE_PITCH_MIN : PITCH_MIN, this.pitch + dy * 0.005));
      }
      return;
    }
    const draw = this.drawing;
    if (draw) {
      this.follow(
        event.clientX,
        event.clientY,
        (hit) => {
          // Only round the skater: outside the box the line stops (and starts again when it's back in).
          if (!this.free && !inPaintZone(hit.p, this.base)) {
            draw.last = null;
            return;
          }
          // The can runs dry: no more line.
          const step = draw.last ? hit.p.distanceTo(draw.last.p) * draw.stroke.width : 0;
          if (draw.ink + step > draw.left) {
            if (draw.left >= 0) {
              this.sprayOff();
              sfx.playSample("sprayOut");
              sfx.playSample("emptyCan", { delay: 0.25 });
            }
            draw.left = -1;
            return;
          }
          draw.ink += step;
          this.push(draw.stroke, hit, draw.last, draw.hits);
          draw.last = hit;
        },
        draw,
      );
      this.redrawLive();
      return;
    }
    const erase = this.erasing;
    if (erase) {
      this.follow(
        event.clientX,
        event.clientY,
        (hit) => {
          this.eraseAt(hit, erase.last);
          erase.last = hit;
        },
        erase,
      );
    }
  };

  private onUp = (event: PointerEvent) => {
    if (!this.pointers.delete(event.pointerId)) return;
    if (this.pointers.size < 2) this.pinch = null;
    if (this.pointers.size > 0) return;
    if (this.drawing) this.commit();
    if (this.erasing) this.opts.wear.scrub(0, 0, true);
    this.erasing = null;
    this.orbiting = null;
  };

  private onWheel = (event: WheelEvent) => {
    if (!this.active) return;
    event.preventDefault();
    this.dist = Math.min(ORBIT_MAX, Math.max(this.free ? FREE_ORBIT_MIN : ORBIT_MIN, this.dist * Math.exp(event.deltaY * 0.0012)));
  };

  /** Slides the orbit's centre across the screen (drag with two fingers, the right button or shift). */
  private panBy(dx: number, dy: number): void {
    const scale = (this.dist * 2 * Math.tan((this.opts.camera.fov * Math.PI) / 360)) / Math.max(1, this.opts.canvas.clientHeight);
    // Along the floor: right of the view, and toward/away from it.
    const rx = Math.sin(this.yaw);
    const rz = -Math.cos(this.yaw);
    const fx = -Math.cos(this.yaw);
    const fz = -Math.sin(this.yaw);
    const k = scale / Math.max(0.35, Math.sin(this.pitch));
    this.pivot.x += -dx * scale * rx + dy * k * fx;
    this.pivot.z += -dx * scale * rz + dy * k * fz;
    this.pivot.x = Math.min(WORLD_W + 40, Math.max(-40, this.pivot.x));
    this.pivot.z = Math.min(WORLD_H + 40, Math.max(-40, this.pivot.z));
    // (a moderator's centre keeps its height: it can be up by the ceiling)
    if (this.free) return;
    const x = Math.min(WORLD_W, Math.max(0, this.pivot.x));
    const z = Math.min(WORLD_H, Math.max(0, this.pivot.z));
    this.pivot.y += (terrainAt(x, z) + 4 - this.pivot.y) * 0.5;
  }

  dispose(): void {
    const c = this.opts.canvas;
    c.removeEventListener("pointerdown", this.onDown);
    c.removeEventListener("pointermove", this.onMove);
    c.removeEventListener("pointerup", this.onUp);
    c.removeEventListener("pointercancel", this.onUp);
    c.removeEventListener("wheel", this.onWheel);
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("blur", this.onBlur);
    this.unsubscribe.forEach((u) => u());
    for (const m of Object.values(this.materials)) {
      m.alphaMap?.dispose();
      m.dispose();
    }
  }
}
