import type { FreeMesh } from "./maps/types";

/**
 * Meshes modelled by hand (the SESH Parks add-on's "malla libre") as floor: the top of their triangles, seen from
 * above, is what you ride; where that top stops or drops sheer, there's a wall. Solid all the way down: no
 * passing under an overhang.
 */
const CELL = 8;
/** Steeper than this is a wall, not floor (about 80 degrees). */
export const MESH_CLIFF = 6;
/** Gaps narrower than this between triangles are closed. */
const SEAM = 0.02;

/** Where floor ends: its top along (ax, ay)-(bx, by), from za to zb. `lip`: a transition's coping, which you ride up to and over. */
export interface MeshEdge {
  ax: number;
  ay: number;
  za: number;
  bx: number;
  by: number;
  zb: number;
  lip: boolean;
}

export interface MeshFloor {
  /** The highest surface over a point (-Infinity where there's none). */
  top(x: number, y: number): number;
  /** Edges that may be within 8 units of a point. */
  edges(x: number, y: number): readonly MeshEdge[];
  /** The edges of whatever is dug below the floor, in plan: where the ground round it stops. */
  rim: readonly { ax: number; ay: number; bx: number; by: number }[];
}

const NO_EDGES: readonly MeshEdge[] = [];
/** Below this it's dug into the ground. */
export const DUG = -0.05;

export function buildMeshFloor(meshes: readonly FreeMesh[]): MeshFloor | null {
  // Each triangle: its plane (z = a x + b y + c) and its three sides' lines (positive inside), in plan.
  const faces: number[] = [];
  const cells = new Map<number, number[]>();
  const edgeCells = new Map<number, MeshEdge[]>();
  const rim: { ax: number; ay: number; bx: number; by: number }[] = [];
  const key = (cx: number, cy: number) => (cy + 4096) * 16384 + cx + 4096;
  const put = <T>(into: Map<number, T[]>, x0: number, y0: number, x1: number, y1: number, item: T) => {
    for (let cy = Math.floor(y0 / CELL); cy <= Math.floor(y1 / CELL); cy++) {
      for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++) {
        const k = key(cx, cy);
        const list = into.get(k);
        if (list) list.push(item);
        else into.set(k, [item]);
      }
    }
  };
  type Spot = readonly [number, number, number];
  const tops: { c: [Spot, Spot, Spot]; steep: boolean }[] = [];
  for (const m of meshes) {
    const at = (i: number): Spot => [m.verts[i * 3]!, m.verts[i * 3 + 1]!, m.verts[i * 3 + 2]!];
    for (let t = 0; t + 2 < m.tris.length; t += 3) {
      const p = at(m.tris[t]!);
      let q = at(m.tris[t + 1]!);
      let r = at(m.tris[t + 2]!);
      let area = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
      // (seen from above, whichever way it faces)
      if (!(Math.abs(area) > 1e-3)) continue;
      if (area < 0) {
        [q, r] = [r, q];
        area = -area;
      }
      const a = ((q[2] - p[2]) * (r[1] - p[1]) - (r[2] - p[2]) * (q[1] - p[1])) / area;
      const b = ((r[2] - p[2]) * (q[0] - p[0]) - (q[2] - p[2]) * (r[0] - p[0])) / area;
      const id = faces.length;
      faces.push(a, b, p[2] - a * p[0] - b * p[1], Math.max(p[2], q[2], r[2]), Math.min(p[2], q[2], r[2]));
      for (const [s, e] of [[p, q], [q, r], [r, p]] as const) {
        const len = Math.hypot(e[0] - s[0], e[1] - s[1]) || 1;
        const nx = -(e[1] - s[1]) / len;
        const ny = (e[0] - s[0]) / len;
        faces.push(nx, ny, -(nx * s[0] + ny * s[1]));
      }
      put(cells, Math.min(p[0], q[0], r[0]) - SEAM, Math.min(p[1], q[1], r[1]) - SEAM, Math.max(p[0], q[0], r[0]) + SEAM, Math.max(p[1], q[1], r[1]) + SEAM, id);
      tops.push({ c: [p, q, r], steep: Math.hypot(a, b) > MESH_CLIFF });
    }
  }
  if (!faces.length) return null;
  const f = Float64Array.from(faces);
  const top = (x: number, y: number): number => {
    let best = -Infinity;
    const list = cells.get(key(Math.floor(x / CELL), Math.floor(y / CELL)));
    if (!list) return best;
    for (const i of list) {
      if (f[i + 3]! <= best) continue;
      if (f[i + 5]! * x + f[i + 6]! * y + f[i + 7]! < -SEAM || f[i + 8]! * x + f[i + 9]! * y + f[i + 10]! < -SEAM || f[i + 11]! * x + f[i + 12]! * y + f[i + 13]! < -SEAM) continue;
      // (never past its own corners: a sliver nearly on edge would shoot off)
      const z = Math.min(f[i + 3]!, Math.max(f[i + 4]!, f[i]! * x + f[i + 1]! * y + f[i + 2]!));
      if (z > best) best = z;
    }
    return best;
  };
  /** Covered by something higher all over: an underside, or a piece inside another. */
  const buried = (c: readonly Spot[]) =>
    [[1, 1, 1], [8, 1, 1], [1, 8, 1], [1, 1, 8]].every((w) => {
      const n = w[0]! + w[1]! + w[2]!;
      const [x, y, z] = [0, 1, 2].map((k) => (c[0]![k]! * w[0]! + c[1]![k]! * w[1]! + c[2]![k]! * w[2]!) / n) as [number, number, number];
      return top(x, y) > z + 0.1;
    });
  // (by place, not by index: loose vertices on the same spot are one)
  const spot = (p: Spot) => `${Math.round(p[0] * 20)},${Math.round(p[1] * 20)},${Math.round(p[2] * 20)}`;
  const side = (p: Spot, q: Spot) => {
    const [s, t] = [spot(p), spot(q)];
    return s < t ? `${s}|${t}` : `${t}|${s}`;
  };
  const open = new Map<string, { a: Spot; b: Spot } | null>();
  for (const { c, steep } of tops) {
    if (steep || buried(c)) continue;
    for (let i = 0; i < 3; i++) {
      const k = side(c[i]!, c[(i + 1) % 3]!);
      open.set(k, open.has(k) ? null : { a: c[i]!, b: c[(i + 1) % 3]! });
    }
    // Where it goes under the floor.
    const cut: number[] = [];
    for (let i = 0; i < 3; i++) {
      const [s, e] = [c[i]!, c[(i + 1) % 3]!];
      const [zs, ze] = [s[2] - DUG, e[2] - DUG];
      if (zs < 0 === ze < 0) continue;
      const u = zs / (zs - ze);
      cut.push(s[0] + (e[0] - s[0]) * u, s[1] + (e[1] - s[1]) * u);
    }
    if (cut.length === 4) rim.push({ ax: cut[0]!, ay: cut[1]!, bx: cut[2]!, by: cut[3]! });
  }
  const lips = new Set<string>();
  for (const m of meshes) for (const l of m.lines) if (l.kind === "coping") for (let i = 0; i + 1 < l.pts.length; i++) lips.add(side(l.pts[i]!, l.pts[i + 1]!));
  for (const [k, e] of open) {
    if (!e) continue;
    const edge: MeshEdge = { ax: e.a[0], ay: e.a[1], za: e.a[2], bx: e.b[0], by: e.b[1], zb: e.b[2], lip: lips.has(k) };
    put(edgeCells, Math.min(edge.ax, edge.bx) - CELL, Math.min(edge.ay, edge.by) - CELL, Math.max(edge.ax, edge.bx) + CELL, Math.max(edge.ay, edge.by) + CELL, edge);
    if (edge.za < DUG || edge.zb < DUG) rim.push({ ax: edge.ax, ay: edge.ay, bx: edge.bx, by: edge.by });
  }
  return { top, edges: (x, y) => edgeCells.get(key(Math.floor(x / CELL), Math.floor(y / CELL))) ?? NO_EDGES, rim };
}

