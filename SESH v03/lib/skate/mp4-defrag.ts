/**
 * Fragmented MP4 → a regular MP4. Browsers record MP4 in fragments (a header
 * with no samples, then moof+mdat pieces); many apps (WhatsApp, Instagram…)
 * only read the first piece, so a 20 s clip plays as 3 s. This rebuilds the
 * file the classic way: one moov with every sample listed (stts, ctts, stss,
 * stsz, stsc, stco/co64) and one mdat with all the media, durations filled in.
 * No re-encoding: the samples are copied as they are.
 */

interface Box {
  type: string;
  start: number;
  /** Where the payload starts (after the header). */
  body: number;
  end: number;
}

interface Sample {
  offset: number;
  size: number;
  duration: number;
  cto: number;
  sync: boolean;
}

interface Track {
  id: number;
  trak: Box;
  timescale: number;
  samples: Sample[];
  /** Runs of samples that sit together in the file (each becomes a chunk). */
  runs: { first: number; count: number }[];
  trex: { duration: number; size: number; flags: number };
}

const u32 = (d: DataView, o: number) => d.getUint32(o);
const u64 = (d: DataView, o: number) => d.getUint32(o) * 2 ** 32 + d.getUint32(o + 4);
const typeAt = (b: Uint8Array, o: number) => String.fromCharCode(b[o]!, b[o + 1]!, b[o + 2]!, b[o + 3]!);

function boxes(b: Uint8Array, d: DataView, from: number, to: number): Box[] {
  const out: Box[] = [];
  let o = from;
  while (o + 8 <= to) {
    let size = u32(d, o);
    const type = typeAt(b, o + 4);
    let body = o + 8;
    if (size === 1) {
      size = u64(d, o + 8);
      body = o + 16;
    } else if (size === 0) size = to - o;
    if (size < 8 || o + size > to) break;
    out.push({ type, start: o, body, end: o + size });
    o += size;
  }
  return out;
}

const child = (b: Uint8Array, d: DataView, box: Box, type: string) => boxes(b, d, box.body, box.end).find((x) => x.type === type);
const children = (b: Uint8Array, d: DataView, box: Box, type: string) => boxes(b, d, box.body, box.end).filter((x) => x.type === type);

/** Is this a fragmented MP4 (has moof boxes)? */
export function isFragmentedMp4(buf: ArrayBuffer): boolean {
  const b = new Uint8Array(buf);
  const d = new DataView(buf);
  return boxes(b, d, 0, b.length).some((x) => x.type === "moof");
}

