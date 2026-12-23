import * as THREE from "three";
import { stepTail } from "./tail-physics";
import type { CharacterId } from "../prefs";
import { toonMaterial } from "./toon";
import type { TrickId } from "../tricks";
import { PIECES as POSE_PIECES, RIG_PIECES, grabPosture, grindFsPosture, grindPosture, grindTurns, postures, trickMid, trickPosture, type GrindFamily, type Joint, type Posture, type PostureId, type PostureTable } from "../poses";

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

/**
 * The hips: a wide, flattened ball low on the body that the legs grow out of, so they read as part of
 * the figure (not two sticks hung under a ball). The legs pivot inside it, so it hides the joint as
 * they swing. Clothes (outfit3d.ts) dress it as the trousers' seat.
 */
export const PELVIS = { y: 3.15, z: 0.2, r: 1.6, s: [1.5, 0.72, 0.88] as [number, number, number] };

function pelvis(color: number): THREE.Mesh {
  return ball(PELVIS.r, color, 0, PELVIS.y, PELVIS.z, ...PELVIS.s);
}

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

/** The squirrel. */
function buildSquirrel(): SkaterRig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  // Short legs, feet over the trucks.
  const frontLeg = limb(0.75, 1.3, FUR);
  frontLeg.position.set(1.9, 2.9, 0.2);
  const backLeg = limb(0.75, 1.3, FUR);
  backLeg.position.set(-1.9, 2.9, 0.2);
  for (const leg of [frontLeg, backLeg]) leg.add(ball(0.95, FUR_DARK, 0.35, -2.55, 0.3, 1.45, 0.6, 1.1));
  body.add(frontLeg, backLeg, pelvis(FUR));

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
  tail.add(bushyTail(segments));
  body.add(tail);

  root.traverse((child: THREE.Object3D) => {
    child.castShadow = true;
    child.receiveShadow = true;
  });
  return { root, body, head, frontLeg, backLeg, frontArm, backArm, tail };
}

/**
 * A bushy tail as one smooth piece: a tube along a curve through the segments' centres, as thick
 * as each segment there (eased between them), rounded off at both ends, its colour blending from
 * one segment's to the next (the fur into the lighter tip).
 */
