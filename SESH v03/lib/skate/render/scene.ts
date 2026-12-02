import { Container, Graphics, Mesh, MeshGeometry, Sprite, type Texture } from "pixi.js";
import { MARGIN_TILES, TILE } from "../constants";
import { clamp, mulberry32 } from "../math";
import {
  GRIND_LINES,
  OBSTACLES,
  RAILS,
  WORLD_H as PARK_H,
  WORLD_W as PARK_W,
  obstacleFloor,
  obstacleHeight,
  poolOutlines,
  terrainAt,
  type Obstacle,
} from "../world";
import { NEAR_DEPTH, type Camera, type Projected } from "./camera";
import { ATLAS, ATLAS_CELL, ATLAS_H, ATLAS_W, GROUND_MARGIN, METAL, SPOON, TREE_SIZE } from "./park-art";

function refresh(geometry: MeshGeometry): void {
  geometry.getBuffer("aPosition").update();
}

/**
 * Floor plane tessellated per tile (Ragnarena's GroundPlane): every vertex is
 * projected through the camera each frame; triangles this small keep affine
 * texturing visually identical to true perspective.
 */
export class GroundPlane {
  readonly mesh: Mesh;
  private readonly world: Float32Array;
  private readonly positions: Float32Array;
  private readonly p: Projected = { x: 0, y: 0, scale: 1, depth: 1 };

  constructor(texture: Texture) {
    const x0 = -GROUND_MARGIN;
    const y0 = -GROUND_MARGIN;
    const width = PARK_W + GROUND_MARGIN * 2;
    const height = PARK_H + GROUND_MARGIN * 2;
    const cols = Math.ceil(width / TILE);
    const rows = Math.ceil(height / TILE);
    const count = (cols + 1) * (rows + 1);
    this.world = new Float32Array(count * 2);
    this.positions = new Float32Array(count * 2);
    const uvs = new Float32Array(count * 2);
    for (let row = 0; row <= rows; row++) {
      for (let col = 0; col <= cols; col++) {
        const i = (row * (cols + 1) + col) * 2;
        const u = Math.min(1, (col * TILE) / width);
        const v = Math.min(1, (row * TILE) / height);
        this.world[i] = x0 + u * width;
        this.world[i + 1] = y0 + v * height;
        uvs[i] = u;
        uvs[i + 1] = v;
      }
    }
    const indices = new Uint32Array(cols * rows * 6);
    let k = 0;
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const a = row * (cols + 1) + col;
        const b = a + 1;
        const c = a + cols + 1;
        const d = c + 1;
        indices.set([a, b, d, a, d, c], k);
        k += 6;
      }
    }
    this.mesh = new Mesh({ geometry: new MeshGeometry({ positions: this.positions, uvs, indices }), texture });
  }

  update(camera: Camera): void {
    const { world, positions, p } = this;
    for (let i = 0; i < world.length; i += 2) {
      camera.projectInto(world[i] ?? 0, world[i + 1] ?? 0, 0, p);
      positions[i] = p.x;
      positions[i + 1] = p.y;
    }
    refresh(this.mesh.geometry);
  }
}

/** What the sort needs to know about the skater: where they are and their own sort key. */
export interface SortFocus {
  x: number;
  y: number;
  z: number;
  key: number;
}

/**
 * One tile-sized chunk of an obstacle. The camera now swings all the way
 * around, so a whole ledge or wall can't have a single draw order: each chunk
 * sorts on its own, and faces turned away from the eye are collapsed so the
 * ones left inside a chunk never overlap.
 */
interface ObstacleChunk {
  mesh: Mesh;
  obstacle: Obstacle;
  /** Footprint, for "the skater is standing on this" and sorting. */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** x, y, h per vertex (4 per quad). */
  world: Float32Array;
  positions: Float32Array;
  /** Outward normal and center per quad. */
  normals: Float32Array;
  centers: Float32Array;
}

/** Cell size along an extent: the largest of 16/8/4 that divides it, or 4 along a ramp's slope. */
function cellSize(extent: number, sloped: boolean, round = false): number {
  if (round) return 8;
  if (sloped) return 4;
  for (const size of [16, 8, 4]) if (extent % size === 0) return size;
  return 4;
}

/** Splits [a, b) into pieces at most one tile long, aligned to a. */
function spans(a: number, b: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let v = a; v < b - 0.001; v += TILE) out.push([v, Math.min(b, v + TILE)]);
  return out;
}

/**
 * Every obstacle is meshed as a heightfield: top quads at the surface height
 * plus walls on all four sides of its outline. Boxes, ledges, quarter pipes
 * and kickers all come out of the same mesher, one chunk per tile.
 */
