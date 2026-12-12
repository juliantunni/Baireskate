import { controls } from "../lib/skate/input";
import { SkaterSim } from "../lib/skate/physics";
import { RAILS, heightAt, CONCRETE_HUBBA_W } from "../lib/skate/world";

/** Ride at every concrete hubba from all round it; report runs that end up inside one or stuck. */
const sim = new SkaterSim();
const dt = 1 / 120;
const hubbas = RAILS.filter((r) => r.material === "concrete");
function inBlock(x: number, y: number, z: number): string | null {
  for (const r of hubbas) {
    const dx = r.bx - r.ax, dy = r.by - r.ay, L2 = dx * dx + dy * dy;
    const t = ((x - r.ax) * dx + (y - r.ay) * dy) / L2;
    if (t < 0 || t > 1) continue;
    const side = Math.abs((x - r.ax) * dy - (y - r.ay) * dx) / Math.sqrt(L2);
    const half = (r.width ?? CONCRETE_HUBBA_W) / 2;
    const top = r.h + (( r.hb ?? r.h) - r.h) * t;
    if (side < half - 1 && z < top - 3) return r.id;
  }
  return null;
}
/** From where the sim is now: does turning away (either side) and pushing get you 30+ away? (restores the sim after) */
function escapes(): boolean {
  const save = { ...sim.s };
  let out = false;
  for (const sx of [-1, 1]) {
    Object.assign(sim.s, save); controls.releaseAll();
    for (let k = 0; k < 240; k++) { controls.setStick(sx, k < 60 ? 0 : -1); if (k % 30 === 0) controls.kick(); sim.step(dt, true); sim.drain(); }
    if (Math.hypot(sim.s.x - save.x, sim.s.y - save.y) > 30) out = true;
  }
  Object.assign(sim.s, save); controls.releaseAll();
  return out;
}
let bad = 0, total = 0;
for (const r of hubbas) {
  const len = Math.hypot(r.bx - r.ax, r.by - r.ay);
  const ux = (r.bx - r.ax) / len, uy = (r.by - r.ay) / len;
  const nx = -uy, ny = ux;
  for (let t = -0.1; t <= 1.1; t += 0.05) {
    for (const s of [1, -1]) {
      for (const ang of [0, 0.4, -0.4, 0.8, -0.8, 1.2, -1.2]) {
        for (const speed of [60, 140, 250]) { for (const vz0 of [0]) { for (const steer of [0]) {
          const px = r.ax + (r.bx - r.ax) * t, py = r.ay + (r.by - r.ay) * t;
          // start 12 out, heading in towards the hubba
          let dirx = -nx * s, diry = -ny * s;
          const c = Math.cos(ang), si = Math.sin(ang);
          [dirx, diry] = [dirx * c - diry * si, dirx * si + diry * c];
          const x0 = px - dirx * 14, y0 = py - diry * 14;
          sim.reset(); controls.releaseAll();
          Object.assign(sim.s, { x: x0, y: y0, heading: Math.atan2(diry, dirx), vx: dirx * speed, vy: diry * speed });
          sim.s.z = heightAt(x0, y0); if (vz0) { sim.s.mode = "air"; sim.s.vz = vz0; sim.s.z += 0.5; } let grinded = false;
          if (inBlock(x0, y0, sim.s.z)) continue;
          total++;
          let worst: string | null = null; let stuckT = 0; let lx = sim.s.x, ly = sim.s.y;
          for (let k = 0; k < 240; k++) {
            if (k % 30 === 0) controls.kick();
            sim.step(dt, true); sim.drain();
            if (sim.s.mode === "ride" || sim.s.mode === "air") { const w = inBlock(sim.s.x, sim.s.y, sim.s.z); if (w) worst = w + ` (${sim.s.mode} k=${k} ${sim.s.x.toFixed(1)},${sim.s.y.toFixed(1)} z=${sim.s.z.toFixed(1)} grinded=${grinded})`; } if (sim.s.mode === "grind") grinded = true;
          }
          // after: push for 1s more and see if we moved at all
          for (let k = 0; k < 120; k++) { if (k % 30 === 0) controls.kick(); sim.step(dt, true); sim.drain(); }
          const moved = Math.hypot(sim.s.x - lx, sim.s.y - ly);
          // Pushing face first into a hubba's side with no steering stops you (as it should): it's only
          // stuck if steering away doesn't get you out either (one way or the other, within 2 s).
          const stuck = sim.s.mode === "ride" && Math.hypot(sim.s.vx, sim.s.vy) < 2 && !escapes();
          if (worst || (stuck && moved < 30)) {
            bad++;
            if (bad <= 60) console.log(r.id, `t=${t.toFixed(2)} s=${s} ang=${ang} v=${speed} vz=${vz0} st=${steer}`, worst ? `INSIDE ${worst}` : "", stuck ? `STUCK at ${sim.s.x.toFixed(1)},${sim.s.y.toFixed(1)} z=${sim.s.z.toFixed(1)} h=${heightAt(sim.s.x, sim.s.y).toFixed(1)}` : "", `moved ${moved.toFixed(0)}`);
          }}}
        }
      }
    }
  }
}
console.log("bad", bad, "of", total);
if (bad > 0) process.exit(1);
