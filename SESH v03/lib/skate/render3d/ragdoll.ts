import * as THREE from "three";
import type { SkaterRig } from "./skater3d";

/**
 * Falls with physics (a ragdoll), for the rider you play. When you bail, the body takes over from the
 * animation as a few point masses joined by rods (verlet):
 * - the trunk is a rigid frame (hips, chest, head, a side point);
 * - each arm and leg is a rod hung from its joint.
 * They keep the speed you had, fall with gravity and land on the floor (or on top of whatever is
 * under them). They don't bounce: a body lands with a thud, then lies still.
 *
 * The limbs keep some muscle. They reach, softly and without spring, toward the bail posture of the
 * postures editor, and their swing is damped against the trunk's. So they flop and settle like a
 * person's, not like springs.
 *
 * The sim (physics.ts) decides where you slide to, how far (by your speed) and down which slope. The
 * hips follow it, so the body never climbs a ledge or goes through a wall.
 *
 * The board goes off on its own. It tumbles as a rigid body on its nose, tail and middle, bounces off
 * the floor, and is pushed off the body (to the side) if it lands on it.
 *
 * Use: new Ragdoll() on the bail; step() every frame after the rig is posed (it overrides the pose,
 * and returns the moment the body hits the floor); drop it when you're up.
 */

/** Floor under a point (the park's x, y, at height z). */
export type FloorAt = (x: number, y: number, z: number) => number;

const LIMBS = ["frontLeg", "backLeg", "frontArm", "backArm"] as const;
type Limb = (typeof LIMBS)[number];

interface P {
  x: THREE.Vector3;
  prev: THREE.Vector3;
  /** Its thickness: how far it stays off the floor, and off the board. */
  r: number;
}

interface LimbState {
  end: P;
  /** The joint at the start (world). */
  joint0: THREE.Vector3;
  /** Where the limb pointed at the start (unit, world), the same in the limb's own frame, and its length. */
  dir0: THREE.Vector3;
  dirLocal: THREE.Vector3;
  len: number;
  /** The limb's world matrix at the start. */
  m0: THREE.Matrix4;
  /** Where the joint was last substep (for damping the swing against it). */
  lastJoint: THREE.Vector3;
  /** Where the bail posture points the limb, relative to the trunk (this frame). */
  want: THREE.Vector3;
}

/** A hit on the floor: where (three), and how hard (0..1). */
export interface Impact {
  at: THREE.Vector3;
  strength: number;
}

const V = () => new THREE.Vector3();
/** Gravity (units/s²: the air's, so a fall reads like a jump coming down). */
const GRAVITY = 165;
const SUBSTEP = 1 / 120;
/** Share of the speed along the floor kept per substep in contact (the rest is friction). */
const GRIP = 0.9;
/** Muscle: the share of the way to the bail posture per substep. Damping: the share of a limb's swing against the trunk lost per substep. */
const MUSCLE = 0.035;
const LIMB_DAMP = 0.1;
const TRUNK_DAMP = 0.03;
/** A floor this much higher than a point is a ledge's side: the point stops against it, it doesn't climb it. */
const LEDGE = 1.5;
/** Falling at least this fast (units/s), the trunk's landing is a hit (the comic burst). */
const HIT_SPEED = 28;
/** The board: its thickness off the floor and off the body, its bounce, and its grip on the floor. */
const BOARD_R = 0.7;
const BOARD_BOUNCE = 0.35;
const BOARD_FRICTION = 0.4;

export class Ragdoll {
  private hip: P;
  private chest: P;
  private head: P;
  private side: P;
  private trunk: P[];
  private rods: [P, P, number][] = [];
  private limbs = new Map<Limb, LimbState>();
  private hip0: THREE.Vector3;
  private basis0 = new THREE.Matrix4();
  private body0: THREE.Matrix4;
  private body0Inv: THREE.Matrix4;
  private board: Board | null = null;
  private acc = 0;
  private hit = false;
  private impact: Impact | null = null;

