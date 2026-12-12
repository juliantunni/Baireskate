/**
 * Letting go of a stall on any ledge (a hubba's edge) or rail, anywhere along it, whichever stall and way
 * round: you must be able to ride away (it used to leave you on the edge, half inside the hubba, stuck).
 * Same popping a trick out of the stall (a flick), and never ending up inside a hubba.
 * `npx tsx scripts/stall-check.ts`
 */
import { controls } from "../lib/skate/input";
import { SkaterSim } from "../lib/skate/physics";
import { GRIND_LINE_BY_ID, heightAt, hubbaEscape } from "../lib/skate/world";
const dt = 1 / 120;
let stuck = 0, total = 0;
for (const id of [...GRIND_LINE_BY_ID.values()].filter((l) => l.kind !== "coping").map((l) => l.id)) {
  const line = GRIND_LINE_BY_ID.get(id)!;
  for (const frac of [0.3, 0.5, 0.7]) for (const name of ["axle", "tail", "nose"]) for (const outSign of [1, -1]) for (const h0 of [0, 1, 2, 3]) for (const exit of ["letgo", "pop"]) {
    const sim = new SkaterSim();
    controls.releaseAll();
    const along = line.length * frac;
    const nx = -line.dy * outSign, ny = line.dx * outSign;
    sim.s.heading = h0 * Math.PI / 2 + Math.atan2(line.dy, line.dx);
    (controls as any).stallName = () => (name === "axle" ? "Axle Stall" : name === "tail" ? "Tail Stall" : "Nose Stall");
    (sim as any).lockStall(line, along, { x: nx, y: ny });
    (sim as any).acceptInput = true;
    if (exit === "pop") {
      // pop a trick out of it (a flick), then let the landing play out
      (sim as any).grindStep(dt, true, "kickflip");
      controls.releaseAll();
      for (let k = 0; k < 240 && sim.s.mode !== "ride"; k++) { sim.step(dt, true); sim.drain(); }
    } else {
      // let go: drop in
      for (let k = 0; k < 5; k++) { sim.step(dt, true); sim.drain(); }
    }
    const x0 = sim.s.x, y0 = sim.s.y;
    let moved = 0, inside = hubbaEscape(x0, y0, sim.s.z) ? 1 : 0;
    for (const dir of [0, 1, 2, 3]) {
      const save = JSON.parse(JSON.stringify(sim.s));
      controls.releaseAll();
      for (let k = 0; k < 240; k++) { controls.setStick(dir === 1 ? 1 : dir === 3 ? -1 : 0, dir === 2 ? 1 : -1); if (k % 30 === 0) controls.kick(); sim.step(dt, true); sim.drain(); }
      moved = Math.max(moved, Math.hypot(sim.s.x - x0, sim.s.y - y0));
      if (hubbaEscape(sim.s.x, sim.s.y, sim.s.z)) inside++;
      Object.assign(sim.s, save);
    }
    total++;
    if (moved < 10 || inside) { stuck++; console.log("STUCK", exit, id, frac, name, outSign, h0, sim.s.mode, x0.toFixed(1), y0.toFixed(1), "z", sim.s.z.toFixed(1), "floor", heightAt(x0, y0).toFixed(1), "moved", moved.toFixed(1), "inside", inside); }
  }
}
if (stuck) { console.log(`stall-check: ${stuck} of ${total} stuck`); process.exit(1); }
console.log(`stall-check: all ${total} ride away`);
