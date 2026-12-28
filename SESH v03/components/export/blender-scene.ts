import * as THREE from "three";
import type { GraffitiStroke, WearBase } from "@/lib/legacy/types";
import { OUTFIT_CATEGORIES } from "@/lib/outfit/types";
import { OUTFIT_ITEMS } from "@/lib/outfit/catalog";
import { NPCS } from "@/lib/quests/npc";
import { DEFAULT_BOARD } from "@/lib/legacy/types";
import { DEFAULT_KEYS, POSTURE_IDS, POSTURE_INFO, RIG_PIECES, type PieceId } from "@/lib/skate/poses";
import { CHARACTERS, type CharacterId } from "@/lib/skate/prefs";
import { buildBoardModel } from "@/lib/skate/render3d/board-model";
import { buildDrainPipe } from "@/lib/skate/render3d/drain-pipe";
import { buildFountains } from "@/lib/skate/render3d/fountains";
import { alphaTexture, ribbonGeometry } from "@/lib/skate/render3d/graffiti-paint";
import { mergeJoints } from "@/lib/skate/render3d/merge-static";
import { buildNpc, loadNpcModel } from "@/lib/skate/render3d/npc-models";
import { applyOutfit } from "@/lib/skate/render3d/outfit3d";
import { markerFont } from "@/lib/skate/render3d/podium-photo";
import { Puddles } from "@/lib/skate/render3d/puddles";
import { hasRiderModel, loadRiderModels } from "@/lib/skate/render3d/rider-models";
import { RIDER_SIZE_DEFAULT } from "@/lib/skate/render3d/rider-size";
import { buildBars, buildGround, buildObstacles, buildParkLamps, buildScenery, setCeilingVisible } from "@/lib/skate/render3d/scenery";
import { buildSeshBoard } from "@/lib/skate/render3d/sesh-board";
import { WALK_STANDOFF, boardOffset, buildSkater, carryBoard, poseSkater, type SkaterRig } from "@/lib/skate/render3d/skater3d";
import { strokeMark } from "@/lib/skate/render3d/wear";
import { GRIND_LINES, OUTSIDE, WORLD_H, WORLD_W, heightAt } from "@/lib/skate/world";
import { SESH_TIMES } from "@/lib/weekly";
import { boardBase, inputFor } from "../admin/pose-editor-panel";

/**
 * Everything a promo render needs, in one file for tools/blender/sesh_blender.py (which turns it into a
 * .blend with the game's look): the park as the game draws it, with production's graffiti and floor marks;
 * every rider with all the clothes, each piece in its joint's frame; and every posture, the board included.
 *
 * The file: "SESH", the header's length (u32), the header (JSON), then the buffers it points to. Lengths
 * in metres, Blender's axes (x, y, z up); colours as the game has them (sRGB numbers).
 */

const UNITS = 15;
/** The floor's marks are redrawn from their points: sharper than the game's own (3 pixels a unit). */
const WEAR_PX = 6;
/** The blur the obstacles see of the floor round about (concrete-grain.ts AROUND_BIAS: 7 mip levels of the game's 3 px). */
const AROUND_PX = 3 / 128;
/** Overlapping strokes, each this much over the one under it (units): Blender has no draw order. */
const LAYER = 0.005;

type Buf = { o: number; n: number; t: "f" | "u" | "b" };
/** Game axes (x, up, y) to Blender's (x, y, up), in metres. */
const TO_BLENDER = new THREE.Matrix4().makeRotationX(Math.PI / 2);
const TO_METRES = new THREE.Matrix4().makeScale(1 / UNITS, 1 / UNITS, 1 / UNITS).multiply(TO_BLENDER);

class Pack {
  private parts: Uint8Array[] = [];
  private size = 0;
  private images = new Map<unknown, number>();
  private mats = new Map<string, number>();
  readonly header = { images: [] as object[], materials: [] as object[], park: [] as object[], riders: [] as object[], items: [] as object[], postures: [] as object[], paint: {} as object, wear: {} as object, lines: [] as object[], world: [WORLD_W / UNITS, WORLD_H / UNITS, OUTSIDE / UNITS] };

