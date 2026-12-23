import type { CharacterId } from "../prefs";
import { parseRider } from "./custom-rider";
import { registerModelRider } from "./skater3d";
import { loadOutfitModels } from "./outfit-models";

/**
 * The riders made in Blender (Julián's cats), loaded once from public/models/riders and registered
 * with skater3d's buildSkater. Wait for loadRiderModels() before building a rider (the engine, the
 * previews do); until then a cat comes out as the code-built one.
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

let loading: Promise<void> | null = null;
let ready = false;
let failed = 0;

/** Riders whose model didn't come (the metrics: a slow or broken download). */
export const riderModelFailures = () => failed;

export const riderModelsReady = () => ready;
/** A rider made in Blender (shown only once its model is in, never the code-built stand-in). */
export const hasRiderModel = (kind: CharacterId) => kind in FILES;

export function loadRiderModels(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  loading ??= Promise.all([
    loadOutfitModels(),
    ...Object.entries(FILES).map(async ([kind, url]) => {
      try {
        const res = await fetch(url!);
        if (!res.ok) {
          failed += 1;
          return;
        }
        const rider = await parseRider(await res.arrayBuffer(), { springyTail: kind !== "cucaracha" });
        if (!rider.report.error) registerModelRider(kind as CharacterId, rider.build);
      } catch {
        // That one stays the code-built cat.
        failed += 1;
      }
    }),
  ]).then(() => {
    ready = true;
  });
  return loading;
}
