import type { CharacterId } from "../prefs";
import { parseRider } from "./custom-rider";
import { registerModelRider } from "./skater3d";
import { loadOutfitModels } from "./outfit-models";

/**
 * The riders made in Blender (Julián's cats), loaded once from public/models/riders and registered
 * with skater3d's buildSkater. The engine waits only for the ones it needs to start (loadFirstRiders:
 * the guests' cockroach, and your own cat) and brings the rest in after the park's up; the previews wait
 * for them all (loadRiderModels). Until its model is in, a cat comes out as the code-built one.
 */
const FILES: Partial<Record<CharacterId, string>> = {
  gato_negro: "/models/riders/gato_negro.glb",
  gato_gris: "/models/riders/gato_gris.glb",
  gato_blanco: "/models/riders/gato_blanco.glb",
  gato_bru: "/models/riders/gato_bru.glb",
  gato_persia: "/models/riders/gato_persia.glb",
  gato_brunito: "/models/riders/gato_brunito.glb",
  gato_garfield: "/models/riders/gato_garfield.glb",
  gato_vaca: "/models/riders/gato_vaca.glb",
  cucaracha: "/models/riders/cucaracha.glb",
};

const loads = new Map<CharacterId, Promise<void>>();
/** In, or not coming (it failed: the code-built one stands in). */
const settled = new Set<CharacterId>();
const listeners = new Set<(kind: CharacterId) => void>();
let all: Promise<void> | null = null;
let ready = false;
let failed = 0;

/** Riders whose model didn't come (the metrics: a slow or broken download). */
export const riderModelFailures = () => failed;

export const riderModelsReady = () => ready;
/** A rider made in Blender (shown only once its model is in, never the code-built stand-in). */
export const hasRiderModel = (kind: CharacterId) => kind in FILES;
/** Whether this rider can be built as it should look (nothing on its way). */
export const riderReady = (kind: CharacterId) => !hasRiderModel(kind) || settled.has(kind);
/** Called as each model comes in. */
export function onRiderModel(listener: (kind: CharacterId) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** This one's model in (or failed), once. */
export const loadRiderModel = (kind: CharacterId): Promise<void> => load(kind);

function load(kind: CharacterId): Promise<void> {
  const url = FILES[kind];
  if (!url) return Promise.resolve();
  let going = loads.get(kind);
  if (!going) {
    going = (async () => {
      try {
        const res = await fetch(url);
        if (!res.ok) throw new Error(String(res.status));
        const rider = await parseRider(await res.arrayBuffer(), { springyTail: kind !== "cucaracha", insect: kind === "cucaracha" });
        if (!rider.report.error) registerModelRider(kind, rider.build);
      } catch {
        // That one stays the code-built cat.
        failed += 1;
      }
      settled.add(kind);
      listeners.forEach((l) => l(kind));
    })();
    loads.set(kind, going);
  }
  return going;
}

/** What the park needs to open: the cockroach (a guest skates it at a tap) and `own`, if they're another. */
export async function loadFirstRiders(own: CharacterId | null): Promise<void> {
  if (typeof window === "undefined") return;
  await Promise.all([load("cucaracha"), own ? load(own) : undefined]);
}

export function loadRiderModels(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  all ??= Promise.all([loadOutfitModels(), ...(Object.keys(FILES) as CharacterId[]).map(load)]).then(() => {
    ready = true;
  });
  return all;
}