function bushyTail(segments: ReadonlyArray<readonly [number, number, number, number, number]>): THREE.Mesh {
  const curve = new THREE.CatmullRomCurve3(
    segments.map(([x, y, z]) => new THREE.Vector3(x, y, z)),
    false,
    "centripetal",
  );
  const last = segments.length - 1;
  const at = (t: number) => {
    // Radius and colour eased between the segments either side of this point along the curve.
    const u = Math.min(last, Math.max(0, t * last));
    const i = Math.min(last - 1, Math.floor(u));
    const f = u - i;
    const k = f * f * (3 - 2 * f);
    const a = segments[i]!;
    const b = segments[i + 1]!;
    return { r: a[3] + (b[3] - a[3]) * k, ca: a[4], cb: b[4], k };
  };
  const SAMPLES = 72;
  const SIDES = 18;
  const CAP = 6;
  const frames = curve.computeFrenetFrames(SAMPLES, false);
  const positions: number[] = [];
  const colors: number[] = [];
  const ca = new THREE.Color();
  const cb = new THREE.Color();
  const ring = (centre: THREE.Vector3, n: THREE.Vector3, b: THREE.Vector3, r: number, t: number) => {
    const { ca: c0, cb: c1, k } = at(t);
    ca.setHex(c0);
    cb.setHex(c1);
    ca.lerp(cb, k);
    for (let j = 0; j <= SIDES; j++) {
      const a = (j / SIDES) * Math.PI * 2;
      const cos = Math.cos(a);
      const sin = Math.sin(a);
      positions.push(centre.x + (n.x * cos + b.x * sin) * r, centre.y + (n.y * cos + b.y * sin) * r, centre.z + (n.z * cos + b.z * sin) * r);
      colors.push(ca.r, ca.g, ca.b);
    }
  };
  const rings: number[] = [];
  let count = 0;
  const push = (centre: THREE.Vector3, n: THREE.Vector3, b: THREE.Vector3, r: number, t: number) => {
    ring(centre, n, b, r, t);
    rings.push(count++);
  };
  // Rounded start: a quarter circle back from the first point.
  const t0 = curve.getTangentAt(0);
  const r0 = at(0).r;
  for (let c = CAP; c >= 1; c--) {
    const th = (c / CAP) * (Math.PI / 2);
    push(curve.getPointAt(0).addScaledVector(t0, -r0 * Math.sin(th)), frames.normals[0]!, frames.binormals[0]!, Math.max(0.01, r0 * Math.cos(th)), 0);
  }
  for (let i = 0; i <= SAMPLES; i++) {
    const t = i / SAMPLES;
    push(curve.getPointAt(t), frames.normals[i]!, frames.binormals[i]!, at(t).r, t);
  }
  // Rounded tip.
  const t1 = curve.getTangentAt(1);
  const r1 = at(1).r;
  for (let c = 1; c <= CAP; c++) {
    const th = (c / CAP) * (Math.PI / 2);
    push(curve.getPointAt(1).addScaledVector(t1, r1 * Math.sin(th)), frames.normals[SAMPLES]!, frames.binormals[SAMPLES]!, Math.max(0.01, r1 * Math.cos(th)), 1);
  }
  const indices: number[] = [];
  const stride = SIDES + 1;
  for (let i = 0; i < rings.length - 1; i++) {
    for (let j = 0; j < SIDES; j++) {
      const a = i * stride + j;
      const b = a + stride;
      // Wound so the faces point out.
      indices.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return new THREE.Mesh(geo, toonMaterial(0xffffff, { vertexColors: true }));
}

/** A tube along a smooth curve through `points` (tails, antennae, whiskers). */
function tube(points: readonly [number, number, number][], radius: number, color: number, segments = 24): THREE.Mesh {
  const curve = new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
  return new THREE.Mesh(new THREE.TubeGeometry(curve, segments, radius, 8, false), mat(color));
}

/** Shared frame: legs, arms, a body group and the parts list, for the other riders. */
function frame(legColor: number, footColor: number, armColor: number, pawColor: number): Omit<SkaterRig, "head" | "tail"> {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const frontLeg = limb(0.7, 1.3, legColor);
  frontLeg.position.set(1.9, 2.9, 0.2);
  const backLeg = limb(0.7, 1.3, legColor);
  backLeg.position.set(-1.9, 2.9, 0.2);
  for (const leg of [frontLeg, backLeg]) leg.add(ball(0.9, footColor, 0.35, -2.55, 0.3, 1.45, 0.6, 1.1));
  body.add(frontLeg, backLeg, pelvis(legColor));
  const frontArm = limb(0.45, 1.5, armColor);
  frontArm.position.set(1.1, 6.2, 1.2);
  frontArm.rotation.z = 1.25;
  const backArm = limb(0.45, 1.5, armColor);
  backArm.position.set(-1.1, 6.2, 1.2);
  backArm.rotation.z = -1.25;
  for (const arm of [frontArm, backArm]) arm.add(ball(0.55, pawColor, 0, -2.2, 0));
  body.add(frontArm, backArm);
  return { root, body, frontLeg, backLeg, frontArm, backArm };
}

function finish(parts: Omit<SkaterRig, "head" | "tail">, head: THREE.Group, tail: THREE.Group): SkaterRig {
  parts.body.add(head, tail);
  parts.root.traverse((child: THREE.Object3D) => {
    child.castShadow = true;
    child.receiveShadow = true;
  });
  return { ...parts, head, tail };
}

/** Big round cartoon eyes on a head (looking along +x), with highlights. */
function eyes(head: THREE.Group, x: number, y: number, spread: number, r: number, iris = INK, white = false): void {
  for (const side of [-1, 1]) {
    if (white) head.add(ball(r * 1.25, WHITE, x - 0.15, y, side * spread, 0.6, 1.1, 1));
    head.add(ball(r, iris, x, y, side * spread, 0.7, 1.12, 0.9));
    head.add(ball(r * 0.33, WHITE, x + r * 0.6, y + r * 0.4, side * (spread - r * 0.2)));
  }
}

/** The rat: grey, a long pointed snout, big round pink ears, whiskers and a long bare pink tail. */
function buildRat(): SkaterRig {
  const GREY = 0x8e8b96;
  const GREY_DARK = 0x6c6974;
  const LIGHT = 0xe2dde0;
  const PINK = 0xf2a3b3;
  const parts = frame(GREY, PINK, GREY, PINK);
  parts.body.add(ball(2.25, GREY, 0, 4.6, 0, 1, 1.12, 0.92));
  parts.body.add(ball(1.75, LIGHT, 0.15, 4.4, 0.85, 0.95, 1.05, 0.62));
  const head = new THREE.Group();
  head.position.set(0.3, 8.2, 0.2);
  head.rotation.y = -0.45;
  head.add(ball(2.6, GREY, 0, 0, 0, 1.05, 0.92, 0.98));
  // Snout: long and pointed, a pink nose at its tip.
  const snout = new THREE.Mesh(new THREE.ConeGeometry(1.35, 3.2, 14), mat(LIGHT));
  snout.rotation.z = -Math.PI / 2;
  snout.position.set(2.9, -0.7, 0);
  head.add(snout);
  head.add(ball(0.42, PINK, 4.45, -0.7, 0));
  eyes(head, 1.9, 0.5, 1.15, 0.6);
  for (const side of [-1, 1]) {
    // Big round ears.
    head.add(ball(1.45, GREY_DARK, -0.4, 2.3, side * 1.8, 0.35, 1, 1));
    head.add(ball(1.05, PINK, -0.25, 2.3, side * 1.82, 0.3, 0.9, 0.9));
    // Whiskers.
    for (const k of [-1, 1]) head.add(tube([[3.6, -0.6, side * 0.6], [4.2, -0.5 + k * 0.25, side * 1.8], [4.6, -0.4 + k * 0.5, side * 2.8]], 0.05, INK, 6));
  }
  // Long bare tail: out behind, sweeping down and curling up at the end.
  const tail = new THREE.Group();
  tail.position.set(-1.6, 3.2, -1.4);
  tail.add(tube([[0, 0, 0], [-2, -0.8, -1.5], [-4.5, -1.8, -2.2], [-7, -1.6, -1.8], [-8.8, -0.4, -0.8], [-9.4, 1.2, 0.2]], 0.32, PINK, 32));
  return finish(parts, head, tail);
}

/** The cat: black and white (a tuxedo), pointed ears, green eyes, whiskers and a tall curving tail. */
function buildCat(): SkaterRig {
  const BLACK = 0x34323d;
  const WHITE_FUR = 0xf3f1ec;
  const PINK = 0xf0a0a8;
  const parts = frame(BLACK, WHITE_FUR, BLACK, WHITE_FUR);
  parts.body.add(ball(2.3, BLACK, 0, 4.6, 0, 1, 1.12, 0.92));
  parts.body.add(ball(1.8, WHITE_FUR, 0.15, 4.5, 0.85, 0.95, 1.05, 0.62));
  const head = new THREE.Group();
  head.position.set(0.3, 8.3, 0.2);
  head.rotation.y = -0.45;
  head.add(ball(2.85, BLACK, 0, 0, 0, 1, 0.9, 1.05));
  head.add(ball(1.35, WHITE_FUR, 2.05, -0.95, 0, 0.75, 0.7, 1.25));
  head.add(ball(0.35, PINK, 3.05, -0.45, 0, 1, 0.75, 1.2));
  eyes(head, 2.05, 0.45, 1.2, 0.72, 0x58c060, true);
  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.ConeGeometry(1.15, 2.4, 4), mat(BLACK));
    ear.position.set(-0.2, 2.45, side * 1.45);
    ear.rotation.set(side * 0.35, Math.PI / 4, 0);
    head.add(ear);
    const inner = new THREE.Mesh(new THREE.ConeGeometry(0.6, 1.4, 4), mat(PINK));
    inner.position.set(0.25, 2.25, side * 1.5);
    inner.rotation.set(side * 0.35, Math.PI / 4, 0);
    head.add(inner);
    for (const k of [-1, 1]) head.add(tube([[2.9, -0.8, side * 0.7], [3.4, -0.7 + k * 0.2, side * 1.9], [3.7, -0.6 + k * 0.45, side * 3]], 0.05, WHITE_FUR, 6));
  }
  // Tail up behind, curving over at the top, white-tipped.
  const tail = new THREE.Group();
  tail.position.set(-1.4, 3.4, -1.5);
  tail.add(tube([[0, 0, 0], [-1.2, 1.4, -1.2], [-1.6, 4, -1.8], [-1, 6.6, -1.5], [0.2, 8, -0.8], [1.2, 8.2, 0]], 0.55, BLACK, 32));
  tail.add(ball(0.62, WHITE_FUR, 1.25, 8.2, 0));
  return finish(parts, head, tail);
}

