import { KITCHEN } from "./kitchen";
import { VILLA_LURO } from "./villa-luro";
import { VILLA_LURO_V1 } from "./villa-luro-v1";
import type { MapDef } from "./types";

/** Every map, in the order a level selector would list them. */
export const MAPS: readonly MapDef[] = [VILLA_LURO, VILLA_LURO_V1, KITCHEN];

/**
 * The map being played: `?map=<id>` in the URL picks one (until there's a
 * level selector), otherwise the first.
 */
function pickMap(): MapDef {
  if (typeof window === "undefined") return MAPS[0] ?? KITCHEN;
  const wanted = new URLSearchParams(window.location.search).get("map");
  return MAPS.find((m) => m.id === wanted) ?? MAPS[0] ?? KITCHEN;
}

export const ACTIVE_MAP: MapDef = pickMap();