  buf(a: Float32Array | Uint32Array | Uint8Array): Buf {
    const at = this.size;
    const bytes = new Uint8Array(a.buffer, a.byteOffset, a.byteLength).slice();
    this.parts.push(bytes);
    this.size += bytes.length;
    const pad = (4 - (this.size % 4)) % 4;
    if (pad) this.parts.push(new Uint8Array(pad));
    this.size += pad;
    return { o: at, n: a.length, t: a instanceof Float32Array ? "f" : a instanceof Uint32Array ? "u" : "b" };
  }

  async image(name: string, source: HTMLCanvasElement | HTMLImageElement, wrap: "repeat" | "mirror" | "clip", key: unknown = source): Promise<number> {
    const known = this.images.get(key);
    if (known !== undefined) return known;
    let canvas = source as HTMLCanvasElement;
    if (!(source instanceof HTMLCanvasElement)) {
      canvas = document.createElement("canvas");
      canvas.width = source.width;
      canvas.height = source.height;
      canvas.getContext("2d")!.drawImage(source, 0, 0);
    }
    const blob = await new Promise<Blob>((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error(`imagen ${name}`))), "image/png"));
    const i = this.header.images.length;
    this.images.set(key, i);
    this.header.images.push({ name, wrap, png: this.buf(new Uint8Array(await blob.arrayBuffer())) });
    return i;
  }

  async material(m: THREE.Material, floor: boolean, hint: string): Promise<number> {
    const toon = m as THREE.MeshToonMaterial;
    const map = toon.map;
    const grain = m.customProgramCacheKey() === "concrete-grain";
    const image = map ? await this.image(`${hint}_textura`, map.image as HTMLCanvasElement, map.wrapS === THREE.MirroredRepeatWrapping ? "mirror" : map.wrapS === THREE.RepeatWrapping ? "repeat" : "clip") : -1;
    const look = {
      lit: !(m as THREE.MeshBasicMaterial).isMeshBasicMaterial,
      color: toon.color ? toon.color.toArray() : [1, 1, 1],
      vertex: m.vertexColors,
      image,
      opacity: m.transparent ? m.opacity : 1,
      cutout: m.alphaTest,
      concrete: floor ? "floor" : grain ? "grain" : null,
    };
    const key = JSON.stringify(look);
    let i = this.mats.get(key);
    if (i === undefined) {
      i = this.header.materials.length;
      this.mats.set(key, i);
      this.header.materials.push(look);
    }
    return i;
  }

  /** A mesh's triangles, moved by `matrix`. */
  mesh(geometry: THREE.BufferGeometry, matrix: THREE.Matrix4, flipV: boolean) {
    const pos = geometry.getAttribute("position");
    let nor = geometry.getAttribute("normal");
    if (!nor) {
      geometry = geometry.clone();
      geometry.computeVertexNormals();
      nor = geometry.getAttribute("normal");
    }
    const uv = geometry.getAttribute("uv");
    const color = geometry.getAttribute("color");
    const n = pos.count;
    const p = new Float32Array(n * 3);
    const q = new Float32Array(n * 3);
    const v = new THREE.Vector3();
    const nm = new THREE.Matrix3().getNormalMatrix(matrix);
    for (let i = 0; i < n; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(matrix).toArray(p, i * 3);
      v.fromBufferAttribute(nor, i).applyMatrix3(nm).normalize().toArray(q, i * 3);
    }
    const src = geometry.index;
    const index = new Uint32Array(src ? src.count : n);
    for (let i = 0; i < index.length; i++) index[i] = src ? src.getX(i) : i;
    // (mirrored: the triangles turned back the right way round)
    if (matrix.determinant() < 0) for (let i = 0; i < index.length; i += 3) [index[i], index[i + 1]] = [index[i + 1]!, index[i]!];
    const out: Record<string, Buf> = { p: this.buf(p), n: this.buf(q), i: this.buf(index) };
    if (uv) {
      const t = new Float32Array(n * 2);
      for (let i = 0; i < n; i++) t.set([uv.getX(i), flipV ? 1 - uv.getY(i) : uv.getY(i)], i * 2);
      out.uv = this.buf(t);
    }
    if (color) {
      const c = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) c.set([color.getX(i), color.getY(i), color.getZ(i), color.itemSize === 4 ? color.getW(i) : 1], i * 4);
      out.c = this.buf(c);
    }
    return out;
  }

  blob(): Blob {
    let json = new TextEncoder().encode(JSON.stringify(this.header));
    const pad = (4 - (json.length % 4)) % 4;
    if (pad) json = new TextEncoder().encode(JSON.stringify(this.header) + " ".repeat(pad));
    const head = new Uint8Array(8);
    head.set(new TextEncoder().encode("SESH"));
    new DataView(head.buffer).setUint32(4, json.length, true);
    return new Blob([head, json, ...this.parts] as BlobPart[], { type: "application/octet-stream" });
  }
}

