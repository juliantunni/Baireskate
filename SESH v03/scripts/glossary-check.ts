/**
 * The dictionary: every word has its drawing and its place is in the park, the words are found in the texts
 * people read, and the day's challenges and missions don't use a word of the park that isn't in it.
 */
import assert from "node:assert/strict";
import { GLOSSARY, GLOSSARY_IDS, mergeWords, termSplitter, type GlossaryRow } from "../lib/glossary/entries";
import { cleanEntry, newWordId } from "../lib/glossary/clean";
import { GLOSSARY_ART } from "../components/sesh/glossary-art";
import { CHALLENGE_IDS, dailyQuests } from "../lib/quests/daily";
import { QUESTS } from "../lib/quests/quests";
import { quests } from "../lib/quests/tracker";
import { WORLD_H, WORLD_W } from "../lib/skate/world";
import type { QuestSample } from "../lib/quests/types";

const splitTerms = termSplitter(GLOSSARY);
const ids = (text: string) => splitTerms(text).flatMap((p) => (p.id ? [p.id] : []));

assert.equal(GLOSSARY_IDS.size, GLOSSARY.length, "a repeated id");
for (const e of GLOSSARY) {
  assert.ok(GLOSSARY_ART[e.id], `${e.id}: no drawing`);
  assert.ok(e.text.length <= 130, `${e.id}: too long`);
  if (e.where) assert.ok(e.where.x > 0 && e.where.x < WORLD_W && e.where.y > 0 && e.where.y < WORLD_H, `${e.id}: outside the park`);
  if (e.kind === "park" && e.id !== "flat") assert.ok(e.where, `${e.id}: nowhere`);
}

assert.deepEqual(ids("Bajá un hubba de la pirámide entero"), ["hubba", "piramide"]);
assert.deepEqual(ids("Dos stalls distintos en el bowlsito de la Paloma"), ["stall", "bowl"]);
assert.deepEqual(ids("Kickflip arriba del cajón, y caé parado"), ["flip", "cajon"]);
assert.deepEqual(ids("Caé 3 ollies; otro ollie"), ["ollie"], "each word once");
assert.deepEqual(ids("flipante, barrabrava, combinación"), [], "only whole words");
for (const q of QUESTS) for (const o of q.objectives) assert.equal(splitTerms(o.label).map((p) => p.text).join(""), o.label, "nothing lost");

// A moderator's changes: over the game's words, new ones after, the ones taken out gone (and there to bring back).
{
  const changed = cleanEntry({ ...GLOSSARY[0], text: "Otra cosa.", said: ["bowl"], photos: [{ id: "i_0123456789abcdef", marks: [{ t: "flecha", c: "#e87818", p: [10, 20, 300.4, 9000] }, { t: "nada", c: "x", p: [] }] }] });
  assert.ok(changed);
  assert.deepEqual(changed.photos, [{ id: "i_0123456789abcdef", marks: [{ t: "flecha", c: "#e87818", p: [10, 20, 300, 1000] }] }], "marks cleaned");
  const fresh = cleanEntry({ id: newWordId("Plan B (¡ñandú!)", GLOSSARY_IDS), name: "  Plan   B ", kind: "jerga", said: ["plan b", "Plan B", "c++"], text: "x" });
  assert.ok(fresh);
  assert.deepEqual([fresh.id, fresh.name, fresh.said], ["plan-b-nandu", "Plan B", ["plan b", "c++"]]);
  assert.equal(newWordId("Bowl", GLOSSARY_IDS), "bowl-2", "never another word's id");
  const rows: GlossaryRow[] = [{ id: "bowl", data: changed, removed: false }, { id: "hubba", data: null, removed: true }, { id: fresh.id, data: fresh, removed: false }];
  const words = mergeWords(rows);
  assert.equal(words.length, GLOSSARY.length);
  assert.equal(words[0]!.text, "Otra cosa.");
  assert.equal(words.at(-1)!.id, "plan-b-nandu");
  assert.deepEqual(mergeWords(rows, true).map((e) => e.id), ["hubba"]);
  assert.deepEqual(termSplitter(words)("El hubba, un plan B y c++ en el bowl").flatMap((p) => p.id ?? []), ["plan-b-nandu", "bowl"], "a word out isn't linked");
  assert.deepEqual(termSplitter([])("bowl"), [{ text: "bowl" }]);
  for (const bad of [null, {}, { ...fresh, name: "" }, { ...fresh, kind: "otra" }, { ...fresh, id: "../x" }, { ...fresh, text: " " }]) assert.equal(cleanEntry(bad), null);
}

// What the challenges ask for, in every one there is: its place's word is in the dictionary.
const NEED: Record<string, string> = { cuadrada: "barra", circular: "barra", volcan: "volcan", gradas: "gradas", hubba: "hubba", escalera: "pileton", "cajon-flip": "cajon", "stalls-paloma": "bowl", "aire-alto": "pileton", "pro-3000": "bowl", "tunel-1": "tubo", "manual-1": "manual", "manual-10": "manual", "tres-ollies": "ollie", "dos-distintos": "combo", "combo-8000": "combo" };
assert.deepEqual(Object.keys(NEED).sort(), [...CHALLENGE_IDS].sort(), "a new challenge: say here which word it needs");
const labels = new Map<string, string>();
for (let day = 20000; day < 20400; day++) for (const q of dailyQuests(day)) labels.set(q.id.replace(/^d-\d+-/, ""), q.objectives[0]!.label);
for (const [id, word] of Object.entries(NEED)) assert.ok(ids(labels.get(id) ?? "").includes(word), `${id}: "${labels.get(id)}" doesn't link ${word}`);

// The day's three: taken as you start riding, none followed, and all of them moving forward at once.
const s: QuestSample = { x: 1200, y: 330, z: 0, speed: 60, heading: 0, mode: "ride", braking: false, manual: null, grind: null, time: 0 };
// (not in the tutorial: then, the first lesson and nothing else)
quests.step(s, 1 / 120);
assert.equal(quests.dailyStatus().filter((d) => d.status === "active").length, 0, "no challenges in the tutorial");
quests.tutorialOver = () => true;
quests.step(s, 1 / 120);
assert.equal(quests.dailyStatus().filter((d) => d.status === "active").length, 3, "the three, taken");
assert.equal(quests.get().active, null, "none followed by itself");
quests.accept("c1-ollie");
const [first] = quests.dailyStatus();
quests.follow(first!.def.id);
assert.equal(quests.get().active?.def.id, first!.def.id);
quests.follow(null);
assert.equal(quests.get().active?.def.id, "c1-ollie", "back to the mission");
const tier1 = parse(first!.def.id);
if (tier1 === "manual-1") quests.step({ ...s, manual: { nose: false, time: 1.1 } }, 1 / 120);
if (tier1 === "dos-distintos" || tier1 === "tres-ollies") {
  for (let i = 0; i < 3; i++) {
    quests.event({ kind: "event", e: { type: "pop", nose: false }, s });
    quests.event({ kind: "event", e: { type: "land", hard: false, spin: null }, s });
  }
}
if (tier1 !== "dos-distintos") assert.equal(quests.dailyStatus()[0]!.status, "completed", `${tier1} done while on a mission`);
assert.equal(quests.get().active?.def.id, "c1-ollie", "still on the mission");
console.log("glossary-check ok");

function parse(id: string): string {
  return id.replace(/^d-\d+-/, "");
}
