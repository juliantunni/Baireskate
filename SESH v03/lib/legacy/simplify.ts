import type { GraffitiStroke } from "./types";

/**
 * Fewer points for the same line: a stroke is recorded with a point every few
 * centimetres, but along a straight or gently curving run most of them add
 * nothing. Ramer–Douglas–Peucker drops every point the line passes within
 * `tolerance` of anyway (a tenth of the line's width), piece by piece. Points
 * where the surface turns (normal) or the paint meets an edge (reach) stay, as do
 * each piece's ends, so the paint looks the same and still never hangs off a
 * ledge. Each straightened run keeps its middle point too, so curves stay
 * round. Typically 3–4 times fewer points.
 */
const TOLERANCE = 0.12;
/** How far (world units) the thinned line may leave the surface it was painted on (paint sits 0.1 above it). */
const SURFACE = 0.04;
/** Below this change in the normal (summed over x, y, z) the surface counts as flat. */
const NORMAL_TURN = 0.08;

export function simplifyStroke(k: GraffitiStroke): GraffitiStroke {
  if (k.lite) return k;
  const n = k.pts.length / 6;
  const tol = Math.max(0.04, k.width * TOLERANCE);
  const reach = k.reach;
  const P = k.pts;
  const keep = new Uint8Array(n);

  // How badly point i would be missed by the straight run a→b: over 1, it must stay.
  const stray = (a: number, b: number, i: number): number => {
    const ax = P[a * 6]!, ay = P[a * 6 + 1]!, az = P[a * 6 + 2]!;
    const dx = P[b * 6]! - ax, dy = P[b * 6 + 1]! - ay, dz = P[b * 6 + 2]! - az;
    const len = dx * dx + dy * dy + dz * dz;
    const ix = P[i * 6]!, iy = P[i * 6 + 1]!, iz = P[i * 6 + 2]!;
    const t = len > 0 ? Math.max(0, Math.min(1, ((ix - ax) * dx + (iy - ay) * dy + (iz - az) * dz) / len)) : 0;
    const ex = ax + dx * t - ix, ey = ay + dy * t - iy, ez = az + dz * t - iz;
    // Sideways a little is fine; off the surface (lifting off a bowl's wall, sinking into a ledge) hardly.
    let worst = Math.hypot(ex, ey, ez) / tol;
    worst = Math.max(worst, Math.abs(ex * P[i * 6 + 3]! + ey * P[i * 6 + 4]! + ez * P[i * 6 + 5]!) / SURFACE);
    let turn = 0;
    for (let j = 3; j < 6; j++) turn += Math.abs(P[i * 6 + j]! - (P[a * 6 + j]! + (P[b * 6 + j]! - P[a * 6 + j]!) * t));
    worst = Math.max(worst, turn / NORMAL_TURN);
    if (reach) {
      for (let s = 0; s < 2; s++) {
        const r = reach[a * 2 + s]! + (reach[b * 2 + s]! - reach[a * 2 + s]!) * t;
        worst = Math.max(worst, Math.abs(reach[i * 2 + s]! - r) / tol);
      }
    }
    return worst;
  };

  const starts = [0, ...k.breaks.filter((b) => b > 0 && b < n), n];
  for (let s = 0; s < starts.length - 1; s++) {
    const first = starts[s]!;
    const last = starts[s + 1]! - 1;
    if (last < first) continue;
    keep[first] = 1;
    keep[last] = 1;
    const stack: [number, number][] = [[first, last]];
    while (stack.length) {
      const [a, b] = stack.pop()!;
      let worst = -1;
      let at = -1;
      for (let i = a + 1; i < b; i++) {
        const d = stray(a, b, i);
        if (d > worst) {
          worst = d;
          at = i;
        }
      }
      if (worst > 1) {
        keep[at] = 1;
        stack.push([a, at], [at, b]);
      } else if (b - a > 1) {
        // One more point halfway along each run, so curves stay round instead of turning into corners.
        keep[(a + b) >> 1] = 1;
      }
    }
  }

  const index = new Map<number, number>();
  const pts: number[] = [];
  const lean: number[] | undefined = reach ? [] : undefined;
  for (let i = 0; i < n; i++) {
    if (!keep[i]) continue;
    index.set(i, index.size);
    for (let j = 0; j < 6; j++) pts.push(P[i * 6 + j]!);
    lean?.push(reach![i * 2]!, reach![i * 2 + 1]!);
  }
  const breaks = k.breaks.filter((b) => index.has(b)).map((b) => index.get(b)!);
  return { ...k, pts, breaks, ...(lean ? { reach: lean } : {}), lite: true };
}
