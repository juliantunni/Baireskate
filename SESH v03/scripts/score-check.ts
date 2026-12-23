/**
 * Scoring and stall checks, headless: `npx tsx scripts/score-check.ts`.
 * The first part feeds events straight into the combo tracker (the same one both
 * engines use); the second runs the real physics for stalls.
 */
import assert from "node:assert/strict";
import { hud } from "../lib/skate/hud-store";
import { controls } from "../lib/skate/input";
import { SkaterSim, type SkateEvent, type SkaterMode } from "../lib/skate/physics";
import { ComboTracker, LINE_GRACE_S, trickFamily } from "../lib/skate/score";
import { TRICKS, type TrickDef } from "../lib/skate/tricks";
import { GRIND_LINES, heightAt } from "../lib/skate/world";
import { scoreLine } from "../lib/skate/line";
import { coinsFor } from "../lib/legacy/unlocks";

/** Both engines step the simulation (and tick the combo) at this rate. */
const STEP = 1 / 120;
let failures = 0;
const check = (label: string, fn: () => void) => {
  try {
    fn();
    console.log(`  ok   ${label}`);
  } catch (error) {
    failures += 1;
    console.log(`  FAIL ${label}\n       ${(error as Error).message.split("\n").join("\n       ")}`);
  }
};

// Deterministic randomness (the balance pendulum has noise).
let seed = 12345;
Math.random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

// --- Combo tracker, event by event ---------------------------------------------

const trick = (def: TrickDef, prefix = "", points = def.points): SkateEvent => ({ type: "trick", trick: { ...def, name: `${prefix}${def.name}`, points } });
const land = (): SkateEvent => ({ type: "land", hard: false, spin: null });
const tracker = () => {
  const c = new ComboTracker();
  c.reset();
  return c;
};
/** Runs `seconds` of game time the way the engines do: one tick per step. */
const ride = (c: ComboTracker, seconds: number, mode: SkaterMode = "ride") => {
  for (let t = 0; t < seconds - 1e-9; t += STEP) c.tick(STEP, mode);
};
const combo = () => hud.getSnapshot().combo;
const banked = () => hud.getSnapshot().banked;

console.log("Repeats and variants");
check("same trick three times: 100% / 50% / 25%, multiplier stays x1", () => {
  const c = tracker();
  for (let i = 0; i < 3; i++) {
    c.handle(trick(TRICKS.kickflip));
    c.handle({ type: "land", hard: false, spin: null });
  }
  assert.equal(combo()?.base, 300 + 150 + 75);
  assert.equal(combo()?.multiplier, 1);
});
check("fourth repeat pays 12.5%", () => {
  const c = tracker();
  for (let i = 0; i < 4; i++) c.handle(trick(TRICKS.kickflip));
  assert.equal(combo()?.base, Math.round(300 + 150 + 75 + 37.5));
});
check("three different tricks: full points, x3", () => {
  const c = tracker();
  c.handle(trick(TRICKS.kickflip));
  c.handle(trick(TRICKS.heelflip));
  c.handle(trick(TRICKS.pop_shuvit));
  assert.equal(combo()?.base, 300 + 300 + 250);
  assert.equal(combo()?.multiplier, 3);
});
check("variants (fakie / switch / nollie) pay their own points but don't raise the multiplier", () => {
  const c = tracker();
  c.handle(trick(TRICKS.kickflip));
  c.handle(trick(TRICKS.kickflip, "Fakie ", 345));
  c.handle(trick(TRICKS.kickflip, "Switch ", 375));
  c.handle(trick(TRICKS.nollie_kickflip));
  c.handle(trick(TRICKS.kickflip, "Switch Fakie ", 431));
  assert.equal(combo()?.base, 300 + 345 + 375 + 420 + 431);
  assert.equal(combo()?.multiplier, 1);
});
check("alternating two variants: each halves on its own repeats, still x1", () => {
  const c = tracker();
  for (let i = 0; i < 2; i++) {
    c.handle(trick(TRICKS.kickflip));
    c.handle(trick(TRICKS.kickflip, "Fakie ", 345));
  }
  assert.equal(combo()?.base, Math.round(300 + 345 + 150 + 172.5));
  assert.equal(combo()?.multiplier, 1);
});
check("families: what's a variant and what's a different trick", () => {
  assert.equal(trickFamily("Fakie Kickflip"), "Kickflip");
  assert.equal(trickFamily("Switch Fakie Kickflip"), "Kickflip");
  assert.equal(trickFamily("Nollie Kickflip"), "Kickflip");
  assert.equal(trickFamily("Nollie"), "Ollie");
  assert.equal(trickFamily("Switch Nollie"), "Ollie");
  assert.notEqual(trickFamily("Heelflip"), trickFamily("Kickflip"));
  assert.notEqual(trickFamily("Pop Shuvit"), trickFamily("FS Pop Shuvit"));
  assert.notEqual(trickFamily("Nollie Pop Shuvit"), trickFamily("Nollie Heelflip"));
  assert.equal(trickFamily("Switch BS 50-50 Grind"), "BS 50-50 Grind");
  assert.notEqual(trickFamily("FS 50-50 Grind"), trickFamily("BS 50-50 Grind"));
  assert.equal(trickFamily("Switch Axle Stall"), "Axle Stall");
  assert.notEqual(trickFamily("Manual"), trickFamily("Nose Manual"));
});