const flips = (m: THREE.Material) => (m as THREE.MeshToonMaterial).map?.flipY === false;

/** One of the park's groups, mesh by mesh. */
async function addPark(pack: Pack, group: string, root: THREE.Object3D, floor = false): Promise<void> {
  root.updateMatrixWorld(true);
  const list: { mesh: THREE.Mesh; matrix: THREE.Matrix4; material: THREE.Material; geometry: THREE.BufferGeometry }[] = [];
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    // (hidden: the stand-ins the see-through check casts rays at)
    if (!mesh.isMesh || !mesh.visible || (mesh.material as THREE.ShaderMaterial).isShaderMaterial) return;
    const inst = mesh as THREE.InstancedMesh;
    const add = (matrix: THREE.Matrix4) => {
      if (!Array.isArray(mesh.material)) return void list.push({ mesh, matrix, material: mesh.material, geometry: mesh.geometry });
      // (a material for each side: the cardboard sign)
      for (const part of mesh.geometry.groups) {
        const material = mesh.material[part.materialIndex ?? 0];
        const index = mesh.geometry.index;
        if (!material || !index) continue;
        const geometry = mesh.geometry.clone();
        geometry.setIndex(Array.from({ length: part.count }, (_, k) => index.getX(part.start + k)));
        list.push({ mesh, matrix, material, geometry });
      }
    };
    if (inst.isInstancedMesh)
      for (let k = 0; k < inst.count; k++) {
        const m = new THREE.Matrix4();
        inst.getMatrixAt(k, m);
        add(m.premultiply(mesh.matrixWorld));
      }
    else add(mesh.matrixWorld);
  });
  for (const { mesh, matrix, material, geometry } of list) {
    pack.header.park.push({
      group,
      name: mesh.name || group,
      // (seen only by the sun: the deck's shade down the bowls)
      shadowOnly: material.colorWrite === false,
      cast: mesh.castShadow,
      ink: mesh.layers.mask === 1,
      material: await pack.material(material, floor, group),
      mesh: pack.mesh(geometry, TO_METRES.clone().multiply(matrix), flips(material)),
    });
  }
}

/** Each stroke's layer: one over whatever's already painted where it goes. */
function layers(strokes: readonly GraffitiStroke[]): number[] {
  const top = new Map<number, number>();
  const cell = (x: number, y: number, z: number) => (Math.floor(x) + 100) * 4e6 + (Math.floor(z) + 100) * 2000 + Math.floor(y) + 200;
  return strokes.map((s) => {
    const r = s.width / 2;
    const cells = new Set<number>();
    const lay = (x: number, y: number, z: number) => {
      for (let dx = -r; dx <= r + 0.99; dx += 1) for (let dz = -r; dz <= r + 0.99; dz += 1) for (let dy = -r; dy <= r + 0.99; dy += 1) cells.add(cell(x + Math.min(dx, r), y + Math.min(dy, r), z + Math.min(dz, r)));
    };
    for (let i = 0; i < s.pts.length; i += 6) {
      const [x, y, z] = [s.pts[i]!, s.pts[i + 1]!, s.pts[i + 2]!];
      const next = i + 6 < s.pts.length && !s.breaks.includes(i / 6 + 1) ? [s.pts[i + 6]!, s.pts[i + 7]!, s.pts[i + 8]!] : [x, y, z];
      const steps = Math.max(1, Math.ceil(Math.hypot(next[0]! - x, next[1]! - y, next[2]! - z)));
      for (let k = 0; k < steps; k++) lay(x + ((next[0]! - x) * k) / steps, y + ((next[1]! - y) * k) / steps, z + ((next[2]! - z) * k) / steps);
    }
    let layer = 0;
    for (const c of cells) layer = Math.max(layer, (top.get(c) ?? -1) + 1);
    for (const c of cells) top.set(c, layer);
    return layer;
  });
}

