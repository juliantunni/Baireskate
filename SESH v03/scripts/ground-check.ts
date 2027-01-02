/**
 * The park's floor, packed for the game to read instead of working it out on every start (ground-file.ts).
 * `npx tsx scripts/ground-check.ts` says whether public/models/ground.bin is the floor of the park as it is now;
 * `--write` makes it again (after changing the park's shape or how its floor is built).
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { MeshoptEncoder } from "meshoptimizer";
import type * as THREE from "three";
import { VERTEX_BYTES, joinGround, parkStamp, readGround } from "../lib/skate/render3d/ground-file";
import { groundGeometry } from "../lib/skate/render3d/scenery";
import { simplifyFloor } from "../lib/skate/render3d/simplify";
import { WORLD_H, WORLD_W } from "../lib/skate/world";

const FILE = new URL("../public/models/ground.bin", import.meta.url);

async function main() {
  const geo = groundGeometry();
  await simplifyFloor(geo);
  const get = (name: string) => (geo.getAttribute(name) as THREE.BufferAttribute).array;
  const [pos, nor, col, uv] = [get("position"), get("normal"), get("color"), get("uv")];
  // (only the vertices the thinned floor still uses, in the order the triangles ask for them)
  await MeshoptEncoder.ready;
  const index = new Uint32Array(geo.getIndex()!.array);
  const [remap, n] = MeshoptEncoder.reorderMesh(index, true, true);
  const raw = new Uint8Array(n * VERTEX_BYTES);
  const floats = new Float32Array(raw.buffer);
  const shorts = new Int16Array(raw.buffer);
  // (rounded finer than anyone can see, so they pack smaller: a place to 1/512 of a unit (0.1 mm), a normal and a colour to 1/2048)
  const short = (v: number) => Math.max(-32767, Math.min(32767, Math.round((v * 32767) / 16) * 16));
  const fine = (v: number, parts: number) => Math.round(v * parts) / parts;
  for (let i = 0; i < remap.length; i++) {
    const to = remap[i]!;
    if (to === 0xffffffff) continue;
    for (let k = 0; k < 3; k++) {
      floats[to * 8 + k] = fine(pos[i * 3 + k]!, 512);
      shorts[to * 16 + 10 + k] = short(nor[i * 3 + k]!);
      shorts[to * 16 + 13 + k] = short(col[i * 3 + k]!);
    }
    // (the uv as how far it is from the place's own: nothing, nearly everywhere)
    floats[to * 8 + 3] = fine(uv[i * 2]! - floats[to * 8]! / WORLD_W, 65536);
    floats[to * 8 + 4] = fine(uv[i * 2 + 1]! - floats[to * 8 + 2]! / WORLD_H, 65536);
  }
  const bytes = joinGround(parkStamp(), n, index.length, MeshoptEncoder.encodeVertexBuffer(raw, n, VERTEX_BYTES), MeshoptEncoder.encodeIndexBuffer(new Uint8Array(index.buffer), index.length, 4));
  if (process.argv.includes("--write")) {
    writeFileSync(FILE, bytes);
    console.log(`ground.bin: ${n} vertices, ${index.length / 3} triangles, ${Math.round(bytes.length / 1024)} KB`);
  }
  const again = "the park's floor changed: run `npx tsx scripts/ground-check.ts --write` and commit public/models/ground.bin";
  assert.ok(existsSync(FILE), again);
  const file = readFileSync(FILE);
  const read = await readGround(new Uint8Array(file).buffer);
  assert.ok(read, again);
  // The same floor: what's read has the same corners, uvs, normals and colours as the one worked out now.
  const at = (name: string) => (read.getAttribute(name) as THREE.BufferAttribute).array;
  assert.equal(at("position").length, n * 3, again);
  assert.equal(read.getIndex()!.count, index.length, again);
  // (against the floor as it was worked out, not as it was packed; a place to 1/100 of a unit)
  const limits = [["position", 3, 0.01], ["normal", 3, 0.001], ["color", 3, 0.001], ["uv", 2, 0.0001]] as const;
  let off = 0;
  for (const [name, size, limit] of limits) {
    const [was, is] = [get(name), at(name)];
    for (let i = 0; i < remap.length; i++) {
      const to = remap[i]!;
      if (to === 0xffffffff) continue;
      for (let k = 0; k < size; k++) off = Math.max(off, Math.abs(was[i * size + k]! - is[to * size + k]!) / limit);
    }
  }
  assert.ok(off < 1, `${again} (${off.toFixed(1)} times what is allowed)`);
  console.log("ok   the packed floor is the park's", `${Math.round(file.length / 1024)} KB`);
}
main().catch((e) => {
  console.error("FAIL", (e as Error).message);
  process.exit(1);
});
