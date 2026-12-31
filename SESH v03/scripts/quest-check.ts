/**
 * Quests, headless: `npx tsx scripts/quest-check.ts`. Objectives are fed what
 * the engine feeds them (real physics where it matters: the stairs, the
 * pyramid, the bank), and the server's side pays each reward once, in order.
 */
import assert from "node:assert/strict";
import { spendPaint, applyProfileOp } from "../lib/server/park-rules";
import { account } from "../lib/account";
import { npc, untilSesh } from "../lib/quests/npc";
import { FIRST_QUEST, QUESTS, downTheStairs, grindLine, manualLine } from "../lib/quests/quests";
import { PROFE_BOARD, QUEST_REWARDS } from "../lib/quests/rewards";
import { quests } from "../lib/quests/tracker";
import type { QuestSample } from "../lib/quests/types";
import { seen } from "../lib/seen";
import { hud } from "../lib/skate/hud-store";
import { forDevice } from "../lib/skate/input-device";
import { controls } from "../lib/skate/input";
import { SkaterSim, horizontalSpeed, type SkateEvent } from "../lib/skate/physics";
import { chill } from "../lib/skate/chill";
import { prefs } from "../lib/skate/prefs";
import { ORIGIN as O, PRO } from "../lib/skate/maps/villa-luro";
import { heightAt, terrainAt } from "../lib/skate/world";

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
let seed = 777;
Math.random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

const STEP = 1 / 120;
const sim = new SkaterSim();
let clock = 0;
const sample = (): QuestSample => {
  const s = sim.s;
  return {
    x: s.x, y: s.y, z: s.z, speed: horizontalSpeed(s), heading: s.heading, mode: s.mode, braking: s.braking,
    manual: s.mode === "ride" && s.manual ? { nose: s.manual.nose, time: s.manual.time } : null,
    grind: s.mode === "grind" && s.grind ? { style: s.grind.style, time: s.grind.time, line: s.grind.line.id, at: s.grind.s } : null,
    time: clock,
  };
};
/** Runs the real physics and feeds the quests like the engine does. */
const run = (seconds: number, each?: (t: number) => void) => {
  for (let t = 0; t < seconds; t += STEP) {
    each?.(t);
    sim.step(STEP, true);
    clock += STEP;
    for (const e of sim.drain()) quests.event({ kind: "event", e, s: sample() });
    quests.step(sample(), STEP);
  }
};
const place = (x: number, y: number, heading: number, speed: number) => {
  sim.reset();
  controls.releaseAll();
  Object.assign(sim.s, { x, y, heading, vx: Math.cos(heading) * speed, vy: Math.sin(heading) * speed });
  sim.s.z = heightAt(x, y);
};
const progress = (quest: string, objective: string) => quests.get().active?.def.id === quest ? (quests.get().active!.progress[objective] ?? 0) : quests.get().done.includes(quest) ? 1 : 0;
const ev = (e: SkateEvent, s: Partial<QuestSample> = {}) => quests.event({ kind: "event", e, s: { ...sample(), ...s } });

const trick = (id: string, name: string) => ({ type: "trick", trick: { id, name, points: 300, roll: 0, yaw: 0, duration: 0.4, nose: false } }) as SkateEvent;
const LAND: SkateEvent = { type: "land", hard: false, spin: null };
const POP: SkateEvent = { type: "pop", nose: false };
/** A flat spot (the open floor by the entrance). */
const FLAT = { x: 1200 + O, y: 330 + O };