function buildObstacle(o: Obstacle, texture: Texture, parent: Container): ObstacleChunk[] {
  const round = o.kind === "bowl" || o.kind === "pool";
  const slopeAlongY = round || (o.kind === "ramp" && (o.dir === "n" || o.dir === "s"));
  const slopeAlongX = round || (o.kind === "ramp" && (o.dir === "e" || o.dir === "w"));
  const sx = cellSize(o.x1 - o.x0, slopeAlongX, round);
  const sy = cellSize(o.y1 - o.y0, slopeAlongY, round);
  const top = ATLAS[o.top];
  const side = ATLAS[o.side];
  // Wall texture is anchored at the wall's foot (which is below 0 inside a pool).
  const fl = obstacleFloor(o);
  const maxH = Math.min((o.kind === "pool" ? 0 : o.h) - fl, ATLAS_H);
  const v = (z: number) => Math.max(0, maxH - (z - fl));
  const height = (x: number, y: number) => obstacleHeight(o, Math.min(x, o.x1 - 0.001), Math.min(y, o.y1 - 0.001));
  /** Local texel inside a 16-wide cell; cells are aligned so a quad never wraps. */
  const local = (value: number) => ((value % ATLAS_CELL) + ATLAS_CELL) % ATLAS_CELL;
  const chunks: ObstacleChunk[] = [];

  for (const [cx0, cx1] of spans(o.x0, o.x1)) {
    for (const [cy0, cy1] of spans(o.y0, o.y1)) {
      const data: number[] = [];
      const normals: number[] = [];
      const centers: number[] = [];
      const quad = (corners: number[][], uv: number[][], normal: [number, number, number]) => {
        let mx = 0;
        let my = 0;
        let mh = 0;
        corners.forEach((corner, k) => {
          data.push(corner[0] ?? 0, corner[1] ?? 0, corner[2] ?? 0, (uv[k]?.[0] ?? 0) / ATLAS_W, (uv[k]?.[1] ?? 0) / ATLAS_H);
          mx += (corner[0] ?? 0) / 4;
          my += (corner[1] ?? 0) / 4;
          mh += (corner[2] ?? 0) / 4;
        });
        normals.push(...normal);
        centers.push(mx, my, mh);
      };
      const walls: Array<() => void> = [];
      const cols = Math.max(1, Math.round((cx1 - cx0) / sx));
      const rows = Math.max(1, Math.round((cy1 - cy0) / sy));
      for (let row = 0; row < rows; row++) {
        const y0 = cy0 + row * sy;
        const y1 = Math.min(cy1, y0 + sy);
        const dy = y1 - y0;
        for (let col = 0; col < cols; col++) {
          const x0 = cx0 + col * sx;
          const x1 = Math.min(cx1, x0 + sx);
          const dx = x1 - x0;
          const h00 = height(x0, y0);
          const h10 = height(x1, y0);
          const h01 = height(x0, y1);
          const h11 = height(x1, y1);
          const u0 = top.top * ATLAS_CELL + local(x0);
          const v0 = local(y0);
          // Flat on the floor (the corners around a bowl): nothing to draw.
          if (Math.abs(h00) < 0.01 && Math.abs(h10) < 0.01 && Math.abs(h01) < 0.01 && Math.abs(h11) < 0.01) continue;
          // Up-facing normal of the (possibly sloped) top.
          const nx = -(h10 - h00) * dy;
          const ny = -(h01 - h00) * dx;
          quad(
            [
              [x0, y0, h00],
              [x1, y0, h10],
              [x1, y1, h11],
              [x0, y1, h01],
            ],
            [
              [u0, v0],
              [u0 + dx, v0],
              [u0 + dx, v0 + dy],
              [u0, v0 + dy],
            ],
            [nx, ny, dx * dy],
          );
          if (x0 === o.x0 && (h00 > fl + 0.01 || h01 > fl + 0.01)) {
            const u = side.side * ATLAS_CELL + local(y0);
            walls.push(() =>
              quad(
                [
                  [x0, y0, h00],
                  [x0, y1, h01],
                  [x0, y1, fl],
                  [x0, y0, fl],
                ],
                [
                  [u, v(h00)],
                  [u + dy, v(h01)],
                  [u + dy, maxH],
                  [u, maxH],
                ],
                [-1, 0, 0],
              ),
            );
          }
          if (Math.abs(x1 - o.x1) < 0.001 && (h10 > fl + 0.01 || h11 > fl + 0.01)) {
            const u = side.side * ATLAS_CELL + local(y0);
            walls.push(() =>
              quad(
                [
                  [x1, y1, h11],
                  [x1, y0, h10],
                  [x1, y0, fl],
                  [x1, y1, fl],
                ],
                [
                  [u + dy, v(h11)],
                  [u, v(h10)],
                  [u, maxH],
                  [u + dy, maxH],
                ],
                [1, 0, 0],
              ),
            );
          }
          if (Math.abs(y1 - o.y1) < 0.001 && (h01 > fl + 0.01 || h11 > fl + 0.01)) {
            const u = side.front * ATLAS_CELL + local(x0);
            walls.push(() =>
              quad(
                [
                  [x0, y1, h01],
                  [x1, y1, h11],
                  [x1, y1, fl],
                  [x0, y1, fl],
                ],
                [
                  [u, v(h01)],
                  [u + dx, v(h11)],
                  [u + dx, maxH],
                  [u, maxH],
                ],
                [0, 1, 0],
              ),
            );
          }
          if (y0 === o.y0 && (h00 > fl + 0.01 || h10 > fl + 0.01)) {
            const u = side.front * ATLAS_CELL + local(x0);
            walls.push(() =>
              quad(
                [
                  [x1, y0, h10],
                  [x0, y0, h00],
                  [x0, y0, fl],
                  [x1, y0, fl],
                ],
                [
                  [u, v(h10)],
                  [u + dx, v(h00)],
                  [u + dx, maxH],
                  [u, maxH],
                ],
                [0, -1, 0],
              ),
            );
          }
        }
      }
      // Tops first, walls after: with back faces collapsed, a visible wall is always in front of the tops it touches.
      walls.forEach((emit) => emit());

      const vertexCount = data.length / 5;
      if (vertexCount === 0) continue;
      const world = new Float32Array(vertexCount * 3);
      const uvs = new Float32Array(vertexCount * 2);
      for (let v = 0; v < vertexCount; v++) {
        world[v * 3] = data[v * 5] ?? 0;
        world[v * 3 + 1] = data[v * 5 + 1] ?? 0;
        world[v * 3 + 2] = data[v * 5 + 2] ?? 0;
        uvs[v * 2] = data[v * 5 + 3] ?? 0;
        uvs[v * 2 + 1] = data[v * 5 + 4] ?? 0;
      }
      const indices = new Uint32Array((vertexCount / 4) * 6);
      for (let q = 0; q < vertexCount / 4; q++) {
        const b = q * 4;
        indices.set([b, b + 1, b + 2, b, b + 2, b + 3], q * 6);
      }
      const positions = new Float32Array(vertexCount * 2);
      const mesh = new Mesh({ geometry: new MeshGeometry({ positions, uvs, indices }), texture });
      parent.addChild(mesh);
      chunks.push({
        mesh,
        obstacle: o,
        x0: cx0,
        y0: cy0,
        x1: cx1,
        y1: cy1,
        world,
        positions,
        normals: new Float32Array(normals),
        centers: new Float32Array(centers),
      });
    }
  }
  return chunks;
}

