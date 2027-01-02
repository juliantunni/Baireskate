/**
 * Pieces up in the air, buried and one into another, in a park made by tools/blender/test_sesh_parks.py: you ride
 * on top of them and pass below where there's room. `npx tsx scripts/park-air-check.mts`
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { SkateEvent } from "../lib/skate/physics";

const text = readFileSync(new URL("./fixtures/demo-aire.park.json", import.meta.url), "utf8");
const store: Record<string, string> = { "sesh-park-file": text };
const g = globalThis as Record<string, unknown>;
g.window = { location: { pathname: "/parks", search: "" }, addEventListener: () => undefined };
g.sessionStorage = { getItem: (k: string) => store[k] ?? null };

const W = await import("../lib/skate/world");
const { SkaterSim } = await import("../lib/skate/physics");
const { controls } = await import("../lib/skate/input");

let fails = 0;
const check = (label: string, fn: () => void) => {
  try {
    fn();
    console.log("ok  ", label);
  } catch (e) {
    fails++;
    console.log("FAIL", label, (e as Error).message);
  }
};
const M = 15;
const at = (x: number, y: number) => ({ x: x * M + W.WORLD_W / 2, y: W.WORLD_H / 2 - y * M });
const sim = new SkaterSim();
/** Rolls from a spot (metres, `z` high: the highest floor there up to it) towards another. */
const ride = (from: [number, number], to: [number, number], speed: number, seconds: number, z = 0) => {
  sim.reset();
  controls.releaseAll();
  const a = at(...from);
  const b = at(...to);
  const heading = Math.atan2(b.y - a.y, b.x - a.x);
  Object.assign(sim.s, { ...a, heading, vx: Math.cos(heading) * speed, vy: Math.sin(heading) * speed, z: W.floorAt(a.x, a.y, z * M) });
  const events: SkateEvent[] = [];
  const path: [number, number, number][] = [];
  for (let t = 0; t < seconds; t += 1 / 120) {
    sim.step(1 / 120, true);
    events.push(...sim.drain());
    assert.ok(Number.isFinite(sim.s.x + sim.s.y + sim.s.z), "position lost");
    path.push([(sim.s.x - W.WORLD_W / 2) / M, (W.WORLD_H / 2 - sim.s.y) / M, sim.s.z / M]);
  }
  const [x, y, end] = path[path.length - 1]!;
  return { path, x, y, z: end, top: Math.max(...path.map((p) => p[2])), low: Math.min(...path.map((p) => p[2])), fell: events.some((e) => e.type === "bail"), hit: events.some((e) => e.type === "wallTap") };
};
type Ride = ReturnType<typeof ride>;
const clean = (r: Ride) => assert.ok(!r.fell && !r.hit, r.fell ? "fell" : "hit something");

