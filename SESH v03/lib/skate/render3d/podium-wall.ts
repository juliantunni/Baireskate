import * as THREE from "three";
import { OBSTACLES, heightAt } from "../world";
import { mergeStatic } from "./merge-static";
import { noInk } from "./toon";

/**
 * Seven little Polaroids stuck on the fence by the entrance (looking out, the first panel on the
 * right): the way into the gallery of the monthly podiums (lib/legacy/podiums.ts).
 */
const PANEL = OBSTACLES.find((o) => o.id === "outline-entrance-w");
/** Across the panel, up it, and how crooked each one hangs. */
const STUCK: readonly [number, number, number][] = [
  [-1.6, 4.2, 0.06],
  [2.6, 4.0, -0.2],
  [-4.0, 0.5, -0.16],
  [0.3, 0.3, 0.05],
  [4.4, -0.6, 0.24],
  [-2.8, -3.2, 0.1],
  [1.2, -3.9, -0.26],
];
const SIZE = 2.7;

function place(): { x: number; y: number; h: number } {
  // (the panel runs along y; the opening is at its low end)
  const { x0, y0 } = PANEL && PANEL.kind === "box" ? PANEL : { x0: 1300, y0: 293 };
  const y = y0 + 10;
  return { x: x0 - 0.4, y, h: heightAt(x0 - 12, y) + 17 };
}

/** Where they are: their middle, on the park side of the fence. */
export const PODIUM_WALL = place();
/** Close enough to look at them. */
export const PODIUM_RANGE = 34;

export function buildPodiumWall(): THREE.Group {
  const g = new THREE.Group();
  g.name = "podium-wall";
  const paper = new THREE.MeshBasicMaterial({ color: 0xd9d2c4 });
  const photo = new THREE.MeshBasicMaterial({ color: 0x424859 });
  const card = new THREE.BoxGeometry(SIZE, SIZE * 1.22, 0.16);
  const picture = new THREE.PlaneGeometry(SIZE * 0.78, SIZE * 0.78);
  for (const [across, up, tilt] of STUCK) {
    const one = new THREE.Group();
    one.add(new THREE.Mesh(card, paper));
    const shot = new THREE.Mesh(picture, photo);
    shot.position.set(0, SIZE * 0.11, 0.1);
    one.add(shot);
    one.position.set(across, up, 0);
    one.rotation.z = tilt;
    g.add(one);
  }
  // Facing the park (-x).
  g.position.set(PODIUM_WALL.x, PODIUM_WALL.h, PODIUM_WALL.y);
  g.rotation.y = -Math.PI / 2;
  // (unlit so they read at night, and no ink: its line would swallow their thin frames)
  const wall = mergeStatic(g);
  noInk(wall);
  return wall;
}