/** Obstacle chunks within this distance of the eye-to-skater line (and in front of the skater) turn see-through. */
const FADE_CORRIDOR = 22;
const FADE_ALPHA = 0.3;

function distanceToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len = dx * dx + dy * dy || 1;
  const t = clamp(((px - ax) * dx + (py - ay) * dy) / len, 0, 1);
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}

export class ObstacleMeshes {
  private readonly chunks: ObstacleChunk[];
  private readonly p: Projected = { x: 0, y: 0, scale: 1, depth: 1 };

  /** Sunken pools go in `poolLayer` (masked to their rim opening); everything else sorts with the skater. */
  constructor(texture: Texture, parent: Container, poolLayer: Container) {
    this.chunks = OBSTACLES.flatMap((o) => buildObstacle(o, texture, o.kind === "pool" ? poolLayer : parent));
  }

  update(camera: Camera, focus: SortFocus): void {
    const p = this.p;
    const eye = camera.eye();
    for (const chunk of this.chunks) {
      const { world, positions, normals, centers } = chunk;
      for (let q = 0; q < normals.length / 3; q++) {
        const n = q * 3;
        const facing =
          (normals[n] ?? 0) * (eye.x - (centers[n] ?? 0)) +
          (normals[n + 1] ?? 0) * (eye.y - (centers[n + 1] ?? 0)) +
          (normals[n + 2] ?? 0) * (eye.z - (centers[n + 2] ?? 0));
        let visible = facing > 0;
        for (let k = 0; k < 4; k++) {
          const v = q * 4 + k;
          if (visible || k === 0) {
            camera.projectInto(world[v * 3] ?? 0, world[v * 3 + 1] ?? 0, world[v * 3 + 2] ?? 0, p);
            if (p.depth < NEAR_DEPTH) visible = false;
          }
          positions[v * 2] = p.x;
          positions[v * 2 + 1] = p.y;
        }
        if (!visible) {
          // Turned away or crossing the near plane: collapse the quad onto one point.
          const b = q * 8;
          for (let k = 1; k < 4; k++) {
            positions[b + k * 2] = positions[b] ?? 0;
            positions[b + k * 2 + 1] = positions[b + 1] ?? 0;
          }
        }
      }
      refresh(chunk.mesh.geometry);

      const cx = (chunk.x0 + chunk.x1) / 2;
      const cy = (chunk.y0 + chunk.y1) / 2;
      let key = camera.sortKey(cx, cy);
      const under =
        focus.x >= chunk.x0 - 4 && focus.x <= chunk.x1 + 4 && focus.y >= chunk.y0 - 4 && focus.y <= chunk.y1 + 4;
      if (under) {
        const surface = obstacleHeight(chunk.obstacle, clamp(focus.x, chunk.x0, chunk.x1 - 0.01), clamp(focus.y, chunk.y0, chunk.y1 - 0.01));
        // Riding on top of it (or on its ramp): the skater draws over this chunk.
        if (focus.z >= surface - 4) key = Math.min(key, focus.key - 1);
      }
      chunk.mesh.zIndex = key;
      // Between the eye and the skater: see-through, so the low camera never loses you behind a ledge or wall.
      const blocking =
        chunk.obstacle.kind !== "pool" && key > focus.key + 6 && distanceToSegment(cx, cy, eye.x, eye.y, focus.x, focus.y) < FADE_CORRIDOR;
      chunk.mesh.alpha = blocking ? FADE_ALPHA : 1;
    }
  }

  destroy(): void {
    this.chunks.forEach((chunk) => chunk.mesh.destroy());
  }
}

