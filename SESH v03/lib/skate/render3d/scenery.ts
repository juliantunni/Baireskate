import { RIDER_SIZE } from "./rider-size";
import * as THREE from "three";
import { mergeGeometries, toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { MESH_CLIFF } from "../free-mesh";
import { clamp, mulberry32 } from "../math";
import { CONCRETE_HUBBA_W, ENTREPISOS, GRIND_LINES, MESH_RIM, OBSTACLES, OUTSIDE, RAILS, SHELLS, THEME, WORLD_H, WORLD_W, dugAt, heightAt, hoodPlane, lobeDistance, moundExtent, outsideBy, quadDistance, VERT_LIP, obstacleFloor, obstacleHeight, pipeInset, poolOutlines, terrainAt } from "../world";
import { obstacleQuads } from "../render/obstacle-mesh";
import { GROUND_MARGIN } from "../render/park-art";
import { ACTIVE_MAP } from "../maps";
import type { FreeMesh, Obstacle, Rail, Material as SurfaceMaterial } from "../maps/types";
import { PLAIN_CELL, WHITE_CELL, cellUV, drawPiece, drawTag, graffitiAtlas, paintConcrete } from "./graffiti";
import { mergeStatic } from "./merge-static";
import { concreteGrain } from "./concrete-grain";
import { inkCutout, noInk, toonMaterial } from "./toon";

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
const HUBBA_TONE = THEME === "plaza" ? 0x98938c : 0x8e8c88;
/** In a park from Blender every obstacle's concrete is the floor's own tone (GROUND_DECK as it ends up drawn, measured on screen: each has its own texture). */
const PARK_TONE = 0xc7c4bf;
const GROUND_OUT = new THREE.Color(0xaeadb3);
/** Ground grid spacing inside the park (world units; 3 is 20 cm). */
const GROUND_STEP = 3;
const isConcreteMap = THEME !== "kitchen";
/** How much of the bowls' darker grey the floor takes at this height. */
const poolShade = (h: number): number => clamp(-h / 10, 0, 1);
/** In a park from Blender what rises off the floor takes that grey where it slopes, or ramps vanish into the floor: how much at this slope (a wall, past riding, none: the light tells it apart). */
const slopeShade = (slope: number): number => (THEME === "plaza" && slope < MESH_CLIFF ? clamp(slope / 0.7, 0, 1) : 0);
const SLOPE_GREY = new THREE.Color(GROUND_POOL.r / GROUND_DECK.r, GROUND_POOL.g / GROUND_DECK.g, GROUND_POOL.b / GROUND_DECK.b);
/** The floor's colour at a point. */
function groundTint(tint: THREE.Color, x: number, y: number, h: number): THREE.Color {
  let shade = poolShade(h);
  if (THEME === "plaza" && h > 0.1) shade = slopeShade(Math.hypot(terrainAt(x + 1, y) - terrainAt(x - 1, y), terrainAt(x, y + 1) - terrainAt(x, y - 1)) / 2);
  return tint.copy(GROUND_DECK).lerp(GROUND_POOL, shade);
}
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
  texture.wrapS = texture.wrapT = THREE.MirroredRepeatWrapping;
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
          groundTint(tint, x, y, h);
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
  /** The ball's radius (its inside). */
  r: number;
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
        r: b.R,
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
        // The fill's inner edge, where it tapers down the ball's sides, would stick through the shell into
        // the cradle: it's drawn tucked inside the shell's thickness instead.
        const inShell = z.r + 1.5;
        const reach = Math.sqrt(Math.max(0, inShell * inShell - (h - z.cz) ** 2));
        const k = h > 0.5 && d >= z.meet - 0.01 && d < reach ? reach / d : 1;
        out.positions.push(z.cx + Math.cos(a) * d * k, h, z.cy + Math.sin(a) * d * k);
        out.uvs.push(clamp(x / WORLD_W, 0, 1), clamp(y / WORLD_H, 0, 1));
        groundTint(tint, x, y, h);
        if (!isConcreteMap) tint.setHex(0xe8cba0);
        out.colors.push(tint.r, tint.g, tint.b);
      }
    }
    // The fill standing up where the shell is (the shell draws that). What runs flat under it stays: left
    // out, it opened holes at the mouth's feet.
    const underShell = (i: number, j: number) => {
      const h = out.positions[(start - base + i * n + j) * 3 + 1] ?? 0;
      // (low down, the fill can stand outside the ball: it buries the shell's foot, and that's what shows)
      const buries = h < z.cz && Math.hypot(radii[j] ?? 0, h - z.cz) > z.r + 0.3;
      return h > 2 && !buries;
    };
    for (let i = 0; i < segs; i++) {
      const mid = ((i + 0.5) / segs) * Math.PI * 2;
      const ux = Math.cos(mid);
      const uy = Math.sin(mid);
      // Is the hood's shell standing on the deck here (its outside's foot behind the mouth's plane)?
      const hood = ux * z.foot * z.plane.nx + uy * z.foot * z.plane.ny + (0.5 - z.cz) * z.plane.nz < z.plane.k;
      for (let j = 0; j < n - 1; j++) {
        const ra = radii[j] ?? 0;
        const rb = radii[j + 1] ?? 0;
        if (hood && ra >= z.rim - 0.05 && rb <= z.meet + 0.01 && (underShell(i, j) || underShell(i, j + 1) || underShell(i + 1, j) || underShell(i + 1, j + 1))) continue;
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
        groundTint(tint, p.x, p.y, h);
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

/** How far the grid still runs in under a round patch (at 0.02 a crack showed between the two, in black dots). */
const TRIM_LAP = 0.06;

/**
 * Cuts the grid's triangles along round patches' edges and drops what's inside (`indices` is rewritten).
 * Returns the new vertices along the cuts, numbered on from the grid's own.
 */
function trimToCircles(
  indices: number[],
  grid: { positions: Float32Array; colors: Float32Array; uvs: Float32Array },
  circles: readonly { cx: number; cy: number; r: number }[],
): Omit<MeshData, "indices"> {
  const added: Omit<MeshData, "indices"> = { positions: [], colors: [], uvs: [] };
  const first = grid.positions.length / 3;
  const read = (own: Float32Array, more: number[], size: number, i: number, k: number) => (i < first ? own[i * size + k]! : more[(i - first) * size + k]!);
  const px = (i: number) => read(grid.positions, added.positions, 3, i, 0);
  const py = (i: number) => read(grid.positions, added.positions, 3, i, 2);
  for (const c of circles) {
    const r = c.r - TRIM_LAP;
    const gap = (i: number) => Math.hypot(px(i) - c.cx, py(i) - c.cy) - r;
    const cuts = new Map<string, number>();
    /** Where the side from a (outside) to b (inside) crosses the edge. */
    const cut = (a: number, b: number): number => {
      const key = `${a},${b}`;
      const known = cuts.get(key);
      if (known !== undefined) return known;
      let lo = 0;
      let hi = 1;
      for (let n = 0; n < 24; n++) {
        const t = (lo + hi) / 2;
        if (Math.hypot(px(a) + (px(b) - px(a)) * t - c.cx, py(a) + (py(b) - py(a)) * t - c.cy) > r) lo = t;
        else hi = t;
      }
      const x = px(a) + (px(b) - px(a)) * lo;
      const y = py(a) + (py(b) - py(a)) * lo;
      const id = first + added.positions.length / 3;
      added.positions.push(x, terrainAt(x, y), y);
      for (let k = 0; k < 3; k++) added.colors.push(read(grid.colors, added.colors, 3, a, k) * (1 - lo) + read(grid.colors, added.colors, 3, b, k) * lo);
      for (let k = 0; k < 2; k++) added.uvs.push(read(grid.uvs, added.uvs, 2, a, k) * (1 - lo) + read(grid.uvs, added.uvs, 2, b, k) * lo);
      cuts.set(key, id);
      return id;
    };
    let kept = 0;
    const more: number[] = [];
    const keep = (a: number, b: number, d: number) => {
      indices[kept++] = a;
      indices[kept++] = b;
      indices[kept++] = d;
    };
    const count = indices.length;
    for (let t = 0; t < count; t += 3) {
      const tri = [indices[t]!, indices[t + 1]!, indices[t + 2]!];
      const out = tri.map((i) => gap(i) >= 0);
      const n = out.filter(Boolean).length;
      if (n === 3) keep(tri[0]!, tri[1]!, tri[2]!);
      else if (n === 1) {
        const k = out.indexOf(true);
        const a = tri[k]!;
        keep(a, cut(a, tri[(k + 1) % 3]!), cut(a, tri[(k + 2) % 3]!));
      } else if (n === 2) {
        const k = out.indexOf(false);
        const inside = tri[k]!;
        const a = tri[(k + 1) % 3]!;
        const b = tri[(k + 2) % 3]!;
        const ca = cut(a, inside);
        const cb = cut(b, inside);
        keep(a, b, cb);
        more.push(a, cb, ca);
      }
    }
    indices.length = kept;
    for (const i of more) indices.push(i);
  }
  return added;
}

/** The floor never faces down: a flat triangle folded over by a snapped or tucked-in vertex is turned back (walls are left be). */
function faceUp(indices: number[], p: Float32Array): void {
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t]! * 3, b = indices[t + 1]! * 3, c = indices[t + 2]! * 3;
    const ux = p[b]! - p[a]!, uy = p[b + 1]! - p[a + 1]!, uz = p[b + 2]! - p[a + 2]!;
    const vx = p[c]! - p[a]!, vy = p[c + 1]! - p[a + 1]!, vz = p[c + 2]! - p[a + 2]!;
    const up = uz * vx - ux * vz;
    if (up >= 0 || -up < 0.3 * Math.hypot(uy * vz - uz * vy, up, ux * vy - uy * vx)) continue;
    const was = indices[t + 1]!;
    indices[t + 1] = indices[t + 2]!;
    indices[t + 2] = was;
  }
}

