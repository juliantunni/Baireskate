/**
 * Quests, headless: `npx tsx scripts/quest-check.ts`. Objectives are fed what
 * the engine feeds them (real physics where it matters: the stairs, the
 * pyramid, the bank), and the server's side pays each reward once, in order.
 */
import assert from "node:assert/strict";
import { spendPaint, applyProfileOp } from "../lib/server/park-rules";
import { QUESTS, QUEST_BY_ID } from "../lib/quests/quests";
import { PROFE_BOARD, QUEST_REWARDS } from "../lib/quests/rewards";
import { quests } from "../lib/quests/tracker";
import type { QuestSample } from "../lib/quests/types";
import { hud } from "../lib/skate/hud-store";
import { controls } from "../lib/skate/input";
import { SkaterSim, horizontalSpeed, type SkateEvent } from "../lib/skate/physics";
import { ORIGIN as O, PILETON_BAJO } from "../lib/skate/maps/villa-luro";
import { heightAt, slopeAt, terrainAt } from "../lib/skate/world";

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
    grind: s.mode === "grind" && s.grind ? { style: s.grind.style, time: s.grind.time } : null,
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

console.log("Quest 1: primeros pasos");
check("it's the first one offered", () => assert.equal(quests.next("christian")?.id, "q1-primeros-pasos"));
quests.accept("q1-primeros-pasos");
check("pushing, turning both ways and braking (real physics)", () => {
  place(1200 + O, 330 + O, Math.PI / 2, 0);
  for (let k = 0; k < 5; k++) {
    controls.kick();
    run(0.3);
  }
  assert.equal(progress("q1-primeros-pasos", "push"), 1, "push");
  for (const side of [-1, 1]) {
    controls.setStick(side, 0);
    for (let k = 0; k < 4; k++) {
      controls.kick();
      run(0.3);
    }
  }
  assert.equal(progress("q1-primeros-pasos", "turn"), 1, "turn");
  // (back on the open flat, rolling: the turns may have ended against something)
  place(1200 + O, 330 + O, Math.PI / 2, 70);
  run(0.2);
  controls.setStick(0, 1);
  run(2);
  controls.setStick(0, 0);
  assert.equal(progress("q1-primeros-pasos", "brake"), 1, "brake");
});
check("the lap: all four sides within 40 s (not 60)", () => {
  const lap = QUEST_BY_ID.get("q1-primeros-pasos")!.objectives.find((o) => o.id === "lap")!.markers!;
  const at = (i: number, time: number) => quests.step({ ...sample(), x: lap[i]!.x, y: lap[i]!.y, time }, STEP);
  at(0, 1000);
  at(1, 1020);
  at(2, 1040);
  at(3, 1060);
  assert.equal(progress("q1-primeros-pasos", "lap"), 0, "a 60 s lap counted");
  at(0, 1070);
  at(1, 1080);
  assert.equal(progress("q1-primeros-pasos", "lap"), 1, "a 30 s lap didn't count");
});
check("carving the bank (3 s on its walls, at speed)", () => {
  // A point on the bank's wall.
  let spot: { x: number; y: number } | null = null;
  for (let x = 1010 + O; x < 1130 + O && !spot; x += 2) for (let y = 60 + O; y < 410 + O && !spot; y += 2) {
    const inside = (() => { let c = false; for (let i = 0, j = PILETON_BAJO.length - 1; i < PILETON_BAJO.length; j = i++) { const a = PILETON_BAJO[i]!, b = PILETON_BAJO[j]!; if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) c = !c; } return c; })();
    if (inside && terrainAt(x, y) < -4 && Math.hypot(slopeAt(x, y).x, slopeAt(x, y).y) > 0.12) spot = { x, y };
  }
  assert.ok(spot, "no bank wall found");
  for (let i = 0; i < 400; i++) quests.step({ ...sample(), x: spot!.x, y: spot!.y, z: terrainAt(spot!.x, spot!.y), mode: "ride", speed: 80 }, STEP);
  assert.ok(progress("q1-primeros-pasos", "carve") >= 3 || quests.get().done.includes("q1-primeros-pasos"));
});
check("all done: the quest completes, the next is offered", () => {
  assert.ok(quests.get().done.includes("q1-primeros-pasos"));
  assert.equal(quests.get().active, null);
  assert.equal(quests.next("christian")?.id, "q2-ollie-manuals");
});