interface BarPiece {
  g: Graphics;
  ax: number;
  ay: number;
  bx: number;
  by: number;
  h: number;
  posts: Array<{ x: number; y: number }>;
  colors: { light: number; mid: number; dark: number; ink: number };
}

/**
 * Rails and metal coping, redrawn each frame in screen space. Long bars are
 * cut into tile-length pieces so each one depth-sorts with the skater.
 */
export class MetalBars {
  private readonly pieces: BarPiece[] = [];
  private readonly a: Projected = { x: 0, y: 0, scale: 1, depth: 1 };
  private readonly b: Projected = { x: 0, y: 0, scale: 1, depth: 1 };

  constructor(parent: Container) {
    const add = (ax: number, ay: number, bx: number, by: number, h: number, posts: boolean, wood = false) => {
      const length = Math.hypot(bx - ax, by - ay);
      const count = Math.max(1, Math.ceil(length / TILE));
      for (let i = 0; i < count; i++) {
        const t0 = i / count;
        const t1 = (i + 1) / count;
        const piece: BarPiece = {
          g: new Graphics(),
          ax: ax + (bx - ax) * t0,
          ay: ay + (by - ay) * t0,
          bx: ax + (bx - ax) * t1,
          by: ay + (by - ay) * t1,
          h,
          posts: [],
          colors: wood ? SPOON : METAL,
        };
        if (posts && (i === 0 || i % 3 === 0)) piece.posts.push({ x: piece.ax + (piece.bx - piece.ax) * 0.15, y: piece.ay + (piece.by - piece.ay) * 0.15 });
        if (posts && i === count - 1) piece.posts.push({ x: piece.ax + (piece.bx - piece.ax) * 0.85, y: piece.ay + (piece.by - piece.ay) * 0.85 });
        parent.addChild(piece.g);
        this.pieces.push(piece);
      }
    };
    RAILS.forEach((rail) => add(rail.ax, rail.ay, rail.bx, rail.by, rail.h, true, rail.material === "wood"));
    GRIND_LINES.filter((line) => line.kind === "coping" && line.bar).forEach((line) => add(line.ax, line.ay, line.bx, line.by, line.h, false));
  }

  update(camera: Camera, focus: SortFocus): void {
    const { a, b } = this;
    for (const piece of this.pieces) {
      let key = Math.max(camera.sortKey(piece.ax, piece.ay), camera.sortKey(piece.bx, piece.by)) + 0.4;
      const mx = (piece.ax + piece.bx) / 2;
      const my = (piece.ay + piece.by) / 2;
      // Grinding or flying just over this piece: the skater stays on top of the bar.
      if (focus.z >= piece.h - 3 && Math.hypot(focus.x - mx, focus.y - my) < TILE * 0.8) key = Math.min(key, focus.key - 0.5);
      piece.g.zIndex = key;
      const g = piece.g.clear();
      for (const post of piece.posts) {
        camera.projectInto(post.x, post.y, piece.h, a);
        if (a.depth < NEAR_DEPTH) continue;
        camera.projectInto(post.x, post.y, terrainAt(post.x, post.y), b);
        const w = Math.max(2, a.scale * 1.5);
        g.rect(a.x - w / 2 - 1, a.y, w + 2, b.y - a.y).fill(piece.colors.ink);
        g.rect(a.x - w / 2, a.y, w, b.y - a.y).fill(piece.colors.dark);
      }
      camera.projectInto(piece.ax, piece.ay, piece.h, a);
      camera.projectInto(piece.bx, piece.by, piece.h, b);
      if (a.depth < NEAR_DEPTH || b.depth < NEAR_DEPTH) {
        g.clear();
        continue;
      }
      const thick = Math.max(2, a.scale * 2);
      const c = piece.colors;
      g.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ width: thick + 2, color: c.ink, cap: "butt" });
      g.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ width: thick, color: c.mid, cap: "butt" });
      g.moveTo(a.x, a.y - thick * 0.25).lineTo(b.x, b.y - thick * 0.25).stroke({ width: Math.max(1, thick * 0.35), color: c.light, cap: "butt" });
    }
  }

  destroy(): void {
    this.pieces.forEach((piece) => piece.g.destroy());
  }
}

/** Trees were painted for the old top-down scale; next to a full-size skater they need to be bigger. */
const TREE_SCALE = 2.6;

/** Rows of round Gen 2 trees on the lawn outside the plaza walls. */
export class Trees {
  private readonly trees: Array<{ sprite: Sprite; x: number; y: number }> = [];
  private readonly p: Projected = { x: 0, y: 0, scale: 1, depth: 1 };

  constructor(texture: Texture, parent: Container) {
    const cols = PARK_W / TILE;
    const rows = PARK_H / TILE;
    const band = Math.min(10, MARGIN_TILES);
    for (let row = -band; row < rows + band; row++) {
      for (let col = -band; col < cols + band; col++) {
        const inside = col >= 0 && row >= 0 && col < cols && row < rows;
        if (inside) continue;
        const ring = Math.max(-1 - col, col - cols, -1 - row, row - rows);
        if (ring < 1 || (col + row) % 2 !== 0) continue;
        const sprite = new Sprite(texture);
        sprite.anchor.set(0.5, 1);
        const x = col * TILE + TILE / 2;
        const y = row * TILE + TILE - 2;
        parent.addChild(sprite);
        this.trees.push({ sprite, x, y });
      }
    }
  }

