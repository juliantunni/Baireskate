/**
 * The forgiving bits of the feel: tricks flicked just before landing or just after an edge, getting up
 * early from a fall, clean landings, and starts with no fence between the camera and you. `npx tsx scripts/feel-check.ts`.
 */
import assert from "node:assert/strict";
import { PHYS } from "../lib/skate/constants";
import { controls } from "../lib/skate/input";
import { SkaterSim, type SkateEvent, type Skater } from "../lib/skate/physics";
import { clearView, startPoint } from "../lib/skate/start-point";
import type { TrickId } from "../lib/skate/tricks";
import { AREAS, heightAt } from "../lib/skate/world";

const dt = 1 / 120;
const make = (at: Partial<Skater>) => {
  const sim = new SkaterSim();
  controls.releaseAll();
  Object.assign(sim.s, at);
  sim.s.z = heightAt(sim.s.x, sim.s.y);
  return sim;
};
/** Runs it, with things to do at given times; every event with its time. */
const run = (at: Partial<Skater>, seconds: number, todo: { at: number; do: (sim: SkaterSim) => void }[]) => {
  const sim = make(at);
  const out: { t: number; e: SkateEvent }[] = [];
  const left = [...todo].sort((a, b) => a.at - b.at);
  for (let t = 0; t < seconds; t += dt) {
    while (left[0] && left[0].at <= t) left.shift()!.do(sim);
    sim.step(dt, true);
    for (const e of sim.drain()) out.push({ t, e });
  }
  return { sim, out };
};
const flick = (id: TrickId) => () => controls.queueTrick(id);
const named = (out: { e: SkateEvent }[]) => out.flatMap(({ e }) => (e.type === "trick" ? [e.trick.name] : e.type === "bail" ? ["bail"] : []));

// Flat ground by the entrance.
const FLAT = { x: 1240, y: 180, heading: 0, vx: 100, vy: 0 };
const T = run(FLAT, 1.3, [{ at: 0, do: flick("ollie") }]).out.find(({ e }) => e.type === "land")!.t;
const twice = (id: TrickId, before: number) => named(run(FLAT, T + 0.3, [{ at: 0, do: flick("ollie") }, { at: T - before, do: flick(id) }]).out);

for (const ms of [180, 100, 30]) assert.deepEqual(twice("kickflip", ms / 1000), ["Ollie", "Kickflip"], `a kickflip ${ms} ms before landing pops on the ground`);
for (const ms of [130, 60, 20]) assert.deepEqual(twice("ollie", ms / 1000), ["Ollie", "Ollie"], `an ollie ${ms} ms before landing pops on the ground`);
assert.deepEqual(twice("ollie", 0.3), ["Ollie"], "an ollie well up in the air is still nothing");
assert.deepEqual(twice("kickflip", 0.5), ["Ollie", "Late Kickflip"], "a late flip with time to turn is still one");
assert.deepEqual(twice("kickflip", 0.27), ["Ollie", "Late Kickflip", "bail"], "flicked too late but not at the end, it's still a fall");

// Off an edge (what comes after is the park's business: only the pop counts).
let edges = 0;
for (let x = 600; x < 1200 && edges < 6; x += 15)
  for (let y = 60; y < 520 && edges < 6; y += 15)
    for (const heading of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
      const at = { x, y, heading, vx: Math.cos(heading) * 110, vy: Math.sin(heading) * 110 };
      const sim = make(at);
      let off = -1;
      let down = -1;
      for (let t = 0; t < 1.2 && down < 0; t += dt) {
        sim.step(dt, true);
        if (off < 0 && sim.s.mode === "air") off = t;
        if (sim.drain().some((e) => e.type === "land")) down = t;
      }
      if (off < 0.1 || down - off < 0.4) continue;
      // (a lip or a coping throws you up on purpose: only the ones you just roll off)
      const probe = make(at);
      for (let t = 0; t <= off; t += dt) probe.step(dt, true);
      if (!(probe as unknown as { rolledOff: boolean }).rolledOff) continue;
      edges += 1;
      const late = (ms: number) => named(run(at, off + 0.3, [{ at: off + ms / 1000, do: flick("ollie") }]).out).filter((n) => /Ollie/.test(n)).length;
      assert.equal(late(60), 1, `an ollie 60 ms off the edge at ${x},${y} pops`);
      assert.equal(late(160), 0, `…and 160 ms off it doesn't`);
      break;
    }
assert.ok(edges >= 3, `edges to roll off: ${edges}`);

// Getting up from a fall.
const fall = (tap: number | null) => {
  const { out, sim } = run(FLAT, T + 0.05, [{ at: 0, do: flick("ollie") }, { at: T - 0.27, do: flick("kickflip") }]);
  assert.equal(out.at(-1)?.e.type, "bail");
  let t = 0;
  let tapped = tap === null;
  for (; t < 3 && sim.s.mode === "bail"; t += dt) {
    if (!tapped && t >= tap!) {
      controls.tap();
      tapped = true;
    }
    sim.step(dt, true);
  }
  for (let i = 0; i < 60; i++) sim.step(dt, true);
  return { t: t + 0.05, speed: Math.hypot(sim.s.vx, sim.s.vy) };
};
const still = fall(null);
assert.ok(Math.abs(still.t - PHYS.bailSeconds) < 0.08, `on its own: ${still.t.toFixed(2)} s`);
assert.ok(still.speed < 1, "…and standing still");
const early = fall(0.5);
assert.ok(early.t < 0.7 && early.t > 0.55, `a tap gets you up: ${early.t.toFixed(2)} s`);
assert.ok(early.speed > 10, `…rolling: ${early.speed.toFixed(0)}`);
assert.ok(fall(0.1).t > 1.2, "a tap right as you hit doesn't");

// How the landing feels.
const feel = (turn: number) => {
  const { out } = run(FLAT, T + 0.1, [{ at: 0, do: flick("kickflip") }, { at: 0.3, do: (sim) => (sim.s.heading += turn) }]);
  const land = out.find(({ e }) => e.type === "land")?.e;
  return land?.type === "land" ? land.feel : "bail";
};
assert.equal(feel(0), "clean");
assert.equal(feel(0.45), undefined);
assert.equal(feel(0.75), "sketchy");
assert.equal(feel(1.3), "bail");

// A first ollie at a crawl is a clean one too.
const slow = run({ ...FLAT, vx: 25 }, 1.3, [{ at: 0, do: flick("ollie") }]).out.find(({ e }) => e.type === "land")?.e;
assert.equal(slow?.type === "land" ? slow.feel : null, "clean");

// Starts by the entrance: never a fence between the camera and you, and still spread out.
const spots = Array.from({ length: 300 }, () => startPoint(AREAS[0]!));
const area = AREAS[0]!;
assert.ok(spots.every((p) => clearView(p.x, p.y, p.heading)), "a clear view from every start");
assert.ok(spots.filter((p) => p.x === area.x && p.y === area.y).length < 3, "not all on the same mark");
const spread = Math.max(...spots.map((p) => p.y)) - Math.min(...spots.map((p) => p.y));
console.log(`feel-check ok (${edges} edges, starts spread ${spread.toFixed(0)} units, up in ${early.t.toFixed(2)} s)`);
