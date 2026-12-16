import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { clamp, mulberry32 } from "../math";
import { CONCRETE_HUBBA_W, ENTREPISOS, GRIND_LINES, OBSTACLES, RAILS, SHELLS, THEME, WORLD_H, WORLD_W, heightAt, hoodPlane, lobeDistance, moundExtent, quadDistance, VERT_LIP, obstacleFloor, obstacleHeight, poolOutlines, terrainAt } from "../world";
import { obstacleQuads } from "../render/obstacle-mesh";
import { GROUND_MARGIN } from "../render/park-art";
import type { Obstacle, Material as SurfaceMaterial } from "../maps/types";
import { PLAIN_CELL, WHITE_CELL, cellUV, drawPiece, drawTag, graffitiAtlas, paintConcrete } from "./graffiti";
import { noInk, toonMaterial } from "./toon";

/**
 * World meshes for the 3D renderer. Game coordinates are (x, y) on the floor
 * and h up; Three.js is y-up, so a world point (x, y, h) sits at (x, h, y).
 * Toon look (v03): flat colours lit by a sun with hard shadows (see toon.ts),
 * no textures; colour comes from per-vertex tints of each surface.
 */



/** The floor: one heightfield over the park and its margin, with sunken pools carved in. */
/** Floor colours (multiplied with the concrete texture): the deck, a shade darker down in the bowls, asphalt outside. */
const GROUND_DECK = new THREE.Color(0xdcdbd8);
const GROUND_POOL = new THREE.Color(0xc4c3c2);
/** Obstacles drawn in the bowls' grey (tone "bowl": the cajón and its quarter, the gradas) and the hubbas. */
const BOWL_TONE = 0xb6b4b0;
/** The hubbas' flat colour (untextured), toned to read as the bowls' grey. */
const HUBBA_TONE = 0x8e8c88;
const GROUND_OUT = new THREE.Color(0x7c7b7e);
/** Ground grid spacing inside the park (world units; 3 is 20 cm). */
const GROUND_STEP = 3;
const isConcreteMap = THEME === "underpass";
/** Graffiti on walls, bowls and shells (off: plain concrete reads better). */
const GRAFFITI = false;

/**
 * The floor's paint, over the whole park: concrete grain and stains, and
 * graffiti pieces on the bowls' and piletones' walls (each upright toward the
 * rim, as if sprayed standing on the floor) and tags on the deck.
 */
function groundTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 2048;
  canvas.height = 1024;
  const ctx = canvas.getContext("2d")!;
  const rand = mulberry32(0x6e0d);
  const sx = canvas.width / WORLD_W;
  const sy = canvas.height / WORLD_H;
  // The average tone the old blotched texture had (its grey blots darkened #f2f1ee to about this).
  paintConcrete(ctx, 0, 0, canvas.width, canvas.height, rand, "#d3d1cd");
  // Pieces on the pool walls.
  for (const o of GRAFFITI ? OBSTACLES : []) {
    if (o.kind !== "pool") continue;
    const outlines = poolOutlines(o, 8);
    o.lobes.forEach((l, li) => {
      if (l.depth <= 0 || l.r < 20 || l.shape === "circle") return;
      const pts = outlines[li] ?? [];
      let next = rand() * 40;
      let walked = 0;
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i]!;
        const b = pts[(i + 1) % pts.length]!;
        walked += Math.hypot(b.x - a.x, b.y - a.y);
        if (walked < next) continue;
        next = walked + 45 + rand() * 50;
        if (rand() < 0.25) continue;
        // Skip stretches where it merges into another lobe.
        if (o.lobes.some((other, oi) => oi !== li && other.depth > 0 && lobeDistance(other, a.x, a.y).d < other.r)) continue;
        const c = lobeDistance(l, a.x, a.y);
        const nx = (a.x - c.cx) / (c.d || 1);
        const ny = (a.y - c.cy) / (c.d || 1);
        const inset = Math.min(l.transition * 0.42, 24);
        const px = a.x - nx * inset;
        const py = a.y - ny * inset;
        ctx.save();
        ctx.translate(px * sx, py * sy);
        ctx.scale(sx, sy);
        ctx.rotate(Math.atan2(nx, -ny));
        const w = 30 + rand() * 14;
        if (rand() < 0.75) drawPiece(ctx, w, Math.min(w * 0.42, inset * 1.3), rand);
        else drawTag(ctx, 26, 9, rand);
        ctx.restore();
      }
    });
  }
  // Tags scattered on the deck.
  for (let i = 0; i < (GRAFFITI ? 70 : 0); i++) {
    const x = 20 + rand() * (WORLD_W - 40);
    const y = 20 + rand() * (WORLD_H - 40);
    if (terrainAt(x, y) < -0.5) continue;
    ctx.save();
    ctx.translate(x * sx, y * sy);
    ctx.scale(sx, sy);
    ctx.rotate(rand() * Math.PI * 2);
    ctx.globalAlpha = 0.7;
    drawTag(ctx, 18, 6, rand);
    ctx.restore();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.flipY = false;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

/** Inside a slot (euro gap) lobe. */
function slotAt(x: number, y: number): boolean {
  for (const o of OBSTACLES) {
    if (o.kind !== "pool") continue;
    for (const l of o.lobes) if (l.slot && lobeDistance(l, x, y).d < l.r + 0.2) return true;
  }
  return false;
}

type VertRing = { cx: number; cy: number; r: number; inner: number; outer: number };

/** Vert lobes (round ones): the band round each rim that the fine ring mesh draws. */
function vertRings(): VertRing[] {
  const out: VertRing[] = [];
  for (const o of OBSTACLES) {
    if (o.kind !== "pool") continue;
    for (const l of o.lobes) {
      if (!l.vert || l.ax !== l.bx || l.ay !== l.by) continue;
      // The whole bowl, centre to a little past the rim (so its texture can follow the wall, below).
      out.push({ cx: l.ax, cy: l.ay, r: l.r, inner: -1, outer: l.r + 6 });
    }
  }
  return out;
}

/** How much darker a vert wall is than the deck at its steepest (it faces away from the sun's rake). */
const VERT_SHADE = 0.42;

/**
 * The top of a vert wall as its own fine ring: rings of vertices close together
 * down the curve, and the rim ring doubled (one copy for the deck, one for the
 * wall) so the edge stays a sharp crease instead of being smoothed. Steep parts
 * are shaded darker so the drop reads against the deck.
 */
function vertRingMesh(rings: VertRing[], base: number): MeshData {
  const out: MeshData = { positions: [], colors: [], uvs: [], indices: [] };
  const tint = new THREE.Color();
  for (const v of rings) {
    // Radii: wall rings (inner → rim), then deck rings (rim → outer). The rim is in both.
    const wall: number[] = [];
    for (let d = Math.max(0, v.inner); d < v.r - VERT_LIP - 0.01; d += 1) wall.push(d);
    for (let k = 0; k <= 4; k++) wall.push(v.r - VERT_LIP + (VERT_LIP * k) / 4);
    const deck: number[] = [v.r];
    for (let d = v.r + 0.6; d < v.outer; d += 1.4) deck.push(d);
    deck.push(v.outer);
    const segs = Math.ceil((Math.PI * 2 * v.r) / 0.9);
    for (const [radii, isWall] of [[wall, true], [deck, false]] as const) {
      const start = base + out.positions.length / 3;
      for (let i = 0; i <= segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        const ux = Math.cos(a);
        const uy = Math.sin(a);
        // The concrete texture is laid from above (by x, y): down a sheer wall that would smear it into
        // vertical streaks. Inside the bowl it's unrolled along the surface instead: each point takes the
        // texture from a radius that grows with the distance walked up the wall from the centre (scaled
        // to meet the rim exactly, where the deck carries on as usual).
        let unroll: number[] | null = null;
        if (isWall) {
          const hs = radii.map((d) => terrainAt(v.cx + ux * d, v.cy + uy * d));
          const along = [0];
          for (let j = 1; j < radii.length; j++) {
            along.push((along[j - 1] ?? 0) + Math.hypot((radii[j] ?? 0) - (radii[j - 1] ?? 0), (hs[j] ?? 0) - (hs[j - 1] ?? 0)));
          }
          const total = along[along.length - 1] || 1;
          const rim = radii[radii.length - 1] ?? v.r;
          unroll = along.map((s) => (rim * s) / total);
        }
        for (let j = 0; j < radii.length; j++) {
          const d = radii[j] ?? 0;
          const x = v.cx + ux * d;
          const y = v.cy + uy * d;
          const h = terrainAt(x, y);
          out.positions.push(x, h, y);
          const ru = unroll ? (unroll[j] ?? d) : d;
          out.uvs.push(clamp((v.cx + ux * ru) / WORLD_W, 0, 1), clamp((v.cy + uy * ru) / WORLD_H, 0, 1));
          tint.copy(GROUND_DECK).lerp(GROUND_POOL, clamp(-h / 10, 0, 1));
          if (isWall) {
            // Steepness from the neighbouring rings (the rim takes the wall's last stretch).
            const d0 = radii[Math.max(0, j - 1)] ?? d;
            const d1 = radii[Math.min(radii.length - 1, j + 1)] ?? d;
            const h0 = terrainAt(v.cx + ux * d0, v.cy + uy * d0);
            const h1 = terrainAt(v.cx + ux * d1, v.cy + uy * d1);
            const slope = d1 > d0 ? Math.abs(h1 - h0) / (d1 - d0) : 0;
            tint.multiplyScalar(1 - VERT_SHADE * clamp((slope - 1.2) / 4, 0, 1));
          }
          if (!isConcreteMap) tint.setHex(0xe8cba0);
          out.colors.push(tint.r, tint.g, tint.b);
        }
      }
      const n = radii.length;
      for (let i = 0; i < segs; i++) {
        for (let j = 0; j < n - 1; j++) {
          const a = start + i * n + j;
          const b = a + 1;
          const c = a + n;
          const e = c + 1;
          out.indices.push(a, c, b, b, c, e);
        }
      }
    }
  }
  return out;
}

type CradleZone = {
  cx: number;
  cy: number;
  dx: number;
  dy: number;
  rim: number;
  meet: number;
  outer: number;
  /** Where the shell's outside comes down to the deck. */
  foot: number;
  /** The mouth's plane (hood behind it). */
  plane: { nx: number; ny: number; nz: number; k: number };
  cz: number;
};

/** Cradles with concrete filled in behind them: the round patch of ground each one's mesh draws. */
function cradleZones(): CradleZone[] {
  const out: CradleZone[] = [];
  for (const o of OBSTACLES) {
    if (o.kind !== "pool") continue;
    for (const l of o.lobes) {
      if (!l.sphere?.mound) continue;
      const b = l.sphere;
      out.push({
        cx: l.ax,
        cy: l.ay,
        dx: b.dx,
        dy: b.dy,
        rim: l.r,
        meet: b.mound!.at,
        outer: moundExtent(l) + 5,
        foot: Math.sqrt(Math.max(0, b.mound!.outer ** 2 - b.cz * b.cz)),
        plane: hoodPlane(b, l.r),
        cz: b.cz,
      });
    }
  }
  return out;
}

/**
 * The ground round a cradle, as rings round its centre: fine at its rim and
 * over its fill, so the rim is a clean circle and the fill a smooth hill. The
 * band between the rim and where the fill meets the ball (behind it) is left
 * out: the hood's shell is there, and its outside is drawn as the ball itself.
 */
function cradlePatchMesh(zones: CradleZone[], base: number): MeshData {
  const out: MeshData = { positions: [], colors: [], uvs: [], indices: [] };
  const tint = new THREE.Color();
  for (const z of zones) {
    const radii: number[] = [];
    for (let d = 0; d < z.rim - 6; d += 2.5) radii.push(d);
    for (let d = z.rim - 6; d < z.rim - 0.05; d += 0.75) radii.push(d);
    radii.push(z.rim - 0.02);
    for (let d = z.rim + 1; d < z.meet; d += 1) radii.push(d);
    radii.push(z.foot);
    radii.sort((a, b) => a - b);
    for (let d = z.meet; d < z.outer; d += 1.2) radii.push(d);
    radii.push(z.outer);
    const segs = Math.ceil((Math.PI * 2 * z.outer) / 1.4);
    const n = radii.length;
    const start = base + out.positions.length / 3;
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      for (const d of radii) {
        const x = z.cx + Math.cos(a) * d;
        const y = z.cy + Math.sin(a) * d;
        const h = terrainAt(x, y);
        out.positions.push(x, h, y);
        out.uvs.push(clamp(x / WORLD_W, 0, 1), clamp(y / WORLD_H, 0, 1));
        tint.copy(GROUND_DECK).lerp(GROUND_POOL, clamp(-h / 10, 0, 1));
        if (!isConcreteMap) tint.setHex(0xe8cba0);
        out.colors.push(tint.r, tint.g, tint.b);
      }
    }
    for (let i = 0; i < segs; i++) {
      const mid = ((i + 0.5) / segs) * Math.PI * 2;
      const ux = Math.cos(mid);
      const uy = Math.sin(mid);
      // Is the hood's shell standing on the deck here (its outside's foot behind the mouth's plane)?
      const hood = ux * z.foot * z.plane.nx + uy * z.foot * z.plane.ny + (0.5 - z.cz) * z.plane.nz < z.plane.k;
      // Where there's fill behind it the ball's outside runs on up to meet it; elsewhere it stops at its foot.
      const filled = terrainAt(z.cx + ux * z.meet, z.cy + uy * z.meet) > 1;
      const hideTo = filled ? z.meet : z.foot;
      for (let j = 0; j < n - 1; j++) {
        // Under the shell: the ball draws this.
        // (Not where a bowl runs past its foot: the shell's outside isn't drawn there, so the ground shows.)
        const ra = radii[j] ?? 0;
        const rb = radii[j + 1] ?? 0;
        const overBowl = terrainAt(z.cx + ux * (ra + rb) * 0.5, z.cy + uy * (ra + rb) * 0.5) < -0.5;
        if (hood && !overBowl && ra >= z.rim - 0.05 && rb <= hideTo + 0.01) continue;
        const a = start + i * n + j;
        const b = a + 1;
        const c = a + n;
        const e = c + 1;
        out.indices.push(a, c, b, b, c, e);
      }
    }
  }
  return out;
}

