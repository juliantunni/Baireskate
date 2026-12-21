import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { OUTFIT_ITEMS, type OutfitItem } from "@/lib/outfit/catalog";
import { colorOf } from "./custom-rider";

/**
 * Clothes made by hand in Blender (a catalog item with `model`), instead of the ones outfit-wrap.ts
 * moulds on its own. How to make one (guide for Julián):
 *
 * - Model it on the cat in the scene Personajes_SESH (Maniqui.blend), the cat standing as it is there
 *   (its root at the origin: move the cat there, or copy it, while you model). Metres, as the cats.
 * - One object per body part, its name saying which: body (or cuerpo), head (cabeza), frontArm,
 *   backArm, frontLeg, backLeg, tail (cola), e.g. "campera_body", "manga_frontArm". Each moves with
 *   its part. An object whose name says none goes on the body.
 * - Plain colours (the material's base colour; a texture counts as its average colour), as the cats.
 * - Export only the clothes (Selected Objects), glTF Binary (.glb), +Y up, to
 *   public/models/ropa/<name>.glb. One per cat if their shapes need it: <name>_gato_negro.glb,
 *   <name>_gato_gris.glb, <name>_gato_blanco.glb (the plain <name>.glb is for the ones without their own).
 * - In lib/outfit/catalog.ts the item gets `model: "<name>"`: it replaces the moulded one.
 *
 * Every item with a model is loaded with the riders (loadRiderModels), so dressing stays instant.
 */

export type ModelPart = "body" | "head" | "tail" | "frontLeg" | "backLeg" | "frontArm" | "backArm";
/** A garment's meshes per part, in the game's units, still in the rider's space as modelled
 * (outfit-wrap puts each in its part's frame at the pose the rider is baked in). */
export type GarmentModel = Partial<Record<ModelPart, { geometry: THREE.BufferGeometry; matrix: THREE.Matrix4; color: number }[]>>;

const UNITS_PER_METER = 15;
const CATS = ["gato_negro", "gato_gris", "gato_blanco", "gato_bru", "gato_persia", "gato_brunito", "gato_garfield", "gato_vaca"] as const;
const WORDS: [RegExp, ModelPart][] = [
  [/front_?arm|brazo_?del/i, "frontArm"],
  [/back_?arm|brazo_?tras/i, "backArm"],
  [/front_?leg|pierna_?del/i, "frontLeg"],
  [/back_?leg|pierna_?tras/i, "backLeg"],
  [/head|cabeza/i, "head"],
  [/tail|cola/i, "tail"],
  [/body|cuerpo/i, "body"],
];
const partOf = (o: THREE.Object3D): ModelPart => {
  for (let n: THREE.Object3D | null = o; n; n = n.parent) for (const [re, part] of WORDS) if (re.test(n.name)) return part;
  return "body";
};

/** Loaded garments: `${item.id}|${cat}` (the cat's own file, or the shared one). */
const loaded = new Map<string, GarmentModel>();

async function fetchModel(url: string): Promise<GarmentModel | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    THREE.ColorManagement.enabled = false;
    const gltf = await new GLTFLoader().parseAsync(await res.arrayBuffer(), "");
    gltf.scene.updateMatrixWorld(true);
    const toRig = new THREE.Matrix4().makeScale(UNITS_PER_METER, UNITS_PER_METER, UNITS_PER_METER);
    const out: GarmentModel = {};
    gltf.scene.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const part = partOf(o);
      const matrix = new THREE.Matrix4().multiplyMatrices(toRig, o.matrixWorld);
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      const geo = o.geometry as THREE.BufferGeometry;
      // (several materials: one piece per material group)
      if (mats.length > 1 && geo.groups.length)
        for (const g of geo.groups) {
          const sub = geo.clone();
          sub.clearGroups();
          sub.setDrawRange(g.start, g.count);
          (out[part] ??= []).push({ geometry: sub, matrix, color: colorOf(mats[g.materialIndex ?? 0]!) });
        }
      else (out[part] ??= []).push({ geometry: geo, matrix, color: colorOf(mats[0]!) });
    });
    return out;
  } catch {
    return null;
  }
}

let loading: Promise<void> | null = null;

/** Loads every catalog item's hand-made model (each cat's own file, else the shared one). */
export function loadOutfitModels(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  loading ??= Promise.all(
    OUTFIT_ITEMS.filter((i) => i.model).map(async (item) => {
      const shared = fetchModel(`/models/ropa/${item.model}.glb`);
      await Promise.all(
        CATS.map(async (cat) => {
          const own = (await fetchModel(`/models/ropa/${item.model}_${cat}.glb`)) ?? (await shared);
          if (own) loaded.set(`${item.id}|${cat}`, own);
        }),
      );
    }),
  ).then(() => undefined);
  return loading;
}

/** The hand-made garment for this item on this cat, if it has one and it's loaded. */
export function garmentModel(item: OutfitItem, kind: string): GarmentModel | null {
  return item.model ? (loaded.get(`${item.id}|${kind}`) ?? null) : null;
}
