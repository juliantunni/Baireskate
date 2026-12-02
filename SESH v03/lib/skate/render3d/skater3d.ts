import * as THREE from "three";
import { toonMaterial } from "./toon";

/**
 * The squirrel as a little 3D toon figure, built from simple shapes (no model
 * files): a chibi squirrel about as tall as the board is long, with a big round
 * head, big shiny eyes, tufted ears, a cream muzzle and belly, short arms and
 * legs and a huge bushy tail curling up behind it. It stands sideways on the
 * board like a skater, looks where it's rolling (turned a little toward the
 * camera), crouches, pushes with its back foot and leans into turns.
 *
 * Local axes: +x is the board's nose (the direction of travel), +y up, and
 * the chest faces +z (regular stance; switch mirrors it). Units are world
 * units; the figure is about 12 tall with its ears.
 */

const FUR = 0xcf6a2a;
const FUR_DARK = 0x9c4a1a;
const CREAM = 0xf6e7d2;
const INK = 0x2a1a14;
const BLUSH = 0xf09a88;
const WHITE = 0xffffff;

export interface SkaterRig {
  root: THREE.Group;
  /** Everything above the feet: crouches, leans and falls. */
  body: THREE.Group;
  head: THREE.Group;
  frontLeg: THREE.Group;
  backLeg: THREE.Group;
  frontArm: THREE.Group;
  backArm: THREE.Group;
  tail: THREE.Group;
}

const mat = (color: number) => toonMaterial(color);

function limb(radius: number, length: number, color: number): THREE.Group {
  // Pivot at the top: the limb hangs down from its joint.
  const g = new THREE.Group();
  const m = new THREE.Mesh(new THREE.CapsuleGeometry(radius, length, 4, 8), mat(color));
  m.position.y = -length / 2;
  g.add(m);
  return g;
}

function ball(r: number, color: number, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), mat(color));
  m.position.set(x, y, z);
  m.scale.set(sx, sy, sz);
  return m;
}

export function buildSkater(): SkaterRig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  // Short legs, feet over the trucks.
  const frontLeg = limb(0.75, 1.3, FUR);
  frontLeg.position.set(1.9, 2.9, 0.2);
  const backLeg = limb(0.75, 1.3, FUR);
  backLeg.position.set(-1.9, 2.9, 0.2);
  for (const leg of [frontLeg, backLeg]) leg.add(ball(0.95, FUR_DARK, 0.35, -2.55, 0.3, 1.45, 0.6, 1.1));
  body.add(frontLeg, backLeg);

  // A round, pear-shaped body with a cream belly.
  body.add(ball(2.35, FUR, 0, 4.6, 0, 1, 1.12, 0.92));
  body.add(ball(1.85, CREAM, 0.15, 4.4, 0.85, 0.95, 1.05, 0.62));

  // The big head, looking ahead and a little toward the camera side.
  const head = new THREE.Group();
  head.position.set(0.3, 8.4, 0.2);
  head.rotation.y = -0.45;
  head.add(ball(3, FUR, 0, 0, 0, 1, 0.94, 1.02));
  // Muzzle and cheeks.
  head.add(ball(1.45, CREAM, 2.05, -0.95, 0, 0.82, 0.72, 1.15));
  head.add(ball(0.42, INK, 3.15, -0.45, 0, 1, 0.8, 1.1));
  // Little mouth line under the nose.
  head.add(ball(0.16, INK, 3.0, -1.15, 0, 1, 1, 2.2));
  for (const side of [-1, 1]) {
    // Big shiny eyes with two highlights.
    head.add(ball(0.78, INK, 2.25, 0.4, side * 1.2, 0.7, 1.12, 0.9));
    head.add(ball(0.26, WHITE, 2.75, 0.72, side * 1.05));
    head.add(ball(0.12, WHITE, 2.82, 0.2, side * 1.32));
    head.add(ball(0.5, BLUSH, 2.0, -0.55, side * 1.95, 0.5, 0.6, 0.9));
    // Tufted ears with cream insides.
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.95, 2.4, 10), mat(FUR));
    ear.position.set(-0.4, 2.7, side * 1.55);
    ear.rotation.x = side * 0.3;
    head.add(ear);
    const inner = new THREE.Mesh(new THREE.ConeGeometry(0.55, 1.6, 10), mat(CREAM));
    inner.position.set(-0.05, 2.5, side * 1.6);
    inner.rotation.x = side * 0.3;
    head.add(inner);
    const tuft = new THREE.Mesh(new THREE.ConeGeometry(0.4, 1.2, 6), mat(FUR_DARK));
    tuft.position.set(-0.4, 4.2, side * 2.0);
    tuft.rotation.x = side * 0.45;
    head.add(tuft);
  }
  body.add(head);

  // Short arms held out a little for balance, cream paws.
  const frontArm = limb(0.5, 1.5, FUR);
  frontArm.position.set(1.1, 6.2, 1.2);
  frontArm.rotation.z = 1.25;
  const backArm = limb(0.5, 1.5, FUR);
  backArm.position.set(-1.1, 6.2, 1.2);
  backArm.rotation.z = -1.25;
  for (const arm of [frontArm, backArm]) arm.add(ball(0.62, CREAM, 0, -2.2, 0));
  body.add(frontArm, backArm);

  // The huge bushy tail: up the back and curling over at the top, lighter at its tip.
  const tail = new THREE.Group();
  tail.position.set(-1.2, 3.6, -1.6);
  const segments: Array<[number, number, number, number, number]> = [
    [0, 0, -0.6, 1.5, FUR],
    [-0.6, 1.8, -1.9, 2.1, FUR],
    [-0.8, 4.1, -2.6, 2.6, FUR],
    [-0.5, 6.6, -2.5, 2.7, FUR],
    [0.1, 8.7, -1.6, 2.4, FUR],
    [0.6, 9.8, -0.2, 1.9, FUR],
    [0.9, 9.6, 1.0, 1.3, CREAM],
  ];
  for (const [x, y, z, r, c] of segments) tail.add(ball(r, c, x, y, z));
  body.add(tail);

  root.traverse((child: THREE.Object3D) => {
    child.castShadow = true;
    child.receiveShadow = true;
  });
  return { root, body, head, frontLeg, backLeg, frontArm, backArm, tail };
}

