import * as THREE from "three";
import { DRAIN_PIPE } from "../maps/villa-luro";
import { mergeStatic } from "./merge-static";
import { toonMaterial } from "./toon";

/**
 * The drainpipe behind the volcano (from the photos): a steel pipe coming down out of the highway deck
 * by the fence, running under it over the bar to the volcano's column, and down the column's back to
 * the floor, with couplings at the joints. Collision is the map's (a hidden box round its foot).
 */
export function buildDrainPipe(): THREE.Group {
  const g = new THREE.Group();
  const { foot, out, top, r } = DRAIN_PIPE;
  const steel = toonMaterial(0xb7bbc0);
  const collar = toonMaterial(0x9a9ea5);
  // World frame: x across the park, y up, z the game's y.
  const A = new THREE.Vector3(foot.x, 0, foot.y);
  const B = new THREE.Vector3(foot.x, top, foot.y);
  const C = new THREE.Vector3(out.x, top, out.y);
  const D = new THREE.Vector3(out.x, 125, out.y);
  const bend = 4;
  const toward = (from: THREE.Vector3, to: THREE.Vector3, d: number) => from.clone().add(to.clone().sub(from).setLength(d));
  const path = new THREE.CurvePath<THREE.Vector3>();
  path.add(new THREE.LineCurve3(A, toward(B, A, bend)));
  path.add(new THREE.QuadraticBezierCurve3(toward(B, A, bend), B, toward(B, C, bend)));
  path.add(new THREE.LineCurve3(toward(B, C, bend), toward(C, B, bend)));
  path.add(new THREE.QuadraticBezierCurve3(toward(C, B, bend), C, toward(C, D, bend)));
  path.add(new THREE.LineCurve3(toward(C, D, bend), D));
  g.add(new THREE.Mesh(new THREE.TubeGeometry(path, 64, r, 10, false), steel));
  // Couplings: a ring every so often up the column, and either side of each bend.
  const ring = new THREE.CylinderGeometry(r * 1.25, r * 1.25, 1.2, 12);
  const at = (p: THREE.Vector3, along: THREE.Vector3) => {
    const m = new THREE.Mesh(ring, collar);
    m.position.copy(p);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), along.clone().normalize());
    g.add(m);
  };
  for (const h of [3, 30, 60, top - bend - 3]) at(new THREE.Vector3(A.x, h, A.z), new THREE.Vector3(0, 1, 0));
  const across = C.clone().sub(B);
  at(toward(B, C, bend + 2), across);
  at(toward(C, B, bend + 2), across);
  at(toward(C, D, bend + 2), new THREE.Vector3(0, 1, 0));
  // No shadow of its own: the sun's long stripe of it across the floor looked wrong under the deck.
  g.traverse((o) => {
    o.castShadow = false;
    o.receiveShadow = true;
  });
  return mergeStatic(g);
}
