import { isTap } from "./double-tap";
import { controls } from "./input";

/** How far (px) a drag goes to reach the edge of a stick. */
const FLICK_RADIUS = 56;
const DRIVE_RADIUS = 70;
/** Below this share of the drive radius the "stick" is centred. */
const DRIVE_DEAD_ZONE = 0.18;
/** Double tap / double click on the playfield swings the camera behind the skater. */
const DOUBLE_TAP_S = 0.32;
const DOUBLE_TAP_PX = 48;

export interface PlayfieldInputOptions {
  /** Only react while a session is running. */
  playing(): boolean;
  /** Game clock, in seconds. */
  now(): number;
  /** Swing the camera back behind the skater. */
  recenter(): void;
  /** First user gesture: lets audio start. */
  unlock(): void;
  /** A press on something on screen (another player): true takes it, so it's not a trick. */
  pick?(at: { x: number; y: number }, now: number): boolean;
  /** On your own skater: two taps there open their menu, they don't swing the camera. */
  onSelf?(at: { x: number; y: number }): boolean;
  /** A press let go right where it went down: a tap, not a trick. */
  tap?(at: { x: number; y: number }, now: number): void;
}

/**
 * Pointer input on the playfield.
 *
 * Touch and pen: a drag anywhere is the right stick (flicks, grabs, grinds,
 * manuals), as before.
 *
 * Mouse, so the game plays with the mouse alone:
 *   - left button: the right stick, the same drag gestures as on touch;
 *   - right button: push (each press is a kick, so fast clicks push harder),
 *     and while held, dragging is the left stick: sideways steers, forward
 *     (up) leaves over the lip, back (down) brakes, circling switches stance.
 * Both buttons work at once (ride with the right, trick with the left);
 * while the left drag runs, the steering holds where it was.
 *
 * Returns the flick trail (for the on-screen streak) and a detach function.
 */
