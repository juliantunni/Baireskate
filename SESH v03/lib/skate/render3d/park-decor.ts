import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { noInk, toonMaterial } from "./toon";

const UNITS_PER_METER = 15;

/**
 * A park's decoration (the .glb of the SESH Parks add-on) in the game's look: metres to units, its middle
 * on the map's, plain toon materials with the file's colours, vertex colours and textures.
 */
export async function loadParkDecor(data: ArrayBuffer, width: number, height: number): Promise<THREE.Group> {
  const { scene } = await new GLTFLoader().parseAsync(data, "");
  const done = new Map<string, THREE.Material>();
  const look = (m: THREE.Material, colours: boolean) => {
    const key = `${m.uuid}${colours}`;
    let t = done.get(key);
    if (!t) {
      const std = m as THREE.MeshStandardMaterial;
      // (the engine draws colours as written: glTF's linear ones back to what was picked)
      const color = (std.color ?? new THREE.Color(1, 1, 1)).clone().convertLinearToSRGB().getHex();
      const map = std.map ?? undefined;
      if (map) map.colorSpace = THREE.NoColorSpace;
      const toon = toonMaterial(color, { map, vertexColors: colours, side: m.side, transparent: m.transparent, opacity: m.opacity });
      toon.alphaTest = m.alphaTest;
      t = toon;
      done.set(key, t);
    }
    return t;
  };
  const root = new THREE.Group();
  root.name = "decorado";
  scene.scale.setScalar(UNITS_PER_METER);
  scene.position.set(width / 2, 0, height / 2);
  scene.updateMatrixWorld(true);
  // One draw per material, everything baked in its place: it never moves.
  const parts = new Map<string, { material: THREE.Material; list: THREE.BufferGeometry[] }>();
  const linear = new THREE.Color();
  scene.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const from = o.geometry as THREE.BufferGeometry;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", plain(from.getAttribute("position"), 3));
    if (from.getAttribute("normal")) geo.setAttribute("normal", plain(from.getAttribute("normal"), 3));
    geo.setIndex(from.index ?? Array.from({ length: from.getAttribute("position").count }, (_, i) => i));
    if (!geo.getAttribute("normal")) geo.computeVertexNormals();
    const material = o.material as THREE.MeshStandardMaterial;
    const uv = from.getAttribute("uv");
    if (material.map && uv) geo.setAttribute("uv", plain(uv, 2));
    const colours = from.getAttribute("color");
    if (colours) {
      const out = new Float32Array(colours.count * 3);
      for (let i = 0; i < colours.count; i++) linear.setRGB(colours.getX(i), colours.getY(i), colours.getZ(i)).convertLinearToSRGB().toArray(out, i * 3);
      geo.setAttribute("color", new THREE.BufferAttribute(out, 3));
    }
    geo.applyMatrix4(o.matrixWorld);
    // (mirrored in Blender: its faces turned back out)
    if (o.matrixWorld.determinant() < 0) {
      const ix = geo.index!;
      for (let i = 0; i < ix.count; i += 3) {
        const a = ix.getX(i);
        ix.setX(i, ix.getX(i + 1));
        ix.setX(i + 1, a);
      }
    }
    const key = `${material.uuid}|${Object.keys(geo.attributes).sort().join()}`;
    const part = parts.get(key) ?? { material: look(material, !!colours), list: [] };
    part.list.push(geo);
    parts.set(key, part);
  });
  for (const { material, list } of parts.values()) {
    const mesh = new THREE.Mesh(mergeGeometries(list, false)!, material);
    mesh.castShadow = !material.transparent;
    mesh.receiveShadow = true;
    root.add(material.transparent ? noInk(mesh) : mesh);
    list.forEach((g) => g.dispose());
  }
  return root;
}

/** An attribute as plain floats of its own (a glTF's may be packed or shared). */
function plain(a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, size: 2 | 3): THREE.BufferAttribute {
  const out = new Float32Array(a.count * size);
  for (let i = 0; i < a.count; i++) for (let k = 0; k < size; k++) out[i * size + k] = a.getComponent(i, k);
  return new THREE.BufferAttribute(out, size);
}