/** Signed distance from a box's footprint (its turned quad, if it has one): negative inside. */
function boxDistance(o: Extract<Obstacle, { kind: "box" }>, x: number, y: number): number {
  if (o.quad) return quadDistance(o.quad, x, y);
  const dx = Math.max(o.x0 - x, x - o.x1);
  const dy = Math.max(o.y0 - y, y - o.y1);
  if (dx <= 0 && dy <= 0) return Math.max(dx, dy);
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0));
}

/**
 * The transition round a wallride column's foot, as rings offset out from its sides (rounded at
 * its corners), close together near the column where it curls up straight, so it runs smoothly up
 * into the column with no step or ledge.
 */
/** How far a flat quad's middle may sit off the real ground before it counts as spanning a drop. */
const CLIFF_GAP = 1.5;

function filletMesh(boxes: Extract<Obstacle, { kind: "box" }>[], base: number): MeshData {
  const out: MeshData = { positions: [], colors: [], uvs: [], indices: [] };
  const tint = new THREE.Color();
  for (const o of boxes) {
    const H = o.fillet ?? 0;
    const corners = o.quad
      ? o.quad.map((p) => ({ x: p.x, y: p.y }))
      : [
          { x: o.x0, y: o.y0 },
          { x: o.x1, y: o.y0 },
          { x: o.x1, y: o.y1 },
          { x: o.x0, y: o.y1 },
        ];
    const cx = corners.reduce((a, p) => a + p.x, 0) / corners.length;
    const cy = corners.reduce((a, p) => a + p.y, 0) / corners.length;
    const n = corners.length;
    // Outward normal of each side.
    const normals = corners.map((a, i) => {
      const b = corners[(i + 1) % n]!;
      const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      let nx = (b.y - a.y) / l;
      let ny = -(b.x - a.x) / l;
      if (((a.x + b.x) / 2 - cx) * nx + ((a.y + b.y) / 2 - cy) * ny < 0) {
        nx = -nx;
        ny = -ny;
      }
      return { nx, ny };
    });
    // Offsets out from the sides: tight near the column (where the transition stands up), wider out.
    const offsets: number[] = [];
    const RINGS = 18;
    for (let k = 0; k <= RINGS; k++) offsets.push(Math.max(0.05, H * (k / RINGS) ** 1.7));
    const SIDE = 10;
    const ARC = 8;
    // One ring: along each side then round the corner after it.
    const ring = (d: number) => {
      const pts: { x: number; y: number }[] = [];
      for (let i = 0; i < n; i++) {
        const a = corners[i]!;
        const b = corners[(i + 1) % n]!;
        const nm = normals[i]!;
        for (let k = 0; k < SIDE; k++) {
          const t = k / SIDE;
          pts.push({ x: a.x + (b.x - a.x) * t + nm.nx * d, y: a.y + (b.y - a.y) * t + nm.ny * d });
        }
        // Round the corner at b, from this side's normal to the next's.
        const nn = normals[(i + 1) % n]!;
        const a0 = Math.atan2(nm.ny, nm.nx);
        let a1 = Math.atan2(nn.ny, nn.nx);
        let da = a1 - a0;
        while (da > Math.PI) da -= Math.PI * 2;
        while (da < -Math.PI) da += Math.PI * 2;
        a1 = a0 + da;
        for (let k = 0; k < ARC; k++) {
          const ang = a0 + (da * k) / ARC;
          pts.push({ x: b.x + Math.cos(ang) * d, y: b.y + Math.sin(ang) * d });
        }
      }
      return pts;
    };
    const per = n * (SIDE + ARC);
    const start = base + out.positions.length / 3;
    for (const d of offsets) {
      for (const p of ring(d)) {
        const h = terrainAt(p.x, p.y);
        out.positions.push(p.x, h, p.y);
        out.uvs.push(clamp(p.x / WORLD_W, 0, 1), clamp(p.y / WORLD_H, 0, 1));
        tint.copy(GROUND_DECK).lerp(GROUND_POOL, clamp(-h / 10, 0, 1));
        if (!isConcreteMap) tint.setHex(0xe8cba0);
        out.colors.push(tint.r, tint.g, tint.b);
      }
    }
    const at = (i: number) => {
      const k = (i - base) * 3;
      return { x: out.positions[k] ?? 0, h: out.positions[k + 1] ?? 0, y: out.positions[k + 2] ?? 0 };
    };
    const skirtCliff = (...ids: number[]) => {
      const ps = ids.map(at);
      const cx = ps.reduce((a, p) => a + p.x, 0) / ps.length;
      const cy = ps.reduce((a, p) => a + p.y, 0) / ps.length;
      const ch = ps.reduce((a, p) => a + p.h, 0) / ps.length;
      // Only over a pool (the transition's own curve up the column is fine).
      if (Math.min(...ps.map((p) => p.h)) > -1) return false;
      return Math.abs(terrainAt(cx, cy) - ch) > CLIFF_GAP;
    };
    const tris: number[] = [];
    for (let r = 0; r < offsets.length - 1; r++) {
      for (let j = 0; j < per; j++) {
        const a = start + r * per + j;
        const b = start + r * per + ((j + 1) % per);
        const c = a + per;
        const e = b + per;
        // Where a ring crosses a pool's edge (a column by a bowl's rim), a flat quad would hang over the drop:
        // leave it to the ground (which keeps its cell there, see cliffCell).
        if (skirtCliff(a, b, c, e)) continue;
        tris.push(a, c, b, b, c, e);
      }
    }
    // Wound so the faces look up (it depends which way round the corners run).
    const p0 = (i: number) => {
      const k = (i - base) * 3;
      return [out.positions[k] ?? 0, out.positions[k + 1] ?? 0, out.positions[k + 2] ?? 0] as const;
    };
    const [i0, i1, i2] = [tris[0]!, tris[1]!, tris[2]!];
    const A = p0(i0);
    const B = p0(i1);
    const C = p0(i2);
    const ny = (B[2] - A[2]) * (C[0] - A[0]) - (B[0] - A[0]) * (C[2] - A[2]);
    if (ny < 0) for (let t = 0; t < tris.length; t += 3) [tris[t + 1], tris[t + 2]] = [tris[t + 2]!, tris[t + 1]!];
    for (const t of tris) out.indices.push(t);
  }
  return out;
}

export function buildGround(): THREE.Mesh {
  // Fine grid over the park (smooth transitions and round rims), coarse over the margin outside it.
  const axis = (size: number) => {
    const out: number[] = [];
    for (let v = -GROUND_MARGIN; v < 0; v += 16) out.push(v);
    for (let v = 0; v < size; v += GROUND_STEP) out.push(v);
    out.push(size);
    for (let v = size + 16; v < size + GROUND_MARGIN; v += 16) out.push(v);
    out.push(size + GROUND_MARGIN);
    return out;
  };
  // Extra grid lines along slots (the euro gap), so their edges come out sharp instead of as a soft dip.
  const extraX: number[] = [];
  const extraY: number[] = [];
  for (const o of OBSTACLES) {
    if (o.kind !== "pool") continue;
    for (const l of o.lobes) {
      if (!l.slot) continue;
      for (const d of [-l.r - 0.1, -l.r + 0.35, l.r - 0.35, l.r + 0.1]) {
        extraX.push(Math.min(l.ax, l.bx) + (d < 0 ? d : 0) + (d > 0 ? Math.max(l.ax, l.bx) - Math.min(l.ax, l.bx) + d : 0));
        extraY.push(Math.min(l.ay, l.by) + (d < 0 ? d : 0) + (d > 0 ? Math.max(l.ay, l.by) - Math.min(l.ay, l.by) + d : 0));
      }
    }
  }
  const merge = (base: number[], extra: number[]) => [...new Set([...base, ...extra].map((v) => Math.round(v * 100) / 100))].sort((a, b) => a - b);
  const xs = merge(axis(WORLD_W), extraX);
  const ys = merge(axis(WORLD_H), extraY);
  const cols = xs.length - 1;
  const rows = ys.length - 1;
  const positions = new Float32Array((cols + 1) * (rows + 1) * 3);
  const colors = new Float32Array((cols + 1) * (rows + 1) * 3);
  const uvs = new Float32Array((cols + 1) * (rows + 1) * 2);
  const tint = new THREE.Color();
  for (let r = 0; r <= rows; r++) {
    for (let c = 0; c <= cols; c++) {
      const i = r * (cols + 1) + c;
      const x = xs[c] ?? 0;
      const y = ys[r] ?? 0;
      const inside = x >= 0 && y >= 0 && x <= WORLD_W && y <= WORLD_H;
      const h = inside ? terrainAt(x, y) : 0;
      positions.set([x, h, y], i * 3);
      uvs.set([clamp(x / WORLD_W, 0, 1), clamp(y / WORLD_H, 0, 1)], i * 2);
      if (!inside) tint.copy(GROUND_OUT);
      else tint.copy(GROUND_DECK).lerp(GROUND_POOL, clamp(-h / 10, 0, 1));
      // The inside of a slot is in its own shadow.
      if (inside && h < -1 && slotAt(x, y)) tint.multiplyScalar(0.62);
      if (!isConcreteMap) tint.setHex(inside ? 0xe8cba0 : 0xc9b28c);
      colors.set([tint.r, tint.g, tint.b], i * 3);
    }
  }
  // Vert walls get their own fine ring of geometry (below); the grid leaves out the cells it covers.
  const verts = vertRings();
  // Cradles with fill behind them get a fine round patch of their own too.
  const cradles = cradleZones();
  // Wallride columns' transitions too.
  const fillets = OBSTACLES.filter((o): o is Extract<Obstacle, { kind: "box" }> => o.kind === "box" && (o.fillet ?? 0) > 0);
  /** Covered by a vert wall's ring or a cradle's patch (which draw their own rims). */
  const byOther = (i: number) => {
    const x = positions[i * 3] ?? 0;
    const y = positions[i * 3 + 2] ?? 0;
    return (
      verts.some((v) => {
        const d = Math.hypot(x - v.cx, y - v.cy);
        return d > v.inner && d < v.outer;
      }) || cradles.some((z) => Math.hypot(x - z.cx, y - z.cy) < z.outer)
    );
  };
  const covered = (i: number) => {
    const x = positions[i * 3] ?? 0;
    const y = positions[i * 3 + 2] ?? 0;
    return (
      verts.some((v) => {
        const d = Math.hypot(x - v.cx, y - v.cy);
        return d > v.inner && d < v.outer;
      }) ||
      cradles.some((z) => Math.hypot(x - z.cx, y - z.cy) < z.outer) ||
      fillets.some((o) => boxDistance(o, x, y) < (o.fillet ?? 0) - 0.5)
    );
  };
  // A cell across a pool's edge: the column skirt leaves those out, so the ground keeps them.
  const cliffCell = (...ids: number[]) => {
    if (!fillets.length || ids.some(byOther)) return false;
    const cx = ids.reduce((a, i) => a + (positions[i * 3] ?? 0), 0) / ids.length;
    const cy = ids.reduce((a, i) => a + (positions[i * 3 + 2] ?? 0), 0) / ids.length;
    if (!fillets.some((o) => boxDistance(o, cx, cy) < (o.fillet ?? 0) + 2)) return false;
    const hs = ids.map((i) => positions[i * 3 + 1] ?? 0);
    if (Math.min(...hs) > -1) return false;
    const ch = hs.reduce((a, h) => a + h, 0) / hs.length;
    return Math.abs(terrainAt(cx, cy) - ch) > CLIFF_GAP;
  };
  const indices: number[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const a = r * (cols + 1) + c;
      const b = a + 1;
      const d = a + cols + 1;
      const e = d + 1;
      if ((verts.length || cradles.length || fillets.length) && covered(a) && covered(b) && covered(d) && covered(e) && !cliffCell(a, b, d, e)) continue;
      indices.push(a, d, b, b, d, e);
    }
  }
  const vring = vertRingMesh(verts, (cols + 1) * (rows + 1));
  const patch = cradlePatchMesh(cradles, (cols + 1) * (rows + 1) + vring.positions.length / 3);
  // (concat, not spread: these run to hundreds of thousands of numbers)
  const ring: MeshData = {
    positions: vring.positions.concat(patch.positions),
    colors: vring.colors.concat(patch.colors),
    uvs: vring.uvs.concat(patch.uvs),
    indices: vring.indices.concat(patch.indices),
  };
  const geometry = new THREE.BufferGeometry();
  const join = (a: Float32Array, b: number[]) => {
    const out = new Float32Array(a.length + b.length);
    out.set(a);
    out.set(b, a.length);
    return out;
  };
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(join(positions, ring.positions), 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(join(colors, ring.colors), 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(join(uvs, ring.uvs), 2));
  for (const i of ring.indices) indices.push(i);
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const material = toonMaterial(0xffffff, { vertexColors: true, side: THREE.DoubleSide, map: isConcreteMap ? groundTexture() : undefined });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  // The wallride columns' transitions: a mesh of their own, drawn a touch in front of the ground where
  // the two overlap (the ground cells half in a transition flickered through it in jagged teeth).
  if (fillets.length) {
    const skirt = filletMesh(fillets, 0);
    const sg = new THREE.BufferGeometry();
    sg.setAttribute("position", new THREE.Float32BufferAttribute(skirt.positions, 3));
    sg.setAttribute("color", new THREE.Float32BufferAttribute(skirt.colors, 3));
    sg.setAttribute("uv", new THREE.Float32BufferAttribute(skirt.uvs, 2));
    sg.setIndex(skirt.indices);
    sg.computeVertexNormals();
    const sm = material.clone();
    sm.polygonOffset = true;
    sm.polygonOffsetFactor = -2;
    sm.polygonOffsetUnits = -4;
    const skirtMesh = new THREE.Mesh(sg, sm);
    skirtMesh.receiveShadow = true;
    mesh.add(skirtMesh);
  }
  return mesh;
}

