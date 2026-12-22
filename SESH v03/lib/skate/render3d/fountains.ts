import * as THREE from "three";
import { FOUNTAINS, FOUNTAIN_FOOT, FOUNTAIN_R } from "../maps/villa-luro";
import { mergeStatic } from "./merge-static";
import { toonMaterial } from "./toon";

/**
 * The park's drinking fountains (from the photos): a low round concrete foot with a dark round grate
 * on top, and three steel pipes standing up out of it, each bent over at the top like a gooseneck
 * (the water comes out the bent end). Collision is the map's (hidden boxes); this only draws them.
 */
export function buildFountains(): THREE.Group {
  const group = new THREE.Group();
  const concrete = toonMaterial(0xc9c6bf);
  const grate = toonMaterial(0x2b2b30);
  const steel = toonMaterial(0x6f747c);
  const foot = new THREE.CylinderGeometry(FOUNTAIN_R, FOUNTAIN_R * 1.04, FOUNTAIN_FOOT, 28);
  const disc = new THREE.CylinderGeometry(FOUNTAIN_R * 0.86, FOUNTAIN_R * 0.86, 0.3, 28);
  // Rings of the grate, a touch proud of it.
  const rings = [0.25, 0.45, 0.65].map((k) => new THREE.TorusGeometry(FOUNTAIN_R * 0.86 * k, 0.18, 4, 28));
  // A pipe: up from the grate, bending over at the top and pointing down a little.
  const pipe = (height: number, turn: number) => {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, height - 3, 0),
      new THREE.Vector3(0.35, height - 0.8, 0),
      new THREE.Vector3(1.7, height, 0),
      new THREE.Vector3(2.9, height - 0.9, 0),
      new THREE.Vector3(3.2, height - 2.4, 0),
    ]);
    const mesh = new THREE.Mesh(new THREE.TubeGeometry(curve, 16, 0.7, 8, false), steel);
    mesh.userData.noShadow = true;
    mesh.rotation.y = turn;
    return mesh;
  };
  FOUNTAINS.forEach((f, i) => {
    const g = new THREE.Group();
    g.position.set(f.x, 0, f.y);
    // Each one turned its own way, like real ones put in by hand.
    g.rotation.y = i * 1.9 + 0.4;
    const base = new THREE.Mesh(foot, concrete);
    base.position.y = FOUNTAIN_FOOT / 2;
    const top = new THREE.Mesh(disc, grate);
    top.position.y = FOUNTAIN_FOOT;
    g.add(base, top);
    for (const ring of rings) {
      const r = new THREE.Mesh(ring, steel);
      r.rotation.x = Math.PI / 2;
      r.position.y = FOUNTAIN_FOOT + 0.15;
      g.add(r);
    }
    // Three pipes close together, of slightly different heights, their goosenecks facing different ways.
    const pipes: [number, number, number, number][] = [
      [-1.6, -1.2, 17.5, 0.3],
      [1.7, -0.6, 15.5, 2.4],
      [0, 1.8, 13.5, -1.4],
    ];
    for (const [x, z, h, turn] of pipes) {
      const p = pipe(h, turn);
      p.position.set(x, FOUNTAIN_FOOT, z);
      g.add(p);
    }
    group.add(g);
  });
  group.traverse((child) => {
    // (the pipes cast none: thin stripes across the floor looked wrong; the foot does)
    child.castShadow = !child.userData.noShadow;
    child.receiveShadow = true;
  });
  return mergeStatic(group);
}
