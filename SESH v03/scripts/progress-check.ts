/**
 * "Trucos", headless: `npx tsx scripts/progress-check.ts`. Every trick the game can name is in the
 * catalog (and nothing else), what counts as learned, and the server keeping them for the public card.
 */
import assert from "node:assert/strict";
import { TRICKS, DOUBLES, BIGSPINS, GRABS } from "../lib/skate/tricks";
import { TRICK_CATALOG, TRICK_TOTAL, grindKey, isGrab, trickKey, trickLevel } from "../lib/progress/catalog";
import { learnedFrom } from "../lib/progress/learned";
import { applyProfileOp, publicCardOf } from "../lib/server/park-rules";
import type { QuestInput, QuestSample } from "../lib/quests/types";
import type { SkateEvent } from "../lib/skate/physics";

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
const s: QuestSample = { x: 0, y: 0, z: 0, speed: 0, heading: 0, mode: "ride", braking: false, manual: null, grind: null, time: 0 };
const ev = (e: SkateEvent): QuestInput => ({ kind: "event", e, s });
const trick = (name: string, replaces = false) => ev({ type: "trick", trick: { ...TRICKS.kickflip, name }, replaces });
const LAND = ev({ type: "land", hard: false, spin: null });

console.log("Catálogo");
check(`${TRICK_TOTAL} en total, ids únicos, cada uno con cómo se hace`, () => {
  assert.equal(new Set(TRICK_CATALOG.map((t) => t.id)).size, TRICK_CATALOG.length);
  for (const t of TRICK_CATALOG) assert.ok(t.tip.text && t.tip.moves?.length, t.id);
});
check("cada truco del juego (y sus dobles y bigspins) está, en cualquier stance", () => {
  for (const d of Object.values(TRICKS)) assert.ok(trickKey(d.name), d.name);
  for (const n of [...Object.values(DOUBLES), ...Object.values(BIGSPINS).map((b) => b.name)]) assert.ok(trickKey(n), n);
  assert.equal(trickKey("Switch Fakie Kickflip"), "Kickflip");
  assert.equal(trickKey("Late Shove-it"), "Pop Shuvit");
});
check("los 8 grabs del juego están, en Flat y Air", () => {
  const names = Object.values(GRABS);
  assert.equal(names.length, 8);
  for (const n of names) assert.ok(isGrab(n) && TRICK_CATALOG.find((t) => t.id === n)?.tab === "trucos", n);
  assert.equal(TRICK_CATALOG.filter((t) => isGrab(t.id)).length, 8);
});
check("grinds por lado; stalls sin lado", () => {
  for (const side of ["FS", "BS"]) for (const g of ["50-50 Grind", "5-0 Grind", "Nosegrind", "Crooked Grind", "Overcrook Grind", "Feeble Grind", "Smith Grind", "Noseslide", "Tailslide", "Boardslide", "Lipslide"]) assert.ok(grindKey(`Switch ${side} ${g}`, false), `${side} ${g}`);
  for (const st of ["Axle Stall", "Tail Stall", "Nose Stall", "Rock and Roll", "Invert", "Disaster", "Nose Blunt", "Blunt Stall"]) assert.equal(grindKey(`Switch BS ${st}`, true), st);
});
check("categoría por la cantidad: principiante, amateur, avanzado, profesional", () => {
  assert.equal(trickLevel(0), "Principiante");
  assert.equal(trickLevel(Math.ceil(TRICK_TOTAL * 0.25)), "Amateur");
  assert.equal(trickLevel(Math.ceil(TRICK_TOTAL * 0.5)), "Avanzado");
  assert.equal(trickLevel(TRICK_TOTAL), "Profesional");
});

console.log("Qué cuenta como aprendido");
check("un truco cuenta al caer, no si te caés; un grind o stall al engancharte", () => {
  const pending = new Set<string>();
  learnedFrom(trick("Kickflip"), pending);
  learnedFrom(ev({ type: "bail", reason: "x" }), pending);
  assert.deepEqual(learnedFrom(LAND, pending), []);
  learnedFrom(trick("Heelflip"), pending);
  assert.deepEqual(learnedFrom(LAND, pending), ["Heelflip"]);
  learnedFrom(trick("Ollie"), pending);
  assert.deepEqual(learnedFrom(ev({ type: "grindStart", name: "FS 5-0 Grind", style: "grind", kind: "rail" }), pending), ["Ollie", "FS 5-0 Grind"]);
  assert.deepEqual(learnedFrom(ev({ type: "grindStart", name: "BS Invert", style: "stall", kind: "coping" }), pending), ["Invert"]);
});
check("un grab cuenta al caer, no si te caés, y un 360 shove-it no se lo lleva", () => {
  const pending = new Set<string>();
  learnedFrom(ev({ type: "grabStart", name: "Indy" } as SkateEvent), pending);
  learnedFrom(ev({ type: "bail", reason: "x" }), pending);
  assert.deepEqual(learnedFrom(LAND, pending), []);
  learnedFrom(trick("Pop Shuvit"), pending);
  learnedFrom(ev({ type: "grabStart", name: "Melon" } as SkateEvent), pending);
  learnedFrom(trick("360 Shove-it", true), pending);
  assert.deepEqual(learnedFrom(LAND, pending), ["Melon", "360 Shove-it"]);
});
check("un 360 shove-it reemplaza al shove-it del mismo salto", () => {
  const pending = new Set<string>();
  learnedFrom(trick("Pop Shuvit"), pending);
  learnedFrom(trick("360 Shove-it", true), pending);
  assert.deepEqual(learnedFrom(LAND, pending), ["360 Shove-it"]);
});

console.log("Server");
check("guarda los del catálogo una vez cada uno, y la ficha pública los cuenta", () => {
  const P = "p_progresscheck0001";
  let profile = applyProfileOp(undefined, { op: "profile", player: P }).profile;
  profile = applyProfileOp(profile, { op: "learn", player: P, ids: ["Ollie", "Kickflip", "inventado", "Ollie"] }).profile;
  const again = applyProfileOp(profile, { op: "learn", player: P, ids: ["Kickflip"] });
  assert.equal(again.dirty, false);
  profile = applyProfileOp(again.profile, { op: "profile", player: P }).profile;
  assert.deepEqual(profile.learned, ["Ollie", "Kickflip"]);
  assert.equal(publicCardOf(profile)!.tricks, 2);
});

check("lo ya avisado queda en la cuenta: una vez cada uno, sin ids inventados", () => {
  const P = "p_progresscheck0002";
  let profile = applyProfileOp(undefined, { op: "seen", player: P, ids: ["npc:rata:crews", "news:crew-2", "<b>", "otro:x", "news:crew-2"] }).profile;
  const again = applyProfileOp(profile, { op: "seen", player: P, ids: ["news:crew-2"] });
  assert.equal(again.dirty, false);
  profile = applyProfileOp(again.profile, { op: "profile", player: P }).profile;
  assert.deepEqual(profile.seen, ["npc:rata:crews", "news:crew-2"]);
  const many = applyProfileOp(profile, { op: "seen", player: P, ids: Array.from({ length: 200 }, (_, i) => `news:n${i}`) }).profile;
  assert.equal(many.seen!.length, 200);
  assert.equal(many.seen!.at(-1), "news:n199");
});

if (failures) {
  console.log(`\n${failures} fallaron`);
  process.exit(1);
}
console.log("\ntodo ok");