/** Flat colour of each surface: [top, sides]. */
const SURFACE: Record<SurfaceMaterial, [number, number]> = {
  concrete: [0xd2d1cd, 0xc4c2be],
  tagged: [0xd2d1cd, 0xc4c2be],
  graffiti: [0xd2d1cd, 0xc4c2be],
  pillar: [0xe0dfdb, 0xd6d4cf],
  fence: [0x8a93a3, 0x8a93a3],
  wood: [0xd29a5c, 0xb87e46],
  cardboard: [0xcfa56c, 0xb88e58],
  teabox: [0x5fa06c, 0x4c8a5a],
  bookBlue: [0x5576d0, 0x4462b8],
  bookRed: [0xd05654, 0xb84442],
  steel: [0xc4ccd8, 0xa8b2c0],
  ceramic: [0xf4f0ea, 0xe4ded4],
  sponge: [0xf2d24c, 0x6cb05a],
  plinth: [0xeee6d8, 0xd8cfbe],
  tray: [0x9fa8b6, 0x8a94a4],
};

/** Materials drawn with the concrete atlas (the rest keep their flat colours). */
const CONCRETE: ReadonlySet<SurfaceMaterial> = new Set(["concrete", "tagged", "graffiti", "pillar"]);

type MeshData = { positions: number[]; colors: number[]; uvs: number[]; indices: number[] };


/** One quad (corners in world x, y, h), its colour and atlas cell. */
function pushQuad(into: MeshData, corners: readonly (readonly [number, number, number])[], color: THREE.Color, uv: readonly (readonly [number, number])[]): void {
  const base = into.positions.length / 3;
  corners.forEach(([x, y, h], k) => {
    into.positions.push(x, h, y);
    into.colors.push(color.r, color.g, color.b);
    into.uvs.push(uv[k]![0], uv[k]![1]);
  });
  into.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
}

const rand = mulberry32(0x7a65);

/**
 * A wall face from a to b, standing from z0 to z1: split into panels about
 * square, each bare concrete or (when tagged) a graffiti cell, painted from the
 * floor in front of it up to about 3 m.
 */
function wallFace(into: MeshData, ax: number, ay: number, bx: number, by: number, z0: number, z1: number, tagged: boolean, material: SurfaceMaterial, outX: number, outY: number, tone?: number): void {
  const len = Math.hypot(bx - ax, by - ay);
  if (len < 0.01 || z1 - z0 < 0.01) return;
  tagged = tagged && GRAFFITI;
  // Run left to right as seen from outside, so the letters don't come out mirrored.
  if ((outX !== 0 || outY !== 0) && (bx - ax) * outY - (by - ay) * outX < 0) {
    [ax, ay, bx, by] = [bx, by, ax, ay];
  }
  const concrete = CONCRETE.has(material);
  const tint = new THREE.Color(tone ?? (concrete ? 0xffffff : (SURFACE[material]?.[1] ?? 0xcccccc)));
  const plain = cellUV(concrete ? PLAIN_CELL : WHITE_CELL);
  const ground = terrainAt(clamp((ax + bx) / 2 + outX * 2, 0, WORLD_W - 1), clamp((ay + by) / 2 + outY * 2, 0, WORLD_H - 1));
  const band0 = Math.max(z0, ground);
  const band1 = Math.min(z1, band0 + 42);
  const panelH = Math.max(6, band1 - band0);
  const panels = Math.max(1, Math.round(len / clamp(panelH * 1.15, 10, 48)));
  for (let k = 0; k < panels; k++) {
    const t0 = k / panels;
    const t1 = (k + 1) / panels;
    const x0 = ax + (bx - ax) * t0;
    const y0 = ay + (by - ay) * t0;
    const x1 = ax + (bx - ax) * t1;
    const y1 = ay + (by - ay) * t1;
    const stretch = (z: number, c: { v0: number; v1: number }) => c.v1 - ((z - z0) / (z1 - z0)) * (c.v1 - c.v0);
    if (!tagged || !concrete || band1 - band0 < 3) {
      pushQuad(into, [[x0, y0, z0], [x1, y1, z0], [x1, y1, z1], [x0, y0, z1]], tint, [[plain.u0, stretch(z0, plain)], [plain.u1, stretch(z0, plain)], [plain.u1, stretch(z1, plain)], [plain.u0, stretch(z1, plain)]]);
      continue;
    }
    const painted = rand() < 0.82;
    const cell = cellUV(painted ? 1 + Math.floor(rand() * 14) : PLAIN_CELL);
    // Below the painted band (under the floor), the band, and plain concrete above it.
    if (band0 > z0) pushQuad(into, [[x0, y0, z0], [x1, y1, z0], [x1, y1, band0], [x0, y0, band0]], tint, [[plain.u0, plain.v1], [plain.u1, plain.v1], [plain.u1, plain.v0], [plain.u0, plain.v0]]);
    pushQuad(into, [[x0, y0, band0], [x1, y1, band0], [x1, y1, band1], [x0, y0, band1]], tint, [[cell.u0, cell.v1], [cell.u1, cell.v1], [cell.u1, cell.v0], [cell.u0, cell.v0]]);
    if (z1 > band1) pushQuad(into, [[x0, y0, band1], [x1, y1, band1], [x1, y1, z1], [x0, y0, z1]], tint, [[plain.u0, plain.v1], [plain.u1, plain.v1], [plain.u1, plain.v0], [plain.u0, plain.v0]]);
  }
}

/** A box (square or turned): top and four sides. */
function boxMesh(into: MeshData, o: Extract<Obstacle, { kind: "box" }>): void {
  const corners = o.quad ?? [
    { x: o.x0, y: o.y0 },
    { x: o.x1, y: o.y0 },
    { x: o.x1, y: o.y1 },
    { x: o.x0, y: o.y1 },
  ];
  const floor = obstacleFloor(o);
  const concrete = CONCRETE.has(o.top);
  const tone = o.tone === "bowl" && isConcreteMap ? BOWL_TONE : undefined;
  const topTint = new THREE.Color(tone ?? (concrete ? 0xf4f4f2 : (SURFACE[o.top]?.[0] ?? 0xdddddd)));
  const plain = cellUV(concrete ? PLAIN_CELL : WHITE_CELL);
  const c = corners;
  pushQuad(into, [[c[0]!.x, c[0]!.y, o.h], [c[1]!.x, c[1]!.y, o.h], [c[2]!.x, c[2]!.y, o.h], [c[3]!.x, c[3]!.y, o.h]], topTint, [[plain.u0, plain.v0], [plain.u1, plain.v0], [plain.u1, plain.v1], [plain.u0, plain.v1]]);
  const cx = c.reduce((a, p) => a + p.x, 0) / c.length;
  const cy = c.reduce((a, p) => a + p.y, 0) / c.length;
  c.forEach((a, i) => {
    const b = c[(i + 1) % c.length]!;
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    const ol = Math.hypot(mx - cx, my - cy) || 1;
    wallFace(into, a.x, a.y, b.x, b.y, floor, o.h, o.tags ?? false, o.side, (mx - cx) / ol, (my - cy) / ol, tone);
  });
}

/** A quarter pipe or kicker: its surface in strips up the slope, its two sides and its back. */
function rampMesh(into: MeshData, o: Extract<Obstacle, { kind: "ramp" }>): void {
  const STEPS = 14;
  const floor = obstacleFloor(o);
  const concrete = CONCRETE.has(o.top);
  const tone = o.tone === "bowl" && isConcreteMap ? BOWL_TONE : undefined;
  const tint = new THREE.Color(tone ?? (concrete ? 0xf0efec : (SURFACE[o.top]?.[0] ?? 0xdddddd)));
  const plain = cellUV(concrete ? PLAIN_CELL : WHITE_CELL);
  const alongX = o.dir === "e" || o.dir === "w";
  const [s0, s1] = alongX ? [o.x0, o.x1] : [o.y0, o.y1];
  const [w0, w1] = alongX ? [o.y0, o.y1] : [o.x0, o.x1];
  const at = (s: number, w: number): [number, number] => (alongX ? [s, w] : [w, s]);
  const h = (s: number, w: number) => {
    const [x, y] = at(s, w);
    return obstacleHeight(o, clamp(x, o.x0, o.x1 - 0.001), clamp(y, o.y0, o.y1 - 0.001));
  };
  for (let k = 0; k < STEPS; k++) {
    const a = s0 + ((s1 - s0) * k) / STEPS;
    const b = s0 + ((s1 - s0) * (k + 1)) / STEPS;
    const p = (s: number, w: number): [number, number, number] => [...at(s, w), h(s, w)];
    pushQuad(into, [p(a, w0), p(b, w0), p(b, w1), p(a, w1)], tint, [[plain.u0, plain.v0], [plain.u1, plain.v0], [plain.u1, plain.v1], [plain.u0, plain.v1]]);
    // Sides.
    for (const w of [w0, w1]) {
      const [ax, ay] = at(a, w);
      const [bx, by] = at(b, w);
      pushQuad(into, [[ax, ay, floor], [bx, by, floor], [bx, by, h(b, w)], [ax, ay, h(a, w)]], tint, [[plain.u0, plain.v1], [plain.u1, plain.v1], [plain.u1, plain.v0], [plain.u0, plain.v0]]);
    }
  }
  // Back wall at the high edge.
  const high = o.dir === "e" || o.dir === "s" ? s1 : s0;
  const [ax, ay] = at(high, w0);
  const [bx, by] = at(high, w1);
  wallFace(into, ax, ay, bx, by, floor, o.h, false, o.side, 0, 0, tone);
}

type FenceRuns = { mesh: { positions: number[]; uvs: number[]; indices: number[] }; posts: Piece[] };

let chainTexture: THREE.CanvasTexture | null = null;
/** Chain-link mesh: a diamond lattice of galvanised wire on a transparent ground. */
/** World units one diamond of the fence mesh spans (15 units are a metre). */
const FENCE_DIAMOND = 1.6;

function chainLink(): THREE.CanvasTexture {
  if (chainTexture) return chainTexture;
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, 64, 64);
  ctx.strokeStyle = "#ffffff";
  // Expanded-metal mesh: strands about a fifth of the diamond across (thin ones vanish at the game's low resolution).
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(64, 64);
  ctx.moveTo(64, 0);
  ctx.lineTo(0, 64);
  ctx.stroke();
  chainTexture = new THREE.CanvasTexture(canvas);
  chainTexture.wrapS = THREE.RepeatWrapping;
  chainTexture.wrapT = THREE.RepeatWrapping;
  chainTexture.needsUpdate = true;
  return chainTexture;
}

/** One stretch of fence along a turned box's long axis: the mesh panel, posts and a top rail. */
function fenceRun(into: FenceRuns, o: Extract<Obstacle, { kind: "box" }>): void {
  const q = o.quad!;
  // Long axis: from the middle of one short side to the other's.
  const e01 = Math.hypot(q[1]!.x - q[0]!.x, q[1]!.y - q[0]!.y);
  const e12 = Math.hypot(q[2]!.x - q[1]!.x, q[2]!.y - q[1]!.y);
  const [a, b] =
    e01 >= e12
      ? [
          { x: (q[0]!.x + q[3]!.x) / 2, y: (q[0]!.y + q[3]!.y) / 2 },
          { x: (q[1]!.x + q[2]!.x) / 2, y: (q[1]!.y + q[2]!.y) / 2 },
        ]
      : [
          { x: (q[0]!.x + q[1]!.x) / 2, y: (q[0]!.y + q[1]!.y) / 2 },
          { x: (q[3]!.x + q[2]!.x) / 2, y: (q[3]!.y + q[2]!.y) / 2 },
        ];
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  const h = o.h;
  const m = into.mesh;
  const base = m.positions.length / 3;
  // A diamond about 11 cm across (the photos' mesh): one texture repeat per FENCE_DIAMOND units.
  const ru = len / FENCE_DIAMOND;
  const rv = h / FENCE_DIAMOND;
  m.positions.push(a.x, 0, a.y, b.x, 0, b.y, b.x, h, b.y, a.x, h, a.y);
  m.uvs.push(0, 0, ru, 0, ru, rv, 0, rv);
  m.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  const yaw = Math.atan2(b.y - a.y, b.x - a.x);
  const posts = Math.max(1, Math.round(len / 22));
  for (let k = 0; k <= posts; k++) {
    const t = k / posts;
    into.posts.push({ cx: a.x + (b.x - a.x) * t, cy: a.y + (b.y - a.y) * t, cz: h / 2, sx: 1.3, sy: 1.3, sz: h });
  }
  into.posts.push({ cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, cz: h, sx: len, sy: 1, sz: 1, yaw });
  into.posts.push({ cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, cz: h * 0.5, sx: len, sy: 0.7, sz: 0.7, yaw });
}

