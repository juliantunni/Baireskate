import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { writePose, type SkaterRig } from "./skater3d";
import { MODEL_POSE } from "../poses";
import { toonMaterial } from "./toon";
import type { Fit } from "./outfit3d";
import { collectWrap } from "./outfit-wrap";
import { setupTail } from "./tail-physics";

/**
 * A rider made by hand in Blender (a .glb in metres, built on the mannequin: the guide "personajes 3D
 * hechos a mano"), turned into the game's rig so the same code poses it: the pieces root → body → head,
 * tail, frontLeg, backLeg, frontArm, backArm, each pivoting at its joint. Names may carry Blender's
 * ".001" and the head may be called "cabeza" (the tail "cola"); a missing tail is fine.
 *
 * Each piece's meshes keep exactly where they sit in the file at the standing pose: they're baked into
 * the game's pieces at the pose poseSkater gives standing still, so the animations turn them from
 * there just as they turn the code-built riders. Colours: the material's base colour (a plain texture
 * counts as its average colour), drawn with the game's toon material.
 *
 * Only for trying models (the /admin page): stored on this device (IndexedDB), and the game uses it
 * for your own rider when opened with ?pj.
 */

const UNITS_PER_METER = 15;

type Piece = "body" | "head" | "tail" | "frontLeg" | "backLeg" | "frontArm" | "backArm";
const PIECES: readonly Piece[] = ["body", "head", "tail", "frontLeg", "backLeg", "frontArm", "backArm"];
const ALIASES: Record<string, Piece | "root"> = {
  root: "root",
  raiz: "root",
  body: "body",
  cuerpo: "body",
  head: "head",
  cabeza: "head",
  tail: "tail",
  cola: "tail",
  frontleg: "frontLeg",
  backleg: "backLeg",
  frontarm: "frontArm",
  backarm: "backArm",
};
// (also "frontArm_cucaracha": a rider's name after the piece's, as in Personajes_SESH)
const pieceOf = (name: string) => {
  const base = name.replace(/[._]?\d{3,}$/, "").toLowerCase();
  return ALIASES[base] ?? ALIASES[base.split(/[_ ]/)[0]!] ?? null;
};

export interface RiderReport {
  /** Triangles in the rider (the board in the file not counted). */
  triangles: number;
  /** Height in metres, feet to the top. */
  height: number;
  /** Pieces the file has, and the ones it lacks (a missing tail is only a note). */
  found: string[];
  missing: string[];
  materials: number;
  /** Materials that use a texture (only its average colour is kept). */
  textured: number;
  bytes: number;
  /** Problems that keep it from loading, if any. */
  error: string | null;
}

export interface CustomRider {
  report: RiderReport;
  /** A new rig (each call its own copy, sharing the geometry). */
  build(): SkaterRig;
}

const average = new Map<unknown, THREE.Color>();

/** A texture's average colour (sRGB, as the game's colours are). */
function textureColor(tex: THREE.Texture): THREE.Color | null {
  const img = tex.image as CanvasImageSource & { width: number; height: number };
  if (!img || !img.width) return null;
  const hit = average.get(img);
  if (hit) return hit;
  const c = document.createElement("canvas");
  c.width = c.height = 8;
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, 8, 8);
  const d = ctx.getImageData(0, 0, 8, 8).data;
  let r = 0;
  let g = 0;
  let b = 0;
  for (let i = 0; i < d.length; i += 4) {
    r += d[i]!;
    g += d[i + 1]!;
    b += d[i + 2]!;
  }
  const n = d.length / 4;
  const color = new THREE.Color(r / n / 255, g / n / 255, b / n / 255);
  average.set(img, color);
  return color;
}

/** The game's colour for a file's material: glTF colours are linear, the game's are sRGB numbers. */
export function colorOf(m: THREE.Material): number {
  const std = m as THREE.MeshStandardMaterial;
  const base = std.color ? std.color.clone() : new THREE.Color(1, 1, 1);
  base.convertLinearToSRGB();
  if (std.map) {
    const t = textureColor(std.map);
    if (t) base.multiply(t);
  }
  return base.getHex();
}