/** The cockroach: glossy brown shell and wing cases, six legs (two on the board), long antennae, big cartoon eyes. */
function buildCockroach(): SkaterRig {
  const SHELL = 0x6e3a1c;
  const SHELL_LIGHT = 0x9a5a2c;
  const LEG = 0x3e2412;
  const parts = frame(LEG, LEG, LEG, LEG);
  // Long oval body leaning back a little, belly segments in front.
  parts.body.add(ball(2.3, SHELL_LIGHT, 0, 5, 0, 1, 1.45, 0.9));
  for (let k = 0; k < 4; k++) parts.body.add(ball(1.5 - k * 0.12, 0xb87a46, 0.15, 3.6 + k * 1.05, 0.9, 1, 0.32, 0.55));
  // Middle pair of legs, out to the sides.
  for (const [x, rot] of [
    [0.8, 0.9],
    [-0.8, -0.9],
  ] as const) {
    const leg = limb(0.3, 2.6, LEG);
    leg.position.set(x, 5.2, 0.9);
    leg.rotation.set(-0.6, 0, rot);
    parts.body.add(leg);
  }
  // Wing cases down the back (the tail group, so they twitch).
  const tail = new THREE.Group();
  tail.position.set(0, 7.2, -1.2);
  for (const side of [-1, 1]) {
    const wing = ball(1.9, SHELL, side * 0.85, -2.2, -0.5, 0.75, 2.1, 0.35);
    wing.rotation.z = side * 0.1;
    tail.add(wing);
  }
  const head = new THREE.Group();
  head.position.set(0.3, 8.8, 0.3);
  head.rotation.y = -0.45;
  // Shield over the head, then the head itself.
  head.add(ball(2.2, SHELL, -0.6, 0.7, 0, 1, 0.55, 1.15));
  head.add(ball(1.9, SHELL_LIGHT, 0.4, -0.2, 0, 1.05, 0.95, 1));
  eyes(head, 1.75, 0.25, 0.95, 0.62, INK, true);
  // Mandibles.
  for (const side of [-1, 1]) head.add(ball(0.32, LEG, 2.1, -1.35, side * 0.4));
  // Long antennae sweeping back over the head.
  for (const side of [-1, 1]) head.add(tube([[1.6, 0.9, side * 0.5], [2.6, 3.2, side * 1.2], [1.4, 5.6, side * 2], [-1.2, 6.8, side * 2.6], [-3.4, 6.4, side * 3]], 0.09, LEG, 24));
  return finish(parts, head, tail);
}

