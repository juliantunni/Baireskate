import { POLY_R, polyLobe, pool, type BoxObstacle, type FreeMesh, type Lobe, type MapDef, type Obstacle, type PoolObstacle, type Rail, type RampObstacle } from "./types";

/**
 * A park made in Blender with the SESH Parks add-on (tools/blender/sesh_parks), as the game's own map.
 * The file is already in game units and axes: here it's only checked and its pools put together.
 */
export interface ParkDecor {
  /** The .glb with what's only looks, beside the park's file. */
  file: string;
  tris?: number;
}

type FileLobe = Omit<Partial<Lobe>, "poly"> & { depth: number; transition: number; outline?: [number, number][] };
type FilePool = Pick<PoolObstacle, "kind" | "id" | "profile" | "coping"> & { lobes: FileLobe[] };

interface ParkFile {
  format: "sesh-park";
  version: number;
  id: string;
  name: string;
  width: number;
  height: number;
  outside?: number;
  obstacles: (BoxObstacle | RampObstacle | FilePool)[];
  rails: Rail[];
  /** (version 2; 3: with `air`, and rails with a `foot`) */
  meshes?: FreeMesh[];
  areas: { id: string; name: string; x: number; y: number; heading: number }[];
  decor?: ParkDecor;
}

export const PARK_FILE_VERSION = 3;
/** Positions online reach 1638. */
const MAX_SIDE = 95 * 15;

function lobeOf(l: FileLobe): Lobe {
  const { outline, ...rest } = l;
  if (outline) {
    const { ax, ay, bx, by, r, poly } = polyLobe(outline.map(([x, y]) => ({ x, y })), l.depth, l.transition);
    return { ...rest, ax, ay, bx, by, r: r || POLY_R, poly };
  }
  return rest as Lobe;
}

/** The first number that isn't one, as its path in the file ("" when all are fine). */
function badNumber(v: unknown, path: string): string {
  if (typeof v === "number") return Number.isFinite(v) ? "" : path;
  if (v === null) return path;
  if (typeof v !== "object") return "";
  for (const [k, x] of Object.entries(v as object)) {
    const bad = badNumber(x, `${path}.${k}`);
    if (bad) return bad;
  }
  return "";
}

/** Reads a .park.json. Throws with a message for whoever made it (Spanish: it's shown as is). */
export function readPark(text: string): { map: MapDef; decor: ParkDecor | null } {
  let f: ParkFile;
  try {
    f = JSON.parse(text) as ParkFile;
  } catch {
    throw new Error("El archivo está dañado: exportalo de nuevo desde Blender.");
  }
  if (f?.format !== "sesh-park") throw new Error("Ese archivo no es un park de SESH (.park.json).");
  if (f.version > PARK_FILE_VERSION) throw new Error("El park se hizo con un add-on más nuevo que el juego.");
  if (![f.obstacles, f.rails, f.areas].every(Array.isArray) || !(f.width > 0) || !(f.height > 0)) throw new Error("Al park le faltan datos: exportalo de nuevo desde Blender.");
  // (a mesh's colours can have gaps: that material is the park's own concrete, or comes drawn in the .glb)
  const bad = badNumber({ ...f, meshes: f.meshes?.map(({ colors, ...m }) => ({ ...m, colors: colors?.filter((c) => c !== null) })) }, f.id);
  if (bad) throw new Error(`Hay una medida rota en el park (${bad}).`);
  if (Math.max(f.width, f.height) > MAX_SIDE + 1) throw new Error("El park es demasiado grande.");
  const start = f.areas[0];
  if (!start) throw new Error("El park no tiene punto de inicio.");
  for (const m of f.meshes ?? []) {
    const n = m.verts.length / 3;
    if (!m.tris.every((i) => Number.isInteger(i) && i >= 0 && i < n)) throw new Error(`Una malla del park está rota (${m.id}): exportalo de nuevo desde Blender.`);
  }
  const obstacles = f.obstacles.map((o): Obstacle => (o.kind === "pool" ? pool(o.id, o.profile, o.lobes.map(lobeOf), o.coping, "concrete") : o));
  return {
    map: {
      id: f.id,
      name: f.name,
      width: f.width,
      height: f.height,
      outside: f.outside,
      theme: "plaza",
      obstacles,
      rails: f.rails,
      meshes: f.meshes ?? [],
      slowZones: [],
      spawn: { x: start.x, y: start.y, heading: start.heading },
      areas: f.areas,
    },
    decor: f.decor ?? null,
  };
}

/** The park being tried on /parks (an internal page): its file, kept in this tab. */
export const TRIED_PARK_KEY = "sesh-park-file";
export const PARK_TEST_PATH = "/parks";

export function triedPark(): MapDef | null {
  if (typeof window === "undefined") return null;
  // (the local game Blender opens hands it over as it loads: tools/blender/game/main.ts)
  const given = (window as { __seshPark?: string }).__seshPark;
  if (given) return readPark(given).map;
  if (window.location?.pathname !== PARK_TEST_PATH) return null;
  try {
    const text = sessionStorage.getItem(TRIED_PARK_KEY);
    return text ? readPark(text).map : null;
  } catch {
    return null;
  }
}
