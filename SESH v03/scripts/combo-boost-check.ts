/**
 * Landed combos (engine3d → comboBoost): a short push past the usual top speed, stacking combo after
 * combo, never past the nitro's top speed. `npx tsx scripts/combo-boost-check.ts`.
 */
import assert from "node:assert/strict";
import { PHYS } from "../lib/skate/constants";
import { controls } from "../lib/skate/input";
import { SkaterSim } from "../lib/skate/physics";
import { OBSTACLES, heightAt } from "../lib/skate/world";

const sim = new SkaterSim();
controls.releaseAll();
const speed = () => Math.hypot(sim.s.vx, sim.s.vy);
const ride = (seconds: number) => {
  let top = 0;
  for (let t = 0; t < seconds; t += 1 / 120) {
    sim.step(1 / 120, true);
    top = Math.max(top, speed());
  }
  return top;
};
// The race's back straight (x1100..700, y≈30), heading west at push speed.
Object.assign(sim.s, { x: 1150, y: 32, heading: Math.PI, vx: -PHYS.pushTopSpeed, vy: 0 });
sim.s.z = 0;
// Tricks in a combo: a little each, stacking, never past the top speed.
sim.comboBoost(1.2, 1, 90);
const one = ride(0.4);
assert.ok(one > PHYS.pushTopSpeed + 0.5, `a trick pushes: ${one.toFixed(1)}`);
sim.comboBoost(1.2, 1, 90);
const two = ride(0.4);
assert.ok(two > one + 0.5, `two stack up: ${one.toFixed(1)} → ${two.toFixed(1)}`);
for (let i = 0; i < 40; i++) {
  sim.comboBoost(1.2, 1, 90);
  ride(0.3);
}
assert.ok(speed() <= PHYS.maxSpeed + 0.5, `tricks alone stop at the top speed: ${speed().toFixed(1)}`);
// Landing the combo: the last boost, up to 200 (back at the straight's start, at the top speed).
Object.assign(sim.s, { x: 1150, y: 32, z: 0, heading: Math.PI, vx: -PHYS.maxSpeed, vy: 0 });
sim.comboBoost(0.9, 200, 240, 200);
const many = ride(0.9);
assert.ok(many > 185 && many <= 200.5, `landed, up to 200: ${many.toFixed(1)}`);
const after = ride(3);
assert.ok(speed() < many, `and it fades after: ${speed().toFixed(1)} (${after.toFixed(1)})`);
// Rolling fakie (backwards along the board): it pushes the way you go, not where you face.
Object.assign(sim.s, { x: 1150, y: 32, z: 0, heading: 0, vx: -PHYS.pushTopSpeed, vy: 0, fakie: true });
sim.comboBoost(0.9, 30, 120, 200);
const fakie = ride(0.9);
assert.ok(fakie > PHYS.pushTopSpeed + 10 && sim.s.vx < 0, `fakie, pushed the way you go: ${fakie.toFixed(1)}`);
// A fall cancels it, and so does a square hit on a wall on nitro (a fall too).
// (a tall box, a column, with flat floor before its west face)
const col = OBSTACLES.find((o) => o.kind === "box" && o.h > 40 && o.x1 - o.x0 < 40 && [10, 30, 50].every((d) => heightAt(o.x0 - d, (o.y0 + o.y1) / 2) === heightAt(o.x0 - 60, (o.y0 + o.y1) / 2)));
assert.ok(col && col.kind === "box", "a column to hit");
const cy = (col.y0 + col.y1) / 2;
Object.assign(sim.s, { x: col.x0 - 60, y: cy, heading: 0, vx: 130, vy: 0 });
sim.s.z = heightAt(sim.s.x, cy);
// (no nitro: at 130 you bounce off; on nitro: a fall)
ride(1);
assert.notEqual(sim.s.mode, "bail", "at 130 without nitro: no fall");
Object.assign(sim.s, { x: col.x0 - 60, y: cy, heading: 0, vx: 130, vy: 0 });
sim.s.z = heightAt(sim.s.x, cy);
sim.comboBoost(1.5, 1, 1);
ride(1);
assert.equal(sim.s.mode, "bail", `a wall square on at 130 on nitro: a fall (${sim.s.mode} at ${sim.s.x.toFixed(0)}, ${sim.s.y.toFixed(0)})`);
// "Modo chill": a bit slower at the top (a fast one is brought down to it).
const chillSim = new SkaterSim();
chillSim.topScale = PHYS.chillSpeed;
chillSim.pushScale = PHYS.chillPush;
Object.assign(chillSim.s, { x: 1150, y: 32, z: 0, heading: Math.PI, vx: -PHYS.maxSpeed, vy: 0 });
for (let t = 0; t < 0.5; t += 1 / 120) chillSim.step(1 / 120, true);
const chillTop = Math.hypot(chillSim.s.vx, chillSim.s.vy);
assert.ok(chillTop <= PHYS.maxSpeed * PHYS.chillSpeed + 0.5, `chill top speed: ${chillTop.toFixed(1)}`);
console.log(`combo boost ok: ${PHYS.pushTopSpeed} → ${one.toFixed(0)} → ${two.toFixed(0)}, many ${many.toFixed(0)}, after ${speed().toFixed(0)}`);