console.log("Almost standing still");
const slow = (def: TrickDef): SkateEvent => ({ ...trick(def), slow: true }) as SkateEvent;
check("slow tricks pay half and don't multiply; one done moving still does, even if it was done slow before", () => {
  const c = tracker();
  c.handle(slow(TRICKS.kickflip));
  c.handle(slow(TRICKS.heelflip));
  assert.equal(combo()?.base, 300);
  assert.equal(combo()?.multiplier, 1);
  c.handle(trick(TRICKS.pop_shuvit));
  c.handle(trick(TRICKS.kickflip));
  assert.equal(combo()?.multiplier, 2);
  assert.equal(combo()?.base, 300 + 250 + 150);
});
/** Ten different flips in a row on the flat, as fast as they land; the line banked. */
const tenFlips = (speed: number) => {
  const flat = new SkaterSim();
  controls.releaseAll();
  const c = tracker();
  Object.assign(flat.s, { x: 1150, y: 32, heading: Math.PI, vx: -speed, vy: 0 });
  flat.s.z = heightAt(1150, 32);
  const todo = ["kickflip", "heelflip", "pop_shuvit", "fs_shuvit", "tre_flip", "hardflip", "varial_kickflip", "varial_heelflip", "inward_heelflip", "ollie"] as const;
  const before = banked()?.id ?? 0;
  let i = 0;
  let wait = 0;
  for (let t = 0; t < 20 && (banked()?.id ?? 0) === before; t += STEP) {
    if (flat.s.mode === "ride" && i < todo.length && wait <= 0) {
      controls.queueTrick(todo[i++]!);
      wait = 0.1;
    }
    wait -= STEP;
    // (kept rolling, on the spot)
    if (flat.s.x < 1000) flat.s.x += 100;
    if (speed) flat.s.vx = -speed;
    flat.step(STEP, true);
    for (const e of flat.drain()) c.handle(e);
    c.tick(STEP, flat.s.mode);
  }
  return banked()!;
};
check("ten flips standing still (real physics): x1, no more than 2,000; rolling: x10", () => {
  const still = tenFlips(0);
  assert.equal(still.names.length, 10);
  assert.equal(still.multiplier, 1);
  assert.ok(still.points <= 2000, `${still.points}`);
  const server = scoreLine(still.line);
  assert.ok(Math.abs(server.points - still.points) <= 1, `server ${server.points}`);
  const rolling = tenFlips(100);
  assert.equal(rolling.multiplier, 10);
  assert.ok(rolling.points > 30_000, `${rolling.points}`);
  console.log(`       standing ${still.points}, rolling ${rolling.points}`);
});
console.log("Manuals tire within a combo");
check("the tracker counts them; the tenth, hands off, falls a lot more than the first", () => {
  const c = tracker();
  for (let i = 0; i < 3; i++) {
    c.handle({ type: "manualStart", name: i % 2 ? "Nose Manual" : "Manual" });
    c.handle({ type: "manualEnd" });
    c.handle(trick(TRICKS.kickflip));
  }
  assert.equal(c.manuals, 3);
  c.handle({ type: "bail", reason: "test" });
  assert.equal(c.manuals, 0);
  const held = (before: number) => {
    let ok = 0;
    for (let n = 0; n < 200; n++) {
      const m = new SkaterSim();
      controls.releaseAll();
      Object.assign(m.s, { x: 1150, y: 32, heading: Math.PI, vx: -60, vy: 0 });
      m.s.z = heightAt(1150, 32);
      m.comboManuals = before;
      controls.keyDown("PadManual");
      let fell = false;
      for (let t = 0; t < 1.5 && !fell; t += STEP) {
        m.step(STEP, true);
        fell = m.drain().some((e) => e.type === "bail");
      }
      assert.ok(fell || m.s.manual, "never got into the manual");
      controls.keyUp("PadManual");
      if (!fell) ok += 1;
    }
    return ok / 200;
  };
  const [first, fifth, tenth] = [held(0), held(4), held(9)];
  console.log(`       hands off 1.5 s: first ${first}, fifth ${fifth}, tenth ${tenth}`);
  assert.ok(first >= 0.98 && fifth >= 0.9 && tenth < 0.8, `${first} ${fifth} ${tenth}`);
});