/**
 * Every obstacle except sunken pools (the ground carves those): solid ones in
 * one mesh, the chain-link fence in another (see-through).
 */
export function buildObstacles(): THREE.Group {
  const solid: MeshData = { positions: [], colors: [], uvs: [], indices: [] };
  const fence = { positions: [] as number[], colors: [] as number[], indices: [] as number[] };
  const fenceRuns: FenceRuns = { mesh: { positions: [], uvs: [], indices: [] }, posts: [] };
  const columns: MeshData[] = [];
  const tint = new THREE.Color();
  for (const o of OBSTACLES) {
    if (o.kind === "pool") continue;
    if (o.kind === "box" && o.hidden) continue;
    if (o.kind === "box" && o.top === "fence" && o.quad) {
      fenceRun(fenceRuns, o);
      continue;
    }
    if (o.kind === "box" && o.top !== "fence") {
      // Columns get a mesh each: one that stands between the camera and the rider fades.
      if (o.id.startsWith("column")) {
        const own: MeshData = { positions: [], colors: [], uvs: [], indices: [] };
        boxMesh(own, o);
        columns.push(own);
        continue;
      }
      boxMesh(solid, o);
      continue;
    }
    if (o.kind === "ramp") {
      rampMesh(solid, o);
      continue;
    }
    // Fences and round mounds: the general heightfield mesher.
    const into = o.top === "fence" ? fence : null;
    const q = obstacleQuads(o);
    const quads = q.normals.length / 3;
    const plain = cellUV(WHITE_CELL);
    for (let k = 0; k < quads; k++) {
      const nh = q.normals[k * 3 + 2] ?? 1;
      const len = Math.hypot(q.normals[k * 3] ?? 0, q.normals[k * 3 + 1] ?? 0, nh) || 1;
      const [top, side] = SURFACE[nh / len > 0.5 ? o.top : o.side] ?? [0xdddddd, 0xcccccc];
      tint.setHex(nh / len > 0.5 ? top : side);
      if (into) {
        const base = into.positions.length / 3;
        for (let v = 0; v < 4; v++) {
          const i = k * 4 + v;
          into.positions.push(q.positions[i * 3] ?? 0, q.positions[i * 3 + 2] ?? 0, q.positions[i * 3 + 1] ?? 0);
          into.colors.push(tint.r, tint.g, tint.b);
        }
        into.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
      } else {
        const corners = [0, 1, 2, 3].map((v) => [q.positions[(k * 4 + v) * 3] ?? 0, q.positions[(k * 4 + v) * 3 + 1] ?? 0, q.positions[(k * 4 + v) * 3 + 2] ?? 0] as const);
        pushQuad(solid, corners, tint, [[plain.u0, plain.v0], [plain.u1, plain.v0], [plain.u1, plain.v1], [plain.u0, plain.v1]]);
      }
    }
  }
  const g = new THREE.Group();
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(solid.positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(solid.colors, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(solid.uvs, 2));
  geometry.setIndex(solid.indices);
  geometry.computeVertexNormals();
  const solidMaterial = toonMaterial(0xffffff, { vertexColors: true, side: THREE.DoubleSide, map: graffitiAtlas() });
  const solidMesh = new THREE.Mesh(geometry, solidMaterial);
  solidMesh.castShadow = true;
  solidMesh.receiveShadow = true;
  g.add(solidMesh);
  if (columns.length > 0) {
    // Same tint, faint, and plain (no painted pieces: graffiti on a see-through column looked
    // like it hung in the air): the rider shows through.
    const glass = toonMaterial(0xffffff, { vertexColors: true, side: THREE.DoubleSide, transparent: true, opacity: 0.3 });
    glass.depthWrite = false;
    for (const own of columns) {
      const cg = new THREE.BufferGeometry();
      cg.setAttribute("position", new THREE.Float32BufferAttribute(own.positions, 3));
      cg.setAttribute("color", new THREE.Float32BufferAttribute(own.colors, 3));
      cg.setAttribute("uv", new THREE.Float32BufferAttribute(own.uvs, 2));
      cg.setIndex(own.indices);
      cg.computeVertexNormals();
      const mesh = new THREE.Mesh(cg, solidMaterial);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      g.add(fadeable(mesh, glass));
    }
  }
  if (fenceRuns.mesh.indices.length > 0) {
    const fg = new THREE.BufferGeometry();
    fg.setAttribute("position", new THREE.Float32BufferAttribute(fenceRuns.mesh.positions, 3));
    fg.setAttribute("uv", new THREE.Float32BufferAttribute(fenceRuns.mesh.uvs, 2));
    fg.setIndex(fenceRuns.mesh.indices);
    fg.computeVertexNormals();
    const mat = toonMaterial(0xb8bec8, { side: THREE.DoubleSide, map: chainLink() });
    mat.alphaTest = 0.45;
    const mesh = new THREE.Mesh(fg, mat);
    // The mesh's wires are far finer than a shadow-map texel: as shadows they only make moiré stripes
    // and big solid blots across the park. The posts still cast theirs.
    mesh.castShadow = false;
    g.add(noInk(mesh));
    g.add(pieces(fenceRuns.posts, toonMaterial(0x8e959f)));
  }
  if (fence.indices.length > 0) {
    const fg = new THREE.BufferGeometry();
    fg.setAttribute("position", new THREE.Float32BufferAttribute(fence.positions, 3));
    fg.setAttribute("color", new THREE.Float32BufferAttribute(fence.colors, 3));
    fg.setIndex(fence.indices);
    fg.computeVertexNormals();
    const fenceMesh = new THREE.Mesh(fg, toonMaterial(0xffffff, { vertexColors: true, transparent: true, opacity: 0.38, side: THREE.DoubleSide }));
    g.add(noInk(fenceMesh));
  }
  return g;
}

/**
 * Rails, hubbas and coping: each run of segments that meet end to end drawn as one continuous bar
 * (mitred at its bends, sheared up and down its slopes, so curves and kinks have no gaps or
 * overlaps), and the rails' posts as instanced boxes.
 */
export function buildBars(): THREE.Group {
  type Box = { cx: number; cy: number; cz: number; len: number; w: number; h: number; angle: number; pitch: number };
  type Seg = { ax: number; ay: number; az: number; bx: number; by: number; bz: number };
  const steelPosts: Box[] = [];
  const woodPosts: Box[] = [];
  const steel: Seg[] = [];
  const wood: Seg[] = [];
  /** Concrete hubbas, by width. */
  const concrete = new Map<number, Seg[]>();
  const post = (list: Box[], x: number, y: number, top: number) => {
    const bottom = terrainAt(x, y);
    if (top - bottom < 0.5) return;
    list.push({ cx: x, cy: y, cz: (top + bottom) / 2, len: 1.4, w: 1.4, h: top - bottom, angle: 0, pitch: 0 });
  };
  for (const rail of RAILS) {
    const hb = rail.hb ?? rail.h;
    const seg = { ax: rail.ax, ay: rail.ay, az: rail.h, bx: rail.bx, by: rail.by, bz: hb };
    if (rail.material === "concrete") {
      const w = rail.width ?? CONCRETE_HUBBA_W;
      concrete.set(w, [...(concrete.get(w) ?? []), seg]);
      continue;
    }
    (rail.material === "wood" ? wood : steel).push(seg);
    const posts = rail.material === "wood" ? woodPosts : steelPosts;
    const len = Math.hypot(rail.bx - rail.ax, rail.by - rail.ay);
    const n = Math.max(2, Math.round(len / 40) + 1);
    for (let i = 0; i < n; i++) {
      const t = 0.08 + (0.84 * i) / (n - 1);
      post(posts, rail.ax + (rail.bx - rail.ax) * t, rail.ay + (rail.by - rail.ay) * t, rail.h + (hb - rail.h) * t);
    }
  }
  const coping: Seg[] = [];
  for (const line of GRIND_LINES) if (line.kind === "coping" && line.bar) coping.push({ ax: line.ax, ay: line.ay, az: line.h, bx: line.bx, by: line.by, bz: line.hb });

  // Steel angle along the grind edges of the hubbas and of boxes that have it (the cajón): a strip just
  // proud of the top, half over the edge.
  const edges: Seg[] = [];
  const hubbaEdge = new Set(RAILS.filter((r) => r.material === "concrete").flatMap((r) => [`${r.id}-l`, `${r.id}-r`]));
  for (const line of GRIND_LINES) {
    if (line.kind === "ledge" && hubbaEdge.has(line.id)) edges.push({ ax: line.ax, ay: line.ay, az: line.h + 0.1, bx: line.bx, by: line.by, bz: line.hb + 0.1 });
  }
  for (const o of OBSTACLES) {
    if (o.kind !== "box" || !o.metalEdges) continue;
    const cx = (o.x0 + o.x1) / 2;
    const cy = (o.y0 + o.y1) / 2;
    for (const line of GRIND_LINES) {
      if (line.kind !== "ledge" || !line.id.startsWith(`${o.id}-`)) continue;
      // Only free edges: not where it meets something as high (the higher step, its quarter).
      const mx = (line.ax + line.bx) / 2;
      const my = (line.ay + line.by) / 2;
      const ol = Math.hypot(mx - cx, my - cy) || 1;
      if (heightAt(mx + ((mx - cx) / ol) * 2, my + ((my - cy) / ol) * 2) >= o.h - 1) continue;
      edges.push({ ax: line.ax, ay: line.ay, az: o.h - 0.8, bx: line.bx, by: line.by, bz: o.h - 0.8 });
    }
  }

  const group = new THREE.Group();
  // Bars: the top 0.9 above the line (as the boxes were), `thick` deep, `w` wide.
  // Concrete hubbas stand on the floor (a block down to it); steel and wood bars are held up by posts.
  for (const [segs, color, w, thick, ground] of [
    [steel, 0xb8c0d0, 1.8, 1.8, false],
    [wood, 0xc89050, 1.8, 1.8, false],
    [edges, 0xb8c0d0, 1.3, 1.1, false],
    ...[...concrete].map(([width, list]) => [list, HUBBA_TONE, width, 7, true] as const),
  ] as const) {
    if (segs.length === 0) continue;
    const mesh = new THREE.Mesh(sweepBars(chainSegments(segs), w, thick, ground), toonMaterial(color));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  // Coping: round steel pipe along the rims, centred on the line (as tall as the square bar was).
  if (coping.length > 0) {
    const mesh = new THREE.Mesh(sweepPipe(chainSegments(coping), COPING_RADIUS), toonMaterial(0xb8c0d0));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  const unit = new THREE.BoxGeometry(1, 1, 1);
  const dummy = new THREE.Object3D();
  dummy.rotation.order = "YZX";
  for (const [list, color] of [
    [steelPosts, 0xb8c0d0],
    [woodPosts, 0xc89050],
  ] as const) {
    if (list.length === 0) continue;
    const mesh = new THREE.InstancedMesh(unit, toonMaterial(color), list.length);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    list.forEach((b, i) => {
      dummy.position.set(b.cx, b.cz, b.cy);
      dummy.rotation.set(0, -b.angle, b.pitch);
      dummy.scale.set(b.len, b.h, b.w);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    group.add(mesh);
  }
  return group;
}

type BarPoint = { x: number; y: number; z: number };

/** Segments joined end to end (within a hair) into runs of points; closed loops end where they began. */
function chainSegments(segs: ReadonlyArray<{ ax: number; ay: number; az: number; bx: number; by: number; bz: number }>): BarPoint[][] {
  const TOL = 0.35;
  const key = (x: number, y: number) => `${Math.round(x / TOL)},${Math.round(y / TOL)}`;
  type End = { seg: number; atB: boolean };
  const ends = new Map<string, End[]>();
  const near = (x: number, y: number, z: number, skip: number): End | null => {
    const kx = Math.round(x / TOL);
    const ky = Math.round(y / TOL);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (const e of ends.get(`${kx + dx},${ky + dy}`) ?? []) {
          if (e.seg === skip || used[e.seg]) continue;
          const s = segs[e.seg]!;
          const px = e.atB ? s.bx : s.ax;
          const py = e.atB ? s.by : s.ay;
          const pz = e.atB ? s.bz : s.az;
          if (Math.hypot(px - x, py - y) < TOL && Math.abs(pz - z) < 0.6) return e;
        }
      }
    }
    return null;
  };
  segs.forEach((s, i) => {
    for (const [x, y, atB] of [
      [s.ax, s.ay, false],
      [s.bx, s.by, true],
    ] as const) {
      const k = key(x, y);
      const list = ends.get(k) ?? [];
      list.push({ seg: i, atB });
      ends.set(k, list);
    }
  });
  const used = new Array<boolean>(segs.length).fill(false);
  const runs: BarPoint[][] = [];
  for (let i = 0; i < segs.length; i++) {
    if (used[i]) continue;
    used[i] = true;
    const s = segs[i]!;
    const run: BarPoint[] = [
      { x: s.ax, y: s.ay, z: s.az },
      { x: s.bx, y: s.by, z: s.bz },
    ];
    // Grow forwards from b, then backwards from a.
    for (const forward of [true, false]) {
      for (;;) {
        const tip = forward ? run[run.length - 1]! : run[0]!;
        const e = near(tip.x, tip.y, tip.z, -1);
        if (!e) break;
        used[e.seg] = true;
        const n = segs[e.seg]!;
        const far = e.atB ? { x: n.ax, y: n.ay, z: n.az } : { x: n.bx, y: n.by, z: n.bz };
        if (forward) run.push(far);
        else run.unshift(far);
      }
    }
    runs.push(run);
  }
  return runs;
}

/** Coping pipe radius (world units; 15 are a metre). */
const COPING_RADIUS = 0.9;

/**
 * A round pipe swept along runs of points (centred on them), its rings kept upright and widened
 * across at each bend like the square bars' mitres, so it runs on smoothly round the rims.
 */
function sweepPipe(runs: BarPoint[][], radius: number): THREE.BufferGeometry {
  const SIDES = 12;
  const positions: number[] = [];
  const indices: number[] = [];
  for (const raw of runs) {
    const pts = raw.filter((p, i) => i === 0 || Math.hypot(p.x - raw[i - 1]!.x, p.y - raw[i - 1]!.y) > 0.05);
    if (pts.length < 2) continue;
    const closed = pts.length > 3 && Math.hypot(pts[0]!.x - pts[pts.length - 1]!.x, pts[0]!.y - pts[pts.length - 1]!.y) < 0.4;
    if (closed) pts.pop();
    const n = pts.length;
    const dir = (i: number) => {
      const a = pts[i]!;
      const b = pts[(i + 1) % n]!;
      const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      return { x: (b.x - a.x) / l, y: (b.y - a.y) / l };
    };
    const ringAt = (i: number) => {
      const prev = i > 0 || closed ? dir((i - 1 + n) % n) : dir(0);
      const next = i < n - 1 || closed ? dir(i % n) : dir(n - 2);
      let sx = -(prev.y + next.y);
      let sy = prev.x + next.x;
      const l = Math.hypot(sx, sy);
      if (l < 1e-3) {
        sx = -next.y;
        sy = next.x;
      } else {
        sx /= l;
        sy /= l;
      }
      const stretch = 1 / Math.max(0.35, sx * -next.y + sy * next.x);
      return { sx: sx * stretch, sy: sy * stretch };
    };
    const count = closed ? n + 1 : n;
    const base = positions.length / 3;
    for (let i = 0; i < count; i++) {
      const p = pts[i % n]!;
      const { sx, sy } = ringAt(i % n);
      for (let k = 0; k < SIDES; k++) {
        const a = (k / SIDES) * Math.PI * 2;
        const c = Math.cos(a) * radius;
        const v = Math.sin(a) * radius;
        positions.push(p.x + sx * c, p.z + v, p.y + sy * c);
      }
    }
    for (let i = 0; i < count - 1; i++) {
      for (let k = 0; k < SIDES; k++) {
        const a = base + i * SIDES + k;
        const b = base + i * SIDES + ((k + 1) % SIDES);
        const c = a + SIDES;
        const d = b + SIDES;
        indices.push(a, c, b, b, c, d);
      }
    }
    if (!closed) {
      // Flat ends.
      for (const [i, flip] of [
        [0, true],
        [n - 1, false],
      ] as const) {
        const p = pts[i]!;
        const centre = positions.length / 3;
        positions.push(p.x, p.z, p.y);
        const ring = base + i * SIDES;
        for (let k = 0; k < SIDES; k++) {
          const a = ring + k;
          const b = ring + ((k + 1) % SIDES);
          if (flip) indices.push(centre, a, b);
          else indices.push(centre, b, a);
        }
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * A bar swept along runs of points: a rectangle `w` wide and `thick` deep whose top rides 0.9 above
 * the points, kept upright, its sides mitred at each bend so the width stays even. Each face is its
 * own strip (crisp edges along the bar, smooth round its bends); open runs get end caps.
 */
/** `ground`: the bar is a solid block down to the floor under it (a concrete hubba), not a bar `thick` deep. */
function sweepBars(runs: BarPoint[][], w: number, thick: number, ground = false): THREE.BufferGeometry {
  const positions: number[] = [];
  const indices: number[] = [];
  const quad = (a: number, b: number, c: number, d: number) => indices.push(a, b, c, a, c, d);
  for (const raw of runs) {
    // Drop repeated points.
    let pts = raw.filter((p, i) => i === 0 || Math.hypot(p.x - raw[i - 1]!.x, p.y - raw[i - 1]!.y) > 0.05);
    // A block down to the floor follows the floor's shape: points every couple of units along it.
    if (ground) {
      const dense: BarPoint[] = [];
      pts.forEach((p, i) => {
        const q = pts[i + 1];
        dense.push(p);
        if (!q) return;
        const steps = Math.floor(Math.hypot(q.x - p.x, q.y - p.y) / 2);
        for (let k = 1; k < steps; k++) {
          const f = k / steps;
          dense.push({ x: p.x + (q.x - p.x) * f, y: p.y + (q.y - p.y) * f, z: p.z + (q.z - p.z) * f });
        }
      });
      pts = dense;
    }
    if (pts.length < 2) continue;
    const closed = pts.length > 3 && Math.hypot(pts[0]!.x - pts[pts.length - 1]!.x, pts[0]!.y - pts[pts.length - 1]!.y) < 0.4;
    if (closed) pts.pop();
    const n = pts.length;
    // Plan direction of each segment, and the mitred side offset at each point.
    const dir = (i: number) => {
      const a = pts[i]!;
      const b = pts[(i + 1) % n]!;
      const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      return { x: (b.x - a.x) / l, y: (b.y - a.y) / l };
    };
    const side = pts.map((_, i) => {
      const prev = i > 0 || closed ? dir((i - 1 + n) % n) : dir(0);
      const next = i < n - 1 || closed ? dir(i) : dir(n - 2);
      let sx = -(prev.y + next.y);
      let sy = prev.x + next.x;
      const l = Math.hypot(sx, sy);
      if (l < 1e-3) {
        sx = -next.y;
        sy = next.x;
      } else {
        sx /= l;
        sy /= l;
      }
      // Stretch so the bar keeps its width round the bend (capped for hairpins).
      const cos = Math.max(0.35, sx * -next.y + sy * next.x);
      return { x: (sx * (w / 2)) / cos, y: (sy * (w / 2)) / cos };
    });
    const count = closed ? n + 1 : n;
    const at = (i: number) => i % n;
    // Corners of the section at point i: 0 top-left, 1 top-right, 2 bottom-right, 3 bottom-left (three space).
    const corner = (i: number, c: number): [number, number, number] => {
      const p = pts[at(i)]!;
      const o = side[at(i)]!;
      const sgn = c === 0 || c === 3 ? 1 : -1;
      const x = p.x + o.x * sgn;
      const y = p.y + o.y * sgn;
      const top = p.z + 0.9;
      const z = c < 2 ? top : ground ? Math.min(top - 0.5, terrainAt(x, y) - 1) : top - thick;
      return [x, z, y];
    };
    // Four faces: top (0-1), right (1-2), bottom (2-3), left (3-0).
    for (const [c0, c1] of [
      [1, 0],
      [2, 1],
      [3, 2],
      [0, 3],
    ] as const) {
      const base = positions.length / 3;
      for (let i = 0; i < count; i++) {
        positions.push(...corner(i, c0), ...corner(i, c1));
      }
      for (let i = 0; i < count - 1; i++) {
        const a = base + i * 2;
        quad(a, a + 1, a + 3, a + 2);
      }
    }
    if (!closed) {
      for (const [i, flip] of [
        [0, true],
        [n - 1, false],
      ] as const) {
        const base = positions.length / 3;
        for (let c = 0; c < 4; c++) positions.push(...corner(i, c));
        if (flip) quad(base, base + 1, base + 2, base + 3);
        else quad(base + 3, base + 2, base + 1, base);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** A plain coloured box from world bounds (x0..x1, y0..y1, z0..z1). */
function block(x0: number, y0: number, x1: number, y1: number, z0: number, z1: number, material: THREE.Material): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, z1 - z0, y1 - y0), material);
  mesh.position.set((x0 + x1) / 2, (z0 + z1) / 2, (y0 + y1) / 2);
  return mesh;
}

const basic = (color: number) => toonMaterial(color);

/** One unit box per entry, in a single instanced mesh. Rotation is about the world's vertical, then the box's own length axis tilt. */
type Piece = { cx: number; cy: number; cz: number; sx: number; sy: number; sz: number; yaw?: number; tilt?: number };
function pieces(list: readonly Piece[], material: THREE.Material): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), material, Math.max(1, list.length));
  const dummy = new THREE.Object3D();
  dummy.rotation.order = "YZX";
  list.forEach((p, i) => {
    dummy.position.set(p.cx, p.cz, p.cy);
    dummy.rotation.set(0, -(p.yaw ?? 0), p.tilt ?? 0);
    dummy.scale.set(p.sx, p.sz, p.sy);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  });
  mesh.count = list.length;
  mesh.instanceMatrix.needsUpdate = true;
  return mesh;
}

/**
 * Level colours painted on the floor round each pool, just outside its rim
 * (red pro, yellow intermediate, green amateur, blue beginner), skipping
 * the stretches where lobes merge.
 */
function buildFloorPaint(): THREE.Mesh | null {
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const color = new THREE.Color();
  for (const o of OBSTACLES) {
    if (o.kind !== "pool") continue;
    const outlines = poolOutlines(o, 6);
    o.lobes.forEach((l, li) => {
      const paint = l.paint ?? o.paint;
      if (paint === undefined) return;
      color.setHex(paint);
      const pts = outlines[li] ?? [];
      const n = pts.length;
      for (let i = 0; i < n; i++) {
        const a = pts[i];
        const b = pts[(i + 1) % n];
        if (!a || !b) continue;
        const mx = (a.x + b.x) / 2;
        const my = (a.y + b.y) / 2;
        if (!l.paintWide && o.lobes.some((other, oi) => oi !== li && lobeDistance(other, mx, my).d < other.r + 5)) continue;
        // Outward normal from the lobe's centre line.
        const c = lobeDistance(l, mx, my);
        const len = Math.hypot(mx - c.cx, my - c.cy) || 1;
        const nx = (mx - c.cx) / len;
        const ny = (my - c.cy) / len;
        // Not over a slot (the euro gap) cut next to the rim.
        if ([a, b].some((p) => slotAt(p.x + nx * 3, p.y + ny * 3) || slotAt(p.x + nx * 5.5, p.y + ny * 5.5))) continue;
        const offsets = l.paintWide ? [0.5, 8] : [3, 5.5];
        // Only on the deck (never floating over a bowl next to it).
        if ([a, b].some((p) => offsets.some((off) => terrainAt(clamp(p.x + nx * off, 0, WORLD_W - 1), clamp(p.y + ny * off, 0, WORLD_H - 1)) < -0.4))) continue;
        const base = positions.length / 3;
        for (const p of [a, b]) {
          for (const off of offsets) positions.push(p.x + nx * off, 0.25, p.y + ny * off);
        }
        for (let k = 0; k < 4; k++) colors.push(color.r, color.g, color.b);
        indices.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
      }
    });
  }
  if (indices.length === 0) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const material = toonMaterial(0xffffff, { vertexColors: true, side: THREE.DoubleSide });
  material.polygonOffset = true;
  material.polygonOffsetFactor = -2;
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  return mesh;
}

/** Shell materials: see-through while the skater is inside one (the camera looks down through it). */
/** The pipe's and the cradle's concrete inside: the bowls' (same tone, same texture, set up in buildShells). */
const SHELL_SOLID = toonMaterial(GROUND_POOL.getHex(), { side: THREE.DoubleSide });
const SHELL_GLASS = toonMaterial(0xd6d5d1, { side: THREE.DoubleSide, transparent: true, opacity: 0.28 });
const shellMeshes: THREE.Mesh[] = [];
const shellOwn = new Map<THREE.Mesh, THREE.Material>();
/** Meshes with their own see-through look (the columns keep their colours, only fainter). */
const glassOf = new Map<THREE.Mesh, THREE.Material>();
const shellGlass = new Set<THREE.Mesh>();
const occlusionRay = new THREE.Raycaster();
occlusionRay.layers.enableAll();
const rayDir = new THREE.Vector3();
const rayTo = new THREE.Vector3();
/**
 * Points over the rider that must stay in sight, in world units from `rider` (5 above the board):
 * up from the board to over the head, and to either side across the view, so a column that
 * covers only the head or one side still fades and the whole silhouette shows.
 */
const RIDER_UP = [-4.5, -1, 3, 7, 10.5];
const RIDER_ACROSS = [-3.5, 0, 3.5];
/** Once faded, a piece stays see-through this long after it's clear (no flicker at its edges). */
const FADE_HOLD_MS = 250;
const fadedUntil = new Map<THREE.Mesh, number>();
const across = new THREE.Vector3();
/**
 * Light stand-ins for heavy fadeable meshes (the cradle's hood is ~15,000 triangles a side): the
 * see-through check casts 15 rays a frame, and against the real mesh that stalled the game every
 * time you rode near it. The stand-in is the same surface on a coarse grid, hidden, riding along.
 */
const proxyOf = new Map<THREE.Mesh, THREE.Mesh>();
const ownerOf = new Map<THREE.Object3D, THREE.Mesh>();
let rayTargets: THREE.Object3D[] = [];
let rayTargetsFor = -1;

/** A hidden coarse copy of a grid mesh ((cols + 1) × (rows + 1) vertices, row-major per column) to raycast instead. */
function coarseProxy(mesh: THREE.Mesh, cols: number, rows: number, keep: (i: number) => boolean, stepI: number, stepR: number): void {
  const index: number[] = [];
  for (let i = 0; i + stepI <= cols; i += stepI) {
    if (!keep(i) || !keep(i + stepI)) continue;
    for (let r = 0; r + stepR <= rows; r += stepR) {
      const a = i * (rows + 1) + r;
      const b = a + stepR;
      const c = (i + stepI) * (rows + 1) + r;
      const e = c + stepR;
      index.push(a, b, c, b, e, c);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", mesh.geometry.getAttribute("position"));
  geo.setIndex(index);
  geo.computeBoundingSphere();
  const proxy = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  proxy.visible = false;
  mesh.add(proxy);
  proxyOf.set(mesh, proxy);
  ownerOf.set(proxy, mesh);
}

/** A column, a crail or a cradle piece: goes see-through while it stands between the camera and the rider. */
function fadeable(mesh: THREE.Mesh, glass?: THREE.Material): THREE.Mesh {
  shellMeshes.push(mesh);
  if (glass) glassOf.set(mesh, glass);
  return mesh;
}

/**
 * Fade whatever stands between the camera and the rider (the columns, the crail,
 * the pipe and cradle pieces), and only that: rays from the eye to the rider's
 * feet, middle and head; each fadeable mesh any of them passes through goes
 * see-through, so the rider's whole silhouette always shows.
 */
/**
 * Which fadeable pieces are see-through right now, one texel each (255 = faded), by slot: a piece's
 * slot is its place in shellMeshes + 1 (0 = not on a fadeable piece). Players' paint carries the slot
 * of what it was painted on (paintHostAt), and is left out (graffiti-paint.ts syncFade) while that piece is faded,
 * so no see-through column, cradle, tunnel or crail shows graffiti hanging in the air.
 */
export const FADE_SLOTS = 2048;
const fadedData = new Uint8Array(FADE_SLOTS);
let fadeVersion = 0;
/** Which slots are faded right now (1) and a counter that changes whenever one does. */
export function fadedSlots(): { slots: Uint8Array; version: number } {
  return { slots: fadedData, version: fadeVersion };
}
const slotOf = new Map<THREE.Mesh, number>();
const hostRay = new THREE.Raycaster();
hostRay.layers.enableAll();
const hostFrom = new THREE.Vector3();
const hostDir = new THREE.Vector3();
let hostReady = false;

function refreshRayTargets(): void {
  if (rayTargetsFor === shellMeshes.length) return;
  rayTargets = shellMeshes.map((m) => proxyOf.get(m) ?? m);
  rayTargetsFor = shellMeshes.length;
  slotOf.clear();
  shellMeshes.forEach((m, i) => slotOf.set(m, i + 1));
}

/** Slot of the fadeable piece whose surface is at p (normal n, three space), or 0 if none. */
export function paintHostAt(px: number, py: number, pz: number, nx: number, ny: number, nz: number): number {
  if (shellMeshes.length === 0) return 0;
  refreshRayTargets();
  if (!hostReady) {
    let root: THREE.Object3D = shellMeshes[0]!;
    while (root.parent) root = root.parent;
    root.updateMatrixWorld(true);
    hostReady = true;
  }
  hostDir.set(nx, ny, nz);
  if (hostDir.lengthSq() < 1e-8) return 0;
  hostDir.normalize();
  hostFrom.set(px, py, pz).addScaledVector(hostDir, 1);
  hostRay.set(hostFrom, hostDir.negate());
  hostRay.far = 2.2;
  const hit = hostRay.intersectObjects(rayTargets, false)[0];
  if (!hit) return 0;
  const mesh = ownerOf.get(hit.object) ?? (hit.object as THREE.Mesh);
  const slot = slotOf.get(mesh) ?? 0;
  return slot < FADE_SLOTS ? slot : 0;
}

export function updateShellOcclusion(eye: THREE.Vector3, rider: THREE.Vector3): void {
  const now = performance.now();
  // Across the view, level with the ground.
  across.set(rider.z - eye.z, 0, eye.x - rider.x);
  if (across.lengthSq() < 1e-6) across.set(1, 0, 0);
  across.normalize();
  refreshRayTargets();
  for (const side of RIDER_ACROSS) {
    for (const up of RIDER_UP) {
      rayTo.set(rider.x + across.x * side, rider.y + up, rider.z + across.z * side);
      rayDir.subVectors(rayTo, eye);
      const dist = rayDir.length();
      if (dist < 1e-3) continue;
      rayDir.divideScalar(dist);
      occlusionRay.set(eye, rayDir);
      occlusionRay.far = Math.max(0, dist - 3);
      for (const hit of occlusionRay.intersectObjects(rayTargets, false)) fadedUntil.set(ownerOf.get(hit.object) ?? (hit.object as THREE.Mesh), now + FADE_HOLD_MS);
    }
  }
  for (const mesh of shellMeshes) {
    if (!shellOwn.has(mesh)) shellOwn.set(mesh, mesh.material as THREE.Material);
    const fade = (fadedUntil.get(mesh) ?? 0) > now;
    if (fade === shellGlass.has(mesh)) continue;
    if (fade) shellGlass.add(mesh);
    else shellGlass.delete(mesh);
    mesh.material = fade ? (glassOf.get(mesh) ?? SHELL_GLASS) : shellOwn.get(mesh)!;
    mesh.layers.set(fade ? 1 : 0);
    const slot = slotOf.get(mesh) ?? 0;
    if (slot > 0 && slot < FADE_SLOTS) {
      fadedData[slot] = fade ? 1 : 0;
      fadeVersion += 1;
    }
  }
}

/** An arch through a spine (the crail): its vault, the hump of deck over it and the two faces round its mouths. */
function buildArch(sh: { ax: number; ay: number; bx: number; by: number; cz: number; r: number; bridge?: { lip: number; reach: number } }): THREE.Group {
  const g = new THREE.Group();
  const length = Math.hypot(sh.bx - sh.ax, sh.by - sh.ay);
  const ux = (sh.bx - sh.ax) / length;
  const uy = (sh.by - sh.ay) / length;
  // Across the arch (world x, y), and the arch's middle.
  const sx = -uy;
  const sy = ux;
  const mx = (sh.ax + sh.bx) / 2;
  const my = (sh.ay + sh.by) / 2;
  const lip = sh.bridge?.lip ?? 0;
  const reach = sh.bridge?.reach ?? 1;
  /** Top of the hump over the arch at world (x, y). */
  const hump = (x: number, y: number) => lip * (0.5 - 0.5 * Math.cos(Math.PI * clamp(1 - Math.hypot(x - mx, y - my) / reach, 0, 1)));
  const axis = new THREE.Vector3(ux, 0, uy);
  const up = new THREE.Vector3(0, 1, 0);
  const side = new THREE.Vector3().crossVectors(axis, up);
  // The vault: the upper half of the ring.
  const vault = new THREE.Mesh(new THREE.CylinderGeometry(sh.r, sh.r, length, 32, 1, true, -Math.PI / 2, Math.PI), SHELL_SOLID);
  vault.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(side, axis, up));
  vault.position.set(mx, sh.cz, my);
  vault.castShadow = true;
  vault.receiveShadow = true;
  g.add(vault);
  shellMeshes.push(vault);
  // The hump over it: a strip across the arch, rising and falling with the coping.
  const W = sh.r + 1.5;
  const across = 24;
  const along = 6;
  const positions: number[] = [];
  const indices: number[] = [];
  for (let a = 0; a <= along; a++) {
    for (let c = 0; c <= across; c++) {
      const t = (a / along) * length;
      const l = -W + (2 * W * c) / across;
      const x = sh.ax + ux * t + sx * l;
      const y = sh.ay + uy * t + sy * l;
      positions.push(x, Math.max(hump(x, y), sh.cz + Math.sqrt(Math.max(0, sh.r * sh.r - l * l)) + 0.6), y);
    }
  }
  for (let a = 0; a < along; a++) {
    for (let c = 0; c < across; c++) {
      const k = a * (across + 1) + c;
      indices.push(k, k + across + 1, k + 1, k + 1, k + across + 1, k + across + 2);
    }
  }
  const roofGeo = new THREE.BufferGeometry();
  roofGeo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  roofGeo.setIndex(indices);
  roofGeo.computeVertexNormals();
  const roof = new THREE.Mesh(roofGeo, SHELL_SOLID);
  roof.castShadow = true;
  roof.receiveShadow = true;
  g.add(roof);
  shellMeshes.push(roof);
  // The faces round both mouths: a wall up to the hump with the arch cut out of it.
  for (const [ex, ey] of [
    [sh.ax, sh.ay],
    [sh.bx, sh.by],
  ] as const) {
    const face = new THREE.Shape();
    // Local x runs along -side (see the basis below), so flip the lateral sign.
    const topAt = (l: number) => Math.max(hump(ex - sx * l, ey - sy * l), sh.cz + Math.sqrt(Math.max(0, sh.r * sh.r - l * l)) + 0.6);
    face.moveTo(-W, sh.cz - 2);
    face.lineTo(-sh.r, sh.cz - 2);
    face.lineTo(-sh.r, sh.cz);
    face.absarc(0, sh.cz, sh.r, Math.PI, 0, true);
    face.lineTo(sh.r, sh.cz - 2);
    face.lineTo(W, sh.cz - 2);
    for (let c = 0; c <= across; c++) {
      const l = W - (2 * W * c) / across;
      face.lineTo(l, topAt(l));
    }
    face.closePath();
    const mesh = new THREE.Mesh(new THREE.ShapeGeometry(face, 24), SHELL_SOLID);
    mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(side.clone().negate(), up, axis));
    mesh.position.set(ex, 0, ey);
    mesh.castShadow = true;
    g.add(mesh);
    shellMeshes.push(mesh);
  }
  return g;
}


/**
 * A cradle whose round mouth leans back: the ball behind the mouth's plane,
 * above the deck (the ground draws the ball's wall below it), inside and out,
 * and a flat lip round the mouth closing the shell. Built row by row so its
 * edges land exactly on the deck and on the mouth (no ragged triangles).
 */
function buildTiltedHood(sh: Extract<(typeof SHELLS)[number], { kind: "sphere" }>, thick: number, outside: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const rim = Math.sqrt(Math.max(0, sh.r * sh.r - sh.cz * sh.cz));
  const pl = hoodPlane(sh, rim);
  // World frame (x, y on the plan, z up). The cap is round the axis A pointing away from the mouth.
  const A = new THREE.Vector3(-pl.nx, -pl.ny, -pl.nz);
  const e1 = new THREE.Vector3().crossVectors(A, new THREE.Vector3(0, 0, 1)).normalize();
  const e2 = new THREE.Vector3().crossVectors(A, e1).normalize();
  const C = new THREE.Vector3(sh.cx, sh.cy, sh.cz);
  const PHI = 192;
  // Height over the ground (the bowl's wall at its sides, the fill behind it), a hair under so it tucks in.
  // Over the cradle's own floor that's the deck: below it the ground already draws the ball.
  const above = (p: THREE.Vector3) => p.z - (Math.hypot(p.x - sh.cx, p.y - sh.cy) < rim - 0.3 ? 0 : terrainAt(p.x, p.y)) + 0.4;
  // The outside never goes below the deck: where a bowl runs past its foot only the inside carries on down.
  const aboveDeck = (p: THREE.Vector3) =>
    Math.hypot(p.x - sh.cx, p.y - sh.cy) > rim && terrainAt(p.x, p.y) < -0.5 ? -1 : Math.min(above(p), p.z + 0.2);
  const ROWS = 40;
  const at = (radius: number, alpha: number, phi: number) =>
    C.clone()
      .addScaledVector(A, radius * Math.cos(alpha))
      .addScaledVector(e1, radius * Math.sin(alpha) * Math.cos(phi))
      .addScaledVector(e2, radius * Math.sin(alpha) * Math.sin(phi));
  for (const [radius, material, inner] of [
    [sh.r, SHELL_SOLID, true],
    [sh.r + thick, outside, false],
  ] as const) {
    // The inside runs down to the deck (or the bowl's wall beside it): the fill out behind stands over the
    // hollow in the heightfield, but the hollow is there.
    const ground = inner ? (p: THREE.Vector3) => p.z - Math.min(0, Math.hypot(p.x - sh.cx, p.y - sh.cy) < rim - 0.3 ? 0 : terrainAt(p.x, p.y)) + 0.4 : aboveDeck;
    const cap = Math.acos(clamp(-pl.k / radius, -1, 1));
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const valid: boolean[] = [];
    for (let i = 0; i <= PHI; i++) {
      const phi = (i / PHI) * Math.PI * 2;
      // The stretch of this meridian that's above the ground: it may come up out of it or go down into
      // it (or both), depending which way it runs, so find where it's above and trim both ends there.
      const z = (alpha: number) => ground(at(radius, alpha, phi));
      const SCAN = 240;
      let first = -1;
      let last = -1;
      for (let k = 0; k <= SCAN; k++) {
        if (z((cap * k) / SCAN) >= 0) {
          if (first < 0) first = k;
          last = k;
        } else if (first >= 0) break;
      }
      valid.push(first >= 0 && last > first);
      const refine = (inside: number, outside: number) => {
        let a0 = inside;
        let a1 = outside;
        for (let it = 0; it < 30; it++) {
          const m = (a0 + a1) / 2;
          if (z(m) >= 0) a0 = m;
          else a1 = m;
        }
        return a0;
      };
      const lo = first <= 0 ? 0 : refine((cap * first) / SCAN, (cap * (first - 1)) / SCAN);
      const hi = last < 0 || last >= SCAN ? cap : refine((cap * last) / SCAN, (cap * (last + 1)) / SCAN);
      for (let r = 0; r <= ROWS; r++) {
        const alpha = lo + ((hi - lo) * r) / ROWS;
        const p = at(radius, alpha, phi);
        positions.push(p.x, p.z, p.y);
        uvs.push(i / PHI, r / ROWS);
      }
    }
    for (let i = 0; i < PHI; i++) {
      // A meridian entirely under the deck has nothing to draw.
      if (!valid[i] || !valid[i + 1]) continue;
      for (let r = 0; r < ROWS; r++) {
        const a = i * (ROWS + 1) + r;
        const b = a + 1;
        const c = a + ROWS + 1;
        const e = c + 1;
        indices.push(a, b, c, b, e, c);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, material);
    // Its own curve shades it: a shadow of the hood inside itself only comes out as blocky steps.
    // It still takes the park's shadows, like the rest of the concrete.
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    g.add(mesh);
    shellMeshes.push(mesh);
    // (raycast a 24 × 8 version of it instead: see proxyOf)
    coarseProxy(mesh, PHI, ROWS, (i) => valid[i] ?? false, 8, 5);
  }
  // The lip: a flat ring in the mouth's plane between the shell's inside and outside, cut off at the deck.
  const n = new THREE.Vector3(pl.nx, pl.ny, pl.nz);
  const centre = C.clone().addScaledVector(n, pl.k);
  const u1 = new THREE.Vector3().crossVectors(n, new THREE.Vector3(0, 0, 1)).normalize();
  const u2 = new THREE.Vector3().crossVectors(n, u1).normalize();
  const ri = Math.sqrt(Math.max(0, sh.r * sh.r - pl.k * pl.k));
  const ro = Math.sqrt(Math.max(0, (sh.r + thick) ** 2 - pl.k * pl.k));
  const lipPos: number[] = [];
  const lipIdx: number[] = [];
  const lipOk: boolean[] = [];
  const SEG = 192;
  for (let i = 0; i <= SEG; i++) {
    const psi = (i / SEG) * Math.PI * 2;
    const dir = u1.clone().multiplyScalar(Math.cos(psi)).addScaledVector(u2, Math.sin(psi));
    let pi = centre.clone().addScaledVector(dir, ri);
    let po = centre.clone().addScaledVector(dir, ro);
    // Under the deck: pull that end in to where it comes up through it (both under: nothing here).
    // (The lip is the mouth's edge, which ends at the deck; below it the ball runs on into the bowl.)
    const hi = pi.z;
    const ho = po.z;
    lipOk.push(hi > 0 || ho > 0);
    if (hi < 0 && ho >= 0) pi = pi.clone().lerp(po, -hi / (ho - hi));
    else if (ho < 0 && hi >= 0) po = po.clone().lerp(pi, -ho / (hi - ho));
    lipPos.push(pi.x, pi.z, pi.y, po.x, po.z, po.y);
  }
  for (let i = 0; i < SEG; i++) {
    if (!lipOk[i] || !lipOk[i + 1]) continue;
    const a = i * 2;
    lipIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  const lipGeo = new THREE.BufferGeometry();
  lipGeo.setAttribute("position", new THREE.Float32BufferAttribute(lipPos, 3));
  lipGeo.setIndex(lipIdx);
  lipGeo.computeVertexNormals();
  const lip = new THREE.Mesh(lipGeo, SHELL_SOLID);
  g.add(lip);
  shellMeshes.push(lip);
  return g;
}

/** Full pipes (the part above the floor; the ground draws the bottom) and cradle hoods, inside and out. */
function buildShells(): THREE.Group {
  const g = new THREE.Group();
  // The same concrete as the ground: its texture (tiled at the ground's scale), the bowls' tone inside
  // and the deck's outside.
  const skin = concreteTile();
  const solid = SHELL_SOLID as THREE.Material & { map: THREE.Texture | null };
  solid.map = skin;
  solid.needsUpdate = true;
  const outside = toonMaterial(GROUND_DECK.getHex(), { side: THREE.DoubleSide, map: skin });
  const THICK = 3;
  for (const sh of SHELLS) {
    if (sh.kind === "pipe" && sh.bridge) {
      g.add(buildArch(sh));
      continue;
    }
    if (sh.kind === "pipe") {
      // Angle (from straight up) where the ring meets the deck.
      const reach = Math.acos(clamp(-sh.cz / sh.r, -1, 1));
      const length = Math.hypot(sh.bx - sh.ax, sh.by - sh.ay);
      const axis = new THREE.Vector3((sh.bx - sh.ax) / length, 0, (sh.by - sh.ay) / length);
      const up = new THREE.Vector3(0, 1, 0);
      const side = new THREE.Vector3().crossVectors(axis, up);
      const basis = new THREE.Matrix4().makeBasis(side, axis, up);
      const centre = new THREE.Vector3((sh.ax + sh.bx) / 2, sh.cz, (sh.ay + sh.by) / 2);
      for (const [radius, material] of [
        [sh.r, SHELL_SOLID],
        [sh.r + THICK, outside],
      ] as const) {
        const geo = new THREE.CylinderGeometry(radius, radius, length, 48, 1, true, -reach, reach * 2);
        // Cylinder axis (local y) along the tube, theta 0 (local +z) pointing up.
        const shell = new THREE.Mesh(geo, material);
        shell.quaternion.setFromRotationMatrix(basis);
        shell.position.copy(centre);
        shell.castShadow = true;
        shell.receiveShadow = true;
        g.add(shell);
        shellMeshes.push(shell);
      }
      // Lips at both mouths.
      for (const [x, y] of [
        [sh.ax, sh.ay],
        [sh.bx, sh.by],
      ] as const) {
        const ring = new THREE.Mesh(new THREE.RingGeometry(sh.r, sh.r + THICK, 48, 1, Math.PI / 2 - reach, reach * 2), SHELL_SOLID);
        ring.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(side.clone().negate(), up, axis));
        ring.position.set(x, sh.cz, y);
        g.add(ring);
        shellMeshes.push(ring);
      }
    } else if (sh.tilt !== undefined) {
      g.add(buildTiltedHood(sh, THICK, outside));
    } else {
      // The hood: the ball's surface above its centre, facing (dx, dy).
      const a = Math.atan2(sh.dy, sh.dx);
      for (const [radius, material] of [
        [sh.r, SHELL_SOLID],
        [sh.r + THICK, outside],
      ] as const) {
        // From its top down to where the ball meets the deck (the ground draws the rest).
        const thetaStart = Math.PI / 2 - sh.top;
        const thetaDeck = Math.acos(clamp(-sh.cz / sh.r, -1, 1));
        const geo = new THREE.SphereGeometry(radius, 40, 20, Math.PI - a - sh.spread, sh.spread * 2, thetaStart, thetaDeck - thetaStart);
        const hood = new THREE.Mesh(geo, material);
        hood.position.set(sh.cx, sh.cz, sh.cy);
        hood.castShadow = true;
        hood.receiveShadow = true;
        g.add(hood);
        shellMeshes.push(hood);
      }
    }
  }
  // Their texture laid on by position, like the ground's, so the concrete runs on without a change of scale.
  g.updateMatrixWorld(true);
  g.traverse((o: THREE.Object3D) => {
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh && (mesh.material === SHELL_SOLID || mesh.material === outside)) worldUVs(mesh);
  });
  return g;
}

/** World units one repeat of the shells' concrete covers (the ground's texture is about this dense). */
const CONCRETE_REPEAT = 324;

/** A tile of the ground's concrete, repeating. */
function concreteTile(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d")!;
  // The old blotched tile's average tone.
  paintConcrete(ctx, 0, 0, 512, 512, mulberry32(0x6e0e), "#e9e8e4");
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.needsUpdate = true;
  return t;
}

/**
 * Texture coordinates from where each vertex is in the world, projected along the axis its surface
 * faces most (box mapping): the same scale everywhere, whatever the shape's own coordinates are.
 */
function worldUVs(mesh: THREE.Mesh): void {
  const geo = mesh.geometry as THREE.BufferGeometry;
  if (!geo.getAttribute("normal")) geo.computeVertexNormals();
  const pos = geo.getAttribute("position");
  const nor = geo.getAttribute("normal");
  const normalMatrix = new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld);
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();
  const uv: number[] = [];
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
    n.fromBufferAttribute(nor, i).applyMatrix3(normalMatrix);
    const ax = Math.abs(n.x);
    const ay = Math.abs(n.y);
    const az = Math.abs(n.z);
    if (ay >= ax && ay >= az) uv.push(p.x / CONCRETE_REPEAT, p.z / CONCRETE_REPEAT);
    else if (ax >= az) uv.push(p.z / CONCRETE_REPEAT, p.y / CONCRETE_REPEAT);
    else uv.push(p.x / CONCRETE_REPEAT, p.y / CONCRETE_REPEAT);
  }
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
}

/**
 * The park's walls: glazing over the fence along both long sides, hung on
 * steel lattice towers, and the steel truss (footbridge) crossing over the
 * beginner zone.
 */
function underpassWalls(): THREE.Group {
  const g = new THREE.Group();
  const glass = toonMaterial(0xcfe8f6, { transparent: true, opacity: 0.25, side: THREE.DoubleSide });
  // (no depth: what's seen through it is what's out there, so the blur outside the park reaches it)
  glass.depthWrite = false;
  const steel: Piece[] = [];
  const dark: Piece[] = [];
  const TOP = 108;
  // Glazing only on the straight side; the other edge of the park follows the street.
  for (const y of [8]) {
    const pane = noInk(new THREE.Mesh(new THREE.PlaneGeometry(WORLD_W, TOP - 36), glass));
    pane.position.set(WORLD_W / 2, (TOP + 36) / 2, y);
    g.add(pane);
    // Mullions and transoms.
    for (let x = 0; x <= WORLD_W; x += 30) steel.push({ cx: x, cy: y, cz: (TOP + 36) / 2, sx: 1.2, sy: 1.2, sz: TOP - 36 });
    for (let z = 36; z <= TOP; z += 18) steel.push({ cx: WORLD_W / 2, cy: y, cz: z, sx: WORLD_W, sy: 1.2, sz: 1.2 });
    // Lattice towers on the inside face: two rods and zigzag braces.
    const side = y < WORLD_H / 2 ? 1 : -1;
    for (let x = 75; x < WORLD_W; x += 150) {
      for (const dx of [-3, 3]) steel.push({ cx: x + dx, cy: y + side * 5, cz: TOP / 2, sx: 1, sy: 1, sz: TOP });
      for (let z = 6; z < TOP - 6; z += 12) steel.push({ cx: x, cy: y + side * 5, cz: z + 6, sx: 13.4, sy: 0.8, sz: 0.8, tilt: z % 24 === 6 ? 1.11 : -1.11 });
    }
  }
  // Entrepisos: steel mezzanines on through-trusses.
  for (const e of ENTREPISOS) g.add(buildEntrepiso(e));
  g.add(pieces(steel, basic(0x9aa2a8)));
  g.add(pieces(dark, basic(0x6e7478)));
  return g;
}

/**
 * A mezzanine like Villa Luro's: a see-through steel grating deck, Warren
 * through-trusses along its four edges (grey steel), cross beams under it, and
 * switchback stairs with railings.
 */
function buildEntrepiso(e: (typeof ENTREPISOS)[number]): THREE.Group {
  const g = new THREE.Group();
  const truss: Piece[] = [];
  const chord: Piece[] = [];
  const grey: Piece[] = [];
  const DEPTH = 18;
  const PANEL = 13;
  /** A straight member from (ax, ay, az) to (bx, by, bz), `t` thick. */
  const member = (list: Piece[], ax: number, ay: number, az: number, bx: number, by: number, bz: number, t: number) => {
    const flat = Math.hypot(bx - ax, by - ay);
    list.push({ cx: (ax + bx) / 2, cy: (ay + by) / 2, cz: (az + bz) / 2, sx: Math.hypot(flat, bz - az), sy: t, sz: t, yaw: Math.atan2(by - ay, bx - ax), tilt: Math.atan2(bz - az, flat) });
  };
  const z0 = e.z;
  const z1 = e.z + DEPTH;
  const corners = [
    [e.x0, e.y0],
    [e.x1, e.y0],
    [e.x1, e.y1],
    [e.x0, e.y1],
  ] as const;
  corners.forEach(([ax, ay], i) => {
    const [bx, by] = corners[(i + 1) % 4]!;
    const len = Math.hypot(bx - ax, by - ay);
    const panels = Math.max(1, Math.round(len / PANEL));
    member(chord, ax, ay, z0, bx, by, z0, 2.2);
    member(chord, ax, ay, z1, bx, by, z1, 2.2);
    for (let k = 0; k <= panels; k++) {
      const t0 = k / panels;
      const x0 = ax + (bx - ax) * t0;
      const y0 = ay + (by - ay) * t0;
      member(truss, x0, y0, z0, x0, y0, z1, 1.4);
      if (k === panels) break;
      const t1 = (k + 1) / panels;
      const x1 = ax + (bx - ax) * t1;
      const y1 = ay + (by - ay) * t1;
      // Warren diagonals, alternating.
      if (k % 2 === 0) member(truss, x0, y0, z0, x1, y1, z1, 1.2);
      else member(truss, x0, y0, z1, x1, y1, z0, 1.2);
    }
  });
  // Cross beams under the deck.
  for (let x = e.x0; x <= e.x1 + 0.1; x += PANEL) member(grey, x, e.y0, z0 - 1.5, x, e.y1, z0 - 1.5, 1.8);
  // Stairs: steps, stringers and handrails; a landing between flights.
  for (const f of e.stairs ?? []) {
    const len = Math.hypot(f.bx - f.ax, f.by - f.ay);
    const ux = (f.bx - f.ax) / len;
    const uy = (f.by - f.ay) / len;
    const nx = -uy * (f.width / 2);
    const ny = ux * (f.width / 2);
    const steps = Math.max(4, Math.round((f.zb - f.za) / 1.8));
    for (let k = 0; k < steps; k++) {
      const t = (k + 0.5) / steps;
      grey.push({ cx: f.ax + (f.bx - f.ax) * t, cy: f.ay + (f.by - f.ay) * t, cz: f.za + ((f.zb - f.za) * (k + 1)) / steps - 0.4, sx: len / steps, sy: f.width, sz: 0.8, yaw: Math.atan2(uy, ux) });
    }
    for (const side of [-1, 1]) {
      member(truss, f.ax + nx * side, f.ay + ny * side, f.za, f.bx + nx * side, f.by + ny * side, f.zb, 1.2);
      member(chord, f.ax + nx * side, f.ay + ny * side, f.za + 7, f.bx + nx * side, f.by + ny * side, f.zb + 7, 0.8);
      // Posts holding the flight up.
      for (const t of [0.15, 0.55, 0.95]) {
        const x = f.ax + (f.bx - f.ax) * t + nx * side;
        const y = f.ay + (f.by - f.ay) * t + ny * side;
        const top = f.za + (f.zb - f.za) * t;
        if (top > 1) truss.push({ cx: x, cy: y, cz: top / 2, sx: 1.2, sy: 1.2, sz: top });
      }
    }
  }
  // Landings where one flight ends and the next begins.
  const flights = e.stairs ?? [];
  for (let i = 1; i < flights.length; i++) {
    const a = flights[i - 1]!;
    const b = flights[i]!;
    const x0 = Math.min(a.bx, b.ax) - 5;
    const x1 = Math.max(a.bx, b.ax) + 5;
    const y0 = Math.min(a.by, b.ay) - b.width / 2;
    const y1 = Math.max(a.by, b.ay) + b.width / 2;
    grey.push({ cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, cz: b.za - 0.4, sx: x1 - x0, sy: y1 - y0, sz: 0.8 });
  }
  // Grey steel, like the fence's posts.
  g.add(pieces(truss, toonMaterial(0x8e959f)));
  g.add(pieces(chord, toonMaterial(0x7c838c)));
  g.add(pieces(grey, toonMaterial(0x8d939b)));
  // The grating deck: see-through, so the pool under it stays visible from above.
  const deck = noInk(block(e.x0, e.y0, e.x1, e.y1, z0 - 0.4, z0 + 0.4, toonMaterial(0x9aa3ad, { transparent: true, opacity: 0.42, side: THREE.DoubleSide })));
  g.add(deck);
  g.traverse((o: THREE.Object3D) => {
    o.castShadow = true;
  });
  deck.castShadow = false;
  return g;
}

/** Highway deck and its beams over the Villa Luro park, and city blocks around it. */
function underpassScenery(): THREE.Group {
  const g = new THREE.Group();
  // The highway deck is cut away: the high camera looks down into the park from above it.
  const rand = mulberry32(0x5e5);
  const facades = [0xf2ece0, 0x9fd0f0, 0xe8b89a, 0xd8e4ee, 0xf0d8a0];
  const ring = 420;
  const place = (cx: number, cy: number, w: number, d: number) => {
    const h = 150 + Math.floor(rand() * 6) * 50;
    const material = toonMaterial(facades[Math.floor(rand() * facades.length)] ?? 0xf2ece0);
    g.add(block(cx - w / 2, cy - d / 2, cx + w / 2, cy + d / 2, 0, h, material));
  };
  for (let x = -ring * 0.5; x < WORLD_W + ring * 0.5; ) {
    const w = 90 + Math.floor(rand() * 4) * 30;
    place(x + w / 2, -ring, w, 80);
    place(x + w / 2, WORLD_H + ring, w, 80);
    x += w + 30 + rand() * 40;
  }
  for (let y = -ring * 0.3; y < WORLD_H + ring * 0.3; ) {
    const d = 90 + Math.floor(rand() * 4) * 30;
    place(-ring, y + d / 2, 80, d);
    place(WORLD_W + ring, y + d / 2, 80, d);
    y += d + 30 + rand() * 40;
  }
  return g;
}

/**
 * Round the park, between it and the buildings: trees and street lamps on the pavements, and clouds
 * in the sky (the world outside is blurred while you play: toon.ts, the park mask). One mesh per
 * material, so it's a handful of draws.
 */
function outskirts(): THREE.Group {
  const g = new THREE.Group();
  const rand = mulberry32(0x7ee5);
  const trunks: THREE.BufferGeometry[] = [];
  const leaves: THREE.BufferGeometry[] = [];
  const poles: THREE.BufferGeometry[] = [];
  const heads: THREE.BufferGeometry[] = [];
  const at = (geo: THREE.BufferGeometry, x: number, z: number, y: number, sx = 1, sy = 1, sz = 1, yaw = 0) =>
    geo.scale(sx, sy, sz).rotateY(yaw).translate(x, z, y);
  const tree = (x: number, y: number) => {
    const h = 55 + rand() * 35;
    trunks.push(at(new THREE.CylinderGeometry(2.2, 3, h * 0.55, 6), x, (h * 0.55) / 2, y));
    const blobs = 2 + Math.floor(rand() * 2);
    for (let i = 0; i < blobs; i++) {
      const r = h * (0.28 + rand() * 0.1);
      leaves.push(at(new THREE.IcosahedronGeometry(r, 1), x + (rand() - 0.5) * r * 0.9, h * 0.62 + i * r * 0.45, y + (rand() - 0.5) * r * 0.9));
    }
  };
  const lamp = (x: number, y: number, yaw: number) => {
    const H = 90;
    poles.push(at(new THREE.CylinderGeometry(1, 1.4, H, 6), x, H / 2, y));
    // The arm out over the street, and the lamp at its end.
    poles.push(at(new THREE.BoxGeometry(22, 1.4, 1.4), x, H - 1, y, 1, 1, 1, yaw).translate(Math.cos(yaw) * 10, 0, -Math.sin(yaw) * 10));
    heads.push(at(new THREE.BoxGeometry(9, 2.5, 4), x + Math.cos(yaw) * 21, H - 2.5, y - Math.sin(yaw) * 21, 1, 1, 1, yaw));
  };
  // The pavements all round, just outside the park's block, and the rows of trees further out.
  const sides: { from: [number, number]; to: [number, number]; out: [number, number] }[] = [
    { from: [-60, -40], to: [WORLD_W + 60, -40], out: [0, -1] },
    { from: [-60, WORLD_H + 40], to: [WORLD_W + 60, WORLD_H + 40], out: [0, 1] },
    { from: [-40, -60], to: [-40, WORLD_H + 60], out: [-1, 0] },
    { from: [WORLD_W + 40, -60], to: [WORLD_W + 40, WORLD_H + 60], out: [1, 0] },
  ];
  for (const side of sides) {
    const [ax, ay] = side.from;
    const [bx, by] = side.to;
    const len = Math.hypot(bx - ax, by - ay);
    const [ox, oy] = side.out;
    // (the arm points out over the street, away from the park)
    const yaw = Math.atan2(-oy, ox);
    for (let d = 40; d < len; d += 140) lamp(ax + ((bx - ax) * d) / len, ay + ((by - ay) * d) / len, yaw);
    for (const row of [70, 250]) {
      for (let d = 20 + rand() * 40; d < len; d += 55 + rand() * 50) {
        const off = row + (rand() - 0.5) * 30;
        tree(ax + ((bx - ax) * d) / len + ox * off, ay + ((by - ay) * d) / len + oy * off);
      }
    }
  }
  const merged = (list: THREE.BufferGeometry[], material: THREE.Material) => {
    const geo = mergeGeometries(list.map((x) => (x.index ? x.toNonIndexed() : x)), false);
    list.forEach((x) => x.dispose());
    const mesh = new THREE.Mesh(geo!, material);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    return mesh;
  };
  g.add(merged(trunks, toonMaterial(0x7a5a3e)));
  g.add(merged(leaves, toonMaterial(0x6cae5a)));
  g.add(merged(poles, toonMaterial(0x5a5e66)));
  g.add(merged(heads, new THREE.MeshBasicMaterial({ color: 0xfff1c8 })));
  // Clouds: puffs of white, high up and far out (no fog on them: they're the sky).
  const puffs: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + rand() * 0.3;
    const dist = 1300 + rand() * 900;
    const cx = WORLD_W / 2 + Math.cos(a) * dist;
    const cy = WORLD_H / 2 + Math.sin(a) * dist;
    const cz = 700 + rand() * 400;
    const n = 4 + Math.floor(rand() * 3);
    for (let k = 0; k < n; k++) {
      const r = 50 + rand() * 50;
      puffs.push(at(new THREE.IcosahedronGeometry(r, 1), cx + (k - n / 2) * r * 0.9, cz + rand() * r * 0.4, cy + (rand() - 0.5) * r, 1, 0.6, 1));
    }
  }
  g.add(noInk(merged(puffs, new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false }))));
  return g;
}