console.log("Quest 2: ollie y manuals");
quests.accept("q2-ollie-manuals");
check("an ollie off the deck down the stairs (real physics)", () => {
  let landedAt: { x: number; y: number; z: number } | null = null;
  for (const speed of [70, 85, 100, 120]) {
    place(1003 + O, 72 + O, Math.PI, speed);
    run(0.12);
    controls.queueTrick("ollie");
    controls.keyUp("Space");
    run(1.6, () => undefined);
    landedAt = { x: sim.s.x, y: sim.s.y, z: sim.s.z };
    if (progress("q2-ollie-manuals", "landing") >= 1) {
      console.log(`       (landed in the marked zone at ${speed}: x ${landedAt.x.toFixed(0)}, z ${landedAt.z.toFixed(0)})`);
      break;
    }
  }
  assert.equal(progress("q2-ollie-manuals", "stairs"), 1, `stairs not counted (ended at ${JSON.stringify(landedAt)})`);
  assert.equal(progress("q2-ollie-manuals", "landing"), 1, "never landed in the zone");
});
check("rolling down without popping doesn't count as an ollie", () => {
  // (checked on a fresh objective memory: the quest's stairs objective is done already, so test the rule directly)
  const stairs = QUEST_BY_ID.get("q2-ollie-manuals")!.objectives.find((o) => o.id === "stairs")!;
  const mem = {};
  const land: SkateEvent = { type: "land", hard: false, spin: null };
  assert.equal(stairs.update({ kind: "event", e: land, s: { ...sample(), x: 900 + O, y: 72 + O, z: -23 } }, 0, mem), 0);
});
check("manual and nose manual on the pyramid (real physics, stick all the way)", () => {
  for (const [y, label] of [[1, "manual"], [-1, "nose"]] as const) {
    place(830 + O, 190 + O, 0.3, 60);
    sim.s.z = heightAt(830 + O, 190 + O);
    controls.flickBegin();
    controls.flickMove(0, y);
    run(1.4);
    controls.flickEnd();
    run(0.2);
    assert.equal(progress("q2-ollie-manuals", label), 1, `${label} not counted`);
  }
  assert.ok(quests.get().done.includes("q2-ollie-manuals"));
});

console.log("Quest 3: primeros trucos");
quests.accept("q3-primeros-trucos");
check("three different flips, landed (a bailed one doesn't count)", () => {
  const trick = (name: string) => ({ type: "trick", trick: { id: "kickflip", name, points: 300, roll: 1, yaw: 0, duration: 0.4, nose: false } }) as SkateEvent;
  ev(trick("Kickflip"));
  ev({ type: "land", hard: false, spin: null });
  ev(trick("Heelflip"));
  ev({ type: "bail", reason: "x" });
  ev(trick("Fakie Kickflip"));
  ev({ type: "land", hard: false, spin: null });
  assert.equal(progress("q3-primeros-trucos", "flips"), 1, "a variant or a bailed flip counted");
  ev(trick("Heelflip"));
  ev({ type: "land", hard: false, spin: null });
  ev(trick("360 Flip"));
  ev({ type: "land", hard: false, spin: null });
  assert.equal(progress("q3-primeros-trucos", "flips"), 3);
});
let bankId = 1000;
const bank = (names: string[], points: number) => {
  const multiplier = new Set(names).size;
  hud.update({ banked: { id: ++bankId, points, names, base: Math.round(points / multiplier), multiplier } });
  quests.step(sample(), STEP);
};
check("a banked line of three different tricks (two isn't enough)", () => {
  bank(["Kickflip", "Heelflip"], 1200);
  assert.equal(progress("q3-primeros-trucos", "combo"), 0);
  bank(["Kickflip", "BS 50-50 Grind", "Heelflip"], 2400);
  assert.ok(quests.get().done.includes("q3-primeros-trucos"));
});

