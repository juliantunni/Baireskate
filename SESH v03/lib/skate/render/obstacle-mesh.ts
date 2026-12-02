import { TILE } from "../constants";
import { obstacleFloor, obstacleHeight, type Obstacle } from "../world";
import { ATLAS, ATLAS_CELL, ATLAS_H, ATLAS_W } from "./park-art";

/**
 * Renderer-independent mesh of one obstacle: quads (4 corners each) in world
 * units (x, y on the floor, h up), atlas UVs, and one outward normal per quad.
 */
export interface ObstacleGeometry {
  /** x, y, h per vertex. */
  positions: Float32Array;
  /** u, v per vertex (0..1 in the atlas). */
  uvs: Float32Array;
  /** nx, ny, nh per quad (not normalized). */
  normals: Float32Array;
}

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
export function obstacleQuads(o: Obstacle): ObstacleGeometry {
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
  const data: number[] = [];
  const normals: number[] = [];

  for (const [cx0, cx1] of spans(o.x0, o.x1)) {
    for (const [cy0, cy1] of spans(o.y0, o.y1)) {
      const quad = (corners: number[][], uv: number[][], normal: [number, number, number]) => {
        corners.forEach((corner, k) => {
          data.push(corner[0] ?? 0, corner[1] ?? 0, corner[2] ?? 0, (uv[k]?.[0] ?? 0) / ATLAS_W, (uv[k]?.[1] ?? 0) / ATLAS_H);
        });
        normals.push(...normal);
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

    }
  }
  const vertexCount = data.length / 5;
  const positions = new Float32Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);
  for (let k = 0; k < vertexCount; k++) {
    positions[k * 3] = data[k * 5] ?? 0;
    positions[k * 3 + 1] = data[k * 5 + 1] ?? 0;
    positions[k * 3 + 2] = data[k * 5 + 2] ?? 0;
    uvs[k * 2] = data[k * 5 + 3] ?? 0;
    uvs[k * 2 + 1] = data[k * 5 + 4] ?? 0;
  }
  return { positions, uvs, normals: new Float32Array(normals) };
}