/** The nearest point on a sunken pool's rim, if it's within `reach` and really is the edge there (not where lobes merge). */
function rimPoint(x: number, y: number, reach: number): { x: number; y: number } | null {
  let best: { x: number; y: number } | null = null;
  let near = reach;
  for (const o of OBSTACLES) {
    if (o.kind !== "pool" || x < o.x0 - 3 || x > o.x1 + 3 || y < o.y0 - 3 || y > o.y1 + 3) continue;
    for (const l of o.lobes) {
      if (l.depth <= 0 || l.vert || l.sphere || l.slot) continue;
      // (a capsule well away from here: no need to measure it)
      const far = l.r + reach;
      if (!l.poly && (x < Math.min(l.ax, l.bx) - far || x > Math.max(l.ax, l.bx) + far || y < Math.min(l.ay, l.by) - far || y > Math.max(l.ay, l.by) + far)) continue;
      const c = lobeDistance(l, x, y);
      const off = l.r - c.d;
      if (c.d < 0.01 || Math.abs(off) >= near) continue;
      const p = { x: x + ((x - c.cx) / c.d) * off, y: y + ((y - c.cy) / c.d) * off };
      if (Math.abs(terrainAt(p.x, p.y)) > 0.3) continue;
      near = Math.abs(off);
      best = p;
    }
  }
  for (const e of meshRim(x, y)) {
    const dx = e.bx - e.ax;
    const dy = e.by - e.ay;
    const t = clamp(((x - e.ax) * dx + (y - e.ay) * dy) / (dx * dx + dy * dy || 1), 0, 1);
    const p = { x: e.ax + dx * t, y: e.ay + dy * t };
    const d = Math.hypot(x - p.x, y - p.y);
    if (d >= near) continue;
    near = d;
    best = p;
  }
  return best;
}

const RIM_CELL = 8;
let rimCells: Map<string, (typeof MESH_RIM)[number][]> | null = null;
/** The edges of what hand-made shapes dig out, near a point. */
function meshRim(x: number, y: number): readonly (typeof MESH_RIM)[number][] {
  if (!MESH_RIM.length) return [];
  if (!rimCells) {
    rimCells = new Map();
    const cell = (v: number) => Math.floor(v / RIM_CELL);
    for (const e of MESH_RIM) {
      for (let r = cell(Math.min(e.ay, e.by) - 3); r <= cell(Math.max(e.ay, e.by) + 3); r++) {
        for (let c = cell(Math.min(e.ax, e.bx) - 3); c <= cell(Math.max(e.ax, e.bx) + 3); c++) {
          const k = `${c},${r}`;
          rimCells.set(k, [...(rimCells.get(k) ?? []), e]);
        }
      }
    }
  }
  return rimCells.get(`${Math.floor(x / RIM_CELL)},${Math.floor(y / RIM_CELL)}`) ?? [];
}

/** Wallride columns with a transition round their foot. */
const columnFillets = () => OBSTACLES.filter((o): o is Extract<Obstacle, { kind: "box" }> => o.kind === "box" && (o.fillet ?? 0) > 0);

