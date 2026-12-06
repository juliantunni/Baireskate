import * as THREE from "three";
import { toonMaterial } from "./toon";

/**
 * Christian, the instructor at the entrance: a person in the riders' toon style,
 * at their size. Leather jacket, black beret, straight black hair down to the
 * shoulders, a heavy black unibrow and two dot eyes under it. He faces +x.
 */

const SKIN = 0xe8b894;
const LEATHER = 0x2f2420;
const LEATHER_LIGHT = 0x4a3a32;
const SHIRT = 0xd8d2c4;
const JEANS = 0x3c4a66;
const BOOTS = 0x1c1614;
const BLACK = 0x141418;

const mat = (color: number) => toonMaterial(color);

function ball(r: number, color: number, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), mat(color));
  m.position.set(x, y, z);
  m.scale.set(sx, sy, sz);
  return m;
}

function capsule(r: number, length: number, color: number, x: number, y: number, z: number): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, length, 4, 10), mat(color));
  m.position.set(x, y, z);
  return m;
}

export interface NpcRig {
  root: THREE.Group;
  body: THREE.Group;
  head: THREE.Group;
}

export function buildProfe(): NpcRig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  // Legs in jeans, boots.
  for (const side of [-1, 1]) {
    body.add(capsule(0.72, 2.6, JEANS, 0, 2.2, side * 0.95));
    body.add(ball(0.85, BOOTS, 0.35, 0.45, side * 0.95, 1.5, 0.55, 1));
  }
  // The leather jacket: a rounded torso, open over a light shirt, its collar up.
  body.add(ball(2.3, LEATHER, 0, 5.6, 0, 0.85, 1.15, 1));
  body.add(ball(1.2, SHIRT, 1.25, 5.9, 0, 0.5, 1.35, 0.55));
  for (const side of [-1, 1]) {
    const lapel = new THREE.Mesh(new THREE.BoxGeometry(0.35, 2.2, 0.7), mat(LEATHER_LIGHT));
    lapel.position.set(1.55, 6.3, side * 0.62);
    lapel.rotation.x = side * 0.35;
    body.add(lapel);
  }
  body.add(ball(1.1, LEATHER, 0, 7.9, 0, 1, 0.45, 1.25));
  // Arms in the jacket's sleeves, hands at his sides (one in a pocket, the other relaxed).
  const arms: THREE.Group[] = [];
  for (const side of [-1, 1]) {
    const arm = new THREE.Group();
    arm.position.set(0, 7.2, side * 2.05);
    arm.add(capsule(0.55, 2.6, LEATHER, 0, -1.7, 0));
    if (side > 0) arm.add(ball(0.5, SKIN, 0.1, -3.45, 0));
    arm.rotation.x = side * -0.12;
    arms.push(arm);
    body.add(arm);
  }

  // The head: round, the face looking along +x.
  const head = new THREE.Group();
  head.position.set(0.1, 9.9, 0);
  head.add(ball(2.2, SKIN, 0, 0, 0, 1, 1.08, 0.95));
  // Straight black hair to the shoulders: a cap over the back and sides, hanging down behind the ears.
  head.add(ball(2.32, BLACK, -0.35, 0.35, 0, 0.98, 1.02, 1.02));
  for (const side of [-1, 1]) {
    const hang = new THREE.Mesh(new THREE.BoxGeometry(2.8, 3.4, 0.7), mat(BLACK));
    hang.position.set(-0.55, -1.45, side * 1.75);
    hang.rotation.x = side * 0.06;
    head.add(hang);
  }
  const back = new THREE.Mesh(new THREE.BoxGeometry(0.9, 3.6, 3.6), mat(BLACK));
  back.position.set(-1.65, -1.3, 0);
  head.add(back);
  // The face in front of the hair: skin again where the hair would cover it.
  head.add(ball(1.95, SKIN, 0.55, -0.2, 0, 0.9, 1.05, 0.95));
  // Black sideburns down each cheek, from the hair in front of the ears to about the mouth.
  for (const side of [-1, 1]) head.add(ball(0.5, BLACK, 1.05, -0.45, side * 1.62, 0.75, 1.7, 0.45));
  // The black beret: a wide flat disc tilted to one side, a little stalk on top.
  const beret = ball(2.45, BLACK, -0.2, 1.75, 0.35, 1.05, 0.38, 1.05);
  beret.rotation.x = 0.18;
  head.add(beret);
  head.add(ball(0.22, BLACK, -0.2, 2.75, 0.5, 1, 1.6, 1));
  // The unibrow: one heavy black bar right across the forehead…
  const brow = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.42, 2.3), mat(BLACK));
  brow.position.set(2.2, 0.5, 0);
  head.add(brow);
  // …and under it two dot eyes.
  for (const side of [-1, 1]) head.add(ball(0.22, BLACK, 2.3, -0.1, side * 0.62));
  // A small nose.
  head.add(ball(0.32, 0xd9a07c, 2.45, -0.6, 0, 1, 0.9, 0.8));
  body.add(head);

  root.traverse((child: THREE.Object3D) => {
    child.castShadow = true;
    child.receiveShadow = true;
  });
  return { root, body, head };
}

/** Idle: breathing, and his head and body turning toward the player when they're near. */
export function animateProfe(rig: NpcRig, time: number, look: number, lookAmount: number): void {
  rig.body.scale.y = 1 + Math.sin(time * 1.6) * 0.012;
  rig.head.rotation.y = look * lookAmount;
  rig.head.rotation.z = Math.sin(time * 0.7) * 0.04;
}