/** Riders made in Blender (render3d/rider-models.ts registers them once their files are loaded). */
const modelRiders = new Map<CharacterId, () => SkaterRig>();
export function registerModelRider(kind: CharacterId, build: () => SkaterRig): void {
  modelRiders.set(kind, build);
}

/** The rider for a character pick (a cat whose file isn't loaded yet: the code-built cat meanwhile). */
export function buildSkater(kind: CharacterId = "ardilla"): SkaterRig {
  const model = modelRiders.get(kind);
  if (model) return model();
  if (kind.startsWith("gato")) return buildCat();
  if (kind === "rata") return buildRat();
  if (kind === "gato") return buildCat();
  if (kind === "cucaracha") return buildCockroach();
  return buildSquirrel();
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
  /** Rolling speed (the tail streams out with it). */
  speed: number;
  /** Turning at a crawl with the nose up (tic-tacs). */
  ticTac: boolean;
  /** Holding a stall: each one has its own body position. */
  stall: "axle" | "tail" | "nose" | "rock" | "invert" | "disaster" | "blunt" | "noseblunt" | null;
  /** Powersliding: how much (0..1, easing in and out), plus for the FS posture (turning toward the chest, in the rider's own frame), minus for BS. */
  powerslide?: number;
  /** Grinding or sliding (not a stall): its family ("Crooked", "Boardslide"…). */
  grind?: GrindFamily | null;
  /** A turning grind's board turned the FS way (poses grindBoardTurn): its FS posture. */
  grindFS?: boolean;
  /** The grab being held, by name ("Indy"…), when grabbing. */
  grabName?: string | null;
  /** Just landed: 1 on touching down, easing to 0 (the landing posture). */
  landing?: number;
  /** In a manual: on the back wheels (tail) or the front ones (nose). */
  manual?: "tail" | "nose" | null;
  /** In a trick (its posture: lib/skate/poses.ts), and how far into it (0..1). */
  trick?: { id: TrickId; t: number } | null;
  /** Off the board, walking (pushClock is then the distance walked). */
  walking?: boolean;
  time: number;
}

