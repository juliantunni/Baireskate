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
const { buildMeshFloor } = await import("../lib/skate/free-mesh");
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
  for (const [bad, why] of [["{", /dañado/], ["{}", /no es un park/], [with_({ version: 99 }), /más nuevo/], [with_({ areas: [] }), /inicio/], [with_({ width: 9000 }), /grande/], [with_({ rails: [{ h: null }] }), /medida rota/], [with_({ meshes: [{ id: "m", verts: [0, null, 0], tris: [], lines: [], colors: [null, 5] }] }), /medida rota/]] as const)
    assert.throws(() => readPark(bad), why);
});

check("the floor is the one Blender showed", () => {
  // (with the shapes modelled by hand on it, which the game takes as floor)
  const made = buildMeshFloor(ACTIVE_MAP.meshes!.filter((m) => !m.air))!;
  const floor = (x: number, y: number) => Math.max(W.terrainAt(x, y), made.top(x, y) >= 0 ? made.top(x, y) : -Infinity);
  let worst = 0;
  let where = "";
  for (const [x, y, z] of JSON.parse(read("demo-nandu.floor.json")) as [number, number, number][]) {
    const off = Math.abs(floor(x, y) - z);
    if (off > worst) [worst, where] = [off, `${x},${y}: ${floor(x, y)} / ${z}`];
  }
  console.log(`      worst ${(worst / M * 100).toFixed(2)} cm`);
  // (a centimetre)
  assert.ok(worst < 0.15, `${worst} at ${where}`);
});

check("pieces stand as high as they were made", () => {
  for (const [name, x, y, h] of [["quarter's deck", -14, 17.4, 1.2], ["quarter's foot", -14, 14.7, 0], ["platform", -6, -12, 0.3], ["funbox", -14, 4, 0.6], ["stairs' top", -5, 9.8, 0.9], ["bowl", 9, 7, -1.8], ["ledge", -6, -6, 0.4], ["volcano", 0, 0.5, 0.8], ["bench", -2, -9, 0.45], ["turned quarter's deck", 19 + 1.2 * Math.sin((130 * Math.PI) / 180), -14 + 1.2 * Math.cos((130 * Math.PI) / 180), 1.2], ["hand-made quarter's deck", -20 - 1.2 * Math.sin((50 * Math.PI) / 180), 11 + 1.2 * Math.cos((50 * Math.PI) / 180), 1.3], ["hand-made bowl", -20, -13.2, -1.1], ["hill", 5.5, -2.5, 0.9], ["cylinder", -9, -14, 0.8]] as const) {
    const p = at(x, y);
    assert.ok(Math.abs(W.heightAt(p.x, p.y) / M - h) < 0.03, `${name}: ${W.heightAt(p.x, p.y) / M}`);
  }
});

check("bars, hubbas, ledges, copings and the bench can be ground", () => {
  const kinds = (re: RegExp) => W.GRIND_LINES.filter((l) => re.test(l.id));
  assert.equal(kinds(/^baranda/).filter((l) => l.kind === "rail").length, 2);
  assert.equal(kinds(/^hubba/).length, 2);
  assert.equal(kinds(/^quarter.*coping/).length, 4);
  assert.equal(kinds(/^libre-quarter-coping/).length, 1);
  assert.equal(kinds(/^libre-bowl-coping/).length, 48);
  assert.ok(kinds(/^libre-bowl-coping/).every((l) => l.next && l.prev));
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
/** From `back` metres before a spot towards it, on its heading in Blender (0 is +Y): past it by `on` is where it aims. */
const towards = (x: number, y: number, degrees: number, back: number, speed: number, seconds: number, aside = 0) => {
  const a = (degrees * Math.PI) / 180;
  const [ux, uy] = [-Math.sin(a), Math.cos(a)];
  const [sx, sy] = [uy * aside, -ux * aside];
  return ride([x - ux * back + sx, y - uy * back + sy], [x + sx, y + sy], speed, seconds);
};
const noFall = (r: ReturnType<typeof ride>) => assert.ok(!r.events.some((e) => e.type === "bail"), "fell");

check("up each quarter, whichever way it faces", () => {
  for (const [from, to] of [[[-14, 11], [-14, 17]], [[-14, -11], [-14, -17]], [[-17, 0], [-23, 0]]] as [[number, number], [number, number]][]) {
    const r = ride(from, to, 95, 1.6);
    noFall(r);
    assert.ok(r.top > 0.7, `only ${r.top.toFixed(2)} m up`);
  }
});
check("ramps turned any way: up them, back down, and not through their backs or sides", () => {
  const quarter = towards(19, -14, -130, 3.2, 110, 2);
  noFall(quarter);
  assert.ok(quarter.top > 1.25, `only ${quarter.top.toFixed(2)} m up`);
  // (it came back down the way it went)
  assert.ok(Math.hypot(quarter.x - 19, quarter.y + 14) > 1.5 && quarter.x < 19, `${quarter.x} ${quarter.y}`);
  assert.ok(towards(19, -14, 50, 4, 60, 1).top < 0.05, "through its back");
  assert.ok(towards(19, -14, -40, 5, 60, 1.2).top < 0.3, "through its side");
  const kicker = towards(-14, -4, 35, 4, 100, 1);
  noFall(kicker);
  assert.ok(kicker.top > 0.6, `${kicker.top}`);
  assert.ok(towards(-14, -4, 215, 3, 60, 0.8).top < 0.05, "through the kicker's back");
});
check("hand-made shapes: up the quarter, into the bowl and out, over the hill; their walls stop you", () => {
  const quarter = towards(-20, 11, 50, 4, 110, 2.2);
  noFall(quarter);
  assert.ok(quarter.top > 1.35, `only ${quarter.top.toFixed(2)} m up`);
  assert.ok(quarter.events.every((e) => e.type !== "wallTap"), "hit it");
  assert.ok(towards(-20, 11, 230, 3.5, 60, 1).top < 0.05, "through its back");
  assert.ok(towards(-20, 11, 140, 4, 60, 1).top < 0.5, "through its side");
  const bowl = towards(-20, -13.2, 0, 4, 90, 3);
  noFall(bowl);
  assert.ok(bowl.low < -1 && bowl.top > -0.1, `${bowl.low} ${bowl.top}`);
  assert.ok(ride([5.5, -6.5], [5.5, -2], 60, 1.4).top < 0.05, "through the block's side");
  assert.ok(ride([-9, -10], [-9, -14], 60, 1.4).top < 0.05, "through the cylinder");
  // Along the top of it, over the hill.
  const hill = (() => {
    const a = at(3.8, -2.5);
    sim.reset();
    Object.assign(sim.s, { ...a, heading: 0, vx: 70, vy: 0, z: W.heightAt(a.x, a.y) });
    let top = 0;
    for (let t = 0; t < 0.5; t += 1 / 120) {
      sim.step(1 / 120, true);
      top = Math.max(top, sim.s.z / M);
    }
    return top;
  })();
  assert.ok(hill > 0.85, `${hill}`);
});
check("hand-made slopes read as they were modelled", () => {
  // (the quarter's parabola: twice its height over its run, at the coping)
  const a = (50 * Math.PI) / 180;
  const near = 0.5;
  const p = at(-20 - Math.sin(a) * near, 11 + Math.cos(a) * near);
  const g = W.slopeAt(p.x, p.y);
  assert.ok(Math.abs(Math.hypot(g.x, g.y) - (2 * 1.3 * 2.1) / (2.2 * 2.2)) < 0.12, `${Math.hypot(g.x, g.y)}`);
  assert.ok(W.onTransition(p.x, p.y));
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
