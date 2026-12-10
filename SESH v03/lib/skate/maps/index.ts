import { VILLA_LURO } from "./villa-luro";
import type { MapDef } from "./types";

/** Every map, in the order a level selector would list them. */
export const MAPS: readonly MapDef[] = [VILLA_LURO];

/** The one playable map for now. */
export const ACTIVE_MAP: MapDef = VILLA_LURO;