export function defragmentMp4(buf: ArrayBuffer): ArrayBuffer {
  const b = new Uint8Array(buf);
  const d = new DataView(buf);
  const top = boxes(b, d, 0, b.length);
  const ftyp = top.find((x) => x.type === "ftyp");
  const moov = top.find((x) => x.type === "moov");
  if (!moov || !top.some((x) => x.type === "moof")) return buf;

  // Tracks: their trak box, timescale and the defaults from mvex/trex.
  const tracks = new Map<number, Track>();
  for (const trak of children(b, d, moov, "trak")) {
    const tkhd = child(b, d, trak, "tkhd")!;
    const v = b[tkhd.body]!;
    const id = u32(d, tkhd.body + (v === 1 ? 20 : 12));
    const mdhd = child(b, d, child(b, d, trak, "mdia")!, "mdhd")!;
    const mv = b[mdhd.body]!;
    const timescale = u32(d, mdhd.body + (mv === 1 ? 20 : 12));
    tracks.set(id, { id, trak, timescale, samples: [], runs: [], trex: { duration: 0, size: 0, flags: 0 } });
  }
  const mvex = child(b, d, moov, "mvex");
  if (mvex) {
    for (const trex of children(b, d, mvex, "trex")) {
      const t = tracks.get(u32(d, trex.body + 4));
      if (t) t.trex = { duration: u32(d, trex.body + 12), size: u32(d, trex.body + 16), flags: u32(d, trex.body + 20) };
    }
  }

  // Every fragment's samples, where they sit in the file.
  for (const moof of top.filter((x) => x.type === "moof")) {
    for (const traf of children(b, d, moof, "traf")) {
      const tfhd = child(b, d, traf, "tfhd")!;
      const flags = u32(d, tfhd.body) & 0xffffff;
      const t = tracks.get(u32(d, tfhd.body + 4));
      if (!t) continue;
      let o = tfhd.body + 8;
      let base = moof.start;
      if (flags & 0x1) {
        base = u64(d, o);
        o += 8;
      }
      if (flags & 0x2) o += 4;
      let defDuration = t.trex.duration;
      let defSize = t.trex.size;
      let defFlags = t.trex.flags;
      if (flags & 0x8) {
        defDuration = u32(d, o);
        o += 4;
      }
      if (flags & 0x10) {
        defSize = u32(d, o);
        o += 4;
      }
      if (flags & 0x20) defFlags = u32(d, o);
      let next = base;
      for (const trun of children(b, d, traf, "trun")) {
        const version = b[trun.body]!;
        const tf = u32(d, trun.body) & 0xffffff;
        const count = u32(d, trun.body + 4);
        let p = trun.body + 8;
        let pos = next;
        if (tf & 0x1) {
          pos = base + d.getInt32(p);
          p += 4;
        }
        let firstFlags: number | null = null;
        if (tf & 0x4) {
          firstFlags = u32(d, p);
          p += 4;
        }
        const first = t.samples.length;
        for (let i = 0; i < count; i++) {
          let duration = defDuration;
          let size = defSize;
          let sflags = i === 0 && firstFlags !== null ? firstFlags : defFlags;
          let cto = 0;
          if (tf & 0x100) {
            duration = u32(d, p);
            p += 4;
          }
          if (tf & 0x200) {
            size = u32(d, p);
            p += 4;
          }
          if (tf & 0x400) {
            const f = u32(d, p);
            p += 4;
            if (!(i === 0 && firstFlags !== null)) sflags = f;
          }
          if (tf & 0x800) {
            cto = version === 1 ? d.getInt32(p) : u32(d, p);
            p += 4;
          }
          t.samples.push({ offset: pos, size, duration, cto, sync: (sflags & 0x10000) === 0 });
          pos += size;
        }
        if (count) t.runs.push({ first, count });
        next = pos;
      }
    }
  }

  // The new file: ftyp, moov (sample tables), mdat (each run copied in file order).
  const order = [...tracks.values()].flatMap((t) => t.runs.map((r) => ({ t, r, at: t.samples[r.first]!.offset })));
  order.sort((a, z) => a.at - z.at);
  const mediaSize = order.reduce((n, { t, r }) => n + t.samples.slice(r.first, r.first + r.count).reduce((m, s) => m + s.size, 0), 0);
  const big = mediaSize + 1_000_000 > 0xffffffff;

  const movieTimescale = (() => {
    const mvhd = child(b, d, moov, "mvhd")!;
    return u32(d, mvhd.body + (b[mvhd.body] === 1 ? 20 : 12));
  })();
  const mediaDuration = (t: Track) => t.samples.reduce((n, s) => n + s.duration, 0);
  const movieDuration = Math.max(...[...tracks.values()].map((t) => (mediaDuration(t) / t.timescale) * movieTimescale));

  // Chunk offsets are filled in once the moov's size is known.
  const build = (chunkBase: number) => {
    const chunkOffsets = new Map<Track, number[]>();
    let at = chunkBase;
    for (const { t, r } of order) {
      const list = chunkOffsets.get(t) ?? [];
      list.push(at);
      chunkOffsets.set(t, list);
      at += t.samples.slice(r.first, r.first + r.count).reduce((m, s) => m + s.size, 0);
    }
    const kids: Uint8Array[] = [];
    for (const k of boxes(b, d, moov.body, moov.end)) {
      if (k.type === "mvex") continue;
      if (k.type === "mvhd") kids.push(withDuration(b, k, movieDuration, 0));
      else if (k.type === "trak") {
        const t = [...tracks.values()].find((x) => x.trak.start === k.start);
        if (t) kids.push(trak(b, d, k, t, movieDuration, chunkOffsets.get(t) ?? [], big));
      } else kids.push(b.slice(k.start, k.end));
    }
    return box("moov", kids);
  };
  const head = ftyp ? b.slice(ftyp.start, ftyp.end) : new Uint8Array(0);
  // Twice: the first to learn the moov's size (offsets don't change its size).
  const probe = build(0);
  const mdatHeader = big ? 16 : 8;
  const moovOut = build(head.length + probe.length + mdatHeader);

  const out = new Uint8Array(head.length + moovOut.length + mdatHeader + mediaSize);
  const od = new DataView(out.buffer);
  let o = 0;
  out.set(head, o);
  o += head.length;
  out.set(moovOut, o);
  o += moovOut.length;
  if (big) {
    od.setUint32(o, 1);
    out.set([0x6d, 0x64, 0x61, 0x74], o + 4);
    od.setUint32(o + 8, Math.floor((mediaSize + 16) / 2 ** 32));
    od.setUint32(o + 12, (mediaSize + 16) >>> 0);
  } else {
    od.setUint32(o, mediaSize + 8);
    out.set([0x6d, 0x64, 0x61, 0x74], o + 4);
  }
  o += mdatHeader;
  for (const { t, r } of order) {
    for (const s of t.samples.slice(r.first, r.first + r.count)) {
      out.set(b.subarray(s.offset, s.offset + s.size), o);
      o += s.size;
    }
  }
  return out.buffer;
}

// --- Writing ------------------------------------------------------------------

