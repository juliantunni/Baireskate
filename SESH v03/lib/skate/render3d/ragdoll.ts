import * as THREE from "three";
import type { SkaterRig } from "./skater3d";

/**
 * Falls with physics (a ragdoll), for the rider you play: when you bail, the body takes over from the
 * animation as a few point masses joined by rods (verlet): the trunk a rigid triangle (hips, chest,
 * a side point), each arm and leg a rod hung from its joint, that keep the speed you had, fall with
 * gravity, hit the floor (and the tops of whatever is under them), bounce a little, slide and settle.
 * The limbs have a little muscle left (a weak pull toward how they hung), so they flail instead of
 * folding like rope. The board goes off on its own, tumbling. The sim (physics.ts) still decides
 * where you are and when you get up: the hips are pulled gently toward it, so the two don't part.
 *
 * start() on the bail, step() every frame after the rig is posed (it overrides the pose), stop() when
 * you're up.
 */

/** Floor under a point (world x, y at height z: the park's x, y and height). */
export type FloorAt = (x: number, y: number, z: number) => number;

const LIMBS = ["frontLeg", "backLeg", "frontArm", "backArm"] as const;
type Limb = (typeof LIMBS)[number];

interface P {
  x: THREE.Vector3;
  prev: THREE.Vector3;
  /** How far it sits off the floor at rest (its thickness). */
  r: number;
}

interface LimbState {
  end: P;
  /** The joint in the body's frame at the start (three world, relative to the start). */
  joint0: THREE.Vector3;
  /** Where the limb pointed at the start (unit, world) and its length. */
  dir0: THREE.Vector3;
  len: number;
  /** The limb's world matrix at the start. */
  m0: THREE.Matrix4;
}

const V = () => new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
/** Gravity (game units/s²: the air's, so a fall reads like a jump coming down). */
const GRAVITY = 165;
const SUBSTEP = 1 / 120;
/** Bounce and friction on the floor (share of the speed kept). */
const BOUNCE = 0.25;
const FRICTION = 0.55;
/** The limbs' muscle (0..1 of the way back toward how they hung, per substep), and air drag. */
const MUSCLE = 0.012;
const DRAG = 0.996;

export class Ragdoll {
  private hip: P;
  private chest: P;
  private side: P;
  private rods: [P, P, number][] = [];
  private limbs = new Map<Limb, LimbState>();
  private hip0: THREE.Vector3;
  private basis0 = new THREE.Matrix4();
  private body0: THREE.Matrix4;
  private board: { pos: THREE.Vector3; vel: THREE.Vector3; q: THREE.Quaternion; spin: THREE.Vector3 } | null = null;
  private acc = 0;

  /** `vel`: the rider's speed as they bailed (three's x, y, z: the park's x, height, y). */
  constructor(private readonly rig: SkaterRig, vel: THREE.Vector3, boardObj: THREE.Object3D | null) {
    rig.root.updateMatrixWorld(true);
    const body = rig.body;
    this.body0 = body.matrixWorld.clone();
    const hip = V().setFromMatrixPosition(body.matrixWorld);
    this.hip0 = hip.clone();
    // The trunk's size from its own boxes (the head not in it).
    const up = V().set(0, 1, 0).transformDirection(body.matrixWorld);
    const side = V().set(0, 0, 1).transformDirection(body.matrixWorld);
    const tall = 4.5 * Math.abs(rig.root.scale.y || 1);
    const wide = 2 * Math.abs(rig.root.scale.y || 1);
    const dt = SUBSTEP;
    const mk = (x: THREE.Vector3, r: number, v: THREE.Vector3): P => ({ x: x.clone(), prev: x.clone().addScaledVector(v, -dt), r });
    // (it topples the way it was going: the chest a little faster than the hips)
    const flat = V().set(vel.x, 0, vel.z);
    const pitch = flat.clone().multiplyScalar(0.35).add(V().set(0, 6, 0));
    this.hip = mk(hip, 1.1, vel);
    this.chest = mk(hip.clone().addScaledVector(up, tall), 1.5, vel.clone().add(pitch));
    this.side = mk(hip.clone().addScaledVector(side, wide), 1, vel);
    this.rod(this.hip, this.chest);
    this.rod(this.hip, this.side);
    this.rod(this.chest, this.side);
    this.basis0.copy(this.basis());
    for (const name of LIMBS) {
      const limb = rig[name];
      const m0 = limb.matrixWorld.clone();
      const joint = V().setFromMatrixPosition(m0);
      const { dir, len } = reach(limb);
      if (len < 0.3) continue;
      const end = joint.clone().addScaledVector(dir, len);
      // (a fling of its own, so the four don't move as one)
      const fling = V().set(Math.sin(joint.x * 7.1) * 8, 4 + Math.cos(joint.z * 5.3) * 6, Math.cos(joint.x * 3.7) * 8);
      this.limbs.set(name, { end: mk(end, 0.6, vel.clone().add(fling)), joint0: joint, dir0: dir, len, m0 });
    }
    if (boardObj) {
      boardObj.updateMatrixWorld(true);
      this.board = {
        pos: V().setFromMatrixPosition(boardObj.matrixWorld),
        vel: vel.clone().multiplyScalar(1.15).add(V().set(0, 22, 0)),
        q: boardObj.getWorldQuaternion(new THREE.Quaternion()),
        spin: V().set(vel.z * 0.08 + 3, 7, -vel.x * 0.08 + 2),
      };
    }
  }