console.log("Christian 1: primeros pasos (arranca sola)");
check("it starts by itself as you ride, once what you've done is known", () => {
  assert.equal(quests.status(FIRST_QUEST), "available");
  const { known } = seen;
  seen.known = () => false;
  quests.step(sample(), STEP);
  assert.equal(quests.get().active, null, "taken before the profile's in");
  seen.known = () => true;
  quests.step(sample(), STEP);
  seen.known = known;
  assert.equal(quests.get().active?.def.id, FIRST_QUEST);
});
check("any ollie (not one you fall off), another trick, and your menu", () => {
  const at = { ...FLAT, z: terrainAt(FLAT.x, FLAT.y) };
  ev(POP, at);
  ev({ type: "bail", reason: "x" }, at);
  ev(LAND, at);
  assert.equal(progress(FIRST_QUEST, "flat"), 0, "a bail counted");
  ev(POP, at);
  ev(trick("ollie", "Ollie"), at);
  ev(LAND, at);
  assert.equal(progress(FIRST_QUEST, "flat"), 1);
  assert.equal(progress(FIRST_QUEST, "trick"), 0, "the ollie counted as another trick");
  ev(POP, at);
  ev(trick("pop_shuvit", "Pop Shuvit"), at);
  ev(LAND, at);
  assert.equal(progress(FIRST_QUEST, "trick"), 1);
  assert.equal(quests.highlight(), "skater");
  quests.action("menu");
  assert.ok(quests.get().done.includes(FIRST_QUEST));
  assert.equal(quests.status("c2-flat"), "available");
  assert.deepEqual([quests.get().finished?.talk, quests.get().finished?.next], [false, "Trucos en flat"], "sent to Christian for one that starts by itself");
});
check("the second one starts by itself after it, and the next after it", () => {
  const { known } = seen;
  seen.known = () => true;
  quests.step(sample(), STEP);
  seen.known = known;
  assert.equal(quests.get().active?.def.id, "c2-flat");
});
check("an ollie off the deck down the stairs (real physics: the day's challenge and the achievement)", () => {
  let done = false;
  for (const speed of [70, 85, 100, 120]) {
    const mem = {};
    place(1003 + O, 72 + O, Math.PI, speed);
    run(0.12);
    controls.queueTrick("ollie");
    controls.keyUp("Space");
    for (let t = 0; t < 1.6 && !done; t += STEP) {
      sim.step(STEP, true);
      clock += STEP;
      for (const e of sim.drain()) done ||= downTheStairs({ kind: "event", e, s: sample() }, mem);
    }
    if (done) break;
  }
  assert.ok(done, "stairs not counted");
});
check("no stairs in any mission", () => assert.ok(!QUESTS.some((q) => /escalera/i.test(JSON.stringify([q.description, q.offer, q.objectives.map((o) => [o.label, o.tip])])))));

console.log("Christian 2: trucos en flat");
check("shove-it and kickflip, each landed", () => {
  ev(trick("pop_shuvit", "Pop Shuvit"));
  ev({ type: "bail", reason: "x" });
  ev(LAND);
  assert.equal(progress("c2-flat", "shove"), 0, "a bailed shove-it counted");
  ev(trick("fs_shuvit", "FS Pop Shuvit"));
  ev(LAND);
  ev(trick("heelflip", "Heelflip"));
  ev(LAND);
  assert.equal(progress("c2-flat", "kickflip"), 0, "a heelflip counted as a kickflip");
  ev(trick("kickflip", "Kickflip"));
  ev(LAND);
  assert.ok(quests.get().done.includes("c2-flat"));
  assert.deepEqual([quests.get().finished?.talk, quests.get().finished?.next], [false, "Manual"]);
});