  update(camera: Camera, viewW: number, viewH: number): void {
    const p = this.p;
    for (const tree of this.trees) {
      camera.projectInto(tree.x, tree.y, 0, p);
      const size = p.scale * TREE_SCALE;
      const visible =
        p.depth > NEAR_DEPTH * 2 && p.x > -size * TREE_SIZE.width && p.x < viewW + size * TREE_SIZE.width && p.y > -10 && p.y < viewH + size * TREE_SIZE.height;
      tree.sprite.visible = visible;
      if (!visible) continue;
      tree.sprite.position.set(p.x, p.y);
      tree.sprite.zIndex = camera.sortKey(tree.x, tree.y);
      tree.sprite.scale.set(size);
    }
  }

  destroy(): void {
    this.trees.forEach((tree) => tree.sprite.destroy());
  }
}

// --- Backdrop: kitchen wall and the far floor -------------------------------------

const WALL_BANDS = [0xe8dcc4, 0xeee4d0, 0xf2eadc, 0xf6f0e4] as const;
const FAR_FLOOR = 0xd8c4a4;
const SKY_BANDS = [0x8cb8e0, 0xa4c8e8, 0xbcd8ec, 0xd4e4ec] as const;
const FAR_GRASS = 0x5c8448;

/**
 * Drawn first: the kitchen wall above the horizon in a few flat 16-bit bands
 * (the furniture covers most of it), and the floor colour below it for the
 * ground beyond the painted plane.
 */
export class Backdrop {
  readonly g = new Graphics();
  private readonly bands: readonly number[];
  private readonly ground: number;

  constructor(theme: "kitchen" | "underpass") {
    this.bands = theme === "kitchen" ? WALL_BANDS : SKY_BANDS;
    this.ground = theme === "kitchen" ? FAR_FLOOR : FAR_GRASS;
  }

  update(camera: Camera): void {
    const g = this.g.clear();
    const w = camera.width;
    const h = camera.height;
    const horizon = Math.round(camera.horizonY());
    if (horizon > 0) {
      const band = Math.max(4, Math.ceil(horizon / this.bands.length));
      this.bands.forEach((color, i) => {
        const y0 = i * band;
        if (y0 < horizon) g.rect(0, y0, w, Math.min(band, horizon - y0)).fill(color);
      });
    }
    g.rect(0, Math.max(0, horizon), w, h - Math.max(0, horizon)).fill(this.ground);
  }

  destroy(): void {
    this.g.destroy();
  }
}

// --- Giant kitchen furniture ---------------------------------------------------------

/** A rectangle drawn on the face that looks into the room: door, handle, oven window. */
interface Panel {
  s0: number;
  s1: number;
  z0: number;
  z1: number;
  color: number;
}

interface Furniture {
  g: Graphics;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  z0: number;
  z1: number;
  color: number;
  shadow: number;
  /** Outward normal of the face that looks into the kitchen, and its panels. */
  front: [number, number];
  panels: Panel[];
}

const CABINET = 0xc8925a;
const CABINET_SHADE = 0x9a6c40;
const DOOR = 0xb07c48;
const HANDLE = 0xd8dce4;
const COUNTERTOP = 0xece8e0;
const COUNTER_EDGE = 0xb8b4ac;
const FRIDGE = 0xf4f4f0;
const FRIDGE_SHADE = 0xc8ccd0;
const OVEN = 0x404048;
const OVEN_GLASS = 0x181820;

/**
 * The kitchen around the floor, at mouse scale: base cabinets with a
 * countertop and wall cabinets above, a fridge and an oven. Background only
 * (no collision); the depth filter blurs them into the haze at the top.
 */
export class Buildings {
  private readonly items: Furniture[] = [];
  private readonly corners: Projected[] = Array.from({ length: 4 }, () => ({ x: 0, y: 0, scale: 1, depth: 1 }));