console.log("Coins per banked combo");
check("tiers: <2000 $0, 2000 $1, 5000 $2, 10000 $3, 25000 $5, 50000 $7, 100000 $10, 200000+ $14", () => {
  const cases: [number, number][] = [
    [0, 0], [300, 0], [1999, 0], [2000, 1], [4999, 1], [5000, 2], [9999, 2], [10000, 3], [24999, 3],
    [25000, 5], [49999, 5], [50000, 7], [99999, 7], [100000, 10], [199999, 10], [200000, 14], [2000000, 14],
  ];
  for (const [points, coins] of cases) assert.equal(coinsFor(points), coins, `${points} points`);
});
check("the session's best combo starts over with the session", () => {
  const c = tracker();
  c.handle(trick(TRICKS.kickflip));
  c.handle(land());
  ride(c, 0.5);
  assert.equal(hud.getSnapshot().bestLine, 300);
  c.reset();
  assert.equal(hud.getSnapshot().bestLine, 0);
});

console.log("Stalls");
for (const seconds of [0.5, 2, 5]) {
  check(`stall held ${seconds}s: 100 + 100/s`, () => {
    const c = tracker();
    c.handle({ type: "grindStart", name: "Axle Stall", style: "stall", kind: "coping" });
    ride(c, seconds, "grind");
    assert.equal(combo()?.base, Math.round(100 + 100 * seconds));
  });
}
check("grinds still pay as before (150 + 240/s)", () => {
  const c = tracker();
  c.handle({ type: "grindStart", name: "BS 50-50 Grind", style: "grind", kind: "rail" });
  ride(c, 1, "grind");
  assert.equal(combo()?.base, 150 + 240);
});
check("a repeated stall pays half, its hold too", () => {
  const c = tracker();
  for (let i = 0; i < 2; i++) {
    c.handle({ type: "grindStart", name: "Axle Stall", style: "stall", kind: "coping" });
    ride(c, 1, "grind");
    c.handle({ type: "grindEnd" });
    ride(c, 0.1);
  }
  assert.equal(combo()?.base, 200 + 100);
  assert.equal(combo()?.multiplier, 1);
});