console.log("Quest 4: grinds");
quests.accept("q4-grinds");
check("grind, hold it 2 s, get off and land", () => {
  ev({ type: "grindStart", name: "BS 50-50 Grind", style: "grind", kind: "rail" });
  quests.step({ ...sample(), mode: "grind", grind: { style: "grind", time: 1.2 } }, STEP);
  assert.equal(progress("q4-grinds", "hold"), 0);
  quests.step({ ...sample(), mode: "grind", grind: { style: "grind", time: 2.05 } }, STEP);
  assert.equal(progress("q4-grinds", "hold"), 1);
  ev({ type: "grindEnd" });
  ev({ type: "bail", reason: "x" });
  ev({ type: "land", hard: false, spin: null });
  assert.equal(progress("q4-grinds", "exit"), 0, "a bail counted as getting off clean");
  ev({ type: "grindStart", name: "BS 50-50 Grind", style: "grind", kind: "rail" });
  ev({ type: "grindEnd" });
  ev({ type: "land", hard: false, spin: null });
  assert.ok(quests.get().done.includes("q4-grinds"));
});

console.log("Quest 5: combos");
quests.accept("q5-combos");
check("three tricks, a mix with a grind or manual, and 5,000 points", () => {
  bank(["Kickflip", "Manual", "Heelflip"], 3000);
  assert.equal(progress("q5-combos", "chain"), 0, "two tricks counted as three");
  assert.equal(progress("q5-combos", "mix"), 1);
  bank(["Kickflip", "Heelflip", "360 Flip"], 4800);
  assert.equal(progress("q5-combos", "chain"), 1);
  assert.equal(progress("q5-combos", "score"), 0);
  bank(["Ollie", "BS 5-0 Grind"], 5200);
  assert.ok(quests.get().done.includes("q5-combos"));
  assert.equal(quests.next("christian"), null);
});

console.log("Server: rewards");
const P = "p-quest-check-01";
const base = applyProfileOp(undefined, { op: "profile", player: P }).profile;
check("in order only", () => {
  assert.throws(() => applyProfileOp(base, { op: "quest", player: P, quest: "q2-ollie-manuals" }), /todavía no/);
});
check("each reward once", () => {
  const one = applyProfileOp(base, { op: "quest", player: P, quest: "q1-primeros-pasos" });
  assert.equal(one.profile.coins, 5);
  const again = applyProfileOp(one.profile, { op: "quest", player: P, quest: "q1-primeros-pasos" });
  assert.equal(again.profile.coins, 5);
});
check("Christian's five: $45 and his board in the collection", () => {
  let p = base;
  for (const q of QUESTS.filter((q) => q.giver === "christian")) p = applyProfileOp(p, { op: "quest", player: P, quest: q.id }).profile;
  assert.equal(p.coins, 45);
  assert.ok(p.boards.some((b) => b.id === PROFE_BOARD.id));
});
check("every quest: $60 and the rat's can of your own colour, full; its colour free to change while full, a refill otherwise", () => {
  let p = base;
  for (const q of QUESTS) p = applyProfileOp(p, { op: "quest", player: P, quest: q.id }).profile;
  assert.equal(p.coins, 60);
  assert.equal(Object.keys(p.quests ?? {}).length, QUESTS.length);
  assert.ok(p.customColor);
  assert.equal(p.paint?.["color:custom"], 816);
  p = applyProfileOp(p, { op: "buy", player: P, item: "color:custom", hex: "#123456" }).profile;
  assert.equal(p.customColor, "#123456");
  assert.equal(p.coins, 60);
  // Paint with it (its colour is the can's), then refill in another colour.
  const stroke = { id: "k1", author: "x", color: "#123456", width: 2, pts: [0, 0, 0, 0, 1, 0, 100, 0, 0, 0, 1, 0], breaks: [] } as never;
  p = spendPaint(p, stroke).profile as typeof p;
  assert.ok((p.paint?.["color:custom"] ?? 0) < 816);
  p = applyProfileOp(p, { op: "buy", player: P, item: "color:custom", hex: "#abcdef" }).profile;
  assert.equal(p.customColor, "#abcdef");
  assert.equal(p.paint?.["color:custom"], 816);
  assert.equal(p.coins, 45);
  assert.throws(() => applyProfileOp(base, { op: "buy", player: P, item: "color:custom", hex: "#abcdef" }));
});
check("every quest has a reward and every reward a quest", () => {
  assert.deepEqual(QUESTS.map((q) => q.id).sort(), Object.keys(QUEST_REWARDS).sort());
});

console.log(failures ? `\n${failures} failed` : "\nall passed");
process.exit(failures ? 1 : 0);