function box(type: string, parts: Uint8Array[]): Uint8Array {
  const size = 8 + parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(size);
  new DataView(out.buffer).setUint32(0, size);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  let o = 8;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

function full(type: string, version: number, flags: number, words: (number | [number, "u64"] | [number, "i32"])[]): Uint8Array {
  const len = 4 + words.reduce<number>((n, w) => n + (Array.isArray(w) && w[1] === "u64" ? 8 : 4), 0);
  const body = new Uint8Array(len);
  const v = new DataView(body.buffer);
  v.setUint32(0, ((version & 0xff) << 24) | (flags & 0xffffff));
  let o = 4;
  for (const w of words) {
    if (Array.isArray(w) && w[1] === "u64") {
      v.setUint32(o, Math.floor(w[0] / 2 ** 32));
      v.setUint32(o + 4, w[0] >>> 0);
      o += 8;
    } else if (Array.isArray(w)) {
      v.setInt32(o, w[0]);
      o += 4;
    } else {
      v.setUint32(o, w >>> 0);
      o += 4;
    }
  }
  return box(type, [body]);
}

/** mvhd / tkhd / mdhd with their duration set (where it sits depends on the version). */
function withDuration(b: Uint8Array, k: Box, duration: number, extra: number): Uint8Array {
  const copy = b.slice(k.start, k.end);
  const v = new DataView(copy.buffer);
  const body = k.body - k.start;
  const version = copy[body]!;
  // version 1: created(8) modified(8) [timescale or trackId(4) (+reserved 4 for tkhd)] duration(8)
  // version 0: created(4) modified(4) [timescale or trackId(4) (+reserved 4 for tkhd)] duration(4)
  const at = body + 4 + (version === 1 ? 16 : 8) + 4 + extra;
  const dur = Math.round(duration);
  if (version === 1) {
    v.setUint32(at, Math.floor(dur / 2 ** 32));
    v.setUint32(at + 4, dur >>> 0);
  } else v.setUint32(at, Math.min(dur, 0xffffffff));
  return copy;
}

function trak(b: Uint8Array, d: DataView, k: Box, t: Track, movieDuration: number, chunks: number[], big: boolean): Uint8Array {
  const parts: Uint8Array[] = [];
  for (const c of boxes(b, d, k.body, k.end)) {
    if (c.type === "tkhd") parts.push(withDuration(b, c, movieDuration, 4));
    else if (c.type === "edts") continue;
    else if (c.type === "mdia") parts.push(mdia(b, d, c, t, chunks, big));
    else parts.push(b.slice(c.start, c.end));
  }
  return box("trak", parts);
}

function mdia(b: Uint8Array, d: DataView, k: Box, t: Track, chunks: number[], big: boolean): Uint8Array {
  const parts: Uint8Array[] = [];
  const total = t.samples.reduce((n, s) => n + s.duration, 0);
  for (const c of boxes(b, d, k.body, k.end)) {
    if (c.type === "mdhd") parts.push(withDuration(b, c, total, 0));
    else if (c.type === "minf") {
      const kids: Uint8Array[] = [];
      for (const m of boxes(b, d, c.body, c.end)) {
        if (m.type === "stbl") kids.push(stbl(b, d, m, t, chunks, big));
        else kids.push(b.slice(m.start, m.end));
      }
      parts.push(box("minf", kids));
    } else parts.push(b.slice(c.start, c.end));
  }
  return box("mdia", parts);
}

function stbl(b: Uint8Array, d: DataView, k: Box, t: Track, chunks: number[], big: boolean): Uint8Array {
  const stsd = child(b, d, k, "stsd")!;
  const s = t.samples;
  // stts: runs of equal durations.
  const stts: number[] = [];
  for (const x of s) {
    if (stts.length && stts[stts.length - 1] === x.duration) stts[stts.length - 2] = stts[stts.length - 2]! + 1;
    else stts.push(1, x.duration);
  }
  const parts: Uint8Array[] = [b.slice(stsd.start, stsd.end), full("stts", 0, 0, [stts.length / 2, ...stts])];
  // ctts: only if any sample has a composition offset.
  if (s.some((x) => x.cto !== 0)) {
    const neg = s.some((x) => x.cto < 0);
    const runs: [number, number][] = [];
    for (const x of s) {
      const last = runs[runs.length - 1];
      if (last && last[1] === x.cto) last[0] += 1;
      else runs.push([1, x.cto]);
    }
    parts.push(full("ctts", neg ? 1 : 0, 0, [runs.length, ...runs.flatMap(([n, c]) => [n, neg ? ([c, "i32"] as [number, "i32"]) : c])]));
  }
  // stss: the keyframes (left out when every sample is one, as for audio).
  if (s.some((x) => !x.sync)) {
    const keys = s.map((x, i) => (x.sync ? i + 1 : 0)).filter(Boolean);
    parts.push(full("stss", 0, 0, [keys.length, ...keys]));
  }
  parts.push(full("stsz", 0, 0, [0, s.length, ...s.map((x) => x.size)]));
  // stsc: samples per chunk (each run is a chunk), as runs of equal counts.
  const stsc: number[] = [];
  t.runs.forEach((r, i) => {
    if (stsc.length && stsc[stsc.length - 2] === r.count) return;
    stsc.push(i + 1, r.count, 1);
  });
  parts.push(full("stsc", 0, 0, [stsc.length / 3, ...stsc]));
  parts.push(big ? full("co64", 0, 0, [chunks.length, ...chunks.map((c) => [c, "u64"] as [number, "u64"])]) : full("stco", 0, 0, [chunks.length, ...chunks]));
  return box("stbl", parts);
}