console.log("Chaining and the 0.4 s grace");
assert.equal(LINE_GRACE_S, 0.4);
check("rolling clean: still open at 0.39 s, banked by 0.41 s", () => {
  const c = tracker();
  c.handle(trick(TRICKS.kickflip));
  ride(c, 0.3, "air");
  c.handle(land());
  const before = banked()?.id ?? 0;
  ride(c, 0.39);
  assert.notEqual(combo(), null, "banked too early");
  ride(c, 0.02);
  assert.equal(combo(), null, "not banked after the grace");
  assert.equal(banked()?.id, before + 1);
  assert.equal(banked()?.points, 300);
});
check("time in the air or on a grind doesn't count against the grace", () => {
  const c = tracker();
  c.handle(trick(TRICKS.kickflip));
  ride(c, 2, "air");
  c.handle({ type: "grindStart", name: "BS 50-50 Grind", style: "grind", kind: "rail" });
  ride(c, 2, "grind");
  assert.notEqual(combo(), null);
});
check("stall into a grind: one line, x3", () => {
  const c = tracker();
  c.handle({ type: "grindStart", name: "Axle Stall", style: "stall", kind: "coping" });
  ride(c, 1, "grind");
  c.handle({ type: "grindEnd" });
  ride(c, 0.3); // rolling down the wall
  c.handle(trick(TRICKS.ollie));
  ride(c, 0.5, "air");
  c.handle({ type: "grindStart", name: "BS 5-0 Grind", style: "grind", kind: "coping" });
  ride(c, 0.5, "grind");
  assert.deepEqual(combo()?.names, ["Axle Stall", "Ollie", "BS 5-0 Grind"]);
  assert.equal(combo()?.multiplier, 3);
});
check("manual into a trick", () => {
  const c = tracker();
  c.handle(trick(TRICKS.ollie));
  c.handle(land());
  ride(c, 0.2);
  c.handle({ type: "manualStart", name: "Manual" });
  ride(c, 1.5);
  c.handle({ type: "manualEnd" });
  c.handle(trick(TRICKS.kickflip));
  assert.deepEqual(combo()?.names, ["Ollie", "Manual", "Kickflip"]);
  assert.equal(combo()?.multiplier, 3);
});
check("several tricks, each popped 0.3 s after landing", () => {
  const c = tracker();
  for (const def of [TRICKS.kickflip, TRICKS.heelflip, TRICKS.tre_flip, TRICKS.hardflip]) {
    c.handle(trick(def));
    ride(c, 0.5, "air");
    c.handle(land());
    ride(c, 0.3);
  }
  assert.equal(combo()?.multiplier, 4);
  ride(c, 0.2);
  assert.equal(combo(), null);
  assert.equal(banked()?.points, (300 + 300 + 650 + 520) * 4);
});
check("a bail throws the line away", () => {
  const c = tracker();
  c.handle({ type: "grindStart", name: "Axle Stall", style: "stall", kind: "coping" });
  ride(c, 1, "grind");
  c.handle({ type: "bail", reason: "test" });
  assert.equal(combo(), null);
  assert.equal(banked()?.points ?? 0, 0);
});

// --- Real physics: stalls on a bowl's coping -------------------------------------

const sim = new SkaterSim();
const coping = GRIND_LINES.find((l) => l.id === "bowls-coping-5-20");
assert.ok(coping?.out, "test coping not found");

/** Squares into the coping holding the right stick; then runs `seconds`, `lean` steering the balance. */
function stall(seconds: number, lean: (balance: number) => number, onStall?: (t: number) => void) {
  const l = coping!;
  const out = l.out!;
  sim.reset();
  controls.releaseAll();
  const x = l.ax + (l.dx * l.length) / 2 - out.x * 30;
  const y = l.ay + (l.dy * l.length) / 2 - out.y * 30;
  Object.assign(sim.s, { x, y, heading: Math.atan2(out.y, out.x), vx: out.x * 200, vy: out.y * 200 });
  sim.s.z = heightAt(x, y);
  const c = new ComboTracker();
  c.reset();
  controls.flickBegin();
  const events: SkateEvent[] = [];
  let start = -1;
  let end = -1;
  for (let t = 0; t < seconds; t += STEP) {
    const g = sim.s.grind;
    if (g && g.style === "stall") {
      controls.setStick(lean(g.balance), 0);
      if (start >= 0) onStall?.(t - start);
    } else controls.setStick(0, 0);
    sim.step(STEP, true);
    for (const e of sim.drain()) {
      events.push(e);
      c.handle(e);
      if (e.type === "grindStart" && e.style === "stall") start = t;
      if (e.type === "grindEnd" && start >= 0 && end < 0) end = t;
    }
    c.tick(STEP, sim.s.mode);
  }
  controls.flickEnd();
  controls.setStick(0, 0);
  return { events, held: end >= 0 && start >= 0 ? end - start : -1, combo: combo(), banked: banked() };
}

/** Stall hands-off until the balance goes, then a kickflip `after` seconds later: the names in the line. */
function stallThenPop(after: number) {
  let endedAt = -1;
  let popped = false;
  const names: string[] = [];
  const l = coping!;
  const out = l.out!;
  sim.reset();
  controls.releaseAll();
  const x = l.ax + (l.dx * l.length) / 2 - out.x * 30;
  const y = l.ay + (l.dy * l.length) / 2 - out.y * 30;
  Object.assign(sim.s, { x, y, heading: Math.atan2(out.y, out.x), vx: out.x * 200, vy: out.y * 200 });
  sim.s.z = heightAt(x, y);
  const c = new ComboTracker();
  c.reset();
  controls.flickBegin();
  const events: SkateEvent[] = [];
  for (let t = 0; t < 6; t += STEP) {
    if (endedAt >= 0 && !popped && t - endedAt >= after) {
      controls.queueTrick("kickflip");
      controls.keyUp("KeyJ");
      popped = true;
    }
    sim.step(STEP, true);
    for (const e of sim.drain()) {
      events.push(e);
      c.handle(e);
      if (e.type === "grindEnd" && endedAt < 0) {
        endedAt = t;
        controls.flickEnd();
      }
    }
    c.tick(STEP, sim.s.mode);
    const now = combo();
    if (now) names.splice(0, names.length, ...now.names);
  }
  return { events, names };
}

