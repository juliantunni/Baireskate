/**
 * The riders' states, packed (one binary message per tick with everyone's that changed). Plain JS with
 * no imports, so the live server and the game use the very same file: realtime/state-codec.mjs is the
 * original and "SESH v03/lib/multiplayer/state-codec.mjs" a copy (budget-check.mjs fails when they differ).
 *
 * A state is the numbers the game sends (remote-skaters.ts encodeState), each kept as a 16-bit integer
 * at its own scale (positions to 1/20 of a unit, rotations to 1/30000), except the push clock (it
 * grows without end: a 32-bit float). About 60 bytes a state instead of ~190 as JSON.
 *
 * Message: u8 kind (1), u16 count, then per state: u32 player number (the n of "s<n>"), u8 slots,
 * the slots.
 */

export const BATCH = 1;
/** Per slot (see encodeState): 0 is the push clock's float, otherwise the scale. */
const SCALES = [20, 20, 20, 30000, 30000, 30000, 30000, 20, 20, 20, 30000, 30000, 30000, 30000, 100, 100, 0, 1, 1, 100, 50, 100, 100, 100, 1, 1, 1, 1];
const scaleOf = (i) => SCALES[i] ?? 100;
const MAX_SLOTS = 40;

const sizeOf = (len) => 5 + len * 2 + (len > 16 ? 2 : 0);

/** Packs states: [{ n: player number, p: numbers }]. */
export function packStates(states) {
  let bytes = 3;
  for (const s of states) bytes += sizeOf(Math.min(MAX_SLOTS, s.p.length));
  const buf = new ArrayBuffer(bytes);
  const v = new DataView(buf);
  v.setUint8(0, BATCH);
  v.setUint16(1, states.length);
  let o = 3;
  for (const s of states) {
    const len = Math.min(MAX_SLOTS, s.p.length);
    v.setUint32(o, s.n >>> 0);
    v.setUint8(o + 4, len);
    o += 5;
    for (let i = 0; i < len; i++) {
      const x = Number(s.p[i]) || 0;
      const k = scaleOf(i);
      if (k === 0) {
        v.setFloat32(o, x);
        o += 4;
      } else {
        v.setInt16(o, Math.max(-32768, Math.min(32767, Math.round(x * k))));
        o += 2;
      }
    }
  }
  return buf;
}

/** Unpacks a message from packStates (null if it isn't one). */
export function unpackStates(buf) {
  const v = new DataView(buf);
  if (v.byteLength < 3 || v.getUint8(0) !== BATCH) return null;
  const count = v.getUint16(1);
  const out = [];
  let o = 3;
  for (let c = 0; c < count && o + 5 <= v.byteLength; c++) {
    const n = v.getUint32(o);
    const len = v.getUint8(o + 4);
    o += 5;
    if (o + sizeOf(len) - 5 > v.byteLength) break;
    const p = new Array(len);
    for (let i = 0; i < len; i++) {
      const k = scaleOf(i);
      if (k === 0) {
        p[i] = Math.round(v.getFloat32(o) * 100) / 100;
        o += 4;
      } else {
        p[i] = v.getInt16(o) / k;
        o += 2;
      }
    }
    out.push({ n, p });
  }
  return out;
}