/** What's in the air over a point: a solid from `low` up to `top`, and how its top slopes. */
export interface AirLayer {
  part: number;
  top: number;
  low: number;
  gx: number;
  gy: number;
  fence: boolean;
}

/** An edge of a solid's top; (ix, iy) points in, over the solid. */
export interface AirEdge extends MeshEdge {
  part: number;
  ix: number;
  iy: number;
  fence: boolean;
}

export interface AirFloor {
  layers(x: number, y: number): readonly AirLayer[];
  /** Edges that may be within 8 units of a point. */
  edges(x: number, y: number): readonly AirEdge[];
}

const NO_LAYERS: readonly AirLayer[] = [];
const NO_AIR_EDGES: readonly AirEdge[] = [];

/** The shapes with air under them: solids you ride on top of and pass below. */
export function buildAirFloor(meshes: readonly FreeMesh[]): AirFloor | null {
  interface Face {
    part: number;
    up: boolean;
    a: number;
    b: number;
    c: number;
    lo: number;
    hi: number;
    sides: number[];
  }
  const cells = new Map<number, Face[]>();
  const edgeCells = new Map<number, AirEdge[]>();
  const key = (cx: number, cy: number) => (cy + 4096) * 16384 + cx + 4096;
  const put = <T>(into: Map<number, T[]>, x0: number, y0: number, x1: number, y1: number, item: T) => {
    for (let cy = Math.floor(y0 / CELL); cy <= Math.floor(y1 / CELL); cy++) {
      for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++) {
        const list = into.get(key(cx, cy));
        if (list) list.push(item);
        else into.set(key(cx, cy), [item]);
      }
    }
  };
  type Spot = readonly [number, number, number];
  const spot = (p: Spot) => `${Math.round(p[0] * 20)},${Math.round(p[1] * 20)},${Math.round(p[2] * 20)}`;
  const side = (p: Spot, q: Spot) => {
    const [s, t] = [spot(p), spot(q)];
    return s < t ? `${s}|${t}` : `${t}|${s}`;
  };
  /** Each part's lowest point: where one that isn't closed below ends. */
  const foot: number[] = [];
  const fences: boolean[] = [];
  for (const m of meshes) {
    const at = (i: number): Spot => [m.verts[i * 3]!, m.verts[i * 3 + 1]!, m.verts[i * 3 + 2]!];
    const lips = new Set<string>();
    for (const l of m.lines) if (l.kind === "coping") for (let i = 0; i + 1 < l.pts.length; i++) lips.add(side(l.pts[i]!, l.pts[i + 1]!));
    const starts = m.air ?? [];
    starts.forEach((from, n) => {
      const part = foot.length;
      let low = Infinity;
      const open = new Map<string, { a: Spot; b: Spot; ix: number; iy: number } | null>();
      for (let t = from; t + 2 < (starts[n + 1] ?? m.tris.length); t += 3) {
        const p = at(m.tris[t]!);
        let q = at(m.tris[t + 1]!);
        let r = at(m.tris[t + 2]!);
        low = Math.min(low, p[2], q[2], r[2]);
        let area = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
        if (!(Math.abs(area) > 1e-3)) continue;
        // (the plan's y runs down: seen from above, what faces up goes round the other way)
        const up = area < 0;
        if (up) {
          [q, r] = [r, q];
          area = -area;
        }
        const a = ((q[2] - p[2]) * (r[1] - p[1]) - (r[2] - p[2]) * (q[1] - p[1])) / area;
        const b = ((r[2] - p[2]) * (q[0] - p[0]) - (q[2] - p[2]) * (r[0] - p[0])) / area;
        const sides: number[] = [];
        for (const [s, e] of [[p, q], [q, r], [r, p]] as const) {
          const len = Math.hypot(e[0] - s[0], e[1] - s[1]) || 1;
          const [nx, ny] = [-(e[1] - s[1]) / len, (e[0] - s[0]) / len];
          sides.push(nx, ny, -(nx * s[0] + ny * s[1]));
          if (!up || Math.hypot(a, b) > MESH_CLIFF) continue;
          const k = side(s, e);
          open.set(k, open.has(k) ? null : { a: s, b: e, ix: nx, iy: ny });
        }
        const face = { part, up, a, b, c: p[2] - a * p[0] - b * p[1], lo: Math.min(p[2], q[2], r[2]), hi: Math.max(p[2], q[2], r[2]), sides };
        put(cells, Math.min(p[0], q[0], r[0]) - SEAM, Math.min(p[1], q[1], r[1]) - SEAM, Math.max(p[0], q[0], r[0]) + SEAM, Math.max(p[1], q[1], r[1]) + SEAM, face);
      }
      for (const [k, e] of open) {
        if (!e) continue;
        const edge: AirEdge = { ax: e.a[0], ay: e.a[1], za: e.a[2], bx: e.b[0], by: e.b[1], zb: e.b[2], lip: lips.has(k), part, ix: e.ix, iy: e.iy, fence: !!m.fence };
        put(edgeCells, Math.min(edge.ax, edge.bx) - CELL, Math.min(edge.ay, edge.by) - CELL, Math.max(edge.ax, edge.bx) + CELL, Math.max(edge.ay, edge.by) + CELL, edge);
      }
      foot.push(low);
      fences.push(!!m.fence);
    });
  }
  if (!cells.size) return null;
  const layers = (x: number, y: number): readonly AirLayer[] => {
    const list = cells.get(key(Math.floor(x / CELL), Math.floor(y / CELL)));
    if (!list) return NO_LAYERS;
    const tops: AirLayer[] = [];
    const unders: number[] = [];
    for (const f of list) {
      const s = f.sides;
      if (s[0]! * x + s[1]! * y + s[2]! < -SEAM || s[3]! * x + s[4]! * y + s[5]! < -SEAM || s[6]! * x + s[7]! * y + s[8]! < -SEAM) continue;
      const z = Math.min(f.hi, Math.max(f.lo, f.a * x + f.b * y + f.c));
      if (f.up) tops.push({ part: f.part, top: z, low: -Infinity, gx: f.a, gy: f.b, fence: fences[f.part]! });
      else unders.push(f.part, z);
    }
    for (const t of tops) {
      for (let i = 0; i < unders.length; i += 2) if (unders[i] === t.part && unders[i + 1]! < t.top - 0.01) t.low = Math.max(t.low, unders[i + 1]!);
      // (open below: as deep as the shape goes, or a sheet)
      if (t.low === -Infinity) t.low = Math.min(foot[t.part]!, t.top - 0.5);
    }
    return tops.length > 1 ? tops.sort((a, b) => a.low - b.low) : tops;
  };
  return { layers, edges: (x, y) => edgeCells.get(key(Math.floor(x / CELL), Math.floor(y / CELL))) ?? NO_AIR_EDGES };
}