const RAD_ = Math.PI / 180;
const tmp = new THREE.Vector3();

/**
 * Moves and turns `board` (already where the game puts it) by the posture's change for the board,
 * in its own frame. The rider's last poseSkater gave it; `mirror` for riding switch or goofy.
 */
/** On foot: how high the rider's feet stand over the ground. */
export const WALK_STANDOFF = 0.4;
/** Walking, the board carried at the side (rider units from the feet): how far out, how high. */
export const CARRY = { side: 3.1, height: 4.6 };

/** On foot: the board carried at the side on its edge, nose a little down, swaying with the stride (before the posture's change). */
export function carryBoard(board: THREE.Object3D, x: number, y: number, z: number, heading: number, stride: number, scale = 1): void {
  const side = CARRY.side * scale;
  board.position.set(x + Math.sin(heading) * side, z + CARRY.height * scale, y - Math.cos(heading) * side);
  board.rotation.set(0, -heading, 0);
  board.rotateX(Math.PI / 2);
  board.rotateZ(-0.25 + Math.sin((stride / 14) * Math.PI * 2) * 0.05);
}

export function boardOffset(rig: SkaterRig, board: THREE.Object3D, mirror: boolean, turned = false): void {
  const j = rig.root.userData.board as Joint | undefined;
  if (!j || (!j.rx && !j.ry && !j.rz && !j.px && !j.py && !j.pz)) return;
  const m = mirror ? -1 : 1;
  // (rider turned round on the board, a noseblunt: its front is the board's back)
  const t = turned ? -1 : 1;
  tmp.set(j.px * t, j.py, j.pz * m * t).applyQuaternion(board.quaternion).multiplyScalar(board.scale.x);
  board.position.add(tmp);
  board.rotateX(j.rx * RAD_ * m * t);
  board.rotateY(j.ry * RAD_ * m);
  board.rotateZ(j.rz * RAD_ * t);
}

