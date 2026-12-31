/**
 * Quests, headless: `npx tsx scripts/quest-check.ts`. Objectives are fed what
 * the engine feeds them (real physics where it matters: the stairs, the
 * pyramid, the bank), and the server's side pays each reward once, in order.
 */
import assert from "node:assert/strict";
import { spendPaint, applyProfileOp } from "../lib/server/park-rules";
import { FIRST_QUEST, QUESTS, downTheStairs, flatLine } from "../lib/quests/quests";
import { PROFE_BOARD, QUEST_REWARDS } from "../lib/quests/rewards";
import { quests } from "../lib/quests/tracker";
import type { QuestSample } from "../lib/quests/types";
import { seen } from "../lib/seen";
import { hud } from "../lib/skate/hud-store";
import { controls } from "../lib/skate/input";
import { SkaterSim, horizontalSpeed, type SkateEvent } from "../lib/skate/physics";
import { ORIGIN as O, PRINCIPIANTE, PRO } from "../lib/skate/maps/villa-luro";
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
  assert.equal(quests.next("christian")?.id, FIRST_QUEST);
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
  assert.equal(quests.next("christian")?.id, "c2-flat");
  assert.deepEqual([quests.get().finished?.talk, quests.get().finished?.next], [false, "Trucos en flat"], "sent to Christian for one that starts by itself");
});
check("the second one starts by itself after it, the third one's Christian's", () => {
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
check("shove-it, kickflip and no comply, each landed", () => {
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
  ev(trick("no_comply", "BS No Comply 180"));
  ev(LAND);
  assert.ok(quests.get().done.includes("c2-flat"));
  assert.equal(quests.get().finished?.talk, true);
  quests.step(sample(), STEP);
  assert.equal(quests.status("c3-grinds"), "available", "the third one started by itself");
});

console.log("Christian 3: grinds, slides y stalls");
quests.accept("c3-grinds");
check("the box: a grind or slide on its edge, out of it with a trick, landed (a stall, or rolling off, doesn't count)", () => {
  const on = (style: string, time: number) =>
    quests.step({ ...sample(), mode: "grind", x: 650, y: 368, z: 9, grind: { style, time: 0.4, line: "step-high-s", at: 50 }, time }, STEP);
  // A stall on it, an ollie out: no.
  on("stall", 3000);
  ev({ type: "grindEnd" }, { time: 3000.1 });
  ev(trick("ollie", "Ollie"), { time: 3000.2 });
  ev(LAND, { time: 3000.6 });
  assert.equal(progress("c3-grinds", "box-grind"), 0, "a stall counted");
  // A grind, rolling off its end without a trick: no.
  on("grind", 3010);
  ev({ type: "grindEnd" }, { time: 3010.1 });
  ev(LAND, { time: 3010.5 });
  assert.equal(progress("c3-grinds", "box-grind"), 0, "rolling off counted");
  // A slide, a kickflip out, a fall: no.
  on("slide", 3020);
  ev({ type: "grindEnd" }, { time: 3020.1 });
  ev(trick("kickflip", "Kickflip"), { time: 3020.15 });
  ev({ type: "bail", reason: "x" }, { time: 3020.5 });
  ev(LAND, { time: 3021 });
  assert.equal(progress("c3-grinds", "box-grind"), 0, "a fall counted");
  // A grind on it, a kickflip out, landed: yes.
  on("grind", 3030);
  ev({ type: "grindEnd" }, { time: 3030.1 });
  ev(trick("kickflip", "Kickflip"), { time: 3030.15 });
  ev(LAND, { time: 3030.6 });
  assert.equal(progress("c3-grinds", "box-grind"), 1);
});
check("the round rail, the hubba down to the amateur zone, three different stalls in the Paloma's bowl", () => {
  const grind = (line: string, time: number) => quests.step({ ...sample(), mode: "grind", grind: { style: "grind", time, line } }, STEP);
  grind("barra-cuadrada", 1);
  assert.equal(progress("c3-grinds", "circular"), 0, "the square bar counted");
  grind("barra-circular", 0.5);
  assert.equal(progress("c3-grinds", "circular"), 1);
  grind("hubba-bank", 0.5);
  assert.equal(progress("c3-grinds", "hubba"), 1);
  const bowl = PRINCIPIANTE[0]!;
  const stall = (name: string, at: { x: number; y: number }) => ev({ type: "grindStart", name, style: "stall", kind: "coping" }, at);
  stall("Axle Stall", bowl);
  stall("FS Axle Stall", bowl);
  stall("Tail Stall", { x: 300, y: 300 });
  assert.equal(progress("c3-grinds", "stalls"), 1, "the same stall twice, or one elsewhere, counted");
  stall("Rock and Roll", bowl);
  stall("Disaster", bowl);
  assert.ok(quests.get().done.includes("c3-grinds"));
});

console.log("Christian 4: combos (his board when you talk to him again)");
let bankId = 1000;
const bank = (names: string[], points: number, at: Partial<QuestSample> = {}) => {
  const multiplier = new Set(names).size;
  hud.update({ banked: { id: ++bankId, points, names, base: Math.round(points / multiplier), multiplier } });
  quests.step({ ...sample(), ...at }, STEP);
};
quests.accept("c4-combos");
check("trick, manual, trick, nose manual, trick, in that order", () => {
  bank(["Kickflip", "Nose Manual", "Heelflip", "Manual", "Ollie"], 3000);
  assert.equal(progress("c4-combos", "flat"), 0, "out of order counted");
  bank(["Kickflip", "Manual", "Heelflip", "BS 50-50 Grind", "Nose Manual", "Pop Shuvit"], 3000);
  assert.equal(progress("c4-combos", "flat"), 1);
});
check("over 10,000 in the pro bowl (not elsewhere), and the board waits for the talk", () => {
  const inside = PRO.reduce((a, p) => ({ x: a.x + p.x / PRO.length, y: a.y + p.y / PRO.length }), { x: 0, y: 0 });
  bank(["Kickflip", "Heelflip"], 12_000, FLAT);
  assert.equal(progress("c4-combos", "pro"), 0, "outside the pro bowl counted");
  bank(["Kickflip", "Heelflip"], 12_000, inside);
  assert.ok(quests.get().done.includes("c4-combos"));
  assert.ok(quests.isHeld("c4-combos"), "paid right away");
  quests.release("c4-combos");
  assert.ok(!quests.isHeld("c4-combos"));
  assert.equal(quests.next("christian"), null);
});
check("the flat line rule on its own", () => {
  assert.ok(flatLine({ names: ["Ollie", "Manual", "Kickflip", "Nose Manual", "Heelflip"], base: 1, multiplier: 1, points: 1 }));
  assert.ok(!flatLine({ names: ["Ollie", "Manual", "Kickflip", "Nose Manual"], base: 1, multiplier: 1, points: 1 }));
});

console.log("Mosca: tu menú");
check("chat, your board (menu, hanger, saved) and a competition, each told by the game", () => {
  assert.equal(quests.next("mosca")?.id, "m1-chat");
  quests.accept("m1-chat");
  assert.equal(quests.highlight(), "skater");
  quests.action("menu");
  assert.equal(quests.highlight(), "chat");
  quests.action("chat");
  assert.ok(quests.get().done.includes("m1-chat"));
  quests.accept("m2-tabla");
  quests.action("menu");
  assert.equal(quests.highlight(), "shop");
  quests.action("boardSave");
  quests.action("shop");
  assert.ok(quests.get().done.includes("m2-tabla"));
  quests.accept("m3-comp");
  assert.equal(quests.highlight(), "comp");
  quests.action("comp");
  assert.ok(quests.get().done.includes("m3-comp"));
});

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
check("Christian's four: $15 and his board in the collection", () => {
  let p = base;
  for (const q of QUESTS.filter((q) => q.giver === "christian")) p = applyProfileOp(p, { op: "quest", player: P, quest: q.id }).profile;
  assert.equal(p.coins, 15);
  assert.ok(p.boards.some((b) => b.id === PROFE_BOARD.id));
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
  for (const old of ["q1-primeros-pasos", "q5-combos", "m1-menu"]) assert.ok(QUEST_REWARDS[old], old);
});

console.log(failures ? `\n${failures} failed` : "\nall passed");
process.exit(failures ? 1 : 0);