export async function parseRider(data: ArrayBuffer, opts: { springyTail?: boolean; insect?: boolean } = {}): Promise<CustomRider> {
  // Colours as the game reads them (no colour management).
  THREE.ColorManagement.enabled = false;
  const gltf = await new GLTFLoader().parseAsync(data, "");
  const report: RiderReport = { triangles: 0, height: 0, found: [], missing: [], materials: 0, textured: 0, bytes: data.byteLength, error: null };
  // The scene with the rig (Blender files can carry more, like the mannequin's clothes scene).
  let root: THREE.Object3D | null = null;
  for (const s of gltf.scenes.length ? gltf.scenes : [gltf.scene]) {
    s.traverse((o) => {
      if (!root && pieceOf(o.name) === "root") root = o;
    });
    if (root) break;
  }
  const rootNode = root as THREE.Object3D | null;
  if (!rootNode) {
    report.error = "No encontré la pieza root.";
    return { report, build: () => { throw new Error(report.error!); } };
  }
  let top: THREE.Object3D = rootNode;
  while (top.parent) top = top.parent;
  top.updateMatrixWorld(true);

  const nodes = new Map<Piece, THREE.Object3D>();
  rootNode.traverse((o) => {
    const p = o === rootNode ? null : pieceOf(o.name);
    if (p && p !== "root" && !nodes.has(p)) nodes.set(p, o);
  });
  report.found = ["root", ...PIECES.filter((p) => nodes.has(p))];
  report.missing = PIECES.filter((p) => !nodes.has(p));
  const required = report.missing.filter((p) => p !== "tail");
  const mats = new Set<THREE.Material>();
  const box = new THREE.Box3();
  rootNode.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const g = o.geometry as THREE.BufferGeometry;
    report.triangles += (g.index ? g.index.count : g.attributes.position!.count) / 3;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) mats.add(m);
    box.expandByObject(o);
  });
  report.materials = mats.size;
  report.textured = [...mats].filter((m) => (m as THREE.MeshStandardMaterial).map).length;
  // From the root's level (the feet) to the top.
  const rootY = new THREE.Vector3().setFromMatrixPosition(rootNode.matrixWorld).y;
  report.height = box.isEmpty() ? 0 : box.max.y - Math.min(rootY, box.min.y);
  if (required.length) {
    report.error = `Faltan piezas: ${required.join(", ")}.`;
    return { report, build: () => { throw new Error(report.error!); } };
  }

  // The rig's space: the root's place and turn undone (its scale kept: it's the rider's size), in game units.
  const p = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  rootNode.matrixWorld.decompose(p, q, s);
  const toRig = new THREE.Matrix4().makeScale(UNITS_PER_METER, UNITS_PER_METER, UNITS_PER_METER).multiply(new THREE.Matrix4().compose(p, q, new THREE.Vector3(1, 1, 1)).invert());
  const inRig = (o: THREE.Object3D) => new THREE.Matrix4().multiplyMatrices(toRig, o.matrixWorld);
  const pivot = (o: THREE.Object3D) => new THREE.Vector3().setFromMatrixPosition(inRig(o));
  const pieceNodes = new Set(nodes.values());
  const materialCache = new Map<THREE.Material, THREE.Material>();
  const toon = (m: THREE.Material) => {
    let t = materialCache.get(m);
    if (!t) {
      t = toonMaterial(colorOf(m));
      materialCache.set(m, t);
    }
    return t;
  };

  /** A piece's own meshes (not the pieces hung under it), in its frame, with the game's material. */
  const contents = (node: THREE.Object3D): THREE.Object3D => {
    const own = new THREE.Group();
    if (node instanceof THREE.Mesh) own.add(new THREE.Mesh(node.geometry, node.material));
    for (const child of node.children) {
      if (pieceNodes.has(child)) continue;
      own.add(child.clone(true));
    }
    own.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      o.material = Array.isArray(o.material) ? o.material.map(toon) : toon(o.material);
      o.castShadow = true;
      o.receiveShadow = true;
    });
    return mergeByMaterial(own);
  };

  const build = (): SkaterRig => {
    const g = () => new THREE.Group();
    const rig: SkaterRig = { root: g(), body: g(), head: g(), tail: g(), frontLeg: g(), backLeg: g(), frontArm: g(), backArm: g() };
    rig.root.add(rig.body);
    for (const piece of PIECES) {
      if (piece === "body") continue;
      const node = nodes.get(piece);
      if (node) rig[piece].position.copy(pivot(node));
      rig.body.add(rig[piece]);
    }
    // The pose it's modelled in (MODEL_POSE: not "Parado" as it is now, which can change), then each piece's meshes put back
    // where they are in the file.
    writePose(rig, MODEL_POSE);
    rig.root.updateMatrixWorld(true);
    for (const piece of PIECES) {
      const node = nodes.get(piece);
      if (!node) continue;
      const own = contents(node);
      new THREE.Matrix4().copy(rig[piece].matrixWorld).invert().multiply(inRig(node)).decompose(own.position, own.quaternion, own.scale);
      rig[piece].add(own);
    }
    // (a springy tail, tail-physics.ts; not the cockroach's: its "tail" is the wing cases)
    if (opts.springyTail ?? true) setupTail(rig);
    if (opts.insect) markInsect(rig);
    fitClothes(rig);
    return rig;
  };
  return { report, build };
}