console.log("El resto del tutorial, una atrás de la otra");
let bankId = 1000;
const bank = (names: string[], points: number, at: Partial<QuestSample> = {}) => {
  const multiplier = new Set(names).size;
  hud.update({ banked: { id: ++bankId, points, names, base: Math.round(points / multiplier), multiplier } });
  quests.step({ ...sample(), ...at }, STEP);
};
/** A step with what you've done known (signed in or out for sure). */
const known = seen.known;
seen.known = () => true;
const next = () => quests.step(sample(), STEP);
const on = () => quests.get().active?.def.id;
/** Talks to them to the end: everything they say. */
const talk = (id: "christian" | "mosca" | "rata" | "paloma" | "diogenes") => {
  const at = { christian: [1216, 234.9], mosca: [874, 457], rata: [248, 40], paloma: [583, 367], diogenes: [0, 0] }[id];
  npc.update(at[0]! + 5, at[1]!);
  npc.interact(id);
  const lines: string[] = [];
  for (let k = 0; k < 9 && npc.get().dialog; k++) {
    const d = npc.get().dialog!;
    const { text } = d.lines[d.index]!;
    // (the controls, only for the device in use)
    for (const [device, foreign] of [["touch", /click|mouse|apretás V|L3/], ["keys", /doble tap|tocás|tocá |stick|L3/], ["pad", /doble tap|click|mouse|tocás|tocá /]] as const) {
      const said = forDevice(text, device);
      assert.ok(!/[{}|%]|undefined/.test(said) && !foreign.test(said), `${device}: ${said}`);
    }
    lines.push(text);
    npc.interact();
  }
  assert.equal(npc.get().dialog, null, "it never ends");
  return lines;
};
check("before it's over: nobody calls you, Christian sends you back to it, and no challenges of the day", () => {
  next();
  assert.equal(on(), "t3-manual");
  const first = talk("christian");
  assert.equal(first.length, 1);
  assert.ok(first[0]!.startsWith("¡Eh, bien ahí que llegaste! Terminá el tutorial"));
  assert.equal(talk("christian").length, 2);
  assert.deepEqual([npc.get().hasQuest.length, npc.get().tutor], [0, null]);
  assert.equal(quests.get().ongoing.filter((o) => o.id.startsWith("d-")).length, 0);
  assert.equal(on(), "t3-manual");
});
check("trick, manual, trick", () => {
  bank(["Manual", "Kickflip", "Ollie"], 900);
  bank(["Kickflip", "Heelflip"], 900);
  assert.equal(on(), "t3-manual");
  bank(["Kickflip", "Manual", "Ollie"], 900);
  next();
  assert.equal(on(), "t4-grind");
});
check("trick, grind, trick (a slide or a nosegrind too, a stall no)", () => {
  bank(["Ollie", "Axle Stall", "Kickflip"], 900);
  assert.equal(on(), "t4-grind");
  bank(["Ollie", "FS Nosegrind", "Kickflip"], 900);
  next();
  assert.equal(on(), "m1-chat");
  const c = (names: string[]) => ({ names, base: 1, multiplier: 1, points: 1 });
  assert.ok(grindLine(c(["Ollie", "BS Boardslide", "Ollie"])) && grindLine(c(["Ollie", "50-50 Grind", "Ollie"])) && !grindLine(c(["Ollie", "50-50 Grind"])));
  assert.ok(manualLine(c(["Ollie", "Nose Manual", "Ollie"])) && !manualLine(c(["Ollie", "FS Nosegrind", "Ollie"])));
});
check("your menu and the chat; then a clip and sharing it, which ends it: Christian's next, and the challenges start", () => {
  assert.equal(quests.highlight(), "skater");
  quests.action("menu");
  assert.equal(quests.highlight(), "chat");
  quests.action("chat");
  next();
  assert.equal(on(), "t5-clip");
  assert.equal(quests.highlight(), "clip");
  quests.action("clip");
  assert.ok(!quests.tutorialOver());
  quests.action("clipShare");
  assert.ok(quests.tutorialOver());
  assert.deepEqual([quests.get().finished?.talk, quests.get().finished?.giver], [true, "christian"]);
  next();
  assert.equal(quests.get().ongoing.filter((o) => o.id.startsWith("d-")).length, 3);
  npc.update(900, 300);
  assert.equal(npc.get().tutor, "christian");
});