async function addPaint(pack: Pack, all: readonly GraffitiStroke[]): Promise<void> {
  const strokes = [...all].sort((a, b) => a.at - b.at);
  const layer = layers(strokes);
  const paint: Record<string, object> = {};
  for (const tool of ["marker", "spray"] as const) {
    const mine = strokes.map((s, i) => ({ s, lift: 0.1 + layer[i]! * LAYER })).filter(({ s }) => s.tool === tool);
    if (!mine.length) continue;
    const g = ribbonGeometry(mine.map((m) => m.s), 0, mine.map((m) => m.lift));
    const tex = alphaTexture(tool);
    paint[tool] = { image: await pack.image(`graffiti_${tool}`, tex.image as HTMLCanvasElement, "repeat"), mesh: pack.mesh(g, TO_METRES, false), strokes: mine.length };
  }
  pack.header.paint = { ...paint, layers: Math.max(0, ...layer) + 1 };
}

async function addWear(pack: Pack, wear: WearBase): Promise<void> {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(WORLD_W * WEAR_PX);
  canvas.height = Math.round(WORLD_H * WEAR_PX);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  if (wear.base) {
    const img = new Image();
    img.src = wear.base;
    await img.decode();
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  }
  for (const m of wear.marks) strokeMark(ctx, m, WEAR_PX, 0, 0);
  const small = document.createElement("canvas");
  small.width = Math.round(WORLD_W * AROUND_PX);
  small.height = Math.round(WORLD_H * AROUND_PX);
  const sctx = small.getContext("2d")!;
  sctx.imageSmoothingQuality = "high";
  sctx.drawImage(canvas, 0, 0, small.width, small.height);
  const grain = await new THREE.ImageLoader().loadAsync("/concrete.png");
  pack.header.wear = {
    marks: wear.marks.length,
    image: await pack.image("piso_marcas", canvas, "clip"),
    around: await pack.image("piso_mugre_alrededor", small, "clip"),
    concrete: await pack.image("cemento_grano", grain, "repeat"),
  };
}

const STILL = inputFor("stand", false, 0);

/** Which joint a mesh hangs from. */
function jointOf(rig: SkaterRig, o: THREE.Object3D): PieceId | null {
  const torso = rig.body.userData.torso as THREE.Object3D | undefined;
  for (let p: THREE.Object3D | null = o; p; p = p.parent) {
    if (p === torso) return "torso";
    for (const piece of RIG_PIECES) if (rig[piece] === p) return piece;
  }
  return null;
}

