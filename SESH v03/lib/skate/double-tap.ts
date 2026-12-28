/** A tap, and not a drag: let go this soon (ms), without moving this far (px). */
export const TAP_MS = 260;
export const TAP_PX = 14;
/** The second tap comes within this long of the first (ms, let go to let go). */
export const DOUBLE_TAP_MS = 380;

export const isTap = (ms: number, far: number): boolean => ms <= TAP_MS && far < TAP_PX;

/** Two taps in a row on the same thing. Only taps are told (never a trick's drag): `tap` is true on the second. */
export class DoubleTap {
  private last = -Infinity;
  tap(now: number): boolean {
    const second = now - this.last < DOUBLE_TAP_MS;
    this.last = second ? -Infinity : now;
    return second;
  }
  /** Something else was touched in between. */
  reset(): void {
    this.last = -Infinity;
  }
}
