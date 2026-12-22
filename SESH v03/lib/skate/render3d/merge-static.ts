import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { toonMaterial } from "./toon";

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
    const flat = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
    const part = new THREE.BufferGeometry();
    part.setAttribute("position", flat.getAttribute("position"));
    part.setAttribute("normal", flat.getAttribute("normal"));
    part.applyMatrix4(mesh.matrixWorld);
    const count = part.getAttribute("position").count;
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) material.color.toArray(colors, i * 3);
    part.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    look.parts.push(part);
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
