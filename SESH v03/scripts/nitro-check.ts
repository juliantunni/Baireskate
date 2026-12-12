/**
 * Nitro (races): fired at speed on open floor it takes you past the usual top speed (never near what
 * the live server refuses, 450), then the extra fades away. `npx tsx scripts/nitro-check.ts`.
 */
import assert from "node:assert/strict";
import { PHYS } from "../lib/skate/constants";
import { nitroFill } from "../lib/multiplayer/comp";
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
const before = ride(0.3);
assert.ok(before <= PHYS.maxSpeed + 0.01, `no nitro: ${before}`);
sim.nitro = PHYS.nitroSeconds;
const boosted = ride(PHYS.nitroSeconds);
assert.ok(boosted > PHYS.maxSpeed + 30, `nitro gets past the top speed: ${boosted.toFixed(1)}`);
assert.ok(boosted <= PHYS.nitroTopSpeed + 0.5 && boosted < 450, `and not beyond nitro's: ${boosted.toFixed(1)}`);
ride(PHYS.nitroFade + 0.2);
// (ramps and the air can still take you a little past the top speed, as without nitro)
assert.ok(speed() <= PHYS.maxSpeed * 1.1, `it fades back: ${speed().toFixed(1)}`);
assert.ok(nitroFill(100) < 0.25 && nitroFill(2500) === 1 && nitroFill(900) > nitroFill(400), "better combos fill more");
console.log(`nitro-check: all passed (top ${boosted.toFixed(0)} vs ${PHYS.maxSpeed})`);
