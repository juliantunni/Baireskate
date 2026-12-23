import { WORLD_H, WORLD_W, fenceBetween, heightAt, isBlocked, type AREAS } from "./world";

type Area = (typeof AREAS)[number];

/** How far behind you the low camera can be at the start, and to each side of it (radians), with no fence in between. */
const CAMERA_BACK = 85;
const CAMERA_SIDES = [-0.35, -0.18, 0, 0.18, 0.35];

/** Nothing between the camera and you: a start by the entrance's fence had it right in the picture. */
export function clearView(x: number, y: number, heading: number): boolean {
  return CAMERA_SIDES.every((a) => !fenceBetween(x, y, x - Math.cos(heading + a) * CAMERA_BACK, y - Math.sin(heading + a) * CAMERA_BACK));
}

/** Where to start in an area: its spot, or (with `spread`) a random clear spot on its floor inside the circle. */
export function startPoint(area: Area, random: () => number = Math.random): { x: number; y: number; heading: number } {
  const c = area.spread;
  if (!c) return area;
  const floor = heightAt(area.x, area.y);
  for (let i = 0; i < 80; i++) {
    const r = c.r * Math.sqrt(random());
    const a = random() * Math.PI * 2;
    const x = c.x + Math.cos(a) * r;
    const y = c.y + Math.sin(a) * r;
    if (x < 6 || y < 6 || x > WORLD_W - 6 || y > WORLD_H - 6) continue;
    if (Math.abs(heightAt(x, y) - floor) > 0.5 || isBlocked(x, y, x, y, floor, 8)) continue;
    const heading = area.heading + (random() - 0.5) * 0.5;
    if (!clearView(x, y, heading)) continue;
    return { x, y, heading };
  }
  return area;
}
