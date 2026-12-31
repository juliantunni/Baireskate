import { L } from "../i18n";
import type { NpcId } from "./types";

/**
 * The tutorial (Julián 31-dic): these missions, one after the other, each taken on its own as the last one's done (tracker.ts takeNext),
 * wherever you are: nobody has to find anybody for them. Once through, the day's challenges start and Christian has something for you.
 * What the regulars ask for apart from it starts when you talk to them (npc.ts).
 */
export const TUTORIAL: readonly string[] = ["c1-ollie", "c2-flat", "t3-manual", "t4-grind", "m1-chat", "t5-clip"];
/** Any of these means they went through the lessons there were before: they aren't sent back to school. */
const VETERAN: readonly string[] = ["c3-grinds", "c4-combos", "q4-grinds", "q5-combos"];

/** Finished? `done`: a quest done. */
export const tutorialOver = (done: (quest: string) => boolean): boolean => TUTORIAL.every(done) || VETERAN.some(done);

/** Their name with its article: "Hablar con la Mosca". */
export const TUTOR_NAME: Partial<Record<NpcId, string>> = { christian: "Christian", mosca: L("la Mosca", "the Fly"), paloma: L("la Paloma", "the Pigeon"), rata: L("la Rata", "the Rat") };
