import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { poseSkater, type SkaterPoseInput, type SkaterRig } from "./skater3d";
import { toonMaterial } from "./toon";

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
const STILL: SkaterPoseInput = { x: 0, y: 0, z: 0, heading: 0, switchStance: false, crouch: 0, pushing: false, pushClock: 0, lean: 0, grabbing: false, airborne: false, bail: null, lift: 0, speed: 0, ticTac: false, stall: null, time: 0 };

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
const pieceOf = (name: string) => ALIASES[name.replace(/[._]?\d{3,}$/, "").toLowerCase()] ?? null;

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
function colorOf(m: THREE.Material): number {
  const std = m as THREE.MeshStandardMaterial;
  const base = std.color ? std.color.clone() : new THREE.Color(1, 1, 1);
  base.convertLinearToSRGB();
  if (std.map) {
    const t = textureColor(std.map);
    if (t) base.multiply(t);
  }
  return base.getHex();
}

export async function parseRider(data: ArrayBuffer): Promise<CustomRider> {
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
    return own;
  };

  const rest = {
    frontLeg: pivot(nodes.get("frontLeg")!),
    backLeg: pivot(nodes.get("backLeg")!),
  };

  const build = (): SkaterRig => {
    const g = () => new THREE.Group();
    const rig: SkaterRig = { root: g(), body: g(), head: g(), tail: g(), frontLeg: g(), backLeg: g(), frontArm: g(), backArm: g(), legRest: { front: rest.frontLeg.clone(), back: rest.backLeg.clone() } };
    rig.root.add(rig.body);
    for (const piece of PIECES) {
      if (piece === "body") continue;
      const node = nodes.get(piece);
      if (node) rig[piece].position.copy(pivot(node));
      rig.body.add(rig[piece]);
    }
    // The standing pose's turns, then each piece's meshes put back where they are in the file.
    poseSkater(rig, STILL, 0, 1);
    rig.root.updateMatrixWorld(true);
    for (const piece of PIECES) {
      const node = nodes.get(piece);
      if (!node) continue;
      const own = contents(node);
      new THREE.Matrix4().copy(rig[piece].matrixWorld).invert().multiply(inRig(node)).decompose(own.position, own.quaternion, own.scale);
      rig[piece].add(own);
    }
    return rig;
  };
  return { report, build };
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
