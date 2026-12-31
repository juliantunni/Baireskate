/**
 * The tutorial's order and S.K.A.T.E's drawings, headless: `npx tsx scripts/tutorial-check.ts`.
 */
import assert from "node:assert/strict";
import { BIGSPINS, COMBO_BASES, DOUBLES, TRICKS, lateName } from "../lib/skate/tricks";
import { trickMoves } from "../lib/progress/trick-moves";
import { QUESTS } from "../lib/quests/quests";
import { CURRENT_QUESTS } from "../lib/quests/rewards";
import { TUTORIAL, tutorialOver } from "../lib/quests/tutorial";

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
check("todas las misiones del tutorial existen y cuentan para Misión cumplida", () => {
  for (const q of TUTORIAL) assert.ok(QUESTS.some((x) => x.id === q) && CURRENT_QUESTS.includes(q), q);
});
check("termina con las seis hechas, o si ya habían hecho las lecciones de antes", () => {
  const over = (...ids: string[]) => tutorialOver((q) => ids.includes(q));
  assert.ok(over(...TUTORIAL));
  for (const q of TUTORIAL) assert.ok(!over(...TUTORIAL.filter((x) => x !== q)), q);
  assert.ok(over("c3-grinds") && over("q5-combos") && !over() && !over("c1-ollie", "c2-flat", "m1-chat"));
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
