import { cache } from "react";
import { GHOST_ID, GHOST_S } from "@/lib/ghost";
import { ghosts, type GhostCard } from "@/lib/server/ghosts";
import { linkPicture } from "@/lib/server/link-picture";

/** Whose ghost and its points; null if it's gone (or the park doesn't answer: the link still opens the game). */
export const ghostCard = cache(async (id: string): Promise<GhostCard | null> => {
  if (!GHOST_ID.test(id)) return null;
  try {
    return await ghosts().card(id);
  } catch (error) {
    console.error("[ghost card]", error);
    return null;
  }
});

/** The link's picture: the challenge (a ghost never changes; kept an hour only, so a deleted account's doesn't stay). */
export async function ghostPicture(id: string, size: { width: number; height: number }): Promise<Response> {
  const ghost = await ghostCard(id);
  if (!ghost) return linkPicture({ title: "Patiná con nosotros", tag: "seshplay.com", keep: false }, size);
  return linkPicture({ title: `${ghost.name} te desafía`, big: ghost.points.toLocaleString("es-AR"), small: `puntos en ${GHOST_S} segundos`, tag: "¿Le ganás?", keep: true }, size);
}
