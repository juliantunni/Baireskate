/**
 * Landed combos (engine3d → comboBoost): a short push past the usual top speed, stacking combo after
 * combo, never past the nitro's top speed. `npx tsx scripts/combo-boost-check.ts`.
 */
import assert from "node:assert/strict";
import { PHYS } from "../lib/skate/constants";
import { controls } from "../lib/skate/input";
import { SkaterSim } from "../lib/skate/physics";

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
sim.comboBoost(0.6, 25, 120);
const one = ride(0.6);
assert.ok(one > PHYS.pushTopSpeed + 10, `a combo pushes: ${one.toFixed(1)}`);
sim.comboBoost(0.6, 25, 120);
const two = ride(0.6);
assert.ok(two > one + 5, `two stack up: ${one.toFixed(1)} → ${two.toFixed(1)}`);
for (let i = 0; i < 6; i++) {
  sim.comboBoost(1, 50, 160);
  ride(0.3);
}
const many = speed();
assert.ok(many <= PHYS.nitroTopSpeed + 0.5, `never past the nitro's top: ${many.toFixed(1)}`);
const after = ride(3);
assert.ok(speed() < many, `and it fades after: ${speed().toFixed(1)} (${after.toFixed(1)})`);
console.log(`combo boost ok: ${PHYS.pushTopSpeed} → ${one.toFixed(0)} → ${two.toFixed(0)}, many ${many.toFixed(0)}, after ${speed().toFixed(0)}`);