/**
 * A piece's meshes of the same material as one (a head modelled as forty tufts of fur is then a
 * handful of draws, not forty: it adds up with a park full of riders).
 */
function mergeByMaterial(own: THREE.Group): THREE.Group {
  own.updateMatrixWorld(true);
  const groups = new Map<THREE.Material, THREE.Mesh[]>();
  own.traverse((o) => {
    if (o instanceof THREE.Mesh && !Array.isArray(o.material)) groups.set(o.material, [...(groups.get(o.material) ?? []), o]);
  });
  if (![...groups.values()].some((g) => g.length > 1)) return own;
  const out = new THREE.Group();
  own.traverse((o) => {
    // (several materials on one mesh: as it is)
    if (o instanceof THREE.Mesh && Array.isArray(o.material)) {
      const m = new THREE.Mesh(o.geometry, o.material);
      o.matrixWorld.decompose(m.position, m.quaternion, m.scale);
      Object.assign(m, { castShadow: true, receiveShadow: true });
      out.add(m);
    }
  });
  for (const [material, meshes] of groups) {
    const geos = meshes.map((m) => {
      const src = m.geometry as THREE.BufferGeometry;
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", src.attributes.position!.clone());
      if (src.attributes.normal) g.setAttribute("normal", src.attributes.normal.clone());
      if (src.index) g.setIndex(src.index.clone());
      g.applyMatrix4(m.matrixWorld);
      return g;
    });
    const plain = geos.some((g) => !g.index || !g.attributes.normal) ? geos.map((g) => (g.index ? g.toNonIndexed() : g)) : geos;
    if (plain.some((g) => !g.attributes.normal)) plain.forEach((g) => g.computeVertexNormals());
    const merged = mergeGeometries(plain, false);
    if (!merged) return own;
    const mesh = new THREE.Mesh(merged, material);
    Object.assign(mesh, { castShadow: true, receiveShadow: true });
    out.add(mesh);
  }
  return out;
}

// ---- Where the clothes go on a model rider.

/** The code-built riders' limbs (skater3d frame): radius, and length from the joint to the foot's or paw's end. */
const REF = { leg: { r: 0.7, len: 3.05 }, arm: { r: 0.45, len: 2.75 } };

/** A piece's own vertices (not the pieces hung under it), in its frame. */
function pointsOf(rig: SkaterRig, piece: keyof SkaterRig): THREE.Vector3[] {
  const o = rig[piece];
  const inv = new THREE.Matrix4().copy(o.matrixWorld).invert();
  const others = new Set<THREE.Object3D>(PIECES.filter((p) => p !== piece).map((p) => rig[p]));
  const out: THREE.Vector3[] = [];
  const walk = (n: THREE.Object3D) => {
    if (others.has(n)) return;
    if (n instanceof THREE.Mesh && !n.userData.antenna) {
      const pos = (n.geometry as THREE.BufferGeometry).attributes.position!;
      const m = new THREE.Matrix4().multiplyMatrices(inv, n.matrixWorld);
      for (let i = 0; i < pos.count; i++) out.push(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(m));
    }
    n.children.forEach(walk);
  };
  o.children.forEach(walk);
  return out;
}