/** The highway over the park: its deck's underside and beams. Only shown from the low chase cam (the high one looks down through it). */
const ceiling = new THREE.Group();
export function setCeilingVisible(on: boolean): void {
  ceiling.visible = on;
}
function buildCeiling(): THREE.Group {
  const Z = 115;
  const under = toonMaterial(0xb9b8b4);
  const beam = toonMaterial(0xa9a8a4);
  const X0 = -900;
  const X1 = WORLD_W + 900;
  // Across, the highway ends where the park does (the photos: its edges right over the fence, sky
  // past them): game y 16 to 544, 35 m.
  const Y0 = 16;
  const Y1 = 544;
  // The deck slab, and its edge beams (a deeper fascia along each side).
  ceiling.add(block(X0, Y0, X1, Y1, Z + 4, Z + 14, under));
  ceiling.add(block(X0, Y0, X1, Y0 + 7, Z - 8, Z + 18, beam));
  ceiling.add(block(X0, Y1 - 7, X1, Y1, Z - 8, Z + 18, beam));
  const list: Piece[] = [];
  // Longitudinal girders along the highway, and diaphragms across them.
  for (let y = Y0 + 36; y < Y1 - 20; y += 70) list.push({ cx: (X0 + X1) / 2, cy: y, cz: Z - 2, sx: X1 - X0, sy: 9, sz: 12 });
  for (let x = X0; x < X1; x += 160) list.push({ cx: x, cy: (Y0 + Y1) / 2, cz: Z + 1, sx: 10, sy: Y1 - Y0, sz: 6 });
  ceiling.add(pieces(list, beam));
  // Never in the sun's way: under a highway the light comes in from the sides.
  ceiling.traverse((o: THREE.Object3D) => {
    o.castShadow = false;
    o.receiveShadow = false;
  });
  ceiling.visible = false;
  return ceiling;
}

