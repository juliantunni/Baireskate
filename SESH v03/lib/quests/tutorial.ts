import type { NpcId } from "./types";

/**
 * The tutorial: the park's regulars, one after the other. Until you're done with one, the next ones send
 * you back to them. Being done with one is having done the quests listed here (Christian's Combos is
 * optional: it's for those who already ride well); the Rata's also takes going back to her: she closes
 * it, telling you about the crews.
 */
export const TUTORIAL: readonly { npc: NpcId; quests: readonly string[] }[] = [
  { npc: "christian", quests: ["c1-ollie", "c2-flat", "c3-grinds"] },
  { npc: "mosca", quests: ["m1-chat", "m2-tabla", "m3-comp"] },
  { npc: "paloma", quests: ["p1-camara", "p2-foto"] },
  { npc: "rata", quests: ["r1-graffiti"] },
];

/** Who the tutorial is at (null: finished). `done`: a quest done, and its reward handed over. */
export function tutorialAt(done: (quest: string) => boolean, closed: boolean): NpcId | null {
  const next = TUTORIAL.find((t) => !t.quests.every(done));
  return next ? next.npc : closed ? null : TUTORIAL[TUTORIAL.length - 1]!.npc;
}

/** Whether the tutorial hasn't got to this one yet (Diógenes isn't in it: never). */
export function tutorialWaits(npc: NpcId, at: NpcId | null): boolean {
  if (!at) return false;
  const order = (id: NpcId) => TUTORIAL.findIndex((t) => t.npc === id);
  return order(npc) > order(at);
}

/** Their name with its article: "Hablar con la Mosca". */
export const TUTOR_NAME: Partial<Record<NpcId, string>> = { christian: "Christian", mosca: "la Mosca", paloma: "la Paloma", rata: "la Rata" };

/** What the ones further on say meanwhile (each NPC says one, then the other). */
export function waitLines(at: NpcId): readonly [string, string] {
  const who = TUTOR_NAME[at] ?? "";
  const where: Partial<Record<NpcId, string>> = { christian: "Te espera en la entrada", mosca: "Seguí la flecha celeste", paloma: "Te espera en el bebedero" };
  return [`¿Buscás a ${who}? ${where[at] ?? "Seguí la flecha celeste"}.`, `Andá a hablar con ${who}, después nos vemos…`];
}