const holds = (lean: (b: number) => number) => {
  const out: number[] = [];
  for (let i = 0; i < 15; i++) out.push(stall(16, lean).held);
  return out.sort((a, b) => a - b);
};
const fmt = (xs: number[]) => `min ${xs[0]!.toFixed(1)}s, median ${xs[xs.length >> 1]!.toFixed(1)}s, max ${xs.at(-1)!.toFixed(1)}s`;

check("hands off: the stall ends by losing balance, back into the bowl, no bail", () => {
  const r = stall(8, () => 0);
  assert.ok(r.events.some((e) => e.type === "grindStart" && e.style === "stall"), "no stall");
  // (seconds later, the stick still held, you may lock onto the coping across and fall off that: another matter)
  const end = r.events.findIndex((e) => e.type === "grindEnd");
  const next = r.events.slice(end + 1).find((e) => e.type === "bail" || e.type === "grindStart" || e.type === "land");
  assert.ok(end >= 0 && next?.type !== "bail", "bailed");
  assert.ok(r.held > 1 && r.held < 6, `held ${r.held.toFixed(2)}s`);
  // Rolled back down the wall clean: the line was banked, not thrown away.
  assert.ok((r.banked?.points ?? 0) > 0, "line not banked");
});
const handsOff = holds(() => 0);
const correcting = holds((b) => Math.max(-1, Math.min(1, b * 1.6)));
const good = holds((b) => Math.max(-1, Math.min(1, b * 3)));
console.log(`       hands off  ${fmt(handsOff)}`);
console.log(`       correcting ${fmt(correcting)}`);
console.log(`       good       ${fmt(good)}`);
check("correcting the balance holds the stall longer", () => {
  assert.ok(correcting[7]! > handsOff[7]! + 0.5, "correcting doesn't help");
  assert.ok(good[7]! >= correcting[7]!, "better correcting doesn't help more");
});
check("it always ends (gets harder until nobody holds it)", () => {
  assert.ok(good.at(-1)! <= 12.01, `held ${good.at(-1)}s`);
});
check("letting go of the stick still drops you back in", () => {
  let released = false;
  const r = stall(3, () => 0, (t) => {
    if (t > 0.5 && !released) {
      controls.flickEnd();
      released = true;
    }
  });
  assert.ok(r.held > 0.45 && r.held < 0.6, `held ${r.held.toFixed(2)}s`);
  assert.ok(!r.events.some((e) => e.type === "bail"));
});
check("after losing the balance the line goes on: a kickflip 0.2 s later chains", () => {
  const r = stallThenPop(0.2);
  assert.ok(!r.events.some((e) => e.type === "bail"), "bailed");
  // (the stick held still onto the coping: a Rock and Roll, lockStall / stallName)
  assert.ok(r.names.includes("Rock and Roll") && r.names.includes("Kickflip"), `line: ${r.names.join(", ")}`);
});
check("a flip out of the stall lands or bails like any trick (a bail loses the line)", () => {
  let popped = false;
  const r = stall(3, () => 0, (t) => {
    if (t > 0.3 && !popped) {
      controls.queueTrick("tre_flip"); // 360 flip: the slowest
      controls.keyUp("KeyO");
      popped = true;
    }
  });
  const bailed = r.events.some((e) => e.type === "bail");
  const flipped = r.events.some((e) => e.type === "trick");
  assert.ok(flipped, "no trick out of the stall");
  console.log(`       (360 flip out of the stall: ${bailed ? "bailed, combo lost" : "landed"})`);
  if (bailed) assert.equal(r.banked?.points ?? 0, 0);
});

console.log(failures ? `\n${failures} failed` : "\nall passed");
process.exit(failures ? 1 : 0);