/** Poses the rig for this frame. Board standoff (deck top above the ground) is `deck`. */
export function poseSkater(rig: SkaterRig, p: SkaterPoseInput, deck: number, scale: number): void {
  const { root } = rig;
  root.position.set(p.x, p.z + deck + p.lift, p.y);
  root.rotation.set(0, -p.heading, 0);
  root.scale.set(scale, scale, p.switchStance && !p.walking ? -scale : scale);
  writePose(rig, p.walking ? walkPose(p) : ridePose(p));
  // (a model rider's springy tail: tail-physics.ts)
  if (rig.root.userData.tailSim) stepTail(rig, p.time);
}

/** The postures (lib/skate/poses.ts) mixed for what the rider is doing. */
function ridePose(p: SkaterPoseInput): Posture {
  const P = postures.get();
  // The base, a whole pose each: a grab, in the air, pushing (the back foot between going down and
  // the kick) or standing.
  let acc: Posture;
  if (p.grabbing) {
    const g = (p.grabName && P[grabPosture(p.grabName)]) || P.grab;
    acc = mixPosture(g, g, 0);
  }
  else if (p.airborne) acc = mixPosture(P.air, P.air, 0);
  else if (p.pushing) acc = mixPosture(P.pushStart, P.pushKick, Math.max(0, Math.sin(p.pushClock * 11)));
  else acc = mixPosture(P.stand, P.stand, 0);
  // Crouching (the button held, before an ollie): how far "Agachado" is from "Parado", added on (a
  // grab is crouched already).
  if (!p.grabbing) add(acc, P.crouch, P.stand, p.crouch);
  // Whole poses that take over (blended in by how much they count right now): manuals, tricks
  // (strongest halfway through), tic-tacs, stalls (as they are, the crouch not under them), landing.
  if (p.manual) acc = mixPosture(acc, p.manual === "nose" ? P.noseManual : P.manual, 1);
  // (a trick: from "Agachado" as it pops, to the trick's own posture halfway, and back)
  // (not while grabbing: a grab only starts once the flip is done, and the trick's end, back to
  // "Agachado", would take over the grab's posture: a grab right off an ollie on flat)
  if (p.trick && !p.grabbing) acc = trickPose(P, p.trick.id, Math.min(1, Math.max(0, p.trick.t)));
  if (p.ticTac) acc = mixPosture(acc, P.ticTac, 1);
  if (p.powerslide) acc = mixPosture(acc, p.powerslide > 0 ? P.powerslideFS : P.powerslideBS, Math.min(1, Math.abs(p.powerslide)));
  if (p.grind) acc = mixPosture(acc, P[p.grindFS && grindTurns(p.grind) ? grindFsPosture(p.grind) : grindPosture(p.grind)], 1);
  const stall = p.stall ? STALLS[p.stall] : null;
  if (stall) acc = mixPosture(acc, P[stall], 1);
  if (p.landing) acc = mixPosture(acc, P.land, Math.min(1, p.landing));
  // A little life: the arms sway for balance (not holding a grab), the tail wags.
  if (!p.grabbing) {
    const sway = Math.sin(p.time * 2.1) * 2.9;
    acc.frontArm.rz += sway;
    acc.backArm.rz -= sway;
  }
  acc.tail.rx += Math.sin(p.time * 3) * 3.4;
  // Lean into turns, toward the chest or the back: how far "Curva" is from "Parado", times the lean
  // (the other way round, mirrored).
  add(acc, P.lean, P.stand, p.lean);
  // Bail: topple into "Caída", then lie there.
  if (p.bail !== null) acc = mixPosture(acc, P.bail, Math.min(1, p.bail / 0.3));
  return acc;
}

const STALLS: Record<NonNullable<SkaterPoseInput["stall"]>, PostureId> = {
  tail: "stallTail",
  nose: "stallNose",
  rock: "stallRock",
  disaster: "stallDisaster",
  blunt: "stallBlunt",
  noseblunt: "stallNoseblunt",
  invert: "stallInvert",
  axle: "stallAxle",
};