console.log("Christian: su tabla");
check("he asks for over 10,000 in the pro bowl (not elsewhere), and hands it over when you talk", () => {
  assert.ok(talk("christian")[0]!.startsWith("¡Bien, volviste!"));
  assert.equal(on(), "c4-combos");
  assert.notEqual(talk("christian")[0], talk("christian")[0]);
  const inside = PRO.reduce((a, p) => ({ x: a.x + p.x / PRO.length, y: a.y + p.y / PRO.length }), { x: 0, y: 0 });
  bank(["Kickflip", "Heelflip"], 12_000, FLAT);
  bank(["Kickflip", "Heelflip"], 9_000, inside);
  assert.equal(on(), "c4-combos");
  bank(["Kickflip", "Heelflip"], 12_000, inside);
  assert.ok(quests.isHeld("c4-combos"), "paid right away");
  npc.update(900, 300);
  assert.equal(npc.get().tutor, "christian");
  assert.ok(talk("christian")[1]!.includes("te la regalo"));
  assert.ok(!quests.isHeld("c4-combos"));
  const after = talk("christian");
  assert.equal(after.length, 2);
  assert.match(after[1]!, /próxima Sesh|la Sesh es ahora/);
});

console.log("Mosca, Rata y Paloma");
check("the fly: how long till the SESH, the chill mode (pointed out till you go), and @seshplay the next time", () => {
  chill.set(false);
  const first = talk("mosca");
  assert.match(first[0]!, /próxima Sesh... faltan? \d|la Sesh es ahora/);
  assert.ok(first.at(-1)!.includes("Modo Chill") && npc.get().chillHint);
  npc.chillFound();
  assert.ok(!npc.get().chillHint);
  assert.ok(talk("mosca")[0]!.includes("@seshplay"));
  // Wednesday 30-dic-2026, 19 h in Buenos Aires.
  const wed = Date.UTC(2026, 11, 30, 22, 0);
  assert.equal(untilSesh(wed - 80 * 60_000), "1 hora y 20 minutos");
  assert.equal(untilSesh(wed - 60_000), "1 minuto");
  assert.equal(untilSesh(wed - 26 * 3_600_000), "1 día y 2 horas");
  assert.equal(untilSesh(wed + 60_000), null);
});
check("the rat: guests sign in first; the marker on your board step by step, then the wall, and the can when you talk", () => {
  const { earns } = account;
  account.earns = () => false;
  assert.ok(talk("rata")[1]!.includes("Google"));
  assert.equal(quests.status("m2-tabla"), "available");
  account.earns = () => true;
  assert.ok(talk("rata")[0]!.includes("Rata MC"));
  assert.equal(on(), "m2-tabla");
  assert.ok(talk("rata")[0]!.startsWith("Dale, "));
  quests.action("menu");
  assert.equal(quests.highlight(), "shop");
  quests.action("shop");
  assert.equal(quests.highlight(), "board");
  quests.action("boardSave");
  assert.equal(on(), "m2-tabla", "a colour counted as drawing");
  quests.action("boardDraw");
  assert.ok(talk("rata")[0]!.startsWith("¡Buenísima"));
  assert.equal(on(), "r1-graffiti");
  for (const a of ["menu", "graffiti", "paint"] as const) quests.action(a);
  assert.ok(quests.isHeld("r1-graffiti"));
  assert.ok(talk("rata")[0]!.includes("esta lata"));
  assert.ok(!quests.isHeld("r1-graffiti"));
  assert.ok(talk("rata")[0]!.startsWith("No te olvides del respeto"));
  account.earns = earns;
});
check("the pigeon: the camera, a photo shared, and thanks by name", () => {
  assert.equal(talk("paloma").length, 2);
  quests.action("camera");
  assert.ok(talk("paloma")[1]!.includes("un gato"));
  assert.equal(on(), "p2-foto");
  for (const a of ["photo", "photoShot"] as const) quests.action(a);
  assert.equal(on(), "p2-foto");
  quests.action("photoShare");
  const { get } = prefs;
  prefs.get = () => ({ ...get(), name: "Nandu" });
  assert.deepEqual(talk("paloma"), ["¡Gracias, Nandu!"]);
  prefs.get = get;
  assert.equal(talk("paloma").length, 1);
  npc.update(900, 300);
  assert.deepEqual([npc.get().tutor, npc.get().hasQuest.length], [null, 0]);
});
seen.known = known;