  private rod(a: P, b: P): void {
    this.rods.push([a, b, a.x.distanceTo(b.x)]);
  }

  /** The trunk's frame now: x along the spine, z to the side point, y their cross. */
  private basis(): THREE.Matrix4 {
    const ax = V().subVectors(this.chest.x, this.hip.x).normalize();
    const az = V().subVectors(this.side.x, this.hip.x);
    az.addScaledVector(ax, -az.dot(ax)).normalize();
    const ay = V().crossVectors(az, ax);
    return new THREE.Matrix4().makeBasis(ax, ay, az);
  }

  /** One frame: `dt` seconds, `anchor` where the sim has the rider (three x, z), the floor function. */
  step(dt: number, anchor: { x: number; z: number }, floorAt: FloorAt, boardObj: THREE.Object3D | null): void {
    this.acc = Math.min(0.1, this.acc + dt);
    while (this.acc >= SUBSTEP) {
      this.acc -= SUBSTEP;
      this.substep(anchor, floorAt);
    }
    this.apply();
    if (boardObj && this.board) this.boardStep(dt, floorAt, boardObj);
  }

  private substep(anchor: { x: number; z: number }, floorAt: FloorAt): void {
    const h = SUBSTEP;
    const all: P[] = [this.hip, this.chest, this.side, ...[...this.limbs.values()].map((l) => l.end)];
    for (const p of all) {
      const vx = (p.x.x - p.prev.x) * DRAG;
      const vy = (p.x.y - p.prev.y) * DRAG;
      const vz = (p.x.z - p.prev.z) * DRAG;
      p.prev.copy(p.x);
      p.x.x += vx;
      p.x.y += vy - GRAVITY * h * h;
      p.x.z += vz;
    }
    // The hips follow the sim's slide, softly (so getting up happens where they lie).
    this.hip.x.x += (anchor.x - this.hip.x.x) * 0.02;
    this.hip.x.z += (anchor.z - this.hip.x.z) * 0.02;
    // The limbs' muscle: toward where they hung, turned with the trunk.
    const turn = new THREE.Matrix4().multiplyMatrices(this.basis(), this.basis0.clone().transpose());
    const bodyNow = this.bodyMatrix(turn);
    const inv0 = this.body0.clone().invert();
    for (const l of this.limbs.values()) {
      const joint = l.joint0.clone().applyMatrix4(inv0).applyMatrix4(bodyNow);
      const want = joint.clone().addScaledVector(l.dir0.clone().transformDirection(turn), l.len);
      l.end.x.lerp(want, MUSCLE);
    }
    for (let it = 0; it < 4; it++) {
      for (const [a, b, len] of this.rods) satisfy(a, b, len, 0.5);
      // Each limb hangs from its joint on the trunk (the trunk heavier: the end does the moving).
      const t = new THREE.Matrix4().multiplyMatrices(this.basis(), this.basis0.clone().transpose());
      const bm = this.bodyMatrix(t);
      for (const l of this.limbs.values()) {
        const joint = l.joint0.clone().applyMatrix4(inv0).applyMatrix4(bm);
        const d = V().subVectors(l.end.x, joint);
        const dl = d.length() || 1;
        l.end.x.copy(joint).addScaledVector(d, l.len / dl);
      }
      for (const p of all) {
        const f = floorAt(p.x.x, p.x.z, p.prev.y) + p.r;
        if (p.x.y < f) {
          const vy = p.x.y - p.prev.y;
          p.x.y = f;
          p.prev.y = f + vy * BOUNCE;
          // Sliding on it: friction takes the speed along the floor.
          p.prev.x = p.x.x - (p.x.x - p.prev.x) * FRICTION;
          p.prev.z = p.x.z - (p.x.z - p.prev.z) * FRICTION;
        }
      }
    }
  }

  /** The body's world matrix now: its start, turned with the trunk, moved with the hips. */
  private bodyMatrix(turn: THREE.Matrix4): THREE.Matrix4 {
    return new THREE.Matrix4()
      .makeTranslation(this.hip.x.x, this.hip.x.y, this.hip.x.z)
      .multiply(turn)
      .multiply(new THREE.Matrix4().makeTranslation(-this.hip0.x, -this.hip0.y, -this.hip0.z))
      .multiply(this.body0);
  }

