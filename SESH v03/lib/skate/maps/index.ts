import { triedPark } from "./park-file";
import { VILLA_LURO } from "./villa-luro";
import type { MapDef } from "./types";

/** Every map, in the order a level selector would list them. */
export const MAPS: readonly MapDef[] = [VILLA_LURO];

/** The one playable map for now (on /parks, the internal page to try parks made in Blender, the one being tried). */
export const ACTIVE_MAP: MapDef = triedPark() ?? VILLA_LURO;
