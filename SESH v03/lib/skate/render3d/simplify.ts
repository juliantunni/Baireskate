import * as THREE from "three";
import { MeshoptSimplifier } from "meshoptimizer";

/**
 * Thins out the floor's mesh: it's a fine grid (3 units, 20 cm) over the whole park so the transitions
 * and rims come out round, but most of it is flat deck, where those triangles draw nothing a few big
 * ones wouldn't. meshoptimizer collapses them while keeping the shape (to `error` world units), the
 * shading (normals, as computed on the full grid) and the vertex colours and UVs; open edges (where
 * the vert rings and cradle patches meet the grid) stay put so no cracks open.
 *
 * The vertices kept are the originals, so heights, colours and UVs are exact where they remain.
 */
export async function simplifyFloor(mesh: THREE.Mesh, error = 0.12): Promise<{ before: number; after: number }> {
  const geo = mesh.geometry as THREE.BufferGeometry;
  const index = geo.getIndex();
  const pos = geo.getAttribute("position") as THREE.BufferAttribute | undefined;
  const nor = geo.getAttribute("normal") as THREE.BufferAttribute | undefined;
  const col = geo.getAttribute("color") as THREE.BufferAttribute | undefined;
  const uv = geo.getAttribute("uv") as THREE.BufferAttribute | undefined;
  if (!index || !pos || !nor) return { before: 0, after: 0 };
  const before = index.count / 3;
  try {
    await MeshoptSimplifier.ready;
  } catch {
    return { before, after: before };
  }
  if (!MeshoptSimplifier.supported) return { before, after: before };
  const n = pos.count;
  // Attributes the simplifier keeps close: normal (shading), colour (the pools' tint), uv (the paint).
  const stride = 8;
  const attrs = new Float32Array(n * stride);
  for (let i = 0; i < n; i++) {
    attrs[i * stride] = nor.getX(i);
    attrs[i * stride + 1] = nor.getY(i);
    attrs[i * stride + 2] = nor.getZ(i);
    attrs[i * stride + 3] = col ? col.getX(i) : 1;
    attrs[i * stride + 4] = col ? col.getY(i) : 1;
    attrs[i * stride + 5] = col ? col.getZ(i) : 1;
    attrs[i * stride + 6] = uv ? uv.getX(i) : 0;
    attrs[i * stride + 7] = uv ? uv.getY(i) : 0;
  }
  const weights = [0.6, 0.6, 0.6, 1, 1, 1, 40, 40];
  const src = new Uint32Array(index.array);
  const positions = pos.array instanceof Float32Array ? pos.array : new Float32Array(pos.array);
  const [out] = MeshoptSimplifier.simplifyWithAttributes(src, positions, 3, attrs, stride, weights, null, 0, error, ["LockBorder", "ErrorAbsolute"]);
  if (!out.length || out.length >= src.length) return { before, after: before };
  geo.setIndex(new THREE.BufferAttribute(out, 1));
  return { before, after: out.length / 3 };
}