/** Distance walked per stride (in park units, both feet). */
const STRIDE = 14;

/** On foot: facing ahead, going from one end of the stride to the other, a little bob; tucked up in a jump. */
function walkPose(p: SkaterPoseInput): Posture {
  const P = postures.get();
  const amp = Math.min(1, p.speed / 35);
  const phase = (p.pushClock / STRIDE) * Math.PI * 2;
  const acc = p.airborne ? mixPosture(P.walkAir, P.walkAir, 0) : mixPosture(P.walkA, P.walkB, 0.5 - 0.5 * Math.sin(phase) * amp);
  if (!p.airborne) acc.body.py += Math.abs(Math.cos(phase)) * 0.35 * amp;
  acc.tail.rx += Math.sin(p.time * 3) * 3.4;
  // Standing still: breathing, and a look around.
  const still = p.airborne ? 0 : 1 - amp;
  acc.body.py += Math.sin(p.time * 2.1) * 0.09 * still;
  acc.head.ry += Math.sin(p.time * 0.6) * 7 * still;
  return acc;
}

const RAD = Math.PI / 180;

function mixJoint(a: Joint, b: Joint, t: number): Joint {
  return {
    rx: a.rx + (b.rx - a.rx) * t,
    ry: a.ry + (b.ry - a.ry) * t,
    rz: a.rz + (b.rz - a.rz) * t,
    px: a.px + (b.px - a.px) * t,
    py: a.py + (b.py - a.py) * t,
    pz: a.pz + (b.pz - a.pz) * t,
    sx: (a.sx ?? 1) + ((b.sx ?? 1) - (a.sx ?? 1)) * t,
    sy: a.sy + (b.sy - a.sy) * t,
    sz: (a.sz ?? 1) + ((b.sz ?? 1) - (a.sz ?? 1)) * t,
  };
}

/**
 * A trick at `t` (0–1): from "Agachado" to its posture (at 0.5) and back. With its in-between
 * keyframe on, a smooth curve through the four (Agachado, the in-between one when it comes, the
 * trick's own, Agachado).
 */
export function trickPose(P: PostureTable, id: TrickId, t: number): Posture {
  const peak = P[trickPosture(id)];
  const key = P._keys?.[trickPosture(id)];
  if (!key?.on) return mixPosture(P.crouch, peak, Math.sin(t * Math.PI));
  const mid = P[trickMid(id)];
  const keys = key.at < 0.5 ? [[0, P.crouch], [key.at, mid], [0.5, peak], [1, P.crouch]] : [[0, P.crouch], [0.5, peak], [key.at, mid], [1, P.crouch]];
  const T = keys.map((k) => k[0] as number);
  const K = keys.map((k) => k[1] as Posture);
  let i = 0;
  while (i < T.length - 2 && t > T[i + 1]!) i++;
  // Hermite (Catmull-Rom tangents, still at both ends): each keyframe's weight.
  const h = T[i + 1]! - T[i]!;
  const u = h > 0 ? (t - T[i]!) / h : 0;
  const u2 = u * u;
  const u3 = u2 * u;
  const w = T.map(() => 0);
  w[i]! += 2 * u3 - 3 * u2 + 1;
  w[i + 1]! += -2 * u3 + 3 * u2;
  const tangent = (k: number, c: number) => {
    if (k === 0 || k === T.length - 1) return;
    const span = T[k + 1]! - T[k - 1]!;
    w[k + 1]! += (c * h) / span;
    w[k - 1]! -= (c * h) / span;
  };
  tangent(i, u3 - 2 * u2 + u);
  tangent(i + 1, u3 - u2);
  const out = mixPosture(K[0]!, K[0]!, 0);
  for (const piece of POSE_PIECES) {
    const j = out[piece];
    for (const f of JOINT_FIELDS) j[f] = K.reduce((sum, pose, k) => sum + w[k]! * (pose[piece][f] ?? (f[0] === "s" ? 1 : 0)), 0);
  }
  return out;
}
const JOINT_FIELDS = ["rx", "ry", "rz", "px", "py", "pz", "sx", "sy", "sz"] as const;

