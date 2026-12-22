import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { toonMaterial } from "./toon";

/** A piece's own copy of its shape, set in place by `matrix`, its flat colour on its vertices. */
function bake(mesh: THREE.Mesh, matrix: THREE.Matrix4): THREE.BufferGeometry {
  const flat = mesh.geometry.clone();
  const part = new THREE.BufferGeometry();
  part.setAttribute("position", flat.getAttribute("position"));
  part.setAttribute("normal", flat.getAttribute("normal"));
  part.applyMatrix4(matrix);
  const { color } = mesh.material as THREE.MeshToonMaterial | THREE.MeshBasicMaterial;
  const count = part.getAttribute("position").count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) color.toArray(colors, i * 3);
  part.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  // (all indexed, so they join whatever shape they came from)
  part.setIndex(flat.index ?? Array.from({ length: count }, (_, i) => i));
  return part;
}

/**
 * A prop made of many small flat-coloured pieces, as few draws as it can be: its meshes baked in place
 * into one per look (toon or unlit, casting shadows or not), each piece's colour kept on its vertices.
 * Everything else in the group (lights) is carried over as it was. For things that never move, fade or
 * change colour on their own; textures and transparency aren't kept.
 */
export function mergeStatic(group: THREE.Group): THREE.Group {
  const out = new THREE.Group();
  out.name = group.name;
  group.updateMatrixWorld(true);
  const looks = new Map<string, { toon: boolean; cast: boolean; receive: boolean; parts: THREE.BufferGeometry[] }>();
  const others: THREE.Object3D[] = [];
  const used = new Set<THREE.BufferGeometry>();
  group.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) {
      if ((o as THREE.Light).isLight) others.push(o);
      return;
    }
    const material = mesh.material as THREE.MeshToonMaterial | THREE.MeshBasicMaterial;
    const toon = !(material as THREE.MeshBasicMaterial).isMeshBasicMaterial;
    const key = `${toon}|${mesh.castShadow}|${mesh.receiveShadow}`;
    const look = looks.get(key) ?? { toon, cast: mesh.castShadow, receive: mesh.receiveShadow, parts: [] };
    looks.set(key, look);
    used.add(mesh.geometry);
    look.parts.push(bake(mesh, mesh.matrixWorld));
  });
  for (const { toon, cast, receive, parts } of looks.values()) {
    const material = toon ? toonMaterial(0xffffff, { vertexColors: true }) : new THREE.MeshBasicMaterial({ vertexColors: true });
    const mesh = new THREE.Mesh(mergeGeometries(parts, false)!, material);
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    out.add(mesh);
  }
  for (const o of others) out.add(o);
  used.forEach((g) => g.dispose());
  return out;
}

/**
 * A big mesh cut into tiles seen from above, each its own object over the same vertices, so what's out
 * of the picture isn't drawn. The mesh becomes a holder for them (its own children stay).
 */
export function tileForCulling(mesh: THREE.Mesh, size: number): THREE.Group {
  const geo = mesh.geometry;
  const index = geo.getIndex();
  const pos = geo.getAttribute("position");
  const holder = new THREE.Group();
  const tiles = new Map<string, number[]>();
  if (!index) {
    holder.add(mesh);
    return holder;
  }
  for (let i = 0; i < index.count; i += 3) {
    const tri = [index.getX(i), index.getX(i + 1), index.getX(i + 2)] as const;
    const cx = (pos.getX(tri[0]) + pos.getX(tri[1]) + pos.getX(tri[2])) / 3;
    const cz = (pos.getZ(tri[0]) + pos.getZ(tri[1]) + pos.getZ(tri[2])) / 3;
    const key = `${Math.floor(cx / size)},${Math.floor(cz / size)}`;
    const list = tiles.get(key);
    if (list) list.push(...tri);
    else tiles.set(key, [...tri]);
  }
  const p = new THREE.Vector3();
  for (const list of tiles.values()) {
    const tile = new THREE.BufferGeometry();
    for (const name of Object.keys(geo.attributes)) tile.setAttribute(name, geo.getAttribute(name));
    tile.setIndex(list);
    // (its own triangles' bounds: the vertices are the whole mesh's)
    const box = new THREE.Box3();
    for (const v of list) box.expandByPoint(p.fromBufferAttribute(pos, v));
    tile.boundingBox = box;
    tile.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    const part = new THREE.Mesh(tile, mesh.material);
    part.castShadow = mesh.castShadow;
    part.receiveShadow = mesh.receiveShadow;
    holder.add(part);
  }
  for (const child of [...mesh.children]) holder.add(child);
  return holder;
}

/**
 * A figure that moves, as few draws as it can be: the pieces that go together with each moving joint
 * (`joints`, plus the figure itself) baked into one mesh per look, hung from that joint. Joints keep
 * working as they did. Textured, see-through and unlit pieces, and sprites, stay as they were.
 */
export function mergeJoints(root: THREE.Object3D, joints: readonly THREE.Object3D[]): void {
  const moving = new Set<THREE.Object3D>([root, ...joints]);
  root.updateMatrixWorld(true);
  for (const joint of moving) {
    const parts: THREE.Mesh[] = [];
    const visit = (o: THREE.Object3D) => {
      for (const child of o.children) {
        if (moving.has(child)) continue;
        const mesh = child as THREE.Mesh;
        const material = mesh.material as THREE.MeshToonMaterial | undefined;
        if (mesh.isMesh && !Array.isArray(material) && material?.isMeshToonMaterial && !material.map && !material.transparent && !material.vertexColors) parts.push(mesh);
        visit(child);
      }
    };
    visit(joint);
    if (parts.length < 2) continue;
    const toJoint = joint.matrixWorld.clone().invert();
    const looks = new Map<string, THREE.Mesh[]>();
    for (const m of parts) {
      const key = `${m.castShadow}|${m.receiveShadow}|${m.layers.mask}|${(m.material as THREE.Material).side}`;
      const list = looks.get(key);
      if (list) list.push(m);
      else looks.set(key, [m]);
    }
    for (const list of looks.values()) {
      const first = list[0]!;
      const baked = list.map((m) => bake(m, toJoint.clone().multiply(m.matrixWorld)));
      const merged = new THREE.Mesh(mergeGeometries(baked, false)!, toonMaterial(0xffffff, { vertexColors: true, side: (first.material as THREE.Material).side }));
      merged.castShadow = first.castShadow;
      merged.receiveShadow = first.receiveShadow;
      merged.layers.mask = first.layers.mask;
      joint.add(merged);
    }
    for (const m of parts) {
      // (a piece may carry others: only the piece itself goes)
      if (m.children.length) {
        const holder = new THREE.Group();
        holder.position.copy(m.position);
        holder.quaternion.copy(m.quaternion);
        holder.scale.copy(m.scale);
        holder.add(...m.children);
        m.parent?.add(holder);
      }
      m.removeFromParent();
      m.geometry.dispose();
    }
  }
}
