/**
 * A level of /admin being played with the whole game (/admin/nivel, components/admin/level-page.tsx), or null: Villa Luro.
 *
 * On a level you're alone and nothing counts: no live server, no people, missions, challenges, SESH, podiums nor fountains (they're
 * Villa Luro's), and no coins, records, achievements, tricks learned or metrics. Its graffiti and the floor's wear last while it's open.
 *
 * It's handed over before the game's code loads, as the map is (maps/park-file.ts). Imports nothing, so anything can ask.
 */
export interface Level {
  id: string;
  name: string;
  /** Its decoration, the .glb (render3d/park-decor.ts). */
  decor: ArrayBuffer | null;
}

export const LEVEL: Level | null = typeof window === "undefined" ? null : ((window as { __seshLevel?: Level }).__seshLevel ?? null);

/** What a level says to anything that would cost or pay. */
export const LEVEL_NO_COUNT = "En los niveles de prueba no se gasta ni se gana nada";

/** Which of its starts you begin from (keys 1 to 9, or the pause). */
export const levelStart = { index: 0 };
