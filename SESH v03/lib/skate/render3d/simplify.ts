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
  flipSlivers(out, positions);
  geo.setIndex(new THREE.BufferAttribute(out, 1));
  return { before, after: out.length / 3 };
}

/** A triangle flatter than this (its height over its longest side, world units) is a sliver. */
const SLIVER = 0.1;
/** How alike (cosine) the turned triangles must face the surface they replace. */
const FLIP_FLAT = 0.985;

/**
 * Collapsing leaves some triangles with their three corners in a line. They have no surface, but the
 * screen still leaves pinholes along them (rows of black dots on the floor, once inked). Each one is
 * turned with its neighbour over the long side: the same surface, two proper triangles, nothing added.
 */
export function flipSlivers(index: Uint32Array, positions: Float32Array): number {
  const height = (a: number, b: number, c: number) => {
    const ux = positions[b * 3]! - positions[a * 3]!, uy = positions[b * 3 + 1]! - positions[a * 3 + 1]!, uz = positions[b * 3 + 2]! - positions[a * 3 + 2]!;
    const vx = positions[c * 3]! - positions[a * 3]!, vy = positions[c * 3 + 1]! - positions[a * 3 + 1]!, vz = positions[c * 3 + 2]! - positions[a * 3 + 2]!;
    const area = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
    return area / Math.max(1e-9, Math.hypot(ux, uy, uz), Math.hypot(vx, vy, vz), Math.hypot(vx - ux, vy - uy, vz - uz));
  };
  const side = (a: number, b: number) => Math.hypot(positions[b * 3]! - positions[a * 3]!, positions[b * 3 + 1]! - positions[a * 3 + 1]!, positions[b * 3 + 2]! - positions[a * 3 + 2]!);
  /** Seen from above, which way round it runs (a flip must never fold the floor over). */
  const turn = (a: number, b: number, c: number) =>
    (positions[b * 3]! - positions[a * 3]!) * (positions[c * 3 + 2]! - positions[a * 3 + 2]!) - (positions[b * 3 + 2]! - positions[a * 3 + 2]!) * (positions[c * 3]! - positions[a * 3]!);
  const normal = (a: number, b: number, c: number) => {
    const ux = positions[b * 3]! - positions[a * 3]!, uy = positions[b * 3 + 1]! - positions[a * 3 + 1]!, uz = positions[b * 3 + 2]! - positions[a * 3 + 2]!;
    const vx = positions[c * 3]! - positions[a * 3]!, vy = positions[c * 3 + 1]! - positions[a * 3 + 1]!, vz = positions[c * 3 + 2]! - positions[a * 3 + 2]!;
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, l = Math.hypot(x, y, z) || 1;
    return [x / l, y / l, z / l] as const;
  };
  const along = (p: readonly number[], q: readonly number[]) => p[0]! * q[0]! + p[1]! * q[1]! + p[2]! * q[2]!;
  const count = index.length / 3;
  // (vertex counts stay under 2^21, so two fit exactly in a number)
  const key = (a: number, b: number) => a * 2097152 + b;
  let flipped = 0;
  for (let pass = 0; pass < 4; pass++) {
    const slivers: number[] = [];
    const near = new Uint8Array(positions.length / 3);
    for (let t = 0; t < count; t++) {
      const a = index[t * 3]!, b = index[t * 3 + 1]!, c = index[t * 3 + 2]!;
      if (height(a, b, c) >= SLIVER) continue;
      slivers.push(t);
      near[a] = near[b] = near[c] = 1;
    }
    // Directed side → its triangle (only the sides that touch a sliver: the rest are never asked for).
    const owner = new Map<number, number>();
    for (let t = 0; t < count; t++) {
      for (let k = 0; k < 3; k++) {
        const a = index[t * 3 + k]!, b = index[t * 3 + ((k + 1) % 3)]!;
        if (near[a] || near[b]) owner.set(key(a, b), t);
      }
    }
    const touched = new Set<number>();
    let now = 0;
    for (const t of slivers) {
      if (touched.has(t)) continue;
      const v = [index[t * 3]!, index[t * 3 + 1]!, index[t * 3 + 2]!] as const;
      const was = height(...v);
      const lens = [side(v[0], v[1]), side(v[1], v[2]), side(v[2], v[0])];
      const k = lens.indexOf(Math.max(...lens));
      const a = v[k]!, b = v[(k + 1) % 3]!, c = v[(k + 2) % 3]!;
      const o = owner.get(key(b, a));
      if (o === undefined || touched.has(o) || o === t) continue;
      const d = [index[o * 3]!, index[o * 3 + 1]!, index[o * 3 + 2]!].find((i) => i !== a && i !== b);
      if (d === undefined || d === c || owner.has(key(c, d)) || owner.has(key(d, c))) continue;
      if (Math.min(height(a, d, c), height(d, b, c)) <= was + 1e-6) continue;
      const dir = Math.sign(turn(b, a, d));
      if (turn(a, d, c) * dir < -1e-6 || turn(d, b, c) * dir < -1e-6) continue;
      // Only within one plane: over an edge (a pool's rim, a step) the flip would cut the corner off.
      const flat = normal(b, a, d);
      if (along(normal(a, d, c), flat) < FLIP_FLAT || along(normal(d, b, c), flat) < FLIP_FLAT) continue;
      index.set([a, d, c], t * 3);
      index.set([d, b, c], o * 3);
      touched.add(t).add(o);
      now += 1;
    }
    flipped += now;
    if (now === 0) break;
  }
  return flipped;
}