check("under the bridge, and over it", () => {
  const under = ride([0, 7], [0, 17], 80, 2.3);
  clean(under);
  assert.ok(under.y > 15 && under.top < 0.01, `${under.y} ${under.top}`);
  const over = ride([-2.5, 12], [5, 12], 60, 0.9, 2.5);
  assert.ok(Math.abs(over.path[20]![2] - 2.3) < 0.01, `${over.path[20]}`);
  const p = at(0, 12);
  assert.equal(W.heightAt(p.x, p.y), 0);
  assert.ok(Math.abs(W.floorAt(p.x, p.y, 40) - 2.3 * M) < 0.01);
  const off = ride([-2.5, 12], [5, 12], 60, 2.5, 2.5);
  assert.ok(off.x > 3.2 && Math.abs(off.z) < 0.01, `${off.x} ${off.z}`);
});
check("too low to fit: its side stops you; its top can be ridden", () => {
  const r = ride([10, 7], [10, 17], 60, 1.5);
  assert.ok(r.y < 10 && r.top < 0.05, `${r.y} ${r.top}`);
  assert.ok(Math.abs(ride([9, 12], [12, 12], 30, 0.5, 1).z - 0.9) < 0.01);
});
check("up a kicker, onto a floor in the air, up its quarter and back", () => {
  const r = ride([-16, -11.5], [-16, 5], 130, 3);
  clean(r);
  assert.ok(r.top > 0.99 && r.y > -5.5, `${r.top} ${r.y}`);
  assert.ok(r.path.every((p) => p[1] < -5.9 || p[2] > 0.95), "through the floor");
  const back = ride([-16, -3], [-16, 5], 90, 2, 1.2);
  clean(back);
  assert.ok(back.top > 1.3 && back.y < 0.6, `${back.top} ${back.y}`);
  // From behind and below, on the ground: under the quarter there's a metre, no room with 75 cm.
  assert.ok(ride([-20, -3], [-12, -3], 60, 1.5).x < -17.9);
});
check("sunk in the floor: a step as high as what's left out; ledges crossed: both stop you, both can be ridden", () => {
  const p = at(-8, -12);
  assert.ok(Math.abs(W.heightAt(p.x, p.y) - 0.3 * M) < 0.01);
  const a = at(-8, -4);
  const b = at(-8 + 1.6 * Math.sin((70 * Math.PI) / 180), -4 - 1.6 * Math.cos((70 * Math.PI) / 180));
  assert.ok(Math.abs(W.heightAt(a.x, a.y) - 0.4 * M) < 0.01 && Math.abs(W.heightAt(b.x, b.y) - 0.3 * M) < 0.01);
});
check("across the bowl on the bridge, and down through it below", () => {
  const over = ride([8, -11.5], [8, 4], 80, 2.5);
  clean(over);
  assert.ok(over.low > -0.05 && over.y > -2 && over.x === 8, `${over.low} ${over.y}`);
  const below = ride([1, -4], [15, -4], 90, 2.2);
  // (the far side of it, and back)
  clean(below);
  const mid = below.path.find((p) => p[0] > 8);
  assert.ok(mid && mid[2] < -1.7, `${mid}`);
});
check("under the rail, the fence and the ledge in the air; the ledge can be ground", () => {
  for (const [x, y] of [[-8, 4], [0, 4], [-8, 12]] as const) {
    const r = y === 4 && x === 0 ? ride([x, y - 4], [x, y + 4], 70, 1.8) : ride([x - 3, y], [x + 3, y], 70, 1.6);
    clean(r);
    assert.ok(r.top < 0.01 && (x === 0 ? r.y > 6 : r.x > -6), `${x} ${y}: ${r.x} ${r.y} ${r.top}`);
  }
  // (as high as it, the fence does stop you)
  const f = at(0, 3.5);
  const t = at(0, 3.85);
  assert.ok(W.isBlocked(f.x, f.y, t.x, t.y, 2 * M) && !W.isBlocked(f.x, f.y, t.x, t.y, 0));
  const ledge = W.GRIND_LINES.filter((l) => /^cajon-alto/.test(l.id));
  assert.equal(ledge.length, 4);
  assert.ok(ledge.every((l) => Math.abs(l.h - 1.8 * M) < 0.01));
  assert.equal(W.GRIND_LINES.filter((l) => /^quarter-alto-coping/.test(l.id)).length, 1);
});
check("quarters and bowls with a radius: the arc of a circle Blender drew, up it and back", () => {
  let worst = 0;
  for (const [x, y, z] of JSON.parse(readFileSync(new URL("./fixtures/demo-aire.floor.json", import.meta.url), "utf8")) as [number, number, number][]) worst = Math.max(worst, Math.abs(W.terrainAt(x, y) - z));
  assert.ok(worst < 0.15, `${worst}`);
  const [R, H] = [2.05, 1.5];
  const run = Math.sqrt(2 * R * H - H * H);
  const foot = 13 - (run + 1) / 2;
  for (const t of [0.2, 0.5, 0.8, 0.95]) {
    const p = at(-16, foot + run * t);
    assert.ok(Math.abs(W.heightAt(p.x, p.y) / M - (R - Math.sqrt(R * R - (run * t) ** 2))) < 0.005, `${t}`);
  }
  const p = at(-16, foot + run * 0.965);
  const g = W.slopeAt(p.x, p.y);
  const steep = (run * 0.965) / Math.sqrt(R * R - (run * 0.965) ** 2);
  assert.ok(steep > 2.5 && Math.abs(Math.hypot(g.x, g.y) - steep) < 0.35, `${Math.hypot(g.x, g.y)} / ${steep}`);
  for (const speed of [70, 100, 130, 160, 200]) {
    const r = ride([-16, 7], [-16, 18], speed, 3.2);
    clean(r);
    assert.ok(r.y < foot, `${speed}: still at ${r.y}`);
    assert.ok(speed < 130 || r.top > H, `${speed}: ${r.top}`);
    const b = ride([-5.5, -11], [4, -11], speed, 2.5);
    clean(b);
    assert.ok(b.low < -1.45, `${speed}: ${b.low}`);
    const a = ride([-16, -3], [-16, 5], speed, 3, 1.2);
    clean(a);
    assert.ok(a.y < 0.1 && (speed < 130 || a.top > 2), `in the air, ${speed}: ${a.y} ${a.top}`);
  }
});
check("up a board that leans, and off its end", () => {
  const r = ride([16, 6], [16, 16], 160, 1.5);
  clean(r);
  assert.ok(r.top > 1, `${r.top}`);
});
check("the arch: through it and over its foot not; under the table, on it, and round its legs", () => {
  const r = ride([12, 1], [20, 1], 80, 1.6);
  clean(r);
  assert.ok(r.x > 18 && r.top < 0.01, `${r.y} ${r.top}`);
  assert.ok(ride([12, 3.8], [20, 3.8], 60, 1.4).x < 14.5, "through its foot");
  const under = ride([16, -16], [16, -8], 80, 1.6);
  clean(under);
  assert.ok(under.y > -9.5 && under.top < 0.01, `${under.y} ${under.top}`);
  assert.ok(ride([17.8, -16], [17.8, -8], 60, 1.3).y < -12, "through its leg");
  assert.ok(Math.abs(ride([15, -12], [18, -12], 30, 0.4, 2).z - 1.8) < 0.01);
});
check("an ollie under the bridge stops at it", () => {
  sim.reset();
  const a = at(0, 12);
  Object.assign(sim.s, { ...a, z: 0, vx: 20, vy: 0, vz: 260, mode: "air" });
  let top = 0;
  for (let t = 0; t < 1; t += 1 / 120) {
    sim.step(1 / 120, true);
    top = Math.max(top, sim.s.z);
  }
  assert.ok(top <= 1.01 * M, `${top / M}`);
});
check("anywhere, any way, at any height: never lost, never inside anything, never left hanging", () => {
  let worst = 0;
  for (let i = 0; i < 240; i++) {
    const x = -21 + ((i * 7.31) % 42);
    const y = -17 + ((i * 4.77) % 34);
    const r = ride([x, y], [x + Math.cos(i), y + Math.sin(i)], 60 + (i % 4) * 25, 2, i % 2 ? 3 : 0);
    // A jump of more than 60 cm between two steps, up, is being thrown out of something.
    r.path.forEach((p, k) => k && (worst = Math.max(worst, p[2] - r.path[k - 1]![2])));
    const s = sim.s;
    if (s.mode === "ride" && !s.wall && !s.onFoot && !r.fell) assert.ok(Math.abs(s.z - W.floorAt(s.x, s.y, s.z)) < 1.5, `run ${i}: ${s.z} / ${W.floorAt(s.x, s.y, s.z)} at ${r.x},${r.y}`);
  }
  assert.ok(worst < 0.6, `thrown up ${worst.toFixed(2)} m`);
});

console.log(fails ? `${fails} failed` : "all passed");
process.exit(fails ? 1 : 0);
