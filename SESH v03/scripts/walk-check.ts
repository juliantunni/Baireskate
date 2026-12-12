// On foot: off the board, walk, jump, no tricks scored, can't climb a quarter, back on the board.
import { controls } from "../lib/skate/input";
import { SkaterSim } from "../lib/skate/physics";
import { heightAt, slopeAt } from "../lib/skate/world";

let failed = 0;
const check = (ok: boolean, what: string) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) failed += 1;
};
const DT = 1 / 60;
const sim = new SkaterSim();
const run = (s: number) => {
  for (let i = 0; i < s / DT; i += 1) sim.step(DT, true);
};

controls.releaseAll();
sim.reset();
const s = sim.s;
s.z = heightAt(s.x, s.y);
controls.toggleFoot();
run(0.1);
check(s.onFoot, "the toggle gets you off the board");
check(sim.drain().some((e) => e.type === "foot" && e.on), "with a foot event");

const x0 = s.x;
const y0 = s.y;
controls.setStick(0, -1);
run(1);
const walked = Math.hypot(s.x - x0, s.y - y0);
check(walked > 35 && walked < 55, `walks about 50 a second (${walked.toFixed(1)})`);

// Run: Shift held, or tapping again and again (a phone). On open floor (x1246 y237, heading up the map).
{
  const from = () => {
    Object.assign(s, { x: 1246, y: 237, z: heightAt(1246, 237), vx: 0, vy: 0, vz: 0, heading: -Math.PI / 2 });
    run(0.3);
    return { x: s.x, y: s.y };
  };
  const dist = (p: { x: number; y: number }) => Math.hypot(s.x - p.x, s.y - p.y);
  let p = from();
  controls.keyDown("ShiftLeft");
  run(1);
  controls.keyUp("ShiftLeft");
  const ran = dist(p);
  check(ran > 85 && ran < 110, `runs with Shift, about twice as fast (${ran.toFixed(1)})`);
  p = from();
  for (let i = 0; i < 5; i += 1) {
    controls.tap();
    run(0.2);
  }
  const tapped = dist(p);
  check(tapped > 85, `runs tapping again and again (${tapped.toFixed(1)})`);
  run(0.6);
  p = { x: s.x, y: s.y };
  run(1);
  const after = dist(p);
  check(after > 40 && after < 55, `back to walking when the taps stop (${after.toFixed(1)})`);
}

// Jump: a flick of the right stick, like an ollie.
let peak = 0;
const g0 = heightAt(s.x, s.y);
controls.flickBegin();
controls.flickMove(0, 1);
controls.flickMove(0, -1);
controls.flickEnd();
for (let i = 0; i < 60; i += 1) {
  sim.step(DT, true);
  peak = Math.max(peak, s.z - heightAt(s.x, s.y));
}
const ev = sim.drain();
check(peak > 6 && peak < 16, `jumps (${peak.toFixed(1)} up)`);
check(ev.some((e) => e.type === "hop"), "with a hop event");
check(!ev.some((e) => e.type === "pop" || e.type === "trick" || e.type === "land"), "and no trick or landing events (nothing scores)");
check(Math.abs(s.z - heightAt(s.x, s.y)) < 0.01 || g0 !== g0, "back on the ground");

// Walk into something steep: you stop at its foot.
let steep = false;
outer: for (let x = 20; x < 1200; x += 4) for (let y = 20; y < 900; y += 4) {
  const g = slopeAt(x, y);
  if (Math.hypot(g.x, g.y) > 2 && heightAt(x, y) > 5) {
    const dirx = g.x / Math.hypot(g.x, g.y);
    const diry = g.y / Math.hypot(g.x, g.y);
    const sx = x - dirx * 40;
    const sy = y - diry * 40;
    if (Math.abs(slopeAt(sx, sy).x) + Math.abs(slopeAt(sx, sy).y) > 0.05) continue;
    Object.assign(s, { x: sx, y: sy, z: heightAt(sx, sy), vx: 0, vy: 0, vz: 0, heading: Math.atan2(diry, dirx) });
    const start = s.z;
    run(3);
    check(s.z - start < 8, `can't walk up a steep wall at x${Math.round(x)} y${Math.round(y)} (rose ${(s.z - start).toFixed(1)})`);
    steep = true;
    break outer;
  }
}
check(steep, "found a steep wall to try");

controls.setStick(0, 0);
run(0.5);
controls.toggleFoot();
run(0.1);
check(!s.onFoot && s.mode === "ride", "the toggle puts you back on the board");

if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
console.log("walk-check: all good");