  constructor(parent: Container) {
    const add = (f: Omit<Furniture, "g">) => {
      const g = new Graphics();
      parent.addChild(g);
      this.items.push({ ...f, g });
    };
    const DEPTH = 150;
    const BASE_TOP = 330;
    /** A run of base cabinets along one side, `front` pointing into the room. */
    const run = (x0: number, y0: number, x1: number, y1: number, front: [number, number]) => {
      const width = front[0] === 0 ? x1 - x0 : y1 - y0;
      const doors = Math.max(1, Math.round(width / 130));
      const panels: Panel[] = [];
      for (let i = 0; i < doors; i++) {
        const s0 = (width / doors) * i + 8;
        const s1 = (width / doors) * (i + 1) - 8;
        panels.push({ s0, s1, z0: 52, z1: BASE_TOP - 16, color: DOOR });
        const mid = (s0 + s1) / 2;
        panels.push({ s0: mid - 18, s1: mid + 18, z0: BASE_TOP - 44, z1: BASE_TOP - 36, color: HANDLE });
      }
      add({ x0, y0, x1, y1, z0: 36, z1: BASE_TOP, color: CABINET, shadow: CABINET_SHADE, front, panels });
      // Countertop slab overhanging a little.
      const o = 10;
      add({
        x0: x0 - (front[0] === -1 ? o : 0),
        y0: y0 - (front[1] === -1 ? o : 0),
        x1: x1 + (front[0] === 1 ? o : 0),
        y1: y1 + (front[1] === 1 ? o : 0),
        z0: BASE_TOP,
        z1: BASE_TOP + 16,
        color: COUNTERTOP,
        shadow: COUNTER_EDGE,
        front,
        panels: [],
      });
    };
    const wallCabinets = (x0: number, y0: number, x1: number, y1: number, front: [number, number]) => {
      const width = front[0] === 0 ? x1 - x0 : y1 - y0;
      const doors = Math.max(1, Math.round(width / 120));
      const panels: Panel[] = [];
      for (let i = 0; i < doors; i++) {
        const s0 = (width / doors) * i + 8;
        const s1 = (width / doors) * (i + 1) - 8;
        panels.push({ s0, s1, z0: 600, z1: 800, color: DOOR });
        const mid = (s0 + s1) / 2;
        panels.push({ s0: mid - 18, s1: mid + 18, z0: 610, z1: 618, color: HANDLE });
      }
      add({ x0, y0, x1, y1, z0: 590, z1: 810, color: CABINET, shadow: CABINET_SHADE, front, panels });
    };

    // North: cabinets, countertop and wall cabinets.
    run(-DEPTH, -DEPTH, PARK_W + DEPTH, 16, [0, 1]);
    wallCabinets(0, -DEPTH, PARK_W, -60, [0, 1]);
    // South: an island of cabinets.
    run(-DEPTH, PARK_H - 16, PARK_W + DEPTH, PARK_H + DEPTH, [0, -1]);
    // West: the fridge, then cabinets.
    add({
      x0: -DEPTH - 20,
      y0: 16,
      x1: 16,
      y1: 320,
      z0: 36,
      z1: 900,
      color: FRIDGE,
      shadow: FRIDGE_SHADE,
      front: [1, 0],
      panels: [
        { s0: 6, s1: 298, z0: 300, z1: 304, color: FRIDGE_SHADE },
        { s0: 260, s1: 270, z0: 360, z1: 560, color: HANDLE },
        { s0: 260, s1: 270, z0: 120, z1: 260, color: HANDLE },
      ],
    });
    run(-DEPTH, 320, 16, PARK_H - 16, [1, 0]);
    // East: an oven between cabinets.
    run(PARK_W - 16, 16, PARK_W + DEPTH, 260, [-1, 0]);
    add({
      x0: PARK_W - 16,
      y0: 260,
      x1: PARK_W + DEPTH,
      y1: 500,
      z0: 36,
      z1: 330,
      color: OVEN,
      shadow: OVEN_GLASS,
      front: [-1, 0],
      panels: [
        { s0: 30, s1: 210, z0: 90, z1: 250, color: OVEN_GLASS },
        { s0: 30, s1: 210, z0: 272, z1: 282, color: HANDLE },
      ],
    });
    run(PARK_W - 16, 500, PARK_W + DEPTH, PARK_H - 16, [-1, 0]);
  }

  update(camera: Camera): void {
    const eye = camera.eye();
    const [c0, c1, c2, c3] = this.corners as [Projected, Projected, Projected, Projected];
    const quad = (g: Graphics, ax: number, ay: number, bx: number, by: number, z0: number, z1: number, color: number) => {
      camera.projectInto(ax, ay, z0, c0);
      camera.projectInto(bx, by, z0, c1);
      camera.projectInto(bx, by, z1, c2);
      camera.projectInto(ax, ay, z1, c3);
      if (c0.depth < NEAR_DEPTH || c1.depth < NEAR_DEPTH || c2.depth < NEAR_DEPTH || c3.depth < NEAR_DEPTH) return;
      g.poly([c0.x, c0.y, c1.x, c1.y, c2.x, c2.y, c3.x, c3.y]).fill(color);
    };
    for (const f of this.items) {
      const g = f.g.clear();
      f.g.zIndex = camera.sortKey((f.x0 + f.x1) / 2, (f.y0 + f.y1) / 2) - 2000;
      // Faces as (a, b, outward normal), walked so the face's "s" runs left to right seen from outside.
      const faces: Array<[number, number, number, number, number, number]> = [
        [f.x0, f.y1, f.x1, f.y1, 0, 1],
        [f.x1, f.y0, f.x0, f.y0, 0, -1],
        [f.x0, f.y0, f.x0, f.y1, -1, 0],
        [f.x1, f.y1, f.x1, f.y0, 1, 0],
      ];
      for (const [ax, ay, bx, by, nx, ny] of faces) {
        const mx = (ax + bx) / 2;
        const my = (ay + by) / 2;
        if (nx * (eye.x - mx) + ny * (eye.y - my) <= 0) continue;
        const isFront = nx === f.front[0] && ny === f.front[1];
        quad(g, ax, ay, bx, by, f.z0, f.z1, isFront ? f.color : f.shadow);
        if (!isFront) continue;
        const width = Math.hypot(bx - ax, by - ay);
        const ux = (bx - ax) / width;
        const uy = (by - ay) / width;
        for (const p of f.panels) {
          quad(g, ax + ux * p.s0, ay + uy * p.s0, ax + ux * p.s1, ay + uy * p.s1, p.z0, p.z1, p.color);
        }
      }
      // Bottom of overhanging things (countertop, wall cabinets) when seen from below.
      if (f.z0 > eye.z) {
        camera.projectInto(f.x0, f.y0, f.z0, c0);
        camera.projectInto(f.x1, f.y0, f.z0, c1);
        camera.projectInto(f.x1, f.y1, f.z0, c2);
        camera.projectInto(f.x0, f.y1, f.z0, c3);
        if (Math.min(c0.depth, c1.depth, c2.depth, c3.depth) >= NEAR_DEPTH) g.poly([c0.x, c0.y, c1.x, c1.y, c2.x, c2.y, c3.x, c3.y]).fill(f.shadow);
      }
    }
  }