export function attachPlayfieldInput(el: HTMLElement, options: PlayfieldInputOptions) {
  const trail: Array<{ x: number; y: number; t: number }> = [];
  let flick: { x: number; y: number; id: number; since: number; far: number } | null = null;
  let drive: { x: number; y: number } | null = null;
  /** The drive stick's current value, so it can be held steady while the same mouse does a trick. */
  let driveStick = { x: 0, y: 0 };
  let lastMouse = { x: 0, y: 0 };
  let lastTap = { t: -1, x: 0, y: 0 };
  /** Browsers replay touches as mouse events afterwards: ignore those. */
  let lastTouchAt = -Infinity;
  const fromTouch = () => performance.now() - lastTouchAt < 1000;

  const local = (event: MouseEvent) => {
    const rect = el.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };

  const tapped = (at: { x: number; y: number }) => {
    const t = options.now();
    if (options.onSelf?.(at)) lastTap = { t: -1, x: 0, y: 0 };
    else if (t - lastTap.t < DOUBLE_TAP_S && Math.hypot(at.x - lastTap.x, at.y - lastTap.y) < DOUBLE_TAP_PX) {
      options.recenter();
      lastTap = { t: -1, x: 0, y: 0 };
    } else {
      lastTap = { t, ...at };
    }
  };

  // --- Right stick (flick) ---------------------------------------------------
  const flickStart = (at: { x: number; y: number }, id: number, since: number) => {
    if (flick) return;
    options.unlock();
    flick = { ...at, id, since, far: 0 };
    trail.length = 0;
    trail.push({ ...at, t: options.now() });
    controls.flickBegin();
  };
  const flickMove = (at: { x: number; y: number }) => {
    if (!flick) return;
    trail.push({ ...at, t: options.now() });
    flick.far = Math.max(flick.far, Math.hypot(at.x - flick.x, at.y - flick.y));
    const dx = (at.x - flick.x) / FLICK_RADIUS;
    const dy = (at.y - flick.y) / FLICK_RADIUS;
    const length = Math.hypot(dx, dy);
    const k = length > 1 ? 1 / length : 1;
    controls.flickMove(dx * k, dy * k, dx, dy);
  };
  const flickStop = () => {
    if (!flick) return;
    flick = null;
    controls.flickEnd();
    // One mouse does both: while the trick drag ran, steering stayed put. Pick it up from here.
    if (drive) drive = { x: lastMouse.x - driveStick.x * DRIVE_RADIUS, y: lastMouse.y - driveStick.y * DRIVE_RADIUS };
  };

  /** The finger (or the button) up: a tap, if it never went anywhere. */
  const flickUp = (now: number) => {
    const from = flick;
    flickStop();
    if (from && isTap(now - from.since, from.far)) options.tap?.({ x: from.x, y: from.y }, now);
  };

  // --- Left stick (drive, right mouse button) ---------------------------------
  const driveStart = (at: { x: number; y: number }) => {
    options.unlock();
    drive = { ...at };
    driveStick = { x: 0, y: 0 };
    controls.kick();
  };
  const driveMove = (at: { x: number; y: number }) => {
    // Holding the trick button too: the mouse is busy with the trick, so steering holds.
    if (!drive || flick) return;
    let dx = (at.x - drive.x) / DRIVE_RADIUS;
    let dy = (at.y - drive.y) / DRIVE_RADIUS;
    const length = Math.hypot(dx, dy);
    if (length > 1) {
      // Past the rim the anchor follows, like a floating stick, so a long drag never gets stuck.
      drive.x += (at.x - drive.x) * (1 - 1 / length);
      drive.y += (at.y - drive.y) * (1 - 1 / length);
      dx /= length;
      dy /= length;
    }
    driveStick = Math.hypot(dx, dy) < DRIVE_DEAD_ZONE ? { x: 0, y: 0 } : { x: dx, y: dy };
    controls.setStick(driveStick.x, driveStick.y);
  };
  const driveStop = () => {
    if (!drive) return;
    drive = null;
    driveStick = { x: 0, y: 0 };
    controls.setStick(0, 0);
  };

  // --- Touch and pen (pointer events) -----------------------------------------
  const onPointerDown = (event: PointerEvent) => {
    if (event.pointerType === "mouse") return;
    lastTouchAt = performance.now();
    if (!options.playing()) return;
    const at = local(event);
    if (!flick && options.pick?.(at, event.timeStamp)) return;
    tapped(at);
    if (flick) return;
    el.setPointerCapture(event.pointerId);
    flickStart(at, event.pointerId, event.timeStamp);
  };
  const onPointerMove = (event: PointerEvent) => {
    if (event.pointerType === "mouse" || !flick || event.pointerId !== flick.id) return;
    flickMove(local(event));
  };
  const onPointerUp = (event: PointerEvent) => {
    if (event.pointerType !== "mouse") lastTouchAt = performance.now();
    if (event.pointerType === "mouse" || !flick || event.pointerId !== flick.id) return;
    if (event.type === "pointercancel") flickStop();
    else flickUp(event.timeStamp);
  };

  // --- Mouse (mouse events fire per button, so the two can be held together) --
  const onMouseDown = (event: MouseEvent) => {
    if (fromTouch() || !options.playing()) return;
    const at = local(event);
    lastMouse = at;
    if (event.button === 0) {
      if (!flick && options.pick?.(at, event.timeStamp)) return;
      tapped(at);
      flickStart(at, -1, event.timeStamp);
    } else if (event.button === 2) {
      event.preventDefault();
      driveStart(at);
    }
  };
  const onMouseMove = (event: MouseEvent) => {
    if ((!flick && !drive) || fromTouch()) return;
    const at = local(event);
    lastMouse = at;
    if (flick && (event.buttons & 1) === 0) flickStop();
    if (drive && (event.buttons & 2) === 0) driveStop();
    flickMove(at);
    driveMove(at);
  };
  const onMouseUp = (event: MouseEvent) => {
    if (fromTouch()) return;
    lastMouse = local(event);
    if (event.button === 0 && flick?.id === -1) flickUp(event.timeStamp);
    if (event.button === 2) driveStop();
  };
  const onContextMenu = (event: Event) => event.preventDefault();
  /** Losing focus mid-drag would leave a stick held. */
  const release = () => {
    flickStop();
    driveStop();
  };

  el.addEventListener("pointerdown", onPointerDown);
  el.addEventListener("pointermove", onPointerMove);
  el.addEventListener("pointerup", onPointerUp);
  el.addEventListener("pointercancel", onPointerUp);
  el.addEventListener("mousedown", onMouseDown);
  window.addEventListener("mousemove", onMouseMove);
  window.addEventListener("mouseup", onMouseUp);
  window.addEventListener("blur", release);
  el.addEventListener("contextmenu", onContextMenu);

  return {
    trail,
    detach() {
      release();
      el.removeEventListener("pointerdown", onPointerDown);
      el.removeEventListener("pointermove", onPointerMove);
      el.removeEventListener("pointerup", onPointerUp);
      el.removeEventListener("pointercancel", onPointerUp);
      el.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
      window.removeEventListener("blur", release);
      el.removeEventListener("contextmenu", onContextMenu);
    },
  };
}