async function addRider(pack: Pack, kind: CharacterId, name: string): Promise<void> {
  const rig = buildSkater(kind);
  poseSkater(rig, STILL, 0, 1);
  const torso = rig.body.userData.torso as THREE.Object3D;
  const joints = Object.fromEntries([...RIG_PIECES.map((p) => [p, rig[p]] as const), ["torso", torso] as const]) as Record<PieceId, THREE.Object3D>;
  // Where each joint sits in its parent before any posture (metres at the rider's size in the park).
  const k = RIDER_SIZE_DEFAULT / UNITS;
  const rest = Object.fromEntries(
    Object.entries(joints).map(([p, o]) => {
      const v = p === "torso" ? new THREE.Vector3(0, torso.userData.hip as number, 0) : (o.userData.rest as THREE.Vector3);
      return [p, v.toArray().map((x) => x * k)];
    }),
  );
  // The springy tail's chain, in the tail's frame.
  const bones: number[][] = [];
  rig.tail.updateMatrixWorld(true);
  const tailInv = rig.tail.matrixWorld.clone().invert();
  rig.tail.traverse((o) => {
    if ((o as THREE.Bone).isBone) bones.push(new THREE.Vector3().setFromMatrixPosition(tailInv.clone().multiply(o.matrixWorld)).multiplyScalar(k).toArray());
  });
  const size = new THREE.Matrix4().makeScale(k, k, k);
  const part = async (mesh: THREE.Mesh) => {
    const joint = jointOf(rig, mesh);
    if (!joint) return null;
    const local = joints[joint].matrixWorld.clone().invert().multiply(mesh.matrixWorld);
    const g = mesh.geometry as THREE.BufferGeometry;
    const skin = (mesh as THREE.SkinnedMesh).isSkinnedMesh
      ? { index: pack.buf(new Uint32Array(g.getAttribute("skinIndex").array)), weight: pack.buf(new Float32Array(g.getAttribute("skinWeight").array)) }
      : null;
    return { joint, material: await pack.material(mesh.material as THREE.Material, false, kind), mesh: pack.mesh(g, size.clone().multiply(local), false), ...(skin ? { skin } : {}) };
  };
  const partsOf = async (roots: readonly THREE.Object3D[], skip: ReadonlySet<THREE.Object3D> = new Set()) => {
    rig.root.updateMatrixWorld(true);
    const meshes: THREE.Mesh[] = [];
    const walk = (o: THREE.Object3D) => {
      if (skip.has(o)) return;
      if ((o as THREE.Mesh).isMesh && o.visible) meshes.push(o as THREE.Mesh);
      o.children.forEach(walk);
    };
    roots.forEach(walk);
    const out: object[] = [];
    for (const m of meshes) {
      const p = await part(m);
      if (p) out.push(p);
    }
    return out;
  };
  const worn = () => (rig.root.userData.outfit as { added: THREE.Object3D[] } | undefined)?.added ?? [];
  const body = await partsOf([rig.root], new Set([rig.head]));
  const head = await partsOf([rig.head]);
  // The head with its fur pressed down, as it is under a hat.
  const anyHat = OUTFIT_ITEMS.find((i) => i.category === "gorra")!;
  const own = new Set<THREE.BufferGeometry>();
  rig.head.traverse((o) => (o as THREE.Mesh).isMesh && own.add((o as THREE.Mesh).geometry));
  applyOutfit(rig, kind, { gorra: anyHat.id }, true);
  let pressed = false;
  const hatOn = new Set(worn());
  const check = (o: THREE.Object3D) => {
    if (hatOn.has(o)) return;
    if ((o as THREE.Mesh).isMesh && !own.has((o as THREE.Mesh).geometry)) pressed = true;
    o.children.forEach(check);
  };
  check(rig.head);
  const headUnderHat = pressed ? await partsOf([rig.head], hatOn) : null;
  // Every piece of clothing. Trousers are cut for what goes with them: the waist for the top's hem
  // (none, short, long), the legs for the shoes.
  const clothes: { item: string; part: string; tops?: string[]; shoes?: string[]; parts: object[] }[] = [];
  const tops = OUTFIT_ITEMS.filter((i) => i.category === "remera");
  const shoes = OUTFIT_ITEMS.filter((i) => i.category === "zapas");
  const longTop = (style: string) => style === "puffer" || style === "hoodie";
  const topCuts = [[], tops.filter((t) => !longTop(t.style)), tops.filter((t) => longTop(t.style))];
  const shoeCuts = [[], ...[...new Set(shoes.map((s) => s.style))].map((style) => shoes.filter((s) => s.style === style))];
  const legs = new Set<THREE.Object3D>([rig.frontLeg, rig.backLeg]);
  const onLeg = (o: THREE.Object3D) => {
    for (let p: THREE.Object3D | null = o; p; p = p.parent) if (legs.has(p)) return true;
    return false;
  };
  for (const item of OUTFIT_ITEMS) {
    if (item.category !== "pantalon") {
      applyOutfit(rig, kind, { [item.category]: item.id }, true);
      clothes.push({ item: item.id, part: "all", parts: await partsOf(worn()) });
      continue;
    }
    // (what the trousers alone add: the worn pieces less the top's and the shoes')
    const count = (o: object) => {
      applyOutfit(rig, kind, o, true);
      return worn().length;
    };
    for (const cut of topCuts) {
      const top = cut[0]?.id;
      count({ pantalon: item.id, ...(top ? { remera: top } : {}) });
      clothes.push({ item: item.id, part: "waist", tops: cut.map((t) => t.id), parts: await partsOf(worn().slice(0, 3).filter((o) => !onLeg(o))) });
    }
    for (const cut of shoeCuts) {
      const shoe = cut[0]?.id;
      count({ pantalon: item.id, ...(shoe ? { zapas: shoe } : {}) });
      clothes.push({ item: item.id, part: "legs", shoes: cut.map((s) => s.id), parts: await partsOf(worn().slice(0, 3).filter(onLeg)) });
    }
  }
  applyOutfit(rig, kind, {}, true);
  pack.header.riders.push({ id: kind, name, rest, tail: bones, body, head, headUnderHat, clothes });
}