/** The cockroach, for its clothes: the antennae aren't skull, and its big feet stand flat under short legs. */
function markInsect(rig: SkaterRig): void {
  rig.root.updateMatrixWorld(true);
  const boxes: { mesh: THREE.Mesh; box: THREE.Box3 }[] = [];
  rig.head.traverse((o) => {
    if (o instanceof THREE.Mesh) boxes.push({ mesh: o, box: new THREE.Box3().setFromObject(o) });
  });
  // The skull: the piece that comes down lowest. The antennae start in its upper half and go well over it.
  const skull = boxes.reduce((a, b) => (b.box.min.y < a.box.min.y ? b : a), boxes[0]!).box;
  const middle = (skull.min.y + skull.max.y) / 2;
  for (const { mesh, box } of boxes) if (box.min.y > middle && box.max.y > skull.max.y + (skull.max.y - middle)) mesh.userData.antenna = true;
  rig.root.userData.flatFeet = true;
}

/** A direction in the rig's space, in a piece's frame (the rig standing as built). */
const dirIn = (o: THREE.Object3D, v: THREE.Vector3) => v.clone().applyQuaternion(o.getWorldQuaternion(new THREE.Quaternion()).invert()).normalize();

/**
 * A frame on a limb the clothes are built in as on the code-built riders: its -y down the limb (to the
 * foot or paw), x to the front (the toes), scaled so the code-built limb's length and girth are this one's.
 */
function limbFrame(rig: SkaterRig, piece: "frontLeg" | "backLeg" | "frontArm" | "backArm"): THREE.Group {
  const o = rig[piece];
  const pts = pointsOf(rig, piece);
  const ref = piece.endsWith("Leg") ? REF.leg : REF.arm;
  const c = pts.reduce((a, p) => a.add(p), new THREE.Vector3()).divideScalar(Math.max(1, pts.length));
  const down = c.lengthSq() > 1e-6 ? c.clone().normalize() : new THREE.Vector3(0, -1, 0);
  const len = Math.max(0.5, ...pts.map((p) => p.dot(down)));
  const radii = pts
    .filter((p) => {
      const t = p.dot(down) / len;
      return t > 0.25 && t < 0.65;
    })
    .map((p) => p.clone().addScaledVector(down, -p.dot(down)).length())
    .sort((a, b) => a - b);
  const r = radii.length ? radii[Math.floor(radii.length * 0.6)]! : ref.r;
  // The front: where the foot sticks out to (the rider's chest side, +z, if it doesn't).
  const end = pts.filter((p) => p.dot(down) > len * 0.8);
  const toe = end.reduce((a, p) => a.add(p.clone().addScaledVector(down, -p.dot(down))), new THREE.Vector3());
  let front = piece.endsWith("Leg") && toe.lengthSq() > 1e-4 ? toe.normalize() : dirIn(o, new THREE.Vector3(0, 0, 1));
  front = front.addScaledVector(down, -front.dot(down)).normalize();
  const up = down.clone().negate();
  const side = new THREE.Vector3().crossVectors(front, up);
  const f = new THREE.Group();
  f.name = "fit";
  f.matrix.makeBasis(front, up, side).scale(new THREE.Vector3(r / ref.r, len / ref.len, r / ref.r));
  f.matrix.decompose(f.position, f.quaternion, f.scale);
  f.userData.side = Math.sign(o.position.x) || 1;
  o.add(f);
  return f;
}

/** The widest a skull is, side to side, for its depth (the cats' round heads: 1.246). */
const SKULL_WIDTH = 1.25;