function mixPosture(a: Posture, b: Posture, t: number): Posture {
  const out = {} as Posture;
  for (const piece of POSE_PIECES) out[piece] = mixJoint(a[piece], b[piece], t);
  return out;
}

/** How far `pose` is from `base`, times `k`, added on (every piece). */
function add(acc: Posture, pose: Posture, base: Posture, k: number): void {
  if (k === 0) return;
  for (const piece of POSE_PIECES) addJoint(acc[piece], pose[piece], base[piece], k);
}

function addJoint(a: Joint, d: Joint, b: Joint, k: number): void {
  a.rx += (d.rx - b.rx) * k;
  a.ry += (d.ry - b.ry) * k;
  a.rz += (d.rz - b.rz) * k;
  a.px += (d.px - b.px) * k;
  a.py += (d.py - b.py) * k;
  a.pz += (d.pz - b.pz) * k;
  a.sy += (d.sy - b.sy) * k;
  a.sx = (a.sx ?? 1) + ((d.sx ?? 1) - (b.sx ?? 1)) * k;
  a.sz = (a.sz ?? 1) + ((d.sz ?? 1) - (b.sz ?? 1)) * k;
}

/**
 * The body's own meshes in a group of their own, pivoting at the hips (where the legs hang from), so
 * the torso can turn without the pieces hung from the body. Whatever is added to the body later (the
 * clothes) is moved in too.
 */
const TORSO_INV = new THREE.Matrix4();
function torsoOf(rig: SkaterRig): THREE.Group {
  let t = rig.body.userData.torso as THREE.Group | undefined;
  if (!t) {
    t = new THREE.Group();
    t.name = "torso";
    const legs = [rig.frontLeg, rig.backLeg].map((l) => (l.userData.rest as THREE.Vector3 | undefined)?.y ?? l.position.y);
    t.userData.hip = (legs[0]! + legs[1]!) / 2;
    t.position.y = t.userData.hip as number;
    rig.body.userData.torso = t;
    rig.body.add(t);
  }
  const pieces = new Set<THREE.Object3D>(RIG_PIECES.map((p) => rig[p]));
  for (const child of [...rig.body.children]) {
    if (child === t || pieces.has(child) || child.userData.notTorso) continue;
    // Kept where it is, whatever way the torso is turned right now.
    t.updateMatrix();
    child.updateMatrix();
    child.matrix.premultiply(TORSO_INV.copy(t.matrix).invert()).decompose(child.position, child.quaternion, child.scale);
    t.add(child);
  }
  return t;
}

/** Puts every piece where the posture says (positions from where the character has each piece). */
export function writePose(rig: SkaterRig, pose: Posture): void {
  // The board's change: engine3d puts it on the board (boardOffset).
  rig.root.userData.board = pose.board;
  const t = torsoOf(rig);
  const tj = pose.torso;
  t.rotation.set(tj.rx * RAD, tj.ry * RAD, tj.rz * RAD);
  const hip = t.userData.hip as number;
  t.position.set(tj.px, hip + tj.py, tj.pz);
  t.scale.set(tj.sx ?? 1, tj.sy, tj.sz ?? 1);
  for (const piece of RIG_PIECES) {
    const o = rig[piece];
    const rest = (o.userData.rest as THREE.Vector3 | undefined) ?? (o.userData.rest = o.position.clone());
    const j = pose[piece];
    o.rotation.set(j.rx * RAD, j.ry * RAD, j.rz * RAD);
    o.position.set(rest.x + j.px, rest.y + j.py, rest.z + j.pz);
    o.scale.set(j.sx ?? 1, j.sy, j.sz ?? 1);
  }
}
