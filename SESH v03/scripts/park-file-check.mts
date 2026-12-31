/**
 * A park exported from Blender (tools/blender/test_sesh_parks.py makes it), in the game: it reads, its floor is
 * the one Blender showed, and every piece can be ridden or ground. `npx tsx scripts/park-file-check.mts`
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { SkateEvent } from "../lib/skate/physics";

const read = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), "utf8");
const text = read("demo-nandu.park.json");
// (as on /parks: the map is picked as the game's code loads)
const store: Record<string, string> = { "sesh-park-file": text };
const g = globalThis as Record<string, unknown>;
g.window = { location: { pathname: "/parks", search: "" }, addEventListener: () => undefined };
g.sessionStorage = { getItem: (k: string) => store[k] ?? null };

const { readPark } = await import("../lib/skate/maps/park-file");
const W = await import("../lib/skate/world");
const { SkaterSim } = await import("../lib/skate/physics");
const { controls } = await import("../lib/skate/input");
const { ACTIVE_MAP } = await import("../lib/skate/maps");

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
/** The editor's metres to the game's units. */
const at = (x: number, y: number) => ({ x: x * M + W.WORLD_W / 2, y: W.WORLD_H / 2 - y * M });

check("it's the map being played", () => {
  assert.equal(ACTIVE_MAP.name, "Demo Ñandú");
  assert.equal(ACTIVE_MAP.id, "demo-nandu");
  assert.deepEqual(W.AREAS.map((a) => a.id), ["principiante", "pro"]);
});

check("broken files say what's wrong", () => {
  const with_ = (o: object) => JSON.stringify({ ...JSON.parse(text), ...o });
  for (const [bad, why] of [["{", /dañado/], ["{}", /no es un park/], [with_({ version: 99 }), /más nuevo/], [with_({ areas: [] }), /inicio/], [with_({ width: 9000 }), /grande/], [with_({ rails: [{ h: null }] }), /medida rota/]] as const)
    assert.throws(() => readPark(bad), why);
});

check("the floor is the one Blender showed", () => {
  let worst = 0;
  let where = "";
  for (const [x, y, z] of JSON.parse(read("demo-nandu.floor.json")) as [number, number, number][]) {
    const off = Math.abs(W.terrainAt(x, y) - z);
    if (off > worst) [worst, where] = [off, `${x},${y}: ${W.terrainAt(x, y)} / ${z}`];
  }
  console.log(`      worst ${(worst / M * 100).toFixed(2)} cm`);
  // (a centimetre)
  assert.ok(worst < 0.15, `${worst} at ${where}`);
});

check("pieces stand as high as they were made", () => {
  for (const [name, x, y, h] of [["quarter's deck", -14, 17.4, 1.2], ["quarter's foot", -14, 14.7, 0], ["platform", -6, -12, 0.3], ["funbox", -14, 4, 0.6], ["stairs' top", -5, 9.8, 0.9], ["bowl", 9, 7, -1.8], ["ledge", -6, -6, 0.4], ["volcano", 0, 0.5, 0.8], ["bench", -2, -9, 0.45]] as const) {
    const p = at(x, y);
    assert.ok(Math.abs(W.heightAt(p.x, p.y) / M - h) < 0.03, `${name}: ${W.heightAt(p.x, p.y) / M}`);
  }
});

check("bars, hubbas, ledges, copings and the bench can be ground", () => {
  const kinds = (re: RegExp) => W.GRIND_LINES.filter((l) => re.test(l.id));
  assert.equal(kinds(/^baranda/).filter((l) => l.kind === "rail").length, 2);
  assert.equal(kinds(/^hubba/).length, 2);
  assert.equal(kinds(/^quarter.*coping/).length, 3);
  assert.equal(kinds(/^cajon/).length, 4);
  assert.equal(kinds(/^decorado-.*banco/).length, 4);
  assert.ok(kinds(/^volcan/).length > 10);
  assert.ok(kinds(/^bowl.*coping/).length > 20);
  // (the bank without coping has none; where the two bowls meet, none crosses the hip)
  const hip = at(12, 8);
  assert.ok(!W.GRIND_LINES.some((l) => l.kind === "coping" && Math.hypot((l.ax + l.bx) / 2 - hip.x, (l.ay + l.by) / 2 - hip.y) < 8));
});