export interface SkaterPoseInput {
  x: number;
  y: number;
  z: number;
  heading: number;
  switchStance: boolean;
  /** 0 standing tall .. 1 deep crouch. */
  crouch: number;
  pushing: boolean;
  pushClock: number;
  /** -1 .. 1, which way you're turning. */
  lean: number;
  grabbing: boolean;
  airborne: boolean;
  /** Seconds since a bail started, or null. */
  bail: number | null;
  /** Board lift (pops, manuals). */
  lift: number;
  time: number;
}

/** Poses the rig for this frame. Board standoff (deck top above the ground) is `deck`. */
export function poseSkater(rig: SkaterRig, p: SkaterPoseInput, deck: number, scale: number): void {
  const { root, body, frontLeg, backLeg, frontArm, backArm, tail, head } = rig;
  root.position.set(p.x, p.z + deck + p.lift, p.y);
  root.rotation.set(0, -p.heading, 0);
  root.scale.set(scale, scale, p.switchStance ? -scale : scale);

  // Crouch: the body sinks and the knees bend.
  const crouch = p.grabbing ? 1 : p.crouch;
  body.position.y = -crouch * 1.3;
  frontLeg.rotation.z = crouch * 0.5;
  backLeg.rotation.z = -crouch * 0.5;
  frontLeg.scale.y = 1 - crouch * 0.35;
  backLeg.scale.y = 1 - crouch * 0.35;

  // Push: the back foot swings down and back, the body comes up square.
  if (p.pushing && !p.airborne) {
    const phase = Math.sin(p.pushClock * 11);
    backLeg.rotation.z = -0.2 - Math.max(0, phase) * 0.6;
    backLeg.position.z = 1.6;
    backLeg.scale.y = 1.15;
  } else {
    backLeg.position.z = 0.2;
  }

  // Arms: out for balance, up in the air, down to the board on a grab.
  const armUp = p.airborne ? 0.35 : 0;
  frontArm.rotation.z = p.grabbing ? -0.3 : 0.9 + armUp + Math.sin(p.time * 2.1) * 0.05;
  backArm.rotation.z = p.grabbing ? 0.2 : -0.9 - armUp - Math.sin(p.time * 2.1) * 0.05;

  // Lean into turns (toward the chest or the back).
  body.rotation.x = -p.lean * 0.28;
  // Head keeps looking ahead.
  head.rotation.x = p.lean * 0.15;
  head.rotation.y = -0.45;
  tail.rotation.x = 0.15 + Math.sin(p.time * 3) * 0.06 + (p.airborne ? 0.2 : 0);

  if (p.bail !== null) {
    // Topple sideways, then lie there.
    const t = Math.min(1, p.bail / 0.3);
    body.rotation.x = t * 1.5;
    body.position.y = -t * 3;
  }
}