console.log("Server: rewards");
const P = "p-quest-check-01";
const base = applyProfileOp(undefined, { op: "profile", player: P }).profile;
check("in order only", () => {
  assert.throws(() => applyProfileOp(base, { op: "quest", player: P, quest: "c2-flat" }), /todavía no/);
});
check("each reward once", () => {
  const one = applyProfileOp(base, { op: "quest", player: P, quest: "c1-ollie" });
  assert.equal(one.profile.coins, 5);
  const again = applyProfileOp(one.profile, { op: "quest", player: P, quest: "c1-ollie" });
  assert.equal(again.profile.coins, 5);
});
check("the tutorial and Christian's: $30 and his board in the collection", () => {
  let p = base;
  for (const q of QUESTS.filter((q) => q.giver === "christian")) p = applyProfileOp(p, { op: "quest", player: P, quest: q.id }).profile;
  assert.equal(p.coins, 30);
  assert.ok(p.boards.some((b) => b.id === PROFE_BOARD.id));
});
check("whoever did the old grinds lesson has the two new ones: the next still pays", () => {
  let p = base;
  for (const quest of ["c1-ollie", "c2-flat", "c3-grinds", "c4-combos"]) p = applyProfileOp(p, { op: "quest", player: P, quest }).profile;
  assert.ok(p.boards.some((b) => b.id === PROFE_BOARD.id));
  assert.throws(() => applyProfileOp(base, { op: "quest", player: P, quest: "t4-grind" }), /todavía no/);
});
check("every quest: $45 and the rat's can of your own colour, full; its colour free to change while full, a refill otherwise", () => {
  let p = base;
  for (const q of QUESTS) p = applyProfileOp(p, { op: "quest", player: P, quest: q.id }).profile;
  assert.equal(p.coins, 45);
  assert.equal(Object.keys(p.quests ?? {}).length, QUESTS.length);
  assert.ok(p.customColor);
  assert.equal(p.paint?.["color:custom"], 816);
  p = applyProfileOp(p, { op: "buy", player: P, item: "color:custom", hex: "#123456" }).profile;
  assert.equal(p.customColor, "#123456");
  assert.equal(p.coins, 45);
  // Paint with it (its colour is the can's), then refill in another colour.
  const stroke = { id: "k1", author: "x", color: "#123456", width: 2, pts: [0, 0, 0, 0, 1, 0, 100, 0, 0, 0, 1, 0], breaks: [] } as never;
  p = spendPaint(p, stroke).profile as typeof p;
  assert.ok((p.paint?.["color:custom"] ?? 0) < 816);
  p = applyProfileOp(p, { op: "buy", player: P, item: "color:custom", hex: "#abcdef" }).profile;
  assert.equal(p.customColor, "#abcdef");
  assert.equal(p.paint?.["color:custom"], 816);
  assert.equal(p.coins, 30);
  assert.throws(() => applyProfileOp(base, { op: "buy", player: P, item: "color:custom", hex: "#abcdef" }));
});
check("every quest has a reward (the retired ones' rewards stay, for whoever finished them)", () => {
  for (const q of QUESTS) assert.ok(QUEST_REWARDS[q.id], q.id);
  for (const old of ["q1-primeros-pasos", "q5-combos", "m1-menu", "c3-grinds", "m3-comp"]) assert.ok(QUEST_REWARDS[old], old);
});

console.log(failures ? `\n${failures} failed` : "\nall passed");
process.exit(failures ? 1 : 0);
