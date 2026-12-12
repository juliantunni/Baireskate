// The gesture zone's tap: a push on the ground, a grind held for you when tapped in the air over a rail.
import { controls } from "../lib/skate/input";
import { SkaterSim } from "../lib/skate/physics";
import { GRIND_LINES, heightAt } from "../lib/skate/world";

const sim = new SkaterSim();
const dt = 1 / 120;
let ok = true;
const check = (name: string, cond: boolean) => { console.log(cond ? "ok  " : "FAIL", name); if (!cond) ok = false; };
const run = (n: number) => { for (let i = 0; i < n; i++) { sim.step(dt, true); sim.drain(); } };

// Ground: taps push.
sim.reset(); controls.releaseAll();
run(10);
const v0 = Math.hypot(sim.s.vx, sim.s.vy);
controls.tap(); run(30); controls.tap(); run(30);
check("taps on the ground push", Math.hypot(sim.s.vx, sim.s.vy) > v0 + 10);
run(120);
check("…and don't leave a grind held", !controls.grindHeld());

// Air over a rail: one tap early in the air, then nothing held: it grinds, and keeps grinding.
const rail = GRIND_LINES.find((l) => l.kind === "rail" && l.length > 60) ?? GRIND_LINES.find((l) => l.length > 60)!;
let grinded = false, held = 0;
for (const back of [10, 14, 18]) {
  sim.reset(); controls.releaseAll();
  const t = 0.3;
  const px = rail.ax + rail.dx * rail.length * t, py = rail.ay + rail.dy * rail.length * t;
  // Coming along the rail, a little to one side, from above.
  const x0 = px - rail.dx * back - rail.dy * 2, y0 = py - rail.dy * back + rail.dx * 2;
  Object.assign(sim.s, { x: x0, y: y0, z: Math.max(heightAt(x0, y0), rail.h) + 9, mode: "air", vz: 0, heading: Math.atan2(rail.dy, rail.dx), vx: rail.dx * 120 + rail.dy * 12, vy: rail.dy * 120 - rail.dx * 12 });
  controls.tap();
  let frames = 0;
  for (let i = 0; i < 240; i++) {
    sim.step(dt, true); sim.drain();
    if (sim.s.mode === "grind") { grinded = true; frames++; }
  }
  held = Math.max(held, frames);
  if (grinded) break;
}
check(`a tap in the air catches the rail (${rail.id})`, grinded);
check("and the grind lasts without holding anything", held > 30);
// While grinding, a tap lets go: same approach, tap again a moment into the grind.
{
  sim.reset(); controls.releaseAll();
  const t = 0.3, back = 10;
  const px = rail.ax + rail.dx * rail.length * t, py = rail.ay + rail.dy * rail.length * t;
  const x0 = px - rail.dx * back - rail.dy * 2, y0 = py - rail.dy * back + rail.dx * 2;
  Object.assign(sim.s, { x: x0, y: y0, z: Math.max(heightAt(x0, y0), rail.h) + 9, mode: "air", vz: 0, heading: Math.atan2(rail.dy, rail.dx), vx: rail.dx * 120 + rail.dy * 12, vy: rail.dy * 120 - rail.dx * 12 });
  controls.tap();
  let frames = 0, after = "";
  for (let i = 0; i < 240; i++) {
    sim.step(dt, true); sim.drain();
    if (sim.s.mode === "grind" && ++frames === 15) { controls.tap(); run(30); after = sim.s.mode; break; }
  }
  check("a tap while grinding lets go", frames === 15 && after !== "grind");
}
console.log(ok ? "all passed" : "FAILED");
if (!ok) process.exit(1);