/** The board's own frame when it's under the rider standing, and every posture as the game shows it. */
async function addPostures(pack: Pack): Promise<void> {
  const S = RIDER_SIZE_DEFAULT;
  const BOARD = 0.85 * S;
  const rig = buildSkater("gato_negro");
  const board = new THREE.Object3D();
  board.scale.setScalar(BOARD);
  board.rotation.order = "YXZ";
  const place = (o: THREE.Object3D) => {
    o.updateMatrix();
    const p = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    o.matrix.decompose(p, q, s);
    return { p: p.multiplyScalar(1 / UNITS).toArray(), q: q.toArray() };
  };
  for (const id of POSTURE_IDS) {
    const input = inputFor(id, false, 0, DEFAULT_KEYS);
    const base = boardBase(input);
    const ride = (input.grind ? (/slide/i.test(input.grind) ? 1.3 : 1.8) : 1.8) * BOARD;
    // (engine3d updateSkater: the same sums, for a rider at 0, 0 facing +x)
    const yaw = input.heading + (input.stall === "noseblunt" ? -Math.PI : 0) + (base.yaw ?? 0);
    // (the editor lowers a grind's board by hand; the engine does it with `ride`)
    const lift = (input.grind ? 0 : base.lift) * S;
    const riderLift = (input.grind ? 0 : input.stall === "invert" ? 0 : input.stall === "tail" || input.stall === "blunt" ? base.lift : base.lift * 0.4) * S;
    const along = base.along * S;
    const at = { x: Math.cos(yaw) * along, y: Math.sin(yaw) * along };
    if (input.walking) {
      poseSkater(rig, { ...input, z: 0, lift: 0 }, WALK_STANDOFF * S, S);
      carryBoard(board, 0, 0, 0, 0, input.pushClock, S);
      boardOffset(rig, board, false);
    } else {
      const deck = (3 - 1.2 + (ride / BOARD - 1.3)) * BOARD;
      poseSkater(rig, { ...input, x: at.x, y: at.y, lift: riderLift }, deck, S);
      board.position.set(at.x, ride + lift, at.y);
      board.rotation.set(0, -yaw, 0);
      board.rotateX(base.roll);
      if (base.pitch !== 0) board.rotateZ(base.pitch * 0.32);
      boardOffset(rig, board, false, input.stall === "noseblunt");
      if (id === "bail") {
        board.rotation.set(Math.PI, 0, 0);
        board.position.set(0, 1, 0);
      }
    }
    const torso = rig.body.userData.torso as THREE.Object3D;
    const joints: Record<string, object> = {};
    for (const piece of [...RIG_PIECES, "torso"] as const) {
      const o = piece === "torso" ? torso : rig[piece];
      const rest = piece === "torso" ? new THREE.Vector3(0, torso.userData.hip as number, 0) : (o.userData.rest as THREE.Vector3);
      joints[piece] = { r: [o.rotation.x, o.rotation.y, o.rotation.z], p: o.position.clone().sub(rest).multiplyScalar(S / UNITS).toArray(), s: o.scale.toArray() };
    }
    pack.header.postures.push({ id, name: POSTURE_INFO[id].name, rider: place(rig.root), board: place(board), joints });
  }
  const model = buildBoardModel(DEFAULT_BOARD);
  model.group.updateMatrixWorld(true);
  const parts: object[] = [];
  const meshes: THREE.Mesh[] = [];
  model.group.traverse((o) => void ((o as THREE.Mesh).isMesh && meshes.push(o as THREE.Mesh)));
  const size = new THREE.Matrix4().makeScale(BOARD / UNITS, BOARD / UNITS, BOARD / UNITS);
  for (const m of meshes) {
    const mat = m.material as THREE.MeshToonMaterial;
    parts.push({ joint: "board", material: await pack.material(mat, false, "tabla"), mesh: pack.mesh(m.geometry, size.clone().multiply(m.matrixWorld), flips(mat)) });
  }
  (pack.header as unknown as { board: object[] }).board = parts;
}