/** The floor's shape, worked out from the park (seconds on a phone: the game reads it ready made, ground-file.ts). */
export function groundGeometry(): THREE.BufferGeometry {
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
      // A mound cut off square (the volcano's back): both sides of the cut, so it drops sheer.
      if (l.cut) for (const d of [0, 0.05]) (l.cut.ny ? extraY : extraX).push(l.cut.c / (l.cut.ny || l.cut.nx) + d);
      if (!l.slot) continue;
      for (const d of [-l.r - 0.1, -l.r + 0.35, l.r - 0.35, l.r + 0.1]) {
        extraX.push(Math.min(l.ax, l.bx) + (d < 0 ? d : 0) + (d > 0 ? Math.max(l.ax, l.bx) - Math.min(l.ax, l.bx) + d : 0));
        extraY.push(Math.min(l.ay, l.by) + (d < 0 ? d : 0) + (d > 0 ? Math.max(l.ay, l.by) - Math.min(l.ay, l.by) + d : 0));
      }
    }
  }
  // Finer round the piletón's stairs: the floor's slope meets each step in a clean curve, not in teeth.
  const stairs = OBSTACLES.filter((o) => o.id.startsWith("stair-"));
  if (stairs.length) {
    // Halfway between the grid's own lines (each one runs the whole park, so no more than needed).
    const PAD = 6;
    const half = (from: number, to: number, into: number[]) => {
      for (let v = Math.floor((from - PAD) / GROUND_STEP) * GROUND_STEP + GROUND_STEP / 2; v < to + PAD; v += GROUND_STEP) into.push(v);
    };
    half(Math.min(...stairs.map((o) => o.x0)), Math.max(...stairs.map((o) => o.x1)), extraX);
    half(Math.min(...stairs.map((o) => o.y0)), Math.max(...stairs.map((o) => o.y1)), extraY);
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
  const snapped = new Uint8Array((cols + 1) * (rows + 1));
  for (let r = 0; r <= rows; r++) {
    for (let c = 0; c <= cols; c++) {
      const i = r * (cols + 1) + c;
      let x = xs[c] ?? 0;
      let y = ys[r] ?? 0;
      const inside = x >= 0 && y >= 0 && x <= WORLD_W && y <= WORLD_H;
      // Vertices next to a pool's rim sit right on it: the edge runs along the curve instead of in steps.
      const gap = Math.min(x - (xs[c - 1] ?? x - 3), (xs[c + 1] ?? x + 3) - x, y - (ys[r - 1] ?? y - 3), (ys[r + 1] ?? y + 3) - y);
      const on = inside ? rimPoint(x, y, gap * 0.48) : null;
      if (on) {
        x = on.x;
        y = on.y;
        snapped[i] = 1;
      }
      const h = inside ? terrainAt(x, y) : 0;
      positions.set([x, h, y], i * 3);
      // (past the map the same concrete carries on, mirrored: no seam)
      uvs.set([x / WORLD_W, y / WORLD_H], i * 2);
      if (!inside) tint.copy(GROUND_DECK).lerp(GROUND_OUT, 0.35 * clamp(outsideBy(x, y) / 60, 0, 1));
      else groundTint(tint, x, y, h);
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
  const fillets = columnFillets();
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
  // (what a hand-made shape digs out is drawn by the shape itself)
  const keep = (i: number, j: number, k: number) => {
    const mid = (n: number) => ((positions[i * 3 + n] ?? 0) + (positions[j * 3 + n] ?? 0) + (positions[k * 3 + n] ?? 0)) / 3;
    if (!MESH_RIM.length || !dugAt(mid(0), mid(2))) indices.push(i, j, k);
  };
  const indices: number[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const a = r * (cols + 1) + c;
      const b = a + 1;
      const d = a + cols + 1;
      const e = d + 1;
      if ((verts.length || cradles.length || fillets.length) && covered(a) && covered(b) && covered(d) && covered(e) && !cliffCell(a, b, d, e)) continue;
      // (split along the rim where it crosses the cell corner to corner)
      if (snapped[a] && snapped[e] && !(snapped[b] && snapped[d])) {
        keep(a, d, e);
        keep(a, e, b);
      } else {
        keep(a, d, b);
        keep(b, d, e);
      }
    }
  }
  // The grid stops at the edge of those patches: where they overlapped, the floor's dirt (drawn over it) went
  // on twice, in dark teeth.
  const trim = trimToCircles(
    indices,
    { positions, colors, uvs },
    [...verts.map((v) => ({ cx: v.cx, cy: v.cy, r: v.outer })), ...cradles.map((z) => ({ cx: z.cx, cy: z.cy, r: z.outer }))],
  );
  const gridCount = (cols + 1) * (rows + 1) + trim.positions.length / 3;
  const vring = vertRingMesh(verts, gridCount);
  const patch = cradlePatchMesh(cradles, gridCount + vring.positions.length / 3);
  // (concat, not spread: these run to hundreds of thousands of numbers)
  const ring: MeshData = {
    positions: trim.positions.concat(vring.positions, patch.positions),
    colors: trim.colors.concat(vring.colors, patch.colors),
    uvs: trim.uvs.concat(vring.uvs, patch.uvs),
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
  faceUp(indices, geometry.getAttribute("position").array as Float32Array);
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  // Round a cradle's patch the normals come from the floor's own slope: its edge has triangles on one
  // side only, and the difference showed as a line across the bowl.
  const normals = geometry.getAttribute("normal") as THREE.BufferAttribute;
  const at = geometry.getAttribute("position") as THREE.BufferAttribute;
  const normal = new THREE.Vector3();
  for (const z of cradles) {
    for (let i = 0; i < at.count; i++) {
      const x = at.getX(i);
      const y = at.getZ(i);
      const d = Math.hypot(x - z.cx, y - z.cy);
      if (d < z.outer - 6 || d > z.outer + 6 || x < 2 || y < 2) continue;
      const gx = (terrainAt(x + 1, y) - terrainAt(x - 1, y)) / 2;
      const gy = (terrainAt(x, y + 1) - terrainAt(x, y - 1)) / 2;
      // (not across a rim)
      if (Math.hypot(gx, gy) > 1) continue;
      normal.set(-gx, 1, -gy).normalize();
      normals.setXYZ(i, normal.x, normal.y, normal.z);
    }
  }
  // The tube's channel runs askew to the grid: its steep walls shaded in saw teeth. Their normals come
  // from the floor's slope too, taken two cells wide and on past the rim, so it eases evenly up to the deck.
  for (const sh of SHELLS) {
    if (sh.kind !== "pipe" || sh.bridge) continue;
    const len = Math.hypot(sh.bx - sh.ax, sh.by - sh.ay) || 1;
    const ux = (sh.bx - sh.ax) / len;
    const uy = (sh.by - sh.ay) / len;
    const rim = Math.sqrt(Math.max(0, sh.r * sh.r - sh.cz * sh.cz)) + GROUND_STEP * 2 + 1;
    const reach = GROUND_STEP * 2;
    for (let i = 0; i < at.count; i++) {
      const x = at.getX(i);
      const y = at.getZ(i);
      const t = (x - sh.ax) * ux + (y - sh.ay) * uy;
      if (t < -30 || t > len + 30 || Math.abs((x - sh.ax) * uy - (y - sh.ay) * ux) > rim) continue;
      const gx = (terrainAt(x + reach, y) - terrainAt(x - reach, y)) / (2 * reach);
      const gy = (terrainAt(x, y + reach) - terrainAt(x, y - reach)) / (2 * reach);
      normal.set(-gx, 1, -gy).normalize();
      normals.setXYZ(i, normal.x, normal.y, normal.z);
    }
  }
  return geometry;
}

export function buildGround(geometry: THREE.BufferGeometry = groundGeometry()): THREE.Mesh {
  const fillets = columnFillets();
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

/** The last quad pushed, a strip of a ramp: darker where it slopes, from its low side to its high one. */
function shadeStrip(into: MeshData, tint: THREE.Color, low: number, high: number): void {
  const from = into.colors.length - 12;
  [low, high, high, low].forEach((slope, k) => {
    const s = slopeShade(slope);
    into.colors[from + k * 3] = tint.r * (1 + (SLOPE_GREY.r - 1) * s);
    into.colors[from + k * 3 + 1] = tint.g * (1 + (SLOPE_GREY.g - 1) * s);
    into.colors[from + k * 3 + 2] = tint.b * (1 + (SLOPE_GREY.b - 1) * s);
  });
}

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
/** A top reaches this far past its sides: flush with them, the far ones showed through its edge here and there, and inked that's a row of dots. */
const TOP_LAP = 0.05;
function boxMesh(into: MeshData, o: Extract<Obstacle, { kind: "box" }>): void {
  const corners = o.quad ?? [
    { x: o.x0, y: o.y0 },
    { x: o.x1, y: o.y0 },
    { x: o.x1, y: o.y1 },
    { x: o.x0, y: o.y1 },
  ];
  const floor = obstacleFloor(o);
  const concrete = CONCRETE.has(o.top);
  const tone = o.tone === "bowl" && isConcreteMap ? BOWL_TONE : THEME === "plaza" && concrete ? PARK_TONE : undefined;
  const topTint = new THREE.Color(tone ?? (concrete ? 0xf4f4f2 : (SURFACE[o.top]?.[0] ?? 0xdddddd)));
  const plain = cellUV(concrete ? PLAIN_CELL : WHITE_CELL);
  const c = corners;
  const cx = c.reduce((a, p) => a + p.x, 0) / c.length;
  const cy = c.reduce((a, p) => a + p.y, 0) / c.length;
  const t = c.map((p, i) => {
    // (out along both sides that meet there, whichever way it's turned)
    const out = { x: p.x, y: p.y };
    for (const q of [c[(i + 1) % c.length]!, c[(i + c.length - 1) % c.length]!]) {
      const len = Math.hypot(p.x - q.x, p.y - q.y) || 1;
      out.x += ((p.x - q.x) / len) * TOP_LAP;
      out.y += ((p.y - q.y) / len) * TOP_LAP;
    }
    return out;
  });
  c.forEach((a, i) => {
    const b = c[(i + 1) % c.length]!;
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    const ol = Math.hypot(mx - cx, my - cy) || 1;
    wallFace(into, a.x, a.y, b.x, b.y, floor, o.h, o.tags ?? false, o.side, (mx - cx) / ol, (my - cy) / ol, tone);
  });
  // (last: where it ties with a side's top edge, the one drawn later wins)
  pushQuad(into, [[t[0]!.x, t[0]!.y, o.h], [t[1]!.x, t[1]!.y, o.h], [t[2]!.x, t[2]!.y, o.h], [t[3]!.x, t[3]!.y, o.h]], topTint, [[plain.u0, plain.v0], [plain.u1, plain.v0], [plain.u1, plain.v1], [plain.u0, plain.v1]]);
}

/** The same, turned to any angle: from its low edge (corners 0-1) up to its high one (3-2). */
function turnedRamp(into: MeshData, o: Extract<Obstacle, { kind: "ramp" }>, tint: THREE.Color, plain: ReturnType<typeof cellUV>, floor: number, tone: number | undefined): void {
  const q = o.quad!;
  const depth = Math.hypot(q[3]!.x - q[0]!.x, q[3]!.y - q[0]!.y);
  const run = depth - o.deck;
  const rise = o.h - o.base;
  const turn = 2 * Math.atan2(rise, run);
  // (an arc: even steps round it, as it steepens at the top)
  const cuts = Array.from({ length: 13 }, (_, k) => (o.round ? (run * Math.sin((turn * k) / 12)) / Math.sin(turn) : (run * k) / 12));
  if (o.deck > 0.01) cuts.push(depth);
  const p = (s: number, left: boolean): [number, number, number] => {
    const [a, b] = left ? [q[0]!, q[3]!] : [q[1]!, q[2]!];
    const x = a.x + ((b.x - a.x) * s) / depth;
    const y = a.y + ((b.y - a.y) * s) / depth;
    return [x, y, obstacleHeight(o, x, y)];
  };
  const wide = Math.hypot(q[1]!.x - q[0]!.x, q[1]!.y - q[0]!.y) || 1;
  const lap = (s: number, left: boolean): [number, number, number] => {
    const [x, y, h] = p(s, left);
    const k = ((left ? -1 : 1) * TOP_LAP) / wide;
    return [x + (q[1]!.x - q[0]!.x) * k, y + (q[1]!.y - q[0]!.y) * k, h];
  };
  const uv: [number, number][] = [[plain.u0, plain.v0], [plain.u1, plain.v0], [plain.u1, plain.v1], [plain.u0, plain.v1]];
  for (let k = 0; k + 1 < cuts.length; k++) {
    const [a, b] = [cuts[k]!, cuts[k + 1]!];
    pushQuad(into, [lap(a, true), lap(b, true), lap(b, false), lap(a, false)], tint, uv);
    const e = Math.min(1, (b - a) / 2);
    if (CONCRETE.has(o.top)) shadeStrip(into, tint, Math.abs(p(a + e, true)[2] - p(a, true)[2]) / e, Math.abs(p(b, true)[2] - p(b - e, true)[2]) / e);
    for (const left of [true, false]) {
      const [s, e] = [p(a, left), p(b, left)];
      pushQuad(into, [[s[0], s[1], floor], [e[0], e[1], floor], e, s], tint, uv);
    }
  }
  wallFace(into, q[2]!.x, q[2]!.y, q[3]!.x, q[3]!.y, floor, o.h, false, o.side, 0, 0, tone);
}

/** A quarter pipe or kicker: its surface in strips up the slope, its two sides and its back. */
function rampMesh(into: MeshData, o: Extract<Obstacle, { kind: "ramp" }>): void {
  const STEPS = 14;
  const floor = obstacleFloor(o);
  const concrete = CONCRETE.has(o.top);
  const tone = o.tone === "bowl" && isConcreteMap ? BOWL_TONE : THEME === "plaza" && concrete ? PARK_TONE : undefined;
  const tint = new THREE.Color(tone ?? (concrete ? 0xf0efec : (SURFACE[o.top]?.[0] ?? 0xdddddd)));
  const plain = cellUV(concrete ? PLAIN_CELL : WHITE_CELL);
  if (o.up && o.quad) return turnedRamp(into, o, tint, plain, floor, tone);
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
    const lap = (s: number, w: number): [number, number, number] => [...at(s, w + (w === w0 ? -TOP_LAP : TOP_LAP)), h(s, w)];
    pushQuad(into, [lap(a, w0), lap(b, w0), lap(b, w1), lap(a, w1)], tint, [[plain.u0, plain.v0], [plain.u1, plain.v0], [plain.u1, plain.v1], [plain.u0, plain.v1]]);
    const mid = (w0 + w1) / 2;
    if (concrete) shadeStrip(into, tint, Math.abs(h(a + 1, mid) - h(a, mid)), Math.abs(h(b, mid) - h(b - 1, mid)));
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
/** The mesh and the posts of some runs of fence. */
function fenceMeshes(runs: FenceRuns): THREE.Group {
  const g = new THREE.Group();
  const fg = new THREE.BufferGeometry();
  fg.setAttribute("position", new THREE.Float32BufferAttribute(runs.mesh.positions, 3));
  fg.setAttribute("uv", new THREE.Float32BufferAttribute(runs.mesh.uvs, 2));
  fg.setIndex(runs.mesh.indices);
  fg.computeVertexNormals();
  const mat = toonMaterial(0xb8bec8, { side: THREE.DoubleSide, map: chainLink() });
  mat.alphaTest = 0.45;
  const mesh = new THREE.Mesh(fg, mat);
  // The mesh's wires are far finer than a shadow-map texel: as shadows they only make moiré stripes
  // and big solid blots across the park. The posts still cast theirs.
  mesh.castShadow = false;
  // (inked with its holes; the posts like anything solid)
  g.add(inkCutout(mesh, chainLink()));
  g.add(pieces(runs.posts, toonMaterial(0x8e959f)));
  return g;
}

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

type FencePoint = { x: number; y: number };
/** Corners sharper than this (radians) get a post of their own. */
const FENCE_CORNER = 0.4;

/** The middle line of a turned box, along its long axis. */
function fenceAxis(o: Extract<Obstacle, { kind: "box" }>): [FencePoint, FencePoint] {
  const q = o.quad!;
  const mid = (i: number, j: number) => ({ x: (q[i]!.x + q[j]!.x) / 2, y: (q[i]!.y + q[j]!.y) / 2 });
  const e01 = Math.hypot(q[1]!.x - q[0]!.x, q[1]!.y - q[0]!.y);
  const e12 = Math.hypot(q[2]!.x - q[1]!.x, q[2]!.y - q[1]!.y);
  return e01 >= e12 ? [mid(0, 3), mid(1, 2)] : [mid(0, 1), mid(3, 2)];
}

/** Stretches whose ends meet (they overlap a little at the corners), joined into runs: one line of posts and mesh. */
function joinFences(boxes: readonly Extract<Obstacle, { kind: "box" }>[]): { pts: FencePoint[]; h: number; foot: number }[] {
  const MEET = 6;
  const runs: { pts: FencePoint[]; h: number; foot: number }[] = [];
  for (const o of boxes) {
    const [a, b] = fenceAxis(o);
    // (one up in the air hangs from its own foot)
    const foot = o.air ? (o.floor ?? 0) : 0;
    const run = runs[runs.length - 1];
    const tip = run?.pts[run.pts.length - 1];
    if (run && tip && run.h === o.h && run.foot === foot && Math.hypot(tip.x - a.x, tip.y - a.y) < MEET) {
      run.pts[run.pts.length - 1] = { x: (tip.x + a.x) / 2, y: (tip.y + a.y) / 2 };
      run.pts.push(b);
    } else runs.push({ pts: [a, b], h: o.h, foot });
  }
  return runs;
}

/** A run of fence: its mesh (one pattern all along), evenly spaced posts, and its top and middle rails. */
function fenceRun(into: FenceRuns, pts: readonly FencePoint[], h: number, foot: number): void {
  const SPACING = 22;
  const m = into.mesh;
  const rv = (h - foot) / FENCE_DIAMOND;
  const post = (x: number, y: number) => into.posts.push({ cx: x, cy: y, cz: (foot + h) / 2, sx: 1.3, sy: 1.3, sz: h - foot });
  let u = 0;
  // Evenly spaced over each straight stretch between corners.
  let stretch: FencePoint[] = [pts[0]!];
  post(pts[0]!.x, pts[0]!.y);
  const flush = () => {
    const lens = stretch.slice(1).map((p, i) => Math.hypot(p.x - stretch[i]!.x, p.y - stretch[i]!.y));
    const total = lens.reduce((a, l) => a + l, 0);
    const n = Math.max(1, Math.round(total / SPACING));
    for (let k = 1; k <= n; k++) {
      let left = (total * k) / n;
      let i = 0;
      while (i < lens.length - 1 && left > lens[i]!) left -= lens[i++]!;
      const t = lens[i]! > 0 ? left / lens[i]! : 0;
      post(stretch[i]!.x + (stretch[i + 1]!.x - stretch[i]!.x) * t, stretch[i]!.y + (stretch[i + 1]!.y - stretch[i]!.y) * t);
    }
  };
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const yaw = Math.atan2(b.y - a.y, b.x - a.x);
    const base = m.positions.length / 3;
    const u1 = u + len / FENCE_DIAMOND;
    m.positions.push(a.x, foot, a.y, b.x, foot, b.y, b.x, h, b.y, a.x, h, a.y);
    m.uvs.push(u, 0, u1, 0, u1, rv, u, rv);
    m.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    u = u1;
    into.posts.push({ cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, cz: h, sx: len + 0.4, sy: 1, sz: 1, yaw });
    into.posts.push({ cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, cz: (foot + h) / 2, sx: len, sy: 0.7, sz: 0.7, yaw });
    stretch.push(b);
    const c = pts[i + 1];
    const turn = c ? Math.abs(Math.atan2(Math.sin(Math.atan2(c.y - b.y, c.x - b.x) - yaw), Math.cos(Math.atan2(c.y - b.y, c.x - b.x) - yaw))) : Infinity;
    if (turn > FENCE_CORNER) {
      flush();
      stretch = [b];
    }
  }
}

/** The park's concrete on hand-made shapes (untextured): the floor's tone too. */
const MADE_TONE = 0x9a968e;
/** A shape modelled by hand: its own triangles, smooth where it curves and sharp at its corners. */
function freeMesh(m: FreeMesh): THREE.Mesh {
  const positions = new Float32Array(m.tris.length * 3);
  const colors = new Float32Array(m.tris.length * 3);
  const tint = new THREE.Color();
  m.tris.forEach((v, i) => {
    positions.set([m.verts[v * 3]!, m.verts[v * 3 + 2]!, m.verts[v * 3 + 1]!], i * 3);
    tint.setHex(m.colors?.[m.paint?.[Math.floor(i / 3)] ?? 0] ?? MADE_TONE);
    tint.toArray(colors, i * 3);
  });
  const flat = new THREE.BufferGeometry();
  flat.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  flat.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  const geometry = toCreasedNormals(flat, Math.PI / 6);
  // (its slopes, as the ramps': only where it's the park's concrete)
  const normal = geometry.getAttribute("normal");
  const shown = geometry.getAttribute("color");
  for (let i = 0; i < shown.count; i++) {
    if ((m.colors?.[m.paint?.[Math.floor(i / 3)] ?? 0] ?? null) !== null) continue;
    const s = slopeShade(Math.hypot(normal.getX(i), normal.getZ(i)) / Math.max(Math.abs(normal.getY(i)), 1e-6));
    shown.setXYZ(i, shown.getX(i) * (1 + (SLOPE_GREY.r - 1) * s), shown.getY(i) * (1 + (SLOPE_GREY.g - 1) * s), shown.getZ(i) * (1 + (SLOPE_GREY.b - 1) * s));
  }
  const material = concreteGrain(toonMaterial(0xffffff, { vertexColors: true, side: THREE.DoubleSide }));
  // (level with the ground, it's what you see)
  material.polygonOffset = true;
  material.polygonOffsetFactor = -1;
  material.polygonOffsetUnits = -2;
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Every obstacle except sunken pools (the ground carves those): solid ones in
 * one mesh, the chain-link fence in another (see-through).
 */
export function buildObstacles(): THREE.Group {
  const solid: MeshData = { positions: [], colors: [], uvs: [], indices: [] };
  const fence = { positions: [] as number[], colors: [] as number[], indices: [] as number[] };
  const fenceRuns: FenceRuns = { mesh: { positions: [], uvs: [], indices: [] }, posts: [] };
  const fences: Extract<Obstacle, { kind: "box" }>[] = [];
  const columns: MeshData[] = [];
  const tint = new THREE.Color();
  for (const o of OBSTACLES) {
    if (o.kind === "pool") continue;
    if (o.kind === "box" && o.hidden) continue;
    if (o.kind === "box" && o.top === "fence" && o.quad) {
      fences.push(o);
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
  for (const run of joinFences(fences)) fenceRun(fenceRuns, run.pts, run.h, run.foot);
  const g = new THREE.Group();
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(solid.positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(solid.colors, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(solid.uvs, 2));
  geometry.setIndex(solid.indices);
  geometry.computeVertexNormals();
  // (cajón, hubbas, wallrides, ramps, columns: concrete, with its grain)
  const solidMaterial = concreteGrain(toonMaterial(0xffffff, { vertexColors: true, side: THREE.DoubleSide, map: graffitiAtlas() }));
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
  for (const m of ACTIVE_MAP.meshes ?? []) if (!m.textured && m.tris.length) g.add(freeMesh(m));
  if (fenceRuns.mesh.indices.length > 0) g.add(fenceMeshes(fenceRuns));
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
  /** The barra cuadrada: a square bar (the rest are round). */
  const square: Seg[] = [];
  /** Concrete hubbas, by width. */
  const concrete = new Map<number, Seg[]>();
  /** Bars with a size of their own, by section. */
  const sized = new Map<string, { bar: NonNullable<Rail["bar"]>; segs: Seg[] }>();
  const post = (list: Box[], x: number, y: number, top: number, foot?: number, wide = RAIL_POST) => {
    const bottom = foot ?? terrainAt(x, y);
    if (top - bottom < 0.5) return;
    list.push({ cx: x, cy: y, cz: (top + bottom) / 2, len: wide, w: wide, h: top - bottom, angle: 0, pitch: 0 });
  };
  for (const rail of RAILS) {
    const hb = rail.hb ?? rail.h;
    const seg = { ax: rail.ax, ay: rail.ay, az: rail.h, bx: rail.bx, by: rail.by, bz: hb };
    if (rail.material === "concrete") {
      const w = rail.width ?? CONCRETE_HUBBA_W;
      concrete.set(w, [...(concrete.get(w) ?? []), seg]);
      continue;
    }
    const { bar } = rail;
    // (from the line to its middle: its top stays where the usual pipe's is)
    const middle = bar ? COPING_RADIUS - bar.h / 2 : 0;
    if (bar) {
      const key = `${bar.shape} ${bar.w} ${bar.h}`;
      if (!sized.has(key)) sized.set(key, { bar, segs: [] });
      sized.get(key)!.segs.push(seg);
    } else (rail.id.includes("cuadrada") ? square : rail.material === "wood" ? wood : steel).push(seg);
    const posts = rail.material === "wood" ? woodPosts : steelPosts;
    const len = Math.hypot(rail.bx - rail.ax, rail.by - rail.ay);
    const n = rail.posts ?? Math.max(2, Math.round(len / 40) + 1);
    for (let i = 0; i < n; i++) {
      const t = n > 1 ? 0.08 + (0.84 * i) / (n - 1) : 0.5;
      post(posts, rail.ax + (rail.bx - rail.ax) * t, rail.ay + (rail.by - rail.ay) * t, rail.h + (hb - rail.h) * t + middle, rail.foot, bar ? Math.min(RAIL_POST, bar.w) : RAIL_POST);
    }
  }
  const coping: Seg[] = [];
  for (const line of GRIND_LINES) if (line.bar && line.kind !== "rail") coping.push({ ax: line.ax, ay: line.ay, az: line.h, bx: line.bx, by: line.by, bz: line.hb });

  // Steel angle along the grind edges of the hubbas and of boxes that have it (the cajón): a strip just
  // proud of the top, half over the edge.
  const edges: Seg[] = [];
  const hubbaEdge = new Set(RAILS.filter((r) => r.material === "concrete").flatMap((r) => [`${r.id}-l`, `${r.id}-r`]));
  for (const line of GRIND_LINES) {
    // (its top a hair proud of the hubba's, which is at the line: as the cajón's)
    if ((line.kind === "ledge" && hubbaEdge.has(line.id)) || line.finish === "metal") edges.push({ ax: line.ax, ay: line.ay, az: line.h - 0.8, bx: line.bx, by: line.by, bz: line.hb - 0.8 });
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
    [square, RAIL_TONE, 1.8 * RIDER_SIZE, 1.8 * RIDER_SIZE, false],
    [edges, 0xb8c0d0, 1.3, 1.1, false],
    ...[...concrete].map(([width, list]) => [list, HUBBA_TONE, width, 7, true] as const),
  ] as const) {
    if (segs.length === 0) continue;
    // (a concrete hubba's top right at its grind edges' height, where you grind and land on it: physics)
    const mesh = new THREE.Mesh(sweepBars(chainSegments(segs), w, thick, ground, ground ? 0 : segs === square ? 0.9 * RIDER_SIZE : 0.9), toonMaterial(color));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    // (the steel angle stands a hair over its edge: inked, that step came out as a row of dots from above)
    group.add(segs === edges ? noInk(mesh) : mesh);
  }
  // Rails (steel and wood alike): a round pipe like the coping, centred on the line, dark grey.
  const rails = [...steel, ...wood];
  if (rails.length > 0) {
    const mesh = new THREE.Mesh(sweepPipe(chainSegments(rails), COPING_RADIUS), toonMaterial(RAIL_TONE));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  for (const { bar, segs } of sized.values()) {
    const drop = COPING_RADIUS - bar.h / 2;
    const shape = bar.shape === "square" ? sweepBars(chainSegments(segs), bar.w, bar.h, false, COPING_RADIUS) : sweepPipe(chainSegments(segs.map((s) => ({ ...s, az: s.az + drop, bz: s.bz + drop }))), bar.w / 2);
    const mesh = new THREE.Mesh(shape, toonMaterial(RAIL_TONE));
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
    [steelPosts, RAIL_TONE],
    [woodPosts, RAIL_TONE],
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
/** The coping bar, as thick against the board as at full size (smaller riders, a thinner bar). */
const COPING_RADIUS = 0.9 * RIDER_SIZE;
/** Rails and their posts: dark grey, almost black (Julián, 23-dic). */
const RAIL_TONE = 0x2a2b2f;
/** A rail's post, square, as thin against the riders as at full size. */
const RAIL_POST = 1.4 * RIDER_SIZE;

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
function sweepBars(runs: BarPoint[][], w: number, thick: number, ground = false, above = 0.9): THREE.BufferGeometry {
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
      const top = p.z + above;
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

/** The line's edges out from the rim, and the wide one's (the roll-in). */
const PAINT_BAND = [3, 5.5] as const;
const PAINT_WIDE = [0.5, 8] as const;
/** How far up a slope beside the rim it goes before it ends (the wide one runs on over a column's foot). */
const PAINT_CLIMB = 1;
const PAINT_WIDE_CLIMB = 7;
/** Shorter pieces than this (left between two bowls) aren't painted. */
const PAINT_MIN = 14;

/**
 * Level colours painted on the floor round each pool, just outside its rim
 * (red pro, yellow intermediate, green amateur, blue beginner), laid on the
 * floor's shape, skipping the stretches where lobes merge. Where two colours
 * would cross, the first one keeps the spot; two of the same colour run into each other.
 */
function buildFloorPaint(): THREE.Mesh | null {
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const color = new THREE.Color();
  const LIFT = 0.25;
  const ACROSS = 2;
  /** Middles of the bands already laid, and whose they are. */
  const laid: { x: number; y: number; half: number; paint: number; lobe: unknown }[] = [];
  for (const o of OBSTACLES) {
    if (o.kind !== "pool") continue;
    const outlines = poolOutlines(o, 3);
    o.lobes.forEach((l, li) => {
      const paint = l.paint ?? o.paint;
      if (paint === undefined) return;
      color.setHex(paint);
      const band = l.paintWide ? PAINT_WIDE : PAINT_BAND;
      const half = (band[1] - band[0]) / 2;
      const pts = outlines[li] ?? [];
      const n = pts.length;
      // Each point of the rim as the band's section there (inner edge to outer), or null where it isn't painted.
      const sections = pts.map((p) => {
        if (!l.paintWide && o.lobes.some((other, oi) => oi !== li && lobeDistance(other, p.x, p.y).d < other.r + 5)) return null;
        const c = lobeDistance(l, p.x, p.y);
        const len = Math.hypot(p.x - c.cx, p.y - c.cy) || 1;
        const nx = (p.x - c.cx) / len;
        const ny = (p.y - c.cy) / len;
        const section: [number, number, number][] = [];
        for (let k = 0; k <= ACROSS; k++) {
          const off = band[0] + ((band[1] - band[0]) * k) / ACROSS;
          const x = clamp(p.x + nx * off, 0, WORLD_W - 1);
          const y = clamp(p.y + ny * off, 0, WORLD_H - 1);
          const h = terrainAt(x, y);
          // Only on the deck: not over a bowl or a slot next to it, nor up a wall.
          if (h < -0.4 || h > (l.paintWide ? PAINT_WIDE_CLIMB : PAINT_CLIMB) || slotAt(x, y)) return null;
          section.push([x, h + LIFT, y]);
        }
        const mid = section[ACROSS / 2]!;
        if (laid.some((b) => b.lobe !== l && Math.hypot(b.x - mid[0], b.y - mid[2]) < b.half + half + (b.paint === paint ? -0.6 : 0.6))) return null;
        return section;
      });
      // Runs of painted points (round the seam too).
      const first = sections.findIndex((s) => s === null);
      let run: NonNullable<(typeof sections)[number]>[] = [];
      const flush = () => {
        let length = 0;
        for (let i = 1; i < run.length; i++) length += Math.hypot(run[i]![0]![0] - run[i - 1]![0]![0], run[i]![0]![2] - run[i - 1]![0]![2]);
        if (length >= PAINT_MIN) {
          const base = positions.length / 3;
          for (const section of run) {
            for (const v of section) {
              positions.push(...v);
              colors.push(color.r, color.g, color.b);
            }
            const mid = section[ACROSS / 2]!;
            laid.push({ x: mid[0], y: mid[2], half, paint, lobe: l });
          }
          const w = ACROSS + 1;
          for (let i = 0; i < run.length - 1; i++) {
            for (let k = 0; k < ACROSS; k++) {
              const a = base + i * w + k;
              indices.push(a, a + w, a + 1, a + 1, a + w, a + w + 1);
            }
          }
        }
        run = [];
      };
      for (let k = 0; k <= n; k++) {
        const s = sections[(Math.max(0, first) + k) % n];
        if (s) run.push(s);
        else flush();
      }
      flush();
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

/** How far back from a rim the deck shades the bowl (enough for the low evening sun). */
const DECK_SHADE = 60;
/**
 * The deck's shadow down the bowls' walls: the floor itself casts none (too many triangles), so the sun
 * shone in under the coping, which left its own thin shadow alone in the middle of a lit wall. Strips
 * just under the deck, back from each rim, seen only by the shadow map.
 */
function buildDeckShade(): THREE.Mesh | null {
  const positions: number[] = [];
  const indices: number[] = [];
  const outs = new Map(GRIND_LINES.map((l) => [l.id, l.out]));
  for (const line of GRIND_LINES) {
    // Rims level with the deck (a raised one would throw a roof's shadow on it; the deep end's wall is shaded on its own).
    if (line.kind !== "coping" || !line.out || !line.bowlId || line.pool || Math.max(line.h, line.hb) > 0.1) continue;
    const base = positions.length / 3;
    for (const [x, y, h, beside] of [
      [line.ax, line.ay, line.h, line.prev],
      [line.bx, line.by, line.hb, line.next],
    ] as const) {
      // (each end leans halfway to the next strip's, so round a curve they meet)
      const o = (beside && outs.get(beside)) || line.out;
      const l = Math.hypot(line.out.x + o.x, line.out.y + o.y) || 1;
      const out = { x: (line.out.x + o.x) / l, y: (line.out.y + o.y) / l };
      // Back to where the deck ends (another bowl).
      let d = 2;
      while (d < DECK_SHADE && terrainAt(clamp(x + out.x * d, 0, WORLD_W - 1), clamp(y + out.y * d, 0, WORLD_H - 1)) > -0.3) d += 2;
      positions.push(x, h - 0.4, y, x + out.x * (d - 2), h - 0.4, y + out.y * (d - 2));
    }
    indices.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
  }
  if (indices.length === 0) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, colorWrite: false, depthWrite: false }));
  mesh.name = "deck-shade";
  mesh.castShadow = true;
  noInk(mesh);
  return mesh;
}

/** Shell materials: see-through while the skater is inside one (the camera looks down through it). */
/** The pipe's and the cradle's concrete inside: the bowls' (same tone, same texture, set up in buildShells). */
const SHELL_SOLID = concreteGrain(toonMaterial(GROUND_POOL.getHex(), { side: THREE.DoubleSide }));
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

/**
 * `up`: the rider's up (three space, unit), when it isn't the world's: on the cradle's hood or up the tube's wall the points over the rider go
 * along it, or upside down they'd be inside the concrete and fade the very wall you ride (Julián 28-dic, the cradle see-through).
 */
const UP_Y = new THREE.Vector3(0, 1, 0);
export function updateShellOcclusion(eye: THREE.Vector3, rider: THREE.Vector3, up: THREE.Vector3 = UP_Y): void {
  const now = performance.now();
  // Across the view, level with the ground.
  across.set(rider.z - eye.z, 0, eye.x - rider.x);
  if (across.lengthSq() < 1e-6) across.set(1, 0, 0);
  across.normalize();
  refreshRayTargets();
  for (const side of RIDER_ACROSS) {
    for (const lift of RIDER_UP) {
      rayTo.set(rider.x + across.x * side + up.x * lift, rider.y + up.y * lift, rider.z + across.z * side + up.z * lift);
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
      // (a touch over the ground's own hump, which it ends in)
      positions.push(x, Math.max(hump(x, y) + 0.3, sh.cz + Math.sqrt(Math.max(0, sh.r * sh.r - l * l)) + 0.6), y);
    }
  }
  for (let a = 0; a < along; a++) {
    for (let c = 0; c < across; c++) {
      const k = a * (across + 1) + c;
      // (facing up: wound the other way it shaded itself in stripes)
      indices.push(k, k + 1, k + across + 1, k + 1, k + across + 2, k + across + 1);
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
  // Its two sides, closing it between the faces.
  const cheeks: number[] = [];
  for (const c of [-W, W]) {
    const at = (x: number, y: number): [number, number] => [x + sx * c, y + sy * c];
    const [x0, y0] = at(sh.ax, sh.ay);
    const [x1, y1] = at(sh.bx, sh.by);
    for (let a = 0; a < along; a++) {
      const p = (t: number, top: boolean) => {
        const x = x0 + (x1 - x0) * t;
        const y = y0 + (y1 - y0) * t;
        return [x, top ? Math.max(hump(x, y), sh.cz + 0.6) : sh.cz - 2, y] as const;
      };
      const [t0, t1] = [a / along, (a + 1) / along];
      cheeks.push(...p(t0, false), ...p(t1, false), ...p(t1, true), ...p(t0, false), ...p(t1, true), ...p(t0, true));
    }
  }
  const cheekGeo = new THREE.BufferGeometry();
  cheekGeo.setAttribute("position", new THREE.Float32BufferAttribute(cheeks, 3));
  cheekGeo.computeVertexNormals();
  const cheek = new THREE.Mesh(cheekGeo, SHELL_SOLID);
  cheek.receiveShadow = true;
  g.add(cheek);
  shellMeshes.push(cheek);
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

/** How far in from its end a pipe's foot may stand out over a bowl's wall. */
const FOOT_RUN = 24;
/** The foot stops going down where the bowl's wall is this near under it, and drops onto it there (it met it at a grazing angle, in teeth). */
const FOOT_GAP = 1.2;

/**
 * The end of a pipe's foot where a bowl's wall falls away beneath it: the same ring and the same leaning
 * end, from the deck down onto the wall. `inward` runs along the pipe from this end, `out` across it.
 * Null where the deck holds it all.
 */
function footSkirt(sh: Extract<(typeof SHELLS)[number], { kind: "pipe" }>, x: number, y: number, inward: THREE.Vector3, out: THREE.Vector3, thick: number): THREE.BufferGeometry | null {
  // (a hair in front of the channel's own concrete, which is the same surface)
  const HAIR = 0.15;
  const ROWS = 6;
  const lean = sh.lean ?? 0;
  const offAt = (radius: number, h: number) => Math.sqrt(Math.max(0, radius * radius - (h - sh.cz) * (h - sh.cz)));
  const groundAt = (t: number, off: number) => terrainAt(x + inward.x * t + out.x * off, y + inward.z * t + out.z * off);
  // How far down it goes, a column a unit along the foot.
  const depths: number[] = [];
  for (let t = 0; t <= FOOT_RUN; t++) {
    let d = 0;
    while (d < sh.r - sh.cz && -d - groundAt(t, offAt(sh.r, -d)) > FOOT_GAP) d += 0.1;
    depths.push(d);
  }
  if (depths[0]! <= 0) return null;
  // The first column with nothing under it ends the skirt, at the deck.
  const last = depths.findIndex((d) => d <= 0);
  const cols = last < 0 ? depths.length : last + 1;
  const pos: number[] = [];
  const nor: number[] = [];
  const idx: number[] = [];
  const point = (radius: number, h: number, t: number, drop = h): [THREE.Vector3, THREE.Vector3] => {
    const off = offAt(radius, h);
    return [new THREE.Vector3(x + inward.x * t + out.x * off, drop, y + inward.z * t + out.z * off), new THREE.Vector3(-out.x * off, sh.cz - h, -out.z * off).normalize()];
  };
  const at3 = (from: number[], i: number) => new THREE.Vector3(from[i * 3]!, from[i * 3 + 1]!, from[i * 3 + 2]!);
  const grid = (us: number, vs: number, at: (u: number, v: number) => [THREE.Vector3, THREE.Vector3]) => {
    const base = pos.length / 3;
    for (let u = 0; u < us; u++) {
      for (let v = 0; v < vs; v++) {
        const [p, n] = at(u, v);
        pos.push(p.x, p.y, p.z);
        nor.push(n.x, n.y, n.z);
      }
    }
    for (let u = 0; u < us - 1; u++) {
      for (let v = 0; v < vs - 1; v++) {
        const k = base + u * vs + v;
        for (const [i, j, l] of [[k, k + 1, k + vs], [k + 1, k + vs + 1, k + vs]] as const) {
          // Wound to face its normal (the two sides are lit, and inked, by it).
          const [e, f, n] = [at3(pos, j).sub(at3(pos, i)), at3(pos, l).sub(at3(pos, i)), at3(nor, i)];
          if (e.cross(f).dot(n) < 0) idx.push(i, l, j);
          else idx.push(i, j, l);
        }
      }
    }
  };
  // The end carries on leaning out below the deck.
  const along = (u: number, h: number) => (u === 0 ? lean * h : u);
  const inner = (u: number, v: number) => {
    const h = (-depths[u]! * Math.min(v, ROWS)) / ROWS;
    const t = along(u, h);
    if (v <= ROWS) return point(sh.r - (v > 0 ? HAIR : 0), h, t);
    return point(sh.r - HAIR, h, t, Math.min(h, groundAt(t, offAt(sh.r - HAIR, h)) - 0.4));
  };
  const outer = (u: number, v: number) => {
    const h = (-(depths[u]! + FOOT_GAP * 2) * v) / (ROWS + 1);
    return point(sh.r + thick, h, along(u, h));
  };
  grid(cols, ROWS + 2, inner);
  grid(cols, ROWS + 2, outer);
  const face = inward.clone().negate();
  grid(2, ROWS + 2, (u, v) => [(u === 0 ? inner(0, v) : outer(0, v))[0], face]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  geo.setIndex(idx);
  return geo;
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
        // Cylinder axis (local y) along the tube, theta 0 (local +z) pointing up. Its ends lean in as they rise.
        const at = geo.getAttribute("position");
        for (let i = 0; i < at.count; i++) at.setY(i, at.getY(i) - Math.sign(at.getY(i)) * pipeInset(sh, sh.cz + at.getZ(i)));
        const shell = new THREE.Mesh(geo, material);
        shell.quaternion.setFromRotationMatrix(basis);
        shell.position.copy(centre);
        shell.castShadow = true;
        shell.receiveShadow = true;
        g.add(shell);
        shellMeshes.push(shell);
      }
      // Where a foot stands out over a bowl's wall, its concrete carries on down into it.
      for (const [x, y, inward] of [
        [sh.ax, sh.ay, 1],
        [sh.bx, sh.by, -1],
      ] as const) {
        for (const hand of [-1, 1]) {
          const skirt = footSkirt(sh, x, y, axis.clone().multiplyScalar(inward), side.clone().multiplyScalar(hand), THICK);
          if (!skirt) continue;
          const foot = new THREE.Mesh(skirt, SHELL_SOLID);
          foot.receiveShadow = true;
          g.add(foot);
          shellMeshes.push(foot);
        }
      }
      // Lips at both mouths.
      for (const [x, y, inward] of [
        [sh.ax, sh.ay, 1],
        [sh.bx, sh.by, -1],
      ] as const) {
        const face = new THREE.RingGeometry(sh.r, sh.r + THICK, 48, 1, Math.PI / 2 - reach, reach * 2);
        const at = face.getAttribute("position");
        for (let i = 0; i < at.count; i++) at.setZ(i, inward * pipeInset(sh, sh.cz + at.getY(i)));
        face.computeVertexNormals();
        const ring = new THREE.Mesh(face, SHELL_SOLID);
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

/** The entrepiso's floor. */
const DECK_FLOOR = 0x4b4e54;
/** The mini ramp's plywood, its frame's sides, and the joints between sheets. */
const PLY = 0xc6a57c;
const PLY_SIDE = 0x9f7f5a;
const PLY_JOINT = 0x86694a;

/** The quarters standing on a deck (their curve, their platform, their closed sides and back) and the wooden flat between them. */
function buildDeckRamps(ramps: NonNullable<(typeof ENTREPISOS)[number]["ramps"]>): THREE.Group {
  const g = new THREE.Group();
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const tint = new THREE.Color();
  /** Four corners (x, y, height) round, each with its normal. */
  const quad = (c: readonly (readonly [number, number, number])[], n: readonly (readonly [number, number, number])[], color: number) => {
    const base = pos.length / 3;
    tint.setHex(color);
    c.forEach(([x, y, h], k) => {
      pos.push(x, h, y);
      nor.push(n[k]![0], n[k]![2], n[k]![1]);
      col.push(tint.r, tint.g, tint.b);
    });
    // Wound to face its normal.
    const [a, b, d] = [c[0]!, c[1]!, c[2]!].map(([x, y, h]) => new THREE.Vector3(x, h, y)) as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
    const face = b.clone().sub(a).cross(d.sub(a));
    const out = face.dot(new THREE.Vector3(n[0]![0], n[0]![2], n[0]![1])) >= 0;
    idx.push(...(out ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]).map((k) => base + k));
  };
  const joints: Piece[] = [];
  const STEPS = 14;
  const SHEET = 18;
  for (const r of ramps) {
    // (they face each other across y)
    const up = r.dir === "s" ? 1 : -1;
    const foot = up > 0 ? r.y0 : r.y1;
    const run = r.y1 - r.y0 - r.deck;
    const y = (s: number) => foot + up * s;
    const h = (s: number) => obstacleHeight(r, r.x0, clamp(y(s), r.y0, r.y1));
    const normal = (s: number): readonly [number, number, number] => {
      const k = s >= run ? 0 : ((r.h - r.base) * 2 * s) / (run * run);
      const l = Math.hypot(k, 1);
      return [0, (-up * k) / l, 1 / l];
    };
    const back = run + r.deck;
    const at = [...Array.from({ length: STEPS + 1 }, (_, i) => (run * i) / STEPS), back];
    for (let i = 0; i < at.length - 1; i++) {
      const [a, b] = [at[i]!, at[i + 1]!];
      const flat = a >= run;
      const na = flat ? ([0, 0, 1] as const) : normal(a);
      const nb = flat ? na : normal(b - 1e-6);
      quad([[r.x0, y(a), h(a)], [r.x1, y(a), h(a)], [r.x1, y(b), h(b)], [r.x0, y(b), h(b)]], [na, na, nb, nb], PLY);
      for (const [x, nx] of [[r.x0, -1], [r.x1, 1]] as const) {
        const n = [nx, 0, 0] as const;
        quad([[x, y(a), r.base], [x, y(b), r.base], [x, y(b), h(b)], [x, y(a), h(a)]], [n, n, n, n], PLY_SIDE);
      }
      // The joints between sheets, down the curve.
      if (!flat) {
        for (let x = r.x0 + SHEET; x < r.x1 - 1; x += SHEET) {
          joints.push({ cx: x, cy: (y(a) + y(b)) / 2, cz: (h(a) + h(b)) / 2, sx: Math.hypot(b - a, h(b) - h(a)) + 0.05, sy: 0.25, sz: 0.12, yaw: (up * Math.PI) / 2, tilt: Math.atan2(h(b) - h(a), b - a) });
        }
      }
    }
    const n = [0, up, 0] as const;
    quad([[r.x0, y(back), r.base], [r.x1, y(back), r.base], [r.x1, y(back), r.h], [r.x0, y(back), r.h]], [n, n, n, n], PLY_SIDE);
  }
  // The flat, a sheet's thickness over the floor.
  const [a, b] = ramps;
  if (a && b) {
    const [y0, y1] = [Math.min(a.y1, b.y1), Math.max(a.y0, b.y0)];
    const h = a.base + 0.15;
    const n = [0, 0, 1] as const;
    quad([[a.x0, y0, h], [a.x1, y0, h], [a.x1, y1, h], [a.x0, y1, h]], [n, n, n, n], PLY);
    for (let x = a.x0 + SHEET; x < a.x1 - 1; x += SHEET) joints.push({ cx: x, cy: (y0 + y1) / 2, cz: h, sx: 0.25, sy: y1 - y0, sz: 0.12 });
    joints.push({ cx: (a.x0 + a.x1) / 2, cy: (y0 + y1) / 2, cz: h, sx: a.x1 - a.x0, sy: 0.25, sz: 0.12 });
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  g.add(fadeable(new THREE.Mesh(geo, toonMaterial(0xffffff, { vertexColors: true, side: THREE.DoubleSide }))));
  g.add(noInk(pieces(joints, toonMaterial(PLY_JOINT))));
  return g;
}

/** Between two balusters of a railing, and between two uprights of a truss (about). */
const BALUSTER = 2.6;
const TRUSS_PANEL = 17;

/**
 * A mezzanine like Villa Luro's: a steel deck with a smooth floor between two trusses (uprights, and
 * diagonals leaning in to the middle from both ends), railings of thin bars across its ends and down its
 * stairs, open steel steps between two sloped beams, and the steel edge of the block they land on.
 */
function buildEntrepiso(e: (typeof ENTREPISOS)[number]): THREE.Group {
  const g = new THREE.Group();
  const frame: Piece[] = [];
  const bars: Piece[] = [];
  const treads: Piece[] = [];
  /** A straight member from (ax, ay, az) to (bx, by, bz), `t` thick (and `tall`). */
  const member = (list: Piece[], ax: number, ay: number, az: number, bx: number, by: number, bz: number, t: number, tall = t) => {
    const flat = Math.hypot(bx - ax, by - ay);
    list.push({ cx: (ax + bx) / 2, cy: (ay + by) / 2, cz: (az + bz) / 2, sx: Math.hypot(flat, bz - az), sy: t, sz: tall, yaw: Math.atan2(by - ay, bx - ax), tilt: Math.atan2(bz - az, flat) });
  };
  for (const r of e.rails) {
    const len = Math.hypot(r.bx - r.ax, r.by - r.ay);
    const at = (t: number) => [r.ax + (r.bx - r.ax) * t, r.ay + (r.by - r.ay) * t, r.za + (r.zb - r.za) * t] as const;
    if (r.kind === "truss") {
      member(frame, r.ax, r.ay, r.za, r.bx, r.by, r.zb, 2.4);
      member(frame, r.ax, r.ay, r.za + r.h, r.bx, r.by, r.zb + r.h, 2.4);
      const panels = Math.max(2, Math.round(len / TRUSS_PANEL / 2) * 2);
      for (let k = 0; k <= panels; k++) {
        const [x, y, z] = at(k / panels);
        const end = k === 0 || k === panels;
        frame.push({ cx: x, cy: y, cz: z + r.h / 2, sx: end ? 2.6 : 1.4, sy: end ? 2.6 : 1.4, sz: r.h });
        if (k === panels) break;
        const [x1, y1, z1] = at((k + 1) / panels);
        if (k < panels / 2) member(frame, x, y, z + r.h, x1, y1, z1, 1.4);
        else member(frame, x, y, z, x1, y1, z1 + r.h, 1.4);
      }
      continue;
    }
    // The handrail, the bar along the foot, a post at each end and the thin bars between.
    const FOOT = 1.2;
    member(frame, r.ax, r.ay, r.za + r.h, r.bx, r.by, r.zb + r.h, 1.1);
    member(bars, r.ax, r.ay, r.za + FOOT, r.bx, r.by, r.zb + FOOT, 0.7);
    // (round the block the stairs land on, its steel edge too)
    if (r.za === r.zb && r.za < e.floor.h0) member(frame, r.ax, r.ay, r.za - 0.9, r.bx, r.by, r.zb - 0.9, 1.2, 2);
    const n = Math.max(1, Math.round(len / BALUSTER));
    for (let k = 0; k <= n; k++) {
      const [x, y, z] = at(k / n);
      const post = k === 0 || k === n;
      (post ? frame : bars).push({ cx: x, cy: y, cz: z + r.h / 2, sx: post ? 1.1 : 0.45, sy: post ? 1.1 : 0.45, sz: r.h });
    }
  }
  const f = e.floor;
  const z0 = f.h0;
  // The deck's edge across its ends, and the beams under it.
  for (const x of [f.x0, f.x1]) member(frame, x, f.y0, z0 - 0.6, x, f.y1, z0 - 0.6, 2, 2.8);
  const beams = Math.max(1, Math.round((f.x1 - f.x0) / 13));
  for (let k = 1; k < beams; k++) {
    const x = f.x0 + ((f.x1 - f.x0) * k) / beams;
    member(treads, x, f.y0, z0 - 1.5, x, f.y1, z0 - 1.5, 1.6);
  }
  // Stairs: open steps between two sloped beams.
  for (const d of e.stairs) {
    const steps = Math.max(3, Math.round(Math.abs(d.h1 - d.h0) / 2.6));
    const run = (d.x1 - d.x0) / steps;
    for (let k = 0; k < steps; k++) {
      const t = (k + 0.5) / steps;
      treads.push({ cx: d.x0 + (d.x1 - d.x0) * t, cy: (d.y0 + d.y1) / 2, cz: d.h0 + (d.h1 - d.h0) * t - 0.3, sx: run * 0.92, sy: d.y1 - d.y0, sz: 0.6 });
    }
    for (const y of [d.y0, d.y1]) member(frame, d.x0, y, d.h0 - 1.4, d.x1, y, d.h1 - 1.4, 1.2, 3.4);
  }
  // Grey steel, like the fence's posts.
  g.add(pieces(frame, toonMaterial(0x7c838c)));
  // (the thin bars without ink: outlined, a row of them was one dark blot from afar)
  g.add(noInk(pieces(bars, toonMaterial(0x5a6068))));
  g.add(pieces(treads, toonMaterial(0x8d939b)));
  // Its floor: smooth dark grey. It goes see-through while it's between the camera and you, riding under it.
  g.add(fadeable(block(f.x0, f.y0, f.x1, f.y1, z0 - 0.7, z0, toonMaterial(DECK_FLOOR))));
  if (e.ramps?.length) g.add(buildDeckRamps(e.ramps));
  g.traverse((o: THREE.Object3D) => {
    o.castShadow = true;
    o.receiveShadow = true;
  });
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
 * Round the park, between it and the buildings: street lamps on the pavements (no trees or clouds: they
 * didn't fit the look; the world outside is blurred while you play: toon.ts, the park mask). One mesh per
 * material, so it's a handful of draws.
 */
function outskirts(): THREE.Group {
  const g = new THREE.Group();
  const poles: THREE.BufferGeometry[] = [];
  const heads: THREE.BufferGeometry[] = [];
  const at = (geo: THREE.BufferGeometry, x: number, z: number, y: number, sx = 1, sy = 1, sz = 1, yaw = 0) =>
    geo.scale(sx, sy, sz).rotateY(yaw).translate(x, z, y);
  const lamp = (x: number, y: number, yaw: number) => {
    const H = 90;
    poles.push(at(new THREE.CylinderGeometry(1, 1.4, H, 6), x, H / 2, y));
    // The arm out over the street, and the lamp at its end.
    poles.push(at(new THREE.BoxGeometry(22, 1.4, 1.4), x, H - 1, y, 1, 1, 1, yaw).translate(Math.cos(yaw) * 10, 0, -Math.sin(yaw) * 10));
    heads.push(at(new THREE.BoxGeometry(9, 2.5, 4), x + Math.cos(yaw) * 21, H - 2.5, y - Math.sin(yaw) * 21, 1, 1, 1, yaw));
  };
  // All round, just past where you can ride to (none stands in your way).
  const D = OUTSIDE + 45;
  const sides: { from: [number, number]; to: [number, number]; out: [number, number] }[] = [
    { from: [-D, -D], to: [WORLD_W + D, -D], out: [0, -1] },
    { from: [-D, WORLD_H + D], to: [WORLD_W + D, WORLD_H + D], out: [0, 1] },
    { from: [-D, -D], to: [-D, WORLD_H + D], out: [-1, 0] },
    { from: [WORLD_W + D, -D], to: [WORLD_W + D, WORLD_H + D], out: [1, 0] },
  ];
  for (const side of sides) {
    const [ax, ay] = side.from;
    const [bx, by] = side.to;
    const len = Math.hypot(bx - ax, by - ay);
    const [ox, oy] = side.out;
    // (the arm points out over the street, away from the park)
    const yaw = Math.atan2(-oy, ox);
    for (let d = 40; d < len; d += 140) lamp(ax + ((bx - ax) * d) / len, ay + ((by - ay) * d) / len, yaw);
  }
  const merged = (list: THREE.BufferGeometry[], material: THREE.Material) => {
    const geo = mergeGeometries(list.map((x) => (x.index ? x.toNonIndexed() : x)), false);
    list.forEach((x) => x.dispose());
    const mesh = new THREE.Mesh(geo!, material);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    return mesh;
  };
  g.add(merged(poles, toonMaterial(0x5a5e66)));
  g.add(merged(heads, new THREE.MeshBasicMaterial({ color: 0xfff1c8 })));
  return g;
}

/** The highway over the park: its deck's underside and beams. Only shown from the low chase cam (the high one looks down through it). */
const ceiling = new THREE.Group();
export function setCeilingVisible(on: boolean): void {
  ceiling.visible = on;
}
export const ceilingVisible = (): boolean => ceiling.visible;
function buildCeiling(): THREE.Group {
  ceiling.name = "ceiling";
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
  const g = mergeStatic(underpassScenery());
  if (isConcreteMap) g.add(outskirts());
  if (THEME === "underpass") {
    g.add(underpassWalls());
    g.add(buildCeiling());
  }
  const paint = buildFloorPaint();
  if (paint) g.add(paint);
  const shade = buildDeckShade();
  if (shade) g.add(shade);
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
  if (THEME !== "underpass") {
    // (any other park has no highway to hang them from: two floodlights over it, reaching it all)
    for (const k of [1 / 4, 3 / 4]) {
      const light = new THREE.PointLight(0xffdca8, Math.PI * 0.24, 0, 0);
      light.position.set(WORLD_W * k, 160, WORLD_H * k);
      g.add(light);
    }
    g.visible = false;
    return g;
  }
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
  const merged = mergeStatic(g);
  merged.visible = false;
  return merged;
}
