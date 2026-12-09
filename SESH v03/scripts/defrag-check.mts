// Turns a fragmented MP4 into a regular one (lib/skate/mp4-defrag.ts): node scripts/… in.mp4 out.mp4
import { readFileSync, writeFileSync } from "node:fs";
import { defragmentMp4, isFragmentedMp4 } from "../lib/skate/mp4-defrag";
const [, , input, output] = process.argv;
const buf = readFileSync(input!);
const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
console.log("fragmented:", isFragmentedMp4(ab));
const out = defragmentMp4(ab);
writeFileSync(output!, new Uint8Array(out));
console.log("in", buf.length, "out", out.byteLength);