/** The skull on the head: a frame at its middle, x to where the face looks (the rider's chest side), y up. */
function headFrame(rig: SkaterRig): { frame: THREE.Group; r: number } {
  const o = rig.head;
  const pts = pointsOf(rig, "head");
  const front = dirIn(o, new THREE.Vector3(0, 0, 1));
  let up = dirIn(o, new THREE.Vector3(0, 1, 0));
  up = up.addScaledVector(front, -up.dot(front)).normalize();
  const side = new THREE.Vector3().crossVectors(front, up);
  const box = new THREE.Box3();
  for (const p of pts) box.expandByPoint(new THREE.Vector3(p.dot(front), p.dot(up), p.dot(side)));
  // As wide as the head side to side (less the cheeks' fur), sitting on its chin. Long fur sticking out
  // at the sides (a Persian's tufts) isn't skull: the width counts only up to what goes with the head's
  // depth, face to nape, or the hats would come out wider, higher up and flat.
  const width = Math.min(box.max.z - box.min.z, (box.max.x - box.min.x) * SKULL_WIDTH);
  const r = (width / 2) * 0.82;
  // (a touch up and back: the hats sit on the crown, over the big eyes)
  const at = new THREE.Vector3((box.min.x + box.max.x) / 2 - r * 0.12, box.min.y + r * (rig.root.userData.flatFeet ? 1.5 : 1.32), (box.min.z + box.max.z) / 2);
  const frame = new THREE.Group();
  frame.name = "fit";
  frame.matrix.makeBasis(front, up, side).setPosition(front.clone().multiplyScalar(at.x).addScaledVector(up, at.y).addScaledVector(side, at.z));
  frame.matrix.decompose(frame.position, frame.quaternion, frame.scale);
  o.add(frame);
  return { frame, r };
}

/** Measures a model rider for the clothes (outfit3d): the torso, the pelvis, the skull and a frame on each limb. */
function fitClothes(rig: SkaterRig): void {
  rig.root.updateMatrixWorld(true);
  const body = new THREE.Box3().setFromPoints(pointsOf(rig, "body"));
  const size = body.getSize(new THREE.Vector3()).multiplyScalar(0.5);
  const mid = body.getCenter(new THREE.Vector3());
  const rx = Math.max(0.5, size.x);
  const head = headFrame(rig);
  const frames = {
    frontLeg: limbFrame(rig, "frontLeg"),
    backLeg: limbFrame(rig, "backLeg"),
    frontArm: limbFrame(rig, "frontArm"),
    backArm: limbFrame(rig, "backArm"),
    head: head.frame,
  };
  const fit: Fit = {
    torso: { r: rx, y: mid.y, x: mid.x, z: mid.z, s: [1, size.y / rx, size.z / rx] },
    pelvis: { y: body.min.y + size.y * 0.42, z: mid.z, r: rx * 0.82, s: [1.05, 0.7, (size.z / rx) * 1.02] },
    skull: { r: head.r, x: 0, y: 0, sy: 1 },
    leg: REF.leg.r,
    arm: REF.arm.r,
    framed: true,
  };
  rig.root.userData.fit = fit;
  rig.root.userData.fitFrames = frames;
  rig.root.userData.wrap = collectWrap(rig, head);
}

// ---- The rider being tried, kept on this device.

const DB = "sesh-pj";
const STORE = "rider";

function db(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export interface StoredRider {
  name: string;
  data: ArrayBuffer;
}

export async function saveTestRider(rider: StoredRider | null): Promise<void> {
  const d = await db();
  await new Promise<void>((resolve, reject) => {
    const tx = d.transaction(STORE, "readwrite");
    if (rider) tx.objectStore(STORE).put(rider, "current");
    else tx.objectStore(STORE).delete("current");
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function loadTestRider(): Promise<StoredRider | null> {
  try {
    const d = await db();
    return await new Promise((resolve) => {
      const req = d.transaction(STORE).objectStore(STORE).get("current");
      req.onsuccess = () => resolve((req.result as StoredRider | undefined) ?? null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

/** The game's own rider, when opened with ?pj and a model is stored (null otherwise). */
export async function testRiderForGame(): Promise<CustomRider | null> {
  if (typeof window === "undefined" || !new URLSearchParams(window.location.search).has("pj")) return null;
  const stored = await loadTestRider();
  if (!stored) return null;
  try {
    const rider = await parseRider(stored.data);
    return rider.report.error ? null : rider;
  } catch {
    return null;
  }
}