  destroy(): void {
    this.items.forEach((b) => b.g.destroy());
  }
}

// --- Pool opening mask ---------------------------------------------------------------

/**
 * The inside of a sunken pool is only visible through its opening at floor
 * level. The pool meshes are drawn after the floor and clipped to the
 * opening as seen from the camera, so the floor in front hides what it should.
 */
export class PoolMask {
  readonly g = new Graphics();
  private readonly outlines: Array<Array<{ x: number; y: number }>>;
  private readonly p: Projected = { x: 0, y: 0, scale: 1, depth: 1 };

  constructor() {
    this.outlines = OBSTACLES.flatMap((o) => (o.kind === "pool" ? poolOutlines(o, 10) : []));
  }

  get empty(): boolean {
    return this.outlines.length === 0;
  }

  update(camera: Camera): void {
    const g = this.g.clear();
    for (const outline of this.outlines) {
      const clipped = clipToNear(outline, camera);
      if (clipped.length < 3) continue;
      const flat: number[] = [];
      for (const point of clipped) {
        camera.projectInto(point.x, point.y, 0, this.p);
        flat.push(this.p.x, this.p.y);
      }
      g.poly(flat).fill(0xffffff);
    }
  }

  destroy(): void {
    this.g.destroy();
  }
}

/** Sutherland-Hodgman against the near plane, on the floor (depth is linear in x, y there). */
function clipToNear(points: ReadonlyArray<{ x: number; y: number }>, camera: Camera, z = 0): Array<{ x: number; y: number }> {
  const out: Array<{ x: number; y: number }> = [];
  const limit = NEAR_DEPTH + 0.5;
  const depth = (pt: { x: number; y: number }) => camera.depthAt(pt.x, pt.y, z) - limit;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    if (!a || !b) continue;
    const da = depth(a);
    const db = depth(b);
    if (da >= 0) out.push(a);
    if (da >= 0 !== db >= 0) {
      const t = da / (da - db);
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
  }
  return out;
}

// --- City skyline ------------------------------------------------------------------

interface CityBlock {
  g: Graphics;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  h: number;
  wall: number;
  shadow: number;
  windows: number;
  lit: number;
  seed: number;
}

const FACADES: ReadonlyArray<readonly [number, number]> = [
  [0xb8a890, 0x8c7c68],
  [0xa86850, 0x7c4c3c],
  [0x9098a8, 0x687080],
  [0xc8b878, 0x988850],
  [0x889880, 0x607058],
];
const WINDOW_DARK = 0x384860;
const WINDOW_LIT = 0xf0d890;
const FLOOR_H = 14;
const BAY_W = 12;

/**
 * Blocky city buildings around the underpass, past the trees. They're only
 * background: no collision, flat-shaded faces with window grids, and the
 * depth filter blurs them into the haze at the top of the frame.
 */
export class City {
  private readonly items: CityBlock[] = [];
  private readonly corners: Projected[] = Array.from({ length: 4 }, () => ({ x: 0, y: 0, scale: 1, depth: 1 }));

  constructor(parent: Container) {
    const rand = mulberry32(0x5e5);
    const ring = TILE * 26;
    const place = (x: number, y: number, w: number, d: number) => {
      const facade = FACADES[Math.floor(rand() * FACADES.length)] ?? FACADES[0];
      const g = new Graphics();
      parent.addChild(g);
      this.items.push({
        g,
        x0: x - w / 2,
        y0: y - d / 2,
        x1: x + w / 2,
        y1: y + d / 2,
        h: 70 + Math.floor(rand() * 7) * 18,
        wall: facade?.[0] ?? 0xb8a890,
        shadow: facade?.[1] ?? 0x8c7c68,
        windows: WINDOW_DARK,
        lit: WINDOW_LIT,
        seed: Math.floor(rand() * 1e6),
      });
    };
    // North and south rows, then west and east, with gaps between blocks.
    for (let x = -ring * 0.6; x < PARK_W + ring * 0.6; ) {
      const w = 70 + Math.floor(rand() * 4) * 16;
      place(x + w / 2, -ring - 30, w, 60);
      place(x + w / 2, PARK_H + ring + 30, w, 60);
      x += w + 18 + rand() * 30;
    }
    for (let y = -ring * 0.2; y < PARK_H + ring * 0.2; ) {
      const d = 70 + Math.floor(rand() * 4) * 16;
      place(-ring - 30, y + d / 2, 60, d);
      place(PARK_W + ring + 30, y + d / 2, 60, d);
      y += d + 18 + rand() * 30;
    }
  }