export async function blenderScene(progress: (text: string) => void): Promise<Blob> {
  // The game's colours as written, as in the engine.
  THREE.ColorManagement.enabled = false;
  progress("Bajando el park de producción…");
  const res = await fetch("/export/parque");
  const live = (await res.json()) as { strokes: GraffitiStroke[]; wear: WearBase; error?: string };
  if (!res.ok) throw new Error(live.error ?? String(res.status));
  await Promise.all([loadRiderModels(), ...NPCS.map((n) => loadNpcModel(n.id))]);
  const missing = CHARACTERS.filter((c) => hasRiderModel(c.id) && !buildSkater(c.id).root.userData.wrap);
  if (missing.length) throw new Error(`no cargó el modelo de ${missing.map((c) => c.id).join(", ")}`);
  const pack = new Pack();
  progress("Armando el park…");
  setCeilingVisible(true);
  await addPark(pack, "Piso y bowls", buildGround(), true);
  await addPark(pack, "Obstaculos", buildObstacles());
  await addPark(pack, "Barandas y copings", buildBars());
  const scenery = buildScenery();
  const ceiling = scenery.getObjectByName("ceiling");
  ceiling?.removeFromParent();
  await addPark(pack, "Entorno", scenery);
  if (ceiling) await addPark(pack, "Autopista", ceiling);
  await addPark(pack, "Bebederos y canio", buildFountains());
  await addPark(pack, "Bebederos y canio", buildDrainPipe());
  await addPark(pack, "Bebederos y canio", new Puddles().group);
  if (SESH_TIMES.length) {
    // (written once its font is in: until then the sign comes out in another hand)
    await document.fonts.load(`40px ${markerFont()}`, "PRÓXIMA").catch(() => null);
    const sign = buildSeshBoard(markerFont());
    await new Promise((r) => setTimeout(r, 200));
    await addPark(pack, "Cartel", sign.group);
  }
  const lamps = buildParkLamps();
  lamps.visible = true;
  await addPark(pack, "Luces de noche", lamps);
  for (const def of NPCS) {
    const npc = buildNpc(def.id);
    mergeJoints(npc.root, [npc.body, npc.head, ...(npc.joints ?? [])]);
    for (const o of [npc.root, npc.prop]) {
      if (!o) continue;
      // (Diógenes' barrel is behind him and to his left; the rest leave their things where they stand)
      const aside = o === npc.prop && def.id === "diogenes";
      const [c, k] = [Math.cos(def.heading), Math.sin(def.heading)];
      const [x, y] = aside ? [def.x - c * 7 + k * 5, def.y - k * 7 - c * 5] : [def.x, def.y];
      o.position.set(x, heightAt(x, y), y);
      o.rotation.y = -def.heading + (aside ? Math.PI / 2 : 0);
      await addPark(pack, `NPC ${def.id}`, o);
    }
  }
  progress("Graffitis y marcas del piso…");
  await addPaint(pack, live.strokes);
  await addWear(pack, live.wear);
  pack.header.lines = GRIND_LINES.map((l) => ({ id: l.id, kind: l.kind, a: [l.ax / UNITS, -l.ay / UNITS, l.h / UNITS], b: [l.bx / UNITS, -l.by / UNITS, l.hb / UNITS] }));
  pack.header.items = OUTFIT_CATEGORIES.flatMap((c) => OUTFIT_ITEMS.filter((i) => i.category === c).map((i) => ({ id: i.id, category: c, name: i.name })));
  for (const c of CHARACTERS.filter((x) => hasRiderModel(x.id))) {
    progress(`Personaje: ${c.name}…`);
    await new Promise((r) => setTimeout(r));
    await addRider(pack, c.id, c.name);
  }
  await addPostures(pack);
  return pack.blob();
}
