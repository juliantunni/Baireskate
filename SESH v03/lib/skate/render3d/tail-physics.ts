import * as THREE from "three";
import type { SkaterRig } from "./skater3d";

/**
 * A living tail for the model riders (the cats): the tail's meshes skinned to a chain of bones
 * along it, and each frame the chain lags a little behind the rider's moves (pushes, turns,
 * landings) and settles back without bouncing, stiffer at the root, each bone bending only so far,
 * with a slow swish of its own. The posture's own tail turn stays: the chain hangs off it.
 *
 * setupTail() at build (the rider at its baked pose); stepTail() after each pose (poseSkater does it).
 */

const BONES = 6;
/**
 * Spring toward the rest shape (1/s²) at the root and at the tip. A cat's tail is muscle on bone: it
 * follows the body with a short lag and settles without bouncing, so the damping is near critical
 * (DAMPING_RATIO of it, per bone) instead of a fixed one that let it wobble like jelly.
 */
const STIFF_ROOT = 520;
const STIFF_TIP = 150;
const DAMPING_RATIO = 0.85;
/** How far one bone bends from its rest (rad): a spine bends, it doesn't fold like rubber. */
const MAX_BEND = 0.42;
/** A little sag (game units/s²). */
const GRAVITY = 4;
/** The tail's own life: a slow swish side to side running root to tip (rad, 1/s, rad per bone). */
const SWISH = 0.1;
const SWISH_SPEED = 1.3;
const SWISH_LAG = 0.55;

interface TailSim {
  bones: THREE.Bone[];
  /** Each bone's child joint in the bone's frame, at rest. */
  rest: THREE.Vector3[];
  /** Simulated joints (world), 1..BONES (the root's never moves on its own), and their speeds. */
  x: THREE.Vector3[];
  v: THREE.Vector3[];
  last: number;
  live: boolean;
}

const V = () => new THREE.Vector3();

/** Skins the tail's meshes to a chain of bones along it (from its pivot to the tip). */
export function setupTail(rig: SkaterRig): void {
  const tail = rig.tail;
  tail.updateMatrixWorld(true);
  const inv = tail.matrixWorld.clone().invert();
  const meshes: THREE.Mesh[] = [];
  tail.traverse((o) => {
    if (o instanceof THREE.Mesh && !(o instanceof THREE.SkinnedMesh)) meshes.push(o);
  });
  if (!meshes.length) return;
  // The tail's points in its frame, and how far each is from the pivot.
  const pts: THREE.Vector3[] = [];
  for (const m of meshes) {
    const to = new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld);
    const pos = (m.geometry as THREE.BufferGeometry).attributes.position!;
    for (let i = 0; i < pos.count; i++) pts.push(V().fromBufferAttribute(pos, i).applyMatrix4(to));
  }
  const far = Math.max(...pts.map((p) => p.length()));
  if (far < 0.5) return;
  // The chain: the middle of each slice of the tail (by distance from the pivot), the pivot first.
  const sum = Array.from({ length: BONES }, () => V());
  const count = new Array<number>(BONES).fill(0);
  for (const p of pts) {
    const k = Math.min(BONES - 1, Math.floor((p.length() / far) * BONES));
    sum[k]!.add(p);
    count[k]!++;
  }
  const joints: THREE.Vector3[] = [V()];
  for (let k = 0; k < BONES; k++) if (count[k]) joints.push(sum[k]!.divideScalar(count[k]!));
  // (the tip: past the last slice's middle, to the farthest point)
  const tip = pts.reduce((a, p) => (p.length() > a.length() ? p : a), V());
  joints.push(tip.clone());
  for (let k = joints.length - 1; k > 0; k--) if (joints[k]!.distanceTo(joints[k - 1]!) < 0.05) joints.splice(k, 1);
  if (joints.length < 3) return;

  const bones: THREE.Bone[] = [];
  for (let k = 0; k < joints.length - 1; k++) {
    const b = new THREE.Bone();
    b.name = `tail${k}`;
    b.position.copy(k === 0 ? joints[0]! : joints[k]!.clone().sub(joints[k - 1]!));
    (k === 0 ? tail : bones[k - 1]!).add(b);
    bones.push(b);
  }
  const rest = bones.map((_, k) => joints[k + 1]!.clone().sub(joints[k]!));
  tail.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones);

  // Each vertex: its place along the chain (the nearest segment), weighted to that segment's two bones.
  const along = (p: THREE.Vector3): [number, number, number] => {
    let best = Infinity;
    let at: [number, number, number] = [0, 0, 1];
    for (let k = 0; k < joints.length - 1; k++) {
      const a = joints[k]!;
      const ab = joints[k + 1]!.clone().sub(a);
      const t = Math.max(0, Math.min(1, p.clone().sub(a).dot(ab) / ab.lengthSq()));
      const d = a.clone().addScaledVector(ab, t).distanceToSquared(p);
      if (d < best) {
        best = d;
        // (bone k bends the segment k→k+1; past its middle, the next bone takes over)
        const next = Math.min(bones.length - 1, k + 1);
        at = t < 0.5 ? [Math.max(0, k - 1), k, 0.5 + t] : [k, next, t - 0.5];
      }
    }
    return at;
  };
  for (const m of meshes) {
    const to = new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld);
    const geo = (m.geometry as THREE.BufferGeometry).clone();
    const pos = geo.attributes.position!;
    const idx = new Uint16Array(pos.count * 4);
    const wts = new Float32Array(pos.count * 4);
    for (let i = 0; i < pos.count; i++) {
      const [a, b, t] = along(V().fromBufferAttribute(pos, i).applyMatrix4(to));
      idx[i * 4] = a;
      idx[i * 4 + 1] = b;
      wts[i * 4] = 1 - t;
      wts[i * 4 + 1] = t;
    }
    geo.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(idx, 4));
    geo.setAttribute("skinWeight", new THREE.Float32BufferAttribute(wts, 4));
    const sk = new THREE.SkinnedMesh(geo, m.material);
    sk.position.copy(m.position);
    sk.quaternion.copy(m.quaternion);
    sk.scale.copy(m.scale);
    sk.castShadow = m.castShadow;
    sk.receiveShadow = m.receiveShadow;
    sk.frustumCulled = false;
    m.parent!.add(sk);
    m.removeFromParent();
    sk.updateMatrixWorld(true);
    sk.bind(skeleton);
  }
  const sim: TailSim = { bones, rest, x: [], v: [], last: -1, live: false };
  rig.root.userData.tailSim = sim;
}

