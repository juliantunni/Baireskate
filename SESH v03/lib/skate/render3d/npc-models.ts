import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { NpcId } from "../../quests/types";
import { colorOf } from "./custom-rider";
import { buildDiogenes, buildMoscaNpc, buildPalomaNpc, buildProfe, finishNpc, lightUp, moscaBackpack, type NpcRig } from "./npc3d";
import { RIDER_SIZE } from "./rider-size";
import { toonMaterial } from "./toon";

/**
 * The park's regulars made in Blender (public/models/npc/<id>.glb): metres, on the floor, facing +z, with the
 * riders' pieces (root → body → head, frontArm, backArm, frontLeg, backLeg), standing as they stand in the
 * park: the file's pose is kept. Pieces may carry the model's name ("body_rata"); what stays on the floor when
 * they turn (the rat's "latas") hangs from the root. Plain colours; a see-through material (alpha under 1) stays see-through.
 * One without a file, or whose file doesn't come, is the code-built one (npc3d.ts).
 */
type Built = NpcRig & { prop?: THREE.Group };

const UNITS_PER_METER = 15;
const FILES: Partial<Record<NpcId, string>> = { christian: "/models/npc/christian.glb", mosca: "/models/npc/mosca.glb", rata: "/models/npc/rata.glb", diogenes: "/models/npc/diogenes.glb" };
/** As big as the cats (Julián, 28-dic): built at their height, drawn at their size. */
const CAT_SIZED: ReadonlySet<NpcId> = new Set(["rata", "mosca"]);
// (the rat is only Julián's model: no code-built one, ever; until it's in, nothing is seen)
const CODE: Partial<Record<NpcId, () => Built>> = { christian: buildProfe, mosca: buildMoscaNpc, paloma: buildPalomaNpc, diogenes: buildDiogenes };

/** Nothing seen: one whose model isn't in (and has no other). */
function unseenNpc(): Built {
  const root = new THREE.Group();
  const body = new THREE.Group();
  const head = new THREE.Group();
  body.add(head);
  root.add(body);
  root.visible = false;
  return { root, body, head, still: true };
}

/** A piece of the model: "body", or with its name after it ("body_mosca"). */
function pieceOf(model: THREE.Object3D, piece: string): THREE.Group | undefined {
  let found: THREE.Object3D | undefined;
  model.traverse((o) => {
    if (!found && (o.name === piece || o.name.startsWith(`${piece}_`))) found = o;
  });
  return found as THREE.Group | undefined;
}

const scenes = new Map<NpcId, THREE.Object3D>();
const loads = new Map<NpcId, Promise<void>>();
const settled = new Set<NpcId>();

/** Whether they can be built as they should look (nothing on its way). */
export const npcReady = (id: NpcId) => !FILES[id] || settled.has(id);

export function loadNpcModel(id: NpcId): Promise<void> {
  const url = FILES[id];
  if (!url) return Promise.resolve();
  let going = loads.get(id);
  if (!going) {
    going = (async () => {
      try {
        const res = await fetch(url);
        if (!res.ok) throw new Error(String(res.status));
        const { scene } = await new GLTFLoader().parseAsync(await res.arrayBuffer(), "");
        if (pieceOf(scene, "body") && pieceOf(scene, "head")) scenes.set(id, scene);
      } catch {
        // The code-built one stands in.
      }
      settled.add(id);
    })();
    loads.set(id, going);
  }
  return going;
}

export function buildNpc(id: NpcId): Built {
  const scene = scenes.get(id);
  const size = CAT_SIZED.has(id) ? RIDER_SIZE : 1;
  if (!scene) return { ...(CODE[id] ?? unseenNpc)(), size };
  // (the regulars face +x; the file, +z)
  const model = scene.clone(true);
  model.rotation.y = Math.PI / 2;
  model.scale.setScalar(UNITS_PER_METER);
  const toon = new Map<THREE.Material, THREE.Material>();
  const look = (m: THREE.Material) => {
    let t = toon.get(m);
    if (!t) {
      const color = colorOf(m);
      t = m.transparent ? new THREE.MeshBasicMaterial({ color, transparent: true, opacity: m.opacity, depthWrite: false, side: THREE.DoubleSide }) : toonMaterial(color);
      toon.set(m, t);
    }
    return t;
  };
  model.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    // (its own copy: the engine bakes the pieces together and drops them)
    o.geometry = o.geometry.clone();
    o.material = Array.isArray(o.material) ? o.material.map(look) : look(o.material);
  });
  // (on the floor, whatever height the file was left at)
  model.updateMatrixWorld(true);
  model.position.y = -new THREE.Box3().setFromObject(model).min.y;
  const root = new THREE.Group();
  root.add(model);
  finishNpc(root);
  const body = pieceOf(model, "body")!;
  const head = pieceOf(model, "head")!;
  // (the rat's: it hangs down behind and sways)
  const tail = pieceOf(model, "tail");
  // Its spray cans: on their own, turned and sized like the rat, but still when it turns.
  const cans = pieceOf(model, "latas");
  let prop = id === "mosca" ? moscaBackpack() : undefined;
  if (cans) {
    const holder = new THREE.Group();
    holder.rotation.copy(model.rotation);
    holder.scale.copy(model.scale);
    holder.add(cans);
    prop = new THREE.Group();
    prop.add(holder);
  }
  const ember = id === "mosca" ? (model.getObjectByName("brasa_mosca") as THREE.Mesh | undefined) : undefined;
  // (lit: always bright, and left on its own, for the smoke to come out of)
  if (ember) ember.material = new THREE.MeshBasicMaterial({ color: 0xe8261e });
  // (the turn first, then the nod)
  head.rotation.order = "YXZ";
  const smoke = ember ? lightUp(root, ember) : undefined;
  return {
    root,
    body,
    head,
    // Christian, in his folding chair: chair and body are one piece, the head apart.
    seated: id === "christian",
    // Diógenes, lying on the floor: he doesn't move (Julián, 28-dic).
    still: id === "diogenes",
    size,
    ...(prop ? { prop } : {}),
    ...(tail ? { joints: [tail] } : {}),
    // A slow nod, as they breathe (animateNpc).
    tick: (t) => {
      head.rotation.x = Math.sin(t * 0.7) * 0.04;
      if (tail) tail.rotation.y = Math.sin(t * 2.4) * 0.12;
      smoke?.(t);
    },
  };
}
