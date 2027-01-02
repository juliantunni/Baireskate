import * as THREE from "three";
import { MeshoptDecoder } from "meshoptimizer";
import { ACTIVE_MAP } from "../maps";
import { OBSTACLES, OUTSIDE, SHELLS, THEME, WORLD_H, WORLD_W } from "../world";

/**
 * The park's floor, ready made: working it out from the park (groundGeometry) and thinning it out
 * (simplifyFloor) gave the same floor every time and took a phone most of its start. It's packed in
 * public/models/ground.bin by `npx tsx scripts/ground-check.ts --write`, which has to be run after changing
 * the park's shape or how the floor's built (the same script without --write, in CI, says so).
 *
 * The file: HEAD numbers (Uint32; the stamp's sum takes two, as a Float64), then the packed vertices, then the packed triangles.
 */
export const GROUND_URL = "/models/ground.bin";
const MAGIC = 0x31464753;
const HEAD = 8;
/** Bytes of a vertex: its place and how far its uv is from it (3 + 2 floats), its normal and its colour (3 + 3 shorts). */
export const VERTEX_BYTES = 32;
/** Past this the game stops waiting for the file and works the floor out. */
const WAIT_MS = 12000;

/** What the floor is worked out from: its words as a hash, its numbers as a weighted sum. */
export interface ParkStamp {
  words: number;
  sum: number;
}
/** How far apart two sums of the same park can be: some of its numbers come out of sines and roots, whose last digit changes from one browser to another. */
const SAME = 1e-3;

/** Which park this is, to tell whether a file is of it. */
export function parkStamp(): ParkStamp {
  let words = 0x811c9dc5;
  let sum = 0;
  let count = 0;
  JSON.stringify([WORLD_W, WORLD_H, OUTSIDE, THEME, OBSTACLES, SHELLS, ACTIVE_MAP.meshes ?? []], (key, value: unknown) => {
    // (each number weighs its own, so two that swap places show)
    if (typeof value === "number") sum += value * (1 + ((count++ * 0.6180339887) % 1));
    const text = typeof value === "object" ? `${key}{` : typeof value === "number" ? key : `${key}:${String(value)}`;
    for (let i = 0; i < text.length; i++) words = Math.imul(words ^ text.charCodeAt(i), 0x01000193);
    return value;
  });
  return { words: words >>> 0, sum };
}

/** Puts the file together (scripts/ground-check.ts). */
export function joinGround(stamp: ParkStamp, vertices: number, indices: number, packedVertices: Uint8Array, packedIndices: Uint8Array): Uint8Array {
  const out = new Uint8Array(HEAD * 4 + packedVertices.length + packedIndices.length);
  new Uint32Array(out.buffer, 0, HEAD).set([MAGIC, stamp.words, vertices, indices, packedVertices.length, packedIndices.length]);
  new Float64Array(out.buffer, 24, 1)[0] = stamp.sum;
  out.set(packedVertices, HEAD * 4);
  out.set(packedIndices, HEAD * 4 + packedVertices.length);
  return out;
}

/** The floor in a file, or null if it isn't this park's. */
export async function readGround(buffer: ArrayBuffer): Promise<THREE.BufferGeometry | null> {
  if (buffer.byteLength < HEAD * 4) return null;
  const [magic, words, n, m, vb, ib] = new Uint32Array(buffer, 0, HEAD) as unknown as [number, number, number, number, number, number];
  const stamp = parkStamp();
  if (magic !== MAGIC || words !== stamp.words || Math.abs(new Float64Array(buffer, 24, 1)[0]! - stamp.sum) > SAME) return null;
  if (buffer.byteLength !== HEAD * 4 + vb + ib) return null;
  await MeshoptDecoder.ready;
  if (!MeshoptDecoder.supported) return null;
  const raw = new Uint8Array(n * VERTEX_BYTES);
  MeshoptDecoder.decodeVertexBuffer(raw, n, VERTEX_BYTES, new Uint8Array(buffer, HEAD * 4, vb));
  const index = new Uint32Array(m);
  MeshoptDecoder.decodeIndexBuffer(new Uint8Array(index.buffer), m, 4, new Uint8Array(buffer, HEAD * 4 + vb, ib));
  const floats = new Float32Array(raw.buffer);
  const shorts = new Int16Array(raw.buffer);
  const position = new Float32Array(n * 3);
  const normal = new Float32Array(n * 3);
  const color = new Float32Array(n * 3);
  const uv = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) {
      position[i * 3 + k] = floats[i * 8 + k]!;
      normal[i * 3 + k] = shorts[i * 16 + 10 + k]! / 32767;
      color[i * 3 + k] = shorts[i * 16 + 13 + k]! / 32767;
    }
    uv[i * 2] = position[i * 3]! / WORLD_W + floats[i * 8 + 3]!;
    uv[i * 2 + 1] = position[i * 3 + 2]! / WORLD_H + floats[i * 8 + 4]!;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(color, 3));
  geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  geometry.setAttribute("normal", new THREE.BufferAttribute(normal, 3));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  return geometry;
}

/** The file's floor; null if it didn't come in time or is of another park (one from /parks, or one changed since). */
export async function loadGroundFile(): Promise<THREE.BufferGeometry | null> {
  const stop = new AbortController();
  const late = setTimeout(() => stop.abort(), WAIT_MS);
  try {
    const res = await fetch(GROUND_URL, { signal: stop.signal });
    return res.ok ? await readGround(await res.arrayBuffer()) : null;
  } catch {
    return null;
  } finally {
    clearTimeout(late);
  }
}