  update(camera: Camera): void {
    const eye = camera.eye();
    const [c0, c1, c2, c3] = this.corners as [Projected, Projected, Projected, Projected];
    for (const b of this.items) {
      const g = b.g.clear();
      b.g.zIndex = camera.sortKey((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2);
      const faces: Array<[number, number, number, number, number, number, boolean]> = [
        // ax, ay, bx, by, nx, ny, lit side
        [b.x0, b.y1, b.x1, b.y1, 0, 1, true],
        [b.x1, b.y0, b.x0, b.y0, 0, -1, false],
        [b.x0, b.y0, b.x0, b.y1, -1, 0, false],
        [b.x1, b.y1, b.x1, b.y0, 1, 0, true],
      ];
      for (const [ax, ay, bx, by, nx, ny, sunny] of faces) {
        const mx = (ax + bx) / 2;
        const my = (ay + by) / 2;
        if (nx * (eye.x - mx) + ny * (eye.y - my) <= 0) continue;
        camera.projectInto(ax, ay, 0, c0);
        camera.projectInto(bx, by, 0, c1);
        camera.projectInto(bx, by, b.h, c2);
        camera.projectInto(ax, ay, b.h, c3);
        if (c0.depth < NEAR_DEPTH || c1.depth < NEAR_DEPTH) continue;
        if (Math.max(c0.x, c1.x) < -50 || Math.min(c0.x, c1.x) > camera.width + 50) continue;
        g.poly([c0.x, c0.y, c1.x, c1.y, c2.x, c2.y, c3.x, c3.y]).fill(sunny ? b.wall : b.shadow);
        // Windows only when the face is big enough on screen to read them.
        if (Math.abs(c0.y - c3.y) < 30) continue;
        const width = Math.hypot(bx - ax, by - ay);
        const bays = Math.max(1, Math.floor(width / BAY_W));
        const floors = Math.floor((b.h - 8) / FLOOR_H);
        const ux = (bx - ax) / width;
        const uy = (by - ay) / width;
        const pad = (width - bays * BAY_W) / 2;
        for (let f = 0; f < floors; f++) {
          const z0 = 8 + f * FLOOR_H;
          for (let i = 0; i < bays; i++) {
            const s0 = pad + i * BAY_W + 3;
            const s1 = s0 + BAY_W - 6;
            camera.projectInto(ax + ux * s0, ay + uy * s0, z0, c0);
            camera.projectInto(ax + ux * s1, ay + uy * s1, z0, c1);
            camera.projectInto(ax + ux * s1, ay + uy * s1, z0 + 7, c2);
            camera.projectInto(ax + ux * s0, ay + uy * s0, z0 + 7, c3);
            const hash = ((b.seed + f * 31 + i * 17) * 2654435761) >>> 0;
            g.poly([c0.x, c0.y, c1.x, c1.y, c2.x, c2.y, c3.x, c3.y]).fill(hash % 7 === 0 ? b.lit : b.windows);
          }
        }
      }
    }
  }

  destroy(): void {
    this.items.forEach((b) => b.g.destroy());
  }
}

// --- Highway deck overhead -----------------------------------------------------------

const DECK = 0x6c6c70;
const DECK_DARK = 0x4c4c52;
const DECK_EDGE = 0x9a9aa0;

/**
 * The underside of the highway the park is built under: a concrete slab
 * resting on the columns, with cross beams. Seen from below, clipped at the
 * camera's near plane so it works right over your head.
 */
export class HighwayDeck {
  readonly g = new Graphics();
  private readonly p: Projected = { x: 0, y: 0, scale: 1, depth: 1 };

  constructor(
    private readonly z: number,
    private readonly x0: number,
    private readonly y0: number,
    private readonly x1: number,
    private readonly y1: number,
  ) {}

  update(camera: Camera): void {
    this.g.clear();
    const eye = camera.eye();
    if (eye.z >= this.z) return;
    this.fill(camera, [
      { x: this.x0, y: this.y0 },
      { x: this.x1, y: this.y0 },
      { x: this.x1, y: this.y1 },
      { x: this.x0, y: this.y1 },
    ], this.z, DECK);
    // Cross beams every few metres, and the two edge girders.
    for (let x = this.x0 + 60; x < this.x1; x += 150) {
      this.fill(camera, [
        { x, y: this.y0 },
        { x: x + 22, y: this.y0 },
        { x: x + 22, y: this.y1 },
        { x, y: this.y1 },
      ], this.z - 0.5, DECK_DARK);
    }
    for (const y of [this.y0, this.y1 - 26]) {
      this.fill(camera, [
        { x: this.x0, y },
        { x: this.x1, y },
        { x: this.x1, y: y + 26 },
        { x: this.x0, y: y + 26 },
      ], this.z - 0.5, DECK_EDGE);
    }
  }

  private fill(camera: Camera, poly: Array<{ x: number; y: number }>, z: number, color: number): void {
    const clipped = clipToNear(poly, camera, z);
    if (clipped.length < 3) return;
    const flat: number[] = [];
    for (const pt of clipped) {
      camera.projectInto(pt.x, pt.y, z, this.p);
      flat.push(this.p.x, this.p.y);
    }
    this.g.poly(flat).fill(color);
  }

  destroy(): void {
    this.g.destroy();
  }
}
