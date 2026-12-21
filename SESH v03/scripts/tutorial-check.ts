/**
 * The tutorial's order and S.K.A.T.E's drawings, headless: `npx tsx scripts/tutorial-check.ts`.
 */
import assert from "node:assert/strict";
import { BIGSPINS, COMBO_BASES, DOUBLES, TRICKS, lateName } from "../lib/skate/tricks";
import { trickMoves } from "../lib/progress/trick-moves";
import { QUESTS } from "../lib/quests/quests";
import { CURRENT_QUESTS } from "../lib/quests/rewards";
import { TUTORIAL, tutorialAt, tutorialWaits, waitLines } from "../lib/quests/tutorial";

let failures = 0;
const check = (label: string, fn: () => void) => {
  try {
    fn();
    console.log(`  ok   ${label}`);
  } catch (error) {
    failures += 1;
    console.log(`  FAIL ${label}\n       ${(error as Error).message}`);
  }
};

console.log("Tutorial");
check("Christian, Mosca, Paloma, Rata, con todas las misiones del park menos Combos (opcional), cada una de quien la da", () => {
  assert.deepEqual(TUTORIAL.map((t) => t.npc), ["christian", "mosca", "paloma", "rata"]);
  assert.deepEqual(TUTORIAL.flatMap((t) => t.quests).sort(), CURRENT_QUESTS.filter((q) => q !== "c4-combos").sort());
  for (const t of TUTORIAL) for (const q of t.quests) assert.equal(QUESTS.find((x) => x.id === q)?.giver, t.npc);
});
check("de a uno, y la Rata lo cierra cuando cuenta lo de las crews", () => {
  const done = new Set<string>();
  const at = (closed = false) => tutorialAt((q) => done.has(q), closed);
  for (const t of TUTORIAL) {
    assert.equal(at(), t.npc);
    for (const q of t.quests) done.add(q);
  }
  assert.equal(at(), "rata");
  assert.equal(at(true), null);
});
check("los que siguen te mandan con el que toca; Diógenes no", () => {
  assert.ok(tutorialWaits("mosca", "christian") && tutorialWaits("rata", "paloma"));
  assert.ok(!tutorialWaits("christian", "mosca") && !tutorialWaits("mosca", "mosca") && !tutorialWaits("diogenes", "christian") && !tutorialWaits("rata", null));
  assert.deepEqual(waitLines("christian"), ["¿Buscás a Christian? Te espera en la entrada.", "Andá a hablar con Christian, después nos vemos…"]);
});

console.log("S.K.A.T.E: cómo se hace");
check("todo truco de flat tiene dibujo: solos, tarde, dobles, con giro, cabs, nollie, fakie y switch", () => {
  const spins = ["FS 180", "BS 180", "FS 360", "BS 360", "BS 540", "Half Cab", "Full Cab"];
  const names = [
    ...Object.values(TRICKS).map((t) => t.name).filter((n) => !/Wall|^Air$/.test(n)),
    ...Object.values(DOUBLES),
    ...Object.values(BIGSPINS).map((b) => b.name),
    ...COMBO_BASES.filter((b) => b !== "Ollie").map(lateName),
    ...spins,
    ...spins.flatMap((s) => COMBO_BASES.filter((b) => b !== "Ollie").map((b) => `${s} ${b}`)),
  ];
  for (const n of names) for (const stance of ["", "Switch ", "Fakie ", "Nollie ", "Switch Fakie "]) assert.ok(trickMoves(stance + n)?.moves.length, stance + n);
});
check("el giro va para donde es: BS a la derecha en regular, a la izquierda en goofy", () => {
  const x = (name: string, goofy: boolean) => trickMoves(name, goofy)!.moves.at(-1)!.path.at(-1)![0];
  assert.equal(x("BS 180 Kickflip", false), 1);
  assert.equal(x("BS 180 Kickflip", true), -1);
  assert.equal(x("FS 180", false), -1);
  assert.equal(trickMoves("Half Cab Kickflip")!.notes.length, 1);
  assert.equal(trickMoves("BS 180 Kickflip")!.moves.length, 2);
});

if (failures) {
  console.log(`\n${failures} fallaron`);
  process.exit(1);
}
console.log("\ntodo ok");
