/** The tube's leaning mouths: where its roof and its inside end, by height, and rides through and over it. */
import { PHYS } from "../lib/skate/constants";
import assert from "node:assert/strict";
import { controls } from "../lib/skate/input";
import { SkaterSim } from "../lib/skate/physics";
import { SHELLS, heightAt, pipeInset, roofAt } from "../lib/skate/world";

const id = SHELLS.findIndex((s) => s.kind === "pipe" && !s.bridge);
const tube = SHELLS[id]!;
assert.ok(tube.kind === "pipe" && tube.lean, "the tube has no lean");
const L = Math.hypot(tube.bx - tube.ax, tube.by - tube.ay);
const ux = (tube.bx - tube.ax) / L;
const uy = (tube.by - tube.ay) / L;
const at = (t: number, across = 0) => ({ x: tube.ax + ux * t - uy * across, y: tube.ay + uy * t + ux * across });
const crown = tube.cz + tube.r + 3;
const inset = pipeInset(tube, crown);

// The roof stops where the leaning mouth does, both ends alike.
for (const [t, solid] of [[inset - 1, false], [inset + 1, true], [L - inset - 1, true], [L - inset + 1, false]] as const) {
  const p = at(t);
  assert.equal(roofAt(p.x, p.y, crown) > -Infinity, solid, `roof at ${t.toFixed(1)}`);
}
// The roof is the old one, rim to rim (67.65); it's the foot that carries on past the rims.
assert.ok(Math.abs(L - 2 * inset - 67.65) < 0.1, `roof ${(L - 2 * inset).toFixed(2)} long`);
// Lower down the sides it reaches further out.
const side = Math.sqrt((tube.r + 3) ** 2 - (12 - tube.cz) ** 2);
for (const [t, solid] of [[pipeInset(tube, 12) - 1, false], [pipeInset(tube, 12) + 1, true]] as const) {
  const p = at(t, side);
  assert.equal(roofAt(p.x, p.y, 12) > -Infinity, solid, `side at ${t.toFixed(1)}`);
}

// Straight through from each end, and at an angle to go up the wall: never stuck, never through the shell.
const sim = new SkaterSim();
let looped = 0;
for (const from of [-1, 1]) {
  for (const speed of [120, 220, 320, 450]) {
    for (const angle of [0, 0.3, -0.3, 0.6, -0.6, 0.9, -0.9, 1.2, -1.2]) {
      sim.reset();
      controls.releaseAll();
      const start = at(from < 0 ? 2 : L - 2);
      const heading = Math.atan2(-uy * from, -ux * from) + angle;
      Object.assign(sim.s, { ...start, heading, vx: Math.cos(heading) * speed, vy: Math.sin(heading) * speed, z: heightAt(start.x, start.y) });
      // (going in on a combo's nitro: since 25-dic the top speed alone doesn't take you round the top)
      sim.comboBoost(2, PHYS.comboTopSpeed - PHYS.pushTopSpeed, 400, PHYS.comboTopSpeed);
      let left = false;
      for (let t = 0; t < 4; t += 1 / 120) {
        sim.step(1 / 120, true);
        sim.drain();
        const s = sim.s;
        assert.ok(Number.isFinite(s.x + s.y + s.z), "position lost");
        const along = (s.x - tube.ax) * ux + (s.y - tube.ay) * uy;
        if (s.shell?.id === id) {
          if (s.z > tube.cz + tube.r * 0.8) looped++;
          // (a step's travel past the edge at most)
          const edge = pipeInset(tube, s.z) - 6;
          assert.ok(along >= edge && along <= L - edge, `on a wall that isn't there: ${along.toFixed(1)} at height ${s.z.toFixed(1)}`);
        }
        if (along < -5 || along > L + 5) left = true;
      }
      assert.ok(left || speed < 200, `stuck inside: from ${from}, ${speed}, ${angle}`);
    }
  }
}
assert.ok(looped > 0, "nobody reached the top of the tube");

// Stopped dead at the bottom (Julián 28-dic: stuck there, jumping didn't help, no walking): a kick gets you rolling, and you can get off.
{
  const mid = at(L / 2);
  const run = (fn: () => void, secs: number) => {
    fn();
    for (let t = 0; t < secs; t += 1 / 120) {
      sim.step(1 / 120, true);
      sim.drain();
    }
  };
  const stop = () => {
    sim.reset();
    controls.releaseAll();
    const h = Math.atan2(uy, ux);
    Object.assign(sim.s, { ...mid, heading: h, vx: Math.cos(h) * 60, vy: Math.sin(h) * 60, z: heightAt(mid.x, mid.y) });
    run(() => undefined, 0.4);
    assert.ok(sim.s.shell?.id === id, "not in the tube");
    Object.assign(sim.s, { vx: 0, vy: 0, vz: 0 });
    run(() => undefined, 1);
  };
  stop();
  run(() => controls.kick(), 0.2);
  assert.ok(Math.hypot(sim.s.vx, sim.s.vy, sim.s.vz) > 15, "a kick from a standstill in the tube does nothing");
  stop();
  run(() => controls.toggleFoot(), 0.2);
  assert.ok(sim.s.onFoot && !sim.s.shell, "can't get off the board at the bottom of the tube");
  run(() => controls.toggleFoot(), 0.3);
  assert.ok(!sim.s.onFoot && sim.s.mode === "ride", "can't get back on the board in the tube");
}
console.log("tube-check: all passed");