export function buildScenery(): THREE.Group {
  const g = underpassScenery();
  if (THEME === "underpass") {
    g.add(outskirts());
    g.add(underpassWalls());
    g.add(buildCeiling());
  }
  const paint = buildFloorPaint();
  if (paint) g.add(paint);
  if (SHELLS.length > 0) g.add(buildShells());
  return g;
}

/** Sky / room colour and the fog that stands in for the old depth haze. */
export const ATMOSPHERE =
  THEME === "kitchen"
    ? { background: 0xeee4d0, fog: 0xeee4d0, near: 420, far: 1700 }
    : { background: 0x9fd4f3, fog: 0xc8e6f6, near: 1100, far: 3200 };


/**
 * The park's lights for the night: lamps hung under the highway, each a warm
 * pool of light on the concrete. Hidden in the day.
 */
export function buildParkLamps(): THREE.Group {
  const g = new THREE.Group();
  if (THEME !== "underpass") return g;
  const spots = ([
    [150, 170],
    [330, 390],
    [520, 180],
    [700, 400],
    [880, 190],
    [1060, 390],
    [1220, 230],
  ] as [number, number][]).map(([x, y]): [number, number] => [x + 15, y + 15]); // (the park moved 15 in when it grew a metre)
  const fixture = new THREE.MeshBasicMaterial({ color: 0xfff1c8 });
  const housing = toonMaterial(0x5a5e66);
  for (const [x, y] of spots) {
    const light = new THREE.PointLight(0xffdca8, Math.PI * 0.62, 320, 0);
    light.position.set(x, 98, y);
    g.add(light);
    g.add(block(x - 7, y - 2.5, x + 7, y + 2.5, 100, 103, housing));
    g.add(block(x - 6, y - 1.8, x + 6, y + 1.8, 99.4, 100, fixture));
    // Hanger up to the deck.
    g.add(block(x - 0.5, y - 0.5, x + 0.5, y + 0.5, 103, 115, housing));
  }
  g.visible = false;
  return g;
}