  /** Puts the rig where the ragdoll is (over the bail posture the rig was given this frame). */
  private apply(): void {
    const rig = this.rig;
    const turn = new THREE.Matrix4().multiplyMatrices(this.basis(), this.basis0.clone().transpose());
    const bodyNow = this.bodyMatrix(turn);
    setWorld(rig.body, bodyNow);
    rig.body.updateMatrixWorld(true);
    const inv0 = this.body0.clone().invert();
    const q = new THREE.Quaternion().setFromRotationMatrix(turn);
    for (const [name, l] of this.limbs) {
      const joint0 = l.joint0;
      const joint = joint0.clone().applyMatrix4(inv0).applyMatrix4(bodyNow);
      const was = l.dir0.clone().applyQuaternion(q);
      const now = V().subVectors(l.end.x, joint).normalize();
      const swing = new THREE.Quaternion().setFromUnitVectors(was, now).multiply(q);
      const m = new THREE.Matrix4()
        .makeTranslation(joint.x, joint.y, joint.z)
        .multiply(new THREE.Matrix4().makeRotationFromQuaternion(swing))
        .multiply(new THREE.Matrix4().makeTranslation(-joint0.x, -joint0.y, -joint0.z))
        .multiply(l.m0);
      setWorld(rig[name], m);
    }
    rig.root.updateMatrixWorld(true);
  }

  private boardStep(dt: number, floorAt: FloorAt, obj: THREE.Object3D): void {
    const b = this.board!;
    const n = Math.max(1, Math.ceil(dt / SUBSTEP));
    const h = Math.min(0.1, dt) / n;
    for (let i = 0; i < n; i++) {
      b.vel.y -= GRAVITY * h;
      b.vel.multiplyScalar(0.999);
      b.pos.addScaledVector(b.vel, h);
      const f = floorAt(b.pos.x, b.pos.z, b.pos.y) + 0.8;
      if (b.pos.y < f) {
        b.pos.y = f;
        if (b.vel.y < 0) b.vel.y = -b.vel.y * 0.3;
        b.vel.x *= 0.85;
        b.vel.z *= 0.85;
        b.spin.multiplyScalar(0.7);
        // (settling flat on the floor, wheels up or down, whichever it's nearer)
        const up = UP.clone().applyQuaternion(b.q);
        const flat = new THREE.Quaternion().setFromUnitVectors(up, up.y >= 0 ? UP : UP.clone().negate()).multiply(b.q);
        b.q.slerp(flat, 0.08);
      }
      const w = b.spin.length();
      if (w > 1e-3) b.q.premultiply(new THREE.Quaternion().setFromAxisAngle(b.spin.clone().divideScalar(w), w * h));
    }
    obj.position.copy(b.pos);
    obj.quaternion.copy(b.q);
  }
}

function satisfy(a: P, b: P, len: number, k: number): void {
  const d = V().subVectors(b.x, a.x);
  const l = d.length() || 1e-6;
  const diff = ((l - len) / l) * k;
  a.x.addScaledVector(d, diff);
  b.x.addScaledVector(d, -diff);
}

/** Sets an object's world matrix (through its parent's). */
function setWorld(o: THREE.Object3D, world: THREE.Matrix4): void {
  const parent = o.parent;
  const local = parent ? new THREE.Matrix4().copy(parent.matrixWorld).invert().multiply(world) : world.clone();
  local.decompose(o.position, o.quaternion, o.scale);
  o.updateMatrixWorld(true);
}

/** Where a limb points from its joint and how long it is (world): toward the middle of its meshes, twice as far. */
function reach(limb: THREE.Object3D): { dir: THREE.Vector3; len: number } {
  const box = new THREE.Box3();
  limb.traverse((o) => {
    if (o instanceof THREE.Mesh && o.visible) box.expandByObject(o);
  });
  const joint = V().setFromMatrixPosition(limb.matrixWorld);
  if (box.isEmpty()) return { dir: V().set(0, -1, 0), len: 0 };
  const c = box.getCenter(V()).sub(joint);
  const len = c.length() * 2;
  return { dir: c.normalize(), len };
}

/** The body's and limbs' world matrices now (to ease back out of a fall from). */
export function snapshotRig(rig: SkaterRig): [THREE.Object3D, THREE.Matrix4][] {
  rig.root.updateMatrixWorld(true);
  return [rig.body, ...LIMBS.map((n) => rig[n])].map((o) => [o, o.matrixWorld.clone()]);
}

/** Eases the posed rig from a snapshot: k 0 = the snapshot, 1 = the pose it was given. */
export function blendFromSnapshot(rig: SkaterRig, snap: [THREE.Object3D, THREE.Matrix4][], k: number): void {
  rig.root.updateMatrixWorld(true);
  const posed = snap.map(([o]) => o.matrixWorld.clone());
  const pa = V(), pb = V(), sa = V(), sb = V();
  const qa = new THREE.Quaternion(), qb = new THREE.Quaternion();
  snap.forEach(([o, from], i) => {
    from.decompose(pa, qa, sa);
    posed[i]!.decompose(pb, qb, sb);
    pa.lerp(pb, k);
    qa.slerp(qb, k);
    setWorld(o, new THREE.Matrix4().compose(pa, qa, sb));
  });
}