const sim = new SkaterSim();
/** Rolls from a spot (metres) towards another at `speed`; what happened and how high and low it got. */
const ride = (from: [number, number], to: [number, number], speed: number, seconds = 3) => {
  sim.reset();
  controls.releaseAll();
  const a = at(...from);
  const b = at(...to);
  const heading = Math.atan2(b.y - a.y, b.x - a.x);
  Object.assign(sim.s, { ...a, heading, vx: Math.cos(heading) * speed, vy: Math.sin(heading) * speed, z: W.heightAt(a.x, a.y) });
  const events: SkateEvent[] = [];
  let top = -Infinity;
  let low = Infinity;
  for (let t = 0; t < seconds; t += 1 / 120) {
    sim.step(1 / 120, true);
    events.push(...sim.drain());
    assert.ok(Number.isFinite(sim.s.x + sim.s.y + sim.s.z), "position lost");
    top = Math.max(top, sim.s.z / M);
    low = Math.min(low, sim.s.z / M);
  }
  return { events, top, low, x: (sim.s.x - W.WORLD_W / 2) / M, y: (W.WORLD_H / 2 - sim.s.y) / M };
};
const noFall = (r: ReturnType<typeof ride>) => assert.ok(!r.events.some((e) => e.type === "bail"), "fell");

check("up each quarter, whichever way it faces", () => {
  for (const [from, to] of [[[-14, 11], [-14, 17]], [[-14, -11], [-14, -17]], [[-17, 0], [-23, 0]]] as [[number, number], [number, number]][]) {
    const r = ride(from, to, 95, 1.6);
    noFall(r);
    assert.ok(r.top > 0.7, `only ${r.top.toFixed(2)} m up`);
  }
});
check("over the funbox, clean", () => {
  const r = ride([-14, 1], [-14, 8], 95, 2);
  noFall(r);
  assert.ok(r.top >= 0.55 && r.y > 6, `${r.top} ${r.y}`);
});
check("into the bowl and across to the other one", () => {
  const r = ride([3.5, 6], [9, 7], 80, 3);
  noFall(r);
  assert.ok(r.low < -1.6, `${r.low}`);
});
check("down the stairs", () => {
  // (beside the bar, which stands down the middle)
  const r = ride([-6.2, 10], [-6.2, 0], 80, 2);
  assert.ok(r.top > 0.85 && r.y < 5, `${r.y} ${r.events.map((e) => (e.type === "bail" ? e.reason : e.type))}`);
});
check("over the bump, the volcano and the pyramid; along the wallride column", () => {
  noFall(ride([2, -16.5], [2, -10], 80));
  noFall(ride([0, -4], [0, 3], 90, 1.2));
  noFall(ride([7, -9], [14, -9], 90, 1.2));
  const r = ride([17.5, -4.5], [21, -3.2], 95, 1);
  assert.ok(r.top > 0.4, `${r.top}`);
});
check("walls, the fence and the solid bench stop you; the sign that isn't solid doesn't", () => {
  assert.ok(ride([20, 9], [26, 9], 60, 2).x < 23.1);
  assert.ok(ride([22, -10], [28, -10], 60, 2).x < 24.6);
  assert.ok(ride([-2.6, -6.5], [-2, -9], 40, 1).y > -9.2);
  assert.ok(ride([2, 14], [8, 14], 60, 2).x > 4.5);
});
check("anywhere, any way: never lost, never under the floor", () => {
  for (let i = 0; i < 60; i++) {
    const x = -23 + ((i * 7.31) % 46);
    const y = -16 + ((i * 4.77) % 32);
    ride([x, y], [x + Math.cos(i), y + Math.sin(i)], 100, 2.5);
    if (sim.s.mode === "ride" && !sim.s.wall && !sim.s.onFoot) assert.ok(sim.s.z > W.floorAt(sim.s.x, sim.s.y, sim.s.z) - 1.5, `under the floor at ${sim.s.x},${sim.s.y}`);
  }
});

console.log(fails ? `${fails} failed` : "all passed");
process.exit(fails ? 1 : 0);