  /** `vel`: the rider's speed as they bailed (three's x, y, z: the park's x, height, y). */
  constructor(private readonly rig: SkaterRig, vel: THREE.Vector3, boardObj: THREE.Object3D | null) {
    rig.root.updateMatrixWorld(true);
    const body = rig.body;
    this.body0 = body.matrixWorld.clone();
    this.body0Inv = this.body0.clone().invert();
    const s = Math.abs(rig.root.scale.y || 1);
    const at = (x: number, y: number, z: number) => V().set(x, y, z).applyMatrix4(body.matrixWorld);
    const dt = SUBSTEP;
    const mk = (x: THREE.Vector3, r: number, v: THREE.Vector3): P => ({ x: x.clone(), prev: x.clone().addScaledVector(v, -dt), r: r * s });
    // The trunk (the body's own frame: its feet at 0, the hips 3 up, the chest 5, the head 8.5).
    const hip = at(0, 3, 0);
    this.hip0 = hip.clone();
    // (it topples the way it was going, or forward from standing: the top a little faster than the hips)
    const fwd = V().set(1, 0, 0).transformDirection(body.matrixWorld);
    fwd.y = 0;
    const flat = V().set(vel.x, 0, vel.z);
    const pitch = flat.lengthSq() > 400 ? flat.clone().multiplyScalar(0.25) : fwd.normalize().multiplyScalar(9);
    this.hip = mk(hip, 1.5, vel);
    this.chest = mk(at(0, 5.2, 0), 2, vel.clone().addScaledVector(pitch, 0.6));
    this.head = mk(at(0.3, 8.6, 0.2), 2, vel.clone().add(pitch));
    this.side = mk(at(0, 4, 1.6), 1.2, vel);
    this.trunk = [this.hip, this.chest, this.head, this.side];
    for (let i = 0; i < this.trunk.length; i++) for (let j = i + 1; j < this.trunk.length; j++) this.rod(this.trunk[i]!, this.trunk[j]!);
    this.basis0.copy(this.basis());
    const inv = new THREE.Matrix4();
    for (const name of LIMBS) {
      const limb = rig[name];
      const m0 = limb.matrixWorld.clone();
      const joint = V().setFromMatrixPosition(m0);
      const { dir, len } = reach(limb);
      if (len < 0.3) continue;
      const end = joint.clone().addScaledVector(dir, len);
      const dirLocal = dir.clone().transformDirection(inv.copy(m0).invert());
      this.limbs.set(name, { end: mk(end, 0.7, vel), joint0: joint, dir0: dir, dirLocal, len, m0, lastJoint: joint.clone(), want: dir.clone() });
    }
    if (boardObj) this.board = new Board(boardObj, vel);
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

  /** How the trunk has turned since the start. */
  private turn(): THREE.Matrix4 {
    return new THREE.Matrix4().multiplyMatrices(this.basis(), this.basis0.clone().transpose());
  }

  /**
   * One frame: `dt` seconds; `anchor`, where the sim has the rider and how fast it's going (three x, z);
   * the floor. Returns the trunk's hit on the floor, the frame it happens (once a fall).
   */
  step(dt: number, anchor: { x: number; z: number; vx: number; vz: number }, floorAt: FloorAt, boardObj: THREE.Object3D | null): Impact | null {
    this.readPosture();
    this.impact = null;
    this.acc = Math.min(0.1, this.acc + dt);
    while (this.acc >= SUBSTEP) {
      this.acc -= SUBSTEP;
      this.substep(anchor, floorAt);
      if (this.board) this.board.substep(floorAt, this.colliders());
    }
    this.apply();
    if (boardObj && this.board) this.board.place(boardObj);
    return this.impact;
  }

  /** Where the bail posture (poseSkater just put it there) points each limb, relative to the trunk. */
  private readPosture(): void {
    const rig = this.rig;
    rig.root.updateMatrixWorld(true);
    const bodyInv = rig.body.matrixWorld.clone().invert();
    for (const [name, l] of this.limbs) {
      l.want.copy(l.dirLocal).transformDirection(rig[name].matrixWorld).transformDirection(bodyInv);
    }
  }

  private jointNow(l: LimbState, body: THREE.Matrix4): THREE.Vector3 {
    return l.joint0.clone().applyMatrix4(this.body0Inv).applyMatrix4(body);
  }

  private substep(anchor: { x: number; z: number; vx: number; vz: number }, floorAt: FloorAt): void {
    const h = SUBSTEP;
    const ends = [...this.limbs.values()].map((l) => l.end);
    const all: P[] = [...this.trunk, ...ends];
    const fallSpeed = (this.hip.prev.y - this.hip.x.y + this.chest.prev.y - this.chest.x.y) / 2 / h;
    for (const p of all) {
      const vx = p.x.x - p.prev.x;
      const vy = p.x.y - p.prev.y;
      const vz = p.x.z - p.prev.z;
      p.prev.copy(p.x);
      p.x.x += vx;
      p.x.y += vy - GRAVITY * h * h;
      p.x.z += vz;
    }
    // The hips go where the sim slides them (its speed too), so the body stops at walls and ledges.
    this.hip.x.x += (anchor.x - this.hip.x.x) * 0.3;
    this.hip.x.z += (anchor.z - this.hip.x.z) * 0.3;
    this.hip.prev.x = this.hip.x.x - anchor.vx * h;
    this.hip.prev.z = this.hip.x.z - anchor.vz * h;
    // The trunk's spin, damped (a body is heavy and soft: it rolls over, it doesn't spin like a top).
    const hv = V().subVectors(this.hip.x, this.hip.prev);
    for (const p of [this.chest, this.head, this.side]) {
      const v = V().subVectors(p.x, p.prev);
      v.lerp(hv, TRUNK_DAMP);
      p.prev.copy(p.x).sub(v);
    }
    // The limbs: their swing against the trunk damped, and a soft reach toward the bail posture.
    const body = this.bodyMatrix(this.turn());
    for (const l of this.limbs.values()) {
      const joint = this.jointNow(l, body);
      const vj = V().subVectors(joint, l.lastJoint);
      l.lastJoint.copy(joint);
      const v = V().subVectors(l.end.x, l.end.prev).lerp(vj, LIMB_DAMP);
      l.end.prev.copy(l.end.x).sub(v);
      const want = joint.clone().addScaledVector(l.want.clone().transformDirection(body), l.len);
      // (moving both ends of the step: a nudge with no speed in it, so it can't spring)
      const nudge = V().subVectors(want, l.end.x).multiplyScalar(MUSCLE);
      l.end.x.add(nudge);
      l.end.prev.add(nudge);
    }
    for (let it = 0; it < 4; it++) {
      for (const [a, b, len] of this.rods) satisfy(a, b, len);
      const bm = this.bodyMatrix(this.turn());
      for (const l of this.limbs.values()) {
        const joint = this.jointNow(l, bm);
        const d = V().subVectors(l.end.x, joint);
        l.end.x.copy(joint).addScaledVector(d, l.len / (d.length() || 1));
      }
      for (const p of all) collideFloor(p, floorAt);
    }
    // On the floor: no bounce, and friction.
    for (const p of all) {
      const f = floorAt(p.x.x, p.x.z, p.x.y) + p.r;
      if (p.x.y > f + 0.05) continue;
      if (p !== this.hip) {
        p.prev.x = p.x.x - (p.x.x - p.prev.x) * GRIP;
        p.prev.z = p.x.z - (p.x.z - p.prev.z) * GRIP;
      }
      if (p.prev.y < p.x.y) p.prev.y = p.x.y;
      if (!this.hit && (p === this.hip || p === this.chest) && fallSpeed > HIT_SPEED) {
        this.hit = true;
        this.impact = { at: p.x.clone(), strength: Math.min(1, fallSpeed / 160) };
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

  /** What the board bumps into: the trunk, and each limb at its joint, middle and end. */
  private colliders(): { c: THREE.Vector3; r: number }[] {
    const out = this.trunk.map((p) => ({ c: p.x, r: p.r }));
    const body = this.bodyMatrix(this.turn());
    for (const l of this.limbs.values()) {
      const j = this.jointNow(l, body);
      out.push({ c: j, r: l.end.r }, { c: j.clone().lerp(l.end.x, 0.5), r: l.end.r }, { c: l.end.x, r: l.end.r });
    }
    return out;
  }

  /** Puts the rig where the ragdoll is (over the bail posture it was given this frame). */
  private apply(): void {
    const rig = this.rig;
    const turn = this.turn();
    const bodyNow = this.bodyMatrix(turn);
    setWorld(rig.body, bodyNow);
    const q = new THREE.Quaternion().setFromRotationMatrix(turn);
    for (const [name, l] of this.limbs) {
      const joint = this.jointNow(l, bodyNow);
      const was = l.dir0.clone().applyQuaternion(q);
      const now = V().subVectors(l.end.x, joint).normalize();
      const swing = new THREE.Quaternion().setFromUnitVectors(was, now).multiply(q);
      const m = new THREE.Matrix4()
        .makeTranslation(joint.x, joint.y, joint.z)
        .multiply(new THREE.Matrix4().makeRotationFromQuaternion(swing))
        .multiply(new THREE.Matrix4().makeTranslation(-l.joint0.x, -l.joint0.y, -l.joint0.z))
        .multiply(l.m0);
      setWorld(rig[name], m);
    }
    rig.root.updateMatrixWorld(true);
  }
}

/**
 * The board, flying off on its own: a rigid body touching things at its nose, tail and middle. Its
 * mass is 1 and it turns like a rod about its middle.
 */
class Board {
  private pos: THREE.Vector3;
  private vel: THREE.Vector3;
  private q: THREE.Quaternion;
  private spin: THREE.Vector3;
  private half: number;
  private inertia: number;

  constructor(obj: THREE.Object3D, vel: THREE.Vector3) {
    obj.updateMatrixWorld(true);
    this.pos = V().setFromMatrixPosition(obj.matrixWorld);
    this.q = obj.getWorldQuaternion(new THREE.Quaternion());
    const size = new THREE.Box3().setFromObject(obj).getSize(V());
    this.half = Math.max(2, Math.max(size.x, size.z) * 0.42);
    this.inertia = (this.half * this.half) / 3;
    // Shot out ahead and to one side of the rider, so it comes down beside them, not on them.
    const flat = V().set(vel.x, 0, vel.z);
    const sp = flat.length();
    const dir = sp > 5 ? flat.divideScalar(sp) : V().set(1, 0, 0).applyQuaternion(this.q).setY(0).normalize();
    const side = V().crossVectors(dir, V().set(0, 1, 0)).multiplyScalar(Math.random() < 0.5 ? -1 : 1);
    this.vel = vel.clone().multiplyScalar(1.1).addScaledVector(dir, 10).addScaledVector(side, 14 + sp * 0.1).add(V().set(0, 20, 0));
    this.spin = V().set((Math.random() - 0.5) * 10, (Math.random() - 0.5) * 8, (Math.random() - 0.5) * 10).add(side.clone().multiplyScalar(4));
  }

  /** The three points it touches with, now (world). */
  private points(): THREE.Vector3[] {
    const ax = V().set(1, 0, 0).applyQuaternion(this.q).multiplyScalar(this.half);
    return [this.pos.clone().add(ax), this.pos.clone().sub(ax), this.pos.clone()];
  }

  /** A push at a point: `n` the way out (unit). Nothing if that point is already moving out. */
  private impulse(at: THREE.Vector3, n: THREE.Vector3, bounce: number, friction: number): void {
    const r = V().subVectors(at, this.pos);
    const vp = V().crossVectors(this.spin, r).add(this.vel);
    const vn = vp.dot(n);
    if (vn >= 0) return;
    const rn = V().crossVectors(r, n);
    const j = (-(1 + bounce) * vn) / (1 + rn.lengthSq() / this.inertia);
    this.vel.addScaledVector(n, j);
    this.spin.addScaledVector(rn, j / this.inertia);
    // Friction: against the slide at that point, at most what stops it.
    const vt = vp.addScaledVector(n, -vn);
    const t = vt.length();
    if (t > 1e-4) {
      const jt = Math.min(friction * j, t / (1 + 1 / this.inertia));
      const dirT = vt.divideScalar(-t);
      this.vel.addScaledVector(dirT, jt);
      this.spin.addScaledVector(V().crossVectors(r, dirT), jt / this.inertia);
    }
  }

  substep(floorAt: FloorAt, body: { c: THREE.Vector3; r: number }[]): void {
    const h = SUBSTEP;
    this.vel.y -= GRAVITY * h;
    this.pos.addScaledVector(this.vel, h);
    const w = this.spin.length();
    if (w > 1e-4) this.q.premultiply(new THREE.Quaternion().setFromAxisAngle(this.spin.clone().divideScalar(w), w * h)).normalize();
    const up = V().set(0, 1, 0);
    let grounded = false;
    for (const p of this.points()) {
      const f = floorAt(p.x, p.z, p.y + 1) + BOARD_R;
      if (p.y < f) {
        this.pos.y += f - p.y;
        this.impulse(p, up, BOARD_BOUNCE, BOARD_FRICTION);
        grounded = true;
      }
    }
    // Never through the rider: pushed out of each part it touches (more sideways than up), and off it.
    for (const p of this.points()) {
      for (const b of body) {
        const d = V().subVectors(p, b.c);
        const min = b.r + BOARD_R;
        const l = d.length();
        if (l >= min) continue;
        if (l < 1e-4) d.set(1, 0, 0);
        d.y *= 0.4;
        d.normalize();
        this.pos.addScaledVector(d, min - l);
        p.addScaledVector(d, min - l);
        this.impulse(p, d, 0.5, 0.2);
        this.vel.addScaledVector(d.setY(0), 6);
      }
    }
    if (grounded) {
      this.spin.multiplyScalar(0.985);
      this.vel.x *= 0.995;
      this.vel.z *= 0.995;
    }
  }

  place(obj: THREE.Object3D): void {
    obj.position.copy(this.pos);
    obj.quaternion.copy(this.q);
  }
}

function satisfy(a: P, b: P, len: number): void {
  const d = V().subVectors(b.x, a.x);
  const l = d.length() || 1e-6;
  const diff = ((l - len) / l) * 0.5;
  a.x.addScaledVector(d, diff);
  b.x.addScaledVector(d, -diff);
}

/** Keeps a point on the floor; against a ledge's side it stops there, it doesn't climb on top. */
function collideFloor(p: P, floorAt: FloorAt): void {
  const f = floorAt(p.x.x, p.x.z, p.prev.y) + p.r;
  if (p.x.y >= f) return;
  if (f > p.prev.y + LEDGE) {
    p.x.x = p.prev.x;
    p.x.z = p.prev.z;
    const back = floorAt(p.x.x, p.x.z, p.prev.y) + p.r;
    if (p.x.y < back) p.x.y = back;
    return;
  }
  p.x.y = f;
}

/** Sets an object's world matrix (through its parent's). */
function setWorld(o: THREE.Object3D, world: THREE.Matrix4): void {
  const parent = o.parent;
  if (parent) parent.updateMatrixWorld(false);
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
