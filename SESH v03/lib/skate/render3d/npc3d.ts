import * as THREE from "three";
import { toonMaterial } from "./toon";

/**
 * Christian, the instructor at the entrance: a person in the riders' toon style,
 * at their size. Leather jacket worn open over his bare, hairy chest, black leather captain's cap, straight black hair down to the
 * shoulders, a heavy black unibrow and two dot eyes under it. He faces +x.
 */

const SKIN = 0xf2cdb0;
const LEATHER = 0x2f2420;
const LEATHER_LIGHT = 0x4a3a32;
const JEANS = 0x3c4a66;
const BOOTS = 0x1c1614;
const BLACK = 0x141418;
/** The cap's leather: a hair lighter than his hair, so its shape reads. */
const CAP = 0x1f1f24;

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
  // The leather jacket: a rounded torso, wide open with nothing under it, its collar up.
  body.add(ball(2.3, LEATHER, 0, 5.6, 0, 0.85, 1.15, 1));
  // His bare chest in the opening…
  const CHEST = { x: 1.5, y: 5.9, r: 1.2, sx: 0.55, sy: 1.35, sz: 0.78 };
  body.add(ball(CHEST.r, SKIN, CHEST.x, CHEST.y, 0, CHEST.sx, CHEST.sy, CHEST.sz));
  // …and black hair on it: tufts across the pecs and a line down the belly, sitting on the skin.
  const onChest = (y: number, z: number): number => {
    const ny = (y - CHEST.y) / (CHEST.r * CHEST.sy);
    const nz = z / (CHEST.r * CHEST.sz);
    return CHEST.x + CHEST.r * CHEST.sx * Math.sqrt(Math.max(0, 1 - ny * ny - nz * nz));
  };
  const tufts: ReadonlyArray<readonly [number, number, number]> = [
    // y, z, size
    [6.75, 0, 0.3], [6.65, -0.32, 0.26], [6.65, 0.32, 0.26], [6.85, -0.55, 0.2], [6.85, 0.55, 0.2],
    [6.4, -0.18, 0.24], [6.4, 0.18, 0.24], [6.45, -0.48, 0.2], [6.45, 0.48, 0.2], [6.15, 0, 0.24],
    [5.85, 0.06, 0.2], [5.55, -0.04, 0.19], [5.25, 0.04, 0.18], [4.95, 0, 0.16],
  ];
  for (const [y, z, r] of tufts) body.add(ball(r, BLACK, onChest(y, z) - r * 0.35, y, z, 0.45, 1, 1.15));
  for (const side of [-1, 1]) {
    const lapel = new THREE.Mesh(new THREE.BoxGeometry(0.35, 2.2, 0.7), mat(LEATHER_LIGHT));
    lapel.position.set(1.75, 6.3, side * 1.0);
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
  // A black leather captain's cap (cadet style): a straight band round the head, a flat top a
  // little wider and tipped forward, a strap at the bottom, and a short curved brim over the brow.
  const cap = new THREE.Group();
  cap.position.set(-0.15, 1.5, 0);
  cap.rotation.z = -0.08;
  const band = new THREE.Mesh(new THREE.CylinderGeometry(2.42, 2.36, 1.1, 24), mat(CAP));
  band.scale.z = 0.95;
  cap.add(band);
  const strap = new THREE.Mesh(new THREE.CylinderGeometry(2.45, 2.45, 0.24, 24), mat(BLACK));
  strap.position.y = -0.4;
  strap.scale.z = 0.96;
  cap.add(strap);
  const crown = new THREE.Mesh(new THREE.CylinderGeometry(2.62, 2.42, 0.85, 24), mat(CAP));
  crown.position.set(0.1, 0.95, 0);
  crown.rotation.z = -0.06;
  crown.scale.z = 0.95;
  cap.add(crown);
  // The brim: half a thin disc out the front (+x), tipped down.
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(1.35, 1.35, 0.14, 20, 1, false, 0, Math.PI), mat(BLACK));
  brim.position.set(1.95, -0.42, 0);
  brim.scale.set(1, 1, 1.35);
  brim.rotation.z = -0.28;
  cap.add(brim);
  head.add(cap);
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