const pa = new THREE.Matrix4();
const tmp = V();
const target = V();
const base = V();
const q = new THREE.Quaternion();
const UP = new THREE.Vector3(0, 1, 0);
const restDir = V();

/** One frame of the tail's springs, `time` the game clock (s). Call after the rig is posed. */
export function stepTail(rig: SkaterRig, time: number): void {
  const sim = rig.root.userData.tailSim as TailSim | undefined;
  if (!sim) return;
  const dt = sim.last < 0 ? 0 : time - sim.last;
  sim.last = time;
  const { bones, rest } = sim;
  for (const b of bones) b.quaternion.identity();
  rig.root.updateMatrixWorld(true);
  const restAt = (k: number, out: THREE.Vector3) => out.copy(rest[k]!).applyMatrix4(bones[k]!.matrixWorld);
  // A jump in time or place (a respawn, a paused tab): back to rest, no swing.
  const reset = !sim.live || dt <= 0 || dt > 0.25 || restAt(bones.length - 1, tmp).distanceTo(sim.x[bones.length - 1] ?? tmp.clone().addScalar(1e9)) > 40;
  if (reset) {
    sim.x = bones.map((_, k) => restAt(k, V()));
    sim.v = bones.map(() => V());
    sim.live = dt >= 0;
    if (dt <= 0 || dt > 0.25) return;
  }
  const steps = Math.max(1, Math.ceil(dt / (1 / 120)));
  const h = dt / steps;
  for (let k = 0; k < bones.length; k++) {
    const b = bones[k]!;
    // Where this joint would sit with this bone at rest (the bones before it already bent).
    restAt(k, target);
    base.setFromMatrixPosition(b.matrixWorld);
    // (the swish: the rest point swung about the vertical, more toward the tip, a beat later each bone)
    const f = k / Math.max(1, bones.length - 1);
    target.sub(base).applyAxisAngle(UP, SWISH * (0.4 + f) * Math.sin(time * SWISH_SPEED - k * SWISH_LAG)).add(base);
    const stiff = STIFF_ROOT + (STIFF_TIP - STIFF_ROOT) * f;
    const damp = 2 * DAMPING_RATIO * Math.sqrt(stiff);
    const x = sim.x[k]!;
    const v = sim.v[k]!;
    const s = rig.root.scale.x || 1;
    for (let n = 0; n < steps; n++) {
      tmp.copy(target).sub(x).multiplyScalar(stiff).addScaledVector(v, -damp);
      tmp.y -= GRAVITY * s;
      v.addScaledVector(tmp, h);
      x.addScaledVector(v, h);
    }
    // Keep the bone's length.
    const L = target.distanceTo(base);
    tmp.copy(x).sub(base);
    if (tmp.lengthSq() < 1e-8) tmp.copy(target).sub(base);
    x.copy(base).addScaledVector(tmp.normalize(), L);
    // Turn the bone toward it: the joint in the bone's own (unturned) frame.
    pa.copy(b.matrixWorld).invert();
    tmp.copy(x).applyMatrix4(pa).normalize();
    restDir.copy(rest[k]!).normalize();
    const bend = restDir.angleTo(tmp);
    if (bend > MAX_BEND) {
      // (bent past what a spine does: held there, and the joint's speed with it)
      tmp.lerpVectors(restDir, tmp, MAX_BEND / bend).normalize();
      x.copy(tmp).multiplyScalar(rest[k]!.length()).applyMatrix4(b.matrixWorld);
      v.multiplyScalar(0.5);
    }
    q.setFromUnitVectors(restDir, tmp);
    b.quaternion.copy(q);
    b.updateMatrixWorld(true);
  }
}
