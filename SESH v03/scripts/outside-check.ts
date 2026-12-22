/**
 * The open ground round the park, headless: `npx tsx scripts/outside-check.ts`. You can ride out through
 * the entrance and all the way round, the fence holds from both sides, and the limit comes before the end.
 */
import assert from "node:assert/strict";
import { AREAS, OUTSIDE, WORLD_H, WORLD_W, heightAt, isBlocked, outsideBy } from "../lib/skate/world";
import { PARK } from "../lib/skate/maps/villa-luro";

type P = { x: number; y: number };
/** Walks a straight line on the ground, 1 unit at a time: where it's stopped, or null. */
const walk = (a: P, b: P): P | null => {
  const n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y));
  let from = a;
  for (let i = 1; i <= n; i++) {
    const to = { x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n };
    if (isBlocked(from.x, from.y, to.x, to.y, heightAt(from.x, from.y))) return to;
    from = to;
  }
  return null;
};

assert.ok(OUTSIDE > 0);
const start = AREAS[0]!;
const out = { x: WORLD_W + OUTSIDE + 5, y: start.y };
assert.equal(walk(start, out), null);
assert.equal(walk(out, start), null);
assert.ok(outsideBy(out.x, out.y) > OUTSIDE && outsideBy(start.x, start.y) === 0);
console.log("  ok   out through the entrance to the limit, and back in");

const D = OUTSIDE * 0.6;
const ring = [
  { x: WORLD_W + D, y: -D },
  { x: -D, y: -D },
  { x: -D, y: WORLD_H + D },
  { x: WORLD_W + D, y: WORLD_H + D },
];
ring.forEach((a, i) => assert.equal(walk(a, ring[(i + 1) % 4]!), null));
for (const p of ring) assert.equal(heightAt(p.x, p.y), 0);
console.log("  ok   all the way round");

// The fence, from outside in, at the middle of each side (but the entrance's).
const cx = PARK.reduce((s, p) => s + p.x, 0) / PARK.length;
const cy = PARK.reduce((s, p) => s + p.y, 0) / PARK.length;
let sides = 0;
PARK.forEach((a, i) => {
  const b = PARK[(i + 1) % PARK.length]!;
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  if (len < 4 || (Math.abs(a.x - b.x) < 2 && a.x > WORLD_W - 60)) return;
  const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  let nx = (b.y - a.y) / len;
  let ny = -(b.x - a.x) / len;
  if ((cx - m.x) * nx + (cy - m.y) * ny > 0) [nx, ny] = [-nx, -ny];
  assert.ok(walk({ x: m.x + nx * 20, y: m.y + ny * 20 }, { x: m.x - nx * 12, y: m.y - ny * 12 }), `the fence lets you in at ${m.x.toFixed(0)},${m.y.toFixed(0)}`);
  sides += 1;
});
assert.ok(sides > 5);
console.log(`  ok   the fence holds from outside (${sides} sides)`);
