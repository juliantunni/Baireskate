import { TILE } from "../constants";
import { diagLog } from "../diag";
import { OUTSIDE, WORLD_H as PARK_H, WORLD_W as PARK_W } from "../world";
import { clamp, wrapAngle } from "../math";

/**
 * High Ragnarena-style camera (v03): up above and behind, looking down at
 * about 45 degrees, far enough to see the lines around you. It still turns to
 * follow where you ride, but slowly, so the view stays calm.
 */
/**
 * The two views: high (Ragnarena: up above and behind at about 45 degrees,
 * turning slowly) and the low chase cam (THPS / Skate: just above head height,
 * swinging round quickly behind you, seen through a fisheye).
 */
export const CAMERA_VIEWS = {
  alta: { pitch: (46 * Math.PI) / 180, fov: (42 * Math.PI) / 180, distance: 250, lead: 26, yawGround: 1.1, yawAir: 0.35, facing: 0 },
  // The chase cam swings round quickly, and follows the way the board faces too (turning on the spot).
  seguir: { pitch: (16 * Math.PI) / 180, fov: (62 * Math.PI) / 180, distance: 112, lead: 30, yawGround: 4.2, yawAir: 0.9, facing: 1 },
} as const;
/** How strong each chase view's fisheye is (the high view has none). */
export const FISHEYE = { alta: 0.08, seguir: 0.32 } as const;
export type CameraView = keyof typeof CAMERA_VIEWS;
/** The angle never goes flatter or steeper than this (straight down has no "up" to look along). */
const MIN_PITCH = (2 * Math.PI) / 180;
const MAX_PITCH = (88 * Math.PI) / 180;

const FOLLOW_EASE_MS = 140;
const SNAP_DISTANCE = TILE * 14;
/** Anything closer to the eye than this (world units along the view) is culled. */
export const NEAR_DEPTH = 14;
/** The focus never gets closer than this to the park edge. */
const EDGE_INSET = TILE * 2.5;

/** Below this speed the direction of travel is too noisy to follow. */
const YAW_MIN_SPEED = 22;
const YAW_FULL_SPEED = 90;
const RECENTER_RATE = 9;
/** How fast the camera height follows the skater (1/s). */
const Z_RATE_GROUND = 5;
const Z_RATE_AIR = 1.2;
/** The low cam, in a big air: past this far above (or below) it, it goes after you, faster the further you are. */
const AIR_SLACK = 10;
const AIR_CATCH = 0.3;


export interface Projected {
  x: number;
  y: number;
  /** Screen pixels per world unit at this depth (billboard scale). */
  scale: number;
  depth: number;
}

/**
 * Chase camera, THPS / Skate style: a tilted perspective camera that sits
 * behind the skater and swings around to look where they're rolling. Floor
 * points are rotated into camera space (right / back), then projected; sprites
 * stay upright billboards. `yaw` is the world angle the camera looks along.
 */
export class Camera {
  /** World angle the camera faces (same convention as the skater heading; -PI/2 = north). */
  yaw = -Math.PI / 2;
  private viewW = 1;
  private viewH = 1;
  private focal = 1;
  private view: { pitch: number; fov: number; distance: number; lead: number; yawGround: number; yawAir: number; facing: number } = CAMERA_VIEWS.alta;
  private fovYRad: number = CAMERA_VIEWS.alta.fov;
  private sin = Math.sin(CAMERA_VIEWS.alta.pitch);
  private cos = Math.cos(CAMERA_VIEWS.alta.pitch);
  private focusX = PARK_W / 2;
  private focusY = PARK_H / 2;
  /** Height the camera rides at: follows the skater up onto boxes, slowly in the air. */
  private focusZ = 0;
  /** Double-tap recenter: swing to this yaw quickly, then go back to normal following. */
  private recenterYaw: number | null = null;
  private hasFocus = false;
  private lastDtMs = 16;
  private shakeUntil = 0;
  private shakeX = 0;
  private shakeY = 0;
  /** Forward and right unit vectors on the floor. */
  private fx = 0;
  private fy = -1;
  private rx = 1;
  private ry = 0;

  constructor() {
    this.setYaw(this.yaw);
  }

  /** Switch between the high view and the low chase cam. */
  setView(name: CameraView): void {
    const v = CAMERA_VIEWS[name];
    if (v === this.view) return;
    this.view = v;
    this.sin = Math.sin(v.pitch);
    this.cos = Math.cos(v.pitch);
    this.resize(this.viewW, this.viewH);
  }

  /** Each view's angle (degrees) and how far up it's moved (the look panel, lib/skate/look.ts); in with the next setBlend. */
  tune = { pitch: 16, lift: 0, pitchHigh: 46, liftHigh: 0, pitchDeep: 46, liftDeep: 0 };
  /** What's at the top of the blend: the high view's angle and height (0), or the deep end's (1). */
  deep = 0;
  /** How far to the high view it is now (0 to 1). */
  blend = 0;
  private lift = 0;
  private baseLift = 0;
  /** How far back along the floor the whole view is moved this frame (keepInView). */
  private slide = 0;

  /** Part way between a chase cam (0) and the high view (1), for easing from one to the other. */
  setBlend(t: number): void {
    const a = CAMERA_VIEWS.seguir;
    const b = CAMERA_VIEWS.alta;
    const mix = (x: number, y: number) => x + (y - x) * t;
    const top = (high: number, deep: number) => high + (deep - high) * this.deep;
    this.view = {
      pitch: (mix(this.tune.pitch, top(this.tune.pitchHigh, this.tune.pitchDeep)) * Math.PI) / 180,
      fov: mix(a.fov, b.fov),
      distance: mix(a.distance, b.distance),
      lead: mix(a.lead, b.lead),
      yawGround: mix(a.yawGround, b.yawGround),
      yawAir: mix(a.yawAir, b.yawAir),
      facing: mix(a.facing, b.facing),
    };
    this.blend = t;
    this.baseLift = mix(this.tune.lift, top(this.tune.liftHigh, this.tune.liftDeep));
    this.nudge(0, 0);
    this.resize(this.viewW, this.viewH);
  }

  /** This much more angle (degrees) and height on top of the view's, for this frame (speed). */
  nudge(pitch: number, lift: number): void {
    const angle = clamp(this.view.pitch + (pitch * Math.PI) / 180, MIN_PITCH, MAX_PITCH);
    this.sin = Math.sin(angle);
    this.cos = Math.cos(angle);
    this.lift = this.baseLift + lift;
    this.slide = 0;
  }

  resize(width: number, height: number): void {
    this.viewW = Math.max(1, width);
    this.viewH = Math.max(1, height);
    // Portrait screens get the same horizontal coverage as a 4:3 one, not a keyhole.
    const FOV_Y = this.view.fov;
    const fovY = this.viewH > this.viewW ? 2 * Math.atan(Math.tan(FOV_Y / 2) * Math.min(1.6, this.viewH / this.viewW)) : FOV_Y;
    this.focal = this.viewH / (2 * Math.tan(fovY / 2));
    this.fovYRad = fovY;
  }

  /** Vertical field of view in degrees (for a 3D renderer's camera). */
  get fovYDegrees(): number {
    return (this.fovYRad * 180) / Math.PI;
  }

  /** The point the camera looks at, in world units (x, y on the floor, z up). */
  focusPoint(): { x: number; y: number; z: number } {
    return { x: this.focusX - this.fx * this.slide, y: this.focusY - this.fy * this.slide, z: this.focusZ + this.lift };
  }

  /** Screen y of the horizon (where the sky meets the far ground). */
  horizonY(): number {
    return this.viewH / 2 - this.focal * Math.tan(this.view.pitch) + this.shakeY;
  }

  get width(): number {
    return this.viewW;
  }

  get height(): number {
    return this.viewH;
  }

  update(dtMs: number): void {
    if (!Number.isFinite(dtMs)) diagLog(`camera.update dt ${dtMs}`);
    this.lastDtMs = Number.isFinite(dtMs) ? Math.max(0, dtMs) : 16;
    const now = performance.now();
    if (now < this.shakeUntil) {
      const strength = ((this.shakeUntil - now) / 220) * 3;
      this.shakeX = (Math.random() - 0.5) * strength;
      this.shakeY = (Math.random() - 0.5) * strength;
    } else {
      this.shakeX = 0;
      this.shakeY = 0;
    }
  }

  shake(): void {
    this.shakeUntil = performance.now() + 220;
  }

  /** Snaps the camera behind a heading (new run). */
  snapYaw(angle: number): void {
    this.setYaw(angle);
  }

  /**
   * Swings the camera toward the direction of travel. Slow speeds barely turn
   * it; in the air it lags so spins and airs don't whip the view around.
   */
  steer(vx: number, vy: number, airborne: boolean, hold: boolean, facing?: number): void {
    if (this.recenterYaw !== null) {
      const diff = wrapAngle(this.recenterYaw - this.yaw);
      if (Math.abs(diff) < 0.01) {
        this.setYaw(this.recenterYaw);
        this.recenterYaw = null;
      } else {
        const k = 1 - Math.exp((-this.lastDtMs / 1000) * RECENTER_RATE);
        this.setYaw(this.yaw + diff * k);
        return;
      }
    }
    const speed = Math.hypot(vx, vy);
    if (hold) return;
    // The chase cam (facing > 0): slow or standing, it goes behind the way the board faces, so turning on
    // the spot turns the view too; rolling, behind where you're going, and sooner than the high view.
    if (facing !== undefined && this.view.facing > 0 && !airborne && speed < YAW_FULL_SPEED) {
      const moving = speed >= YAW_MIN_SPEED ? Math.atan2(vy, vx) : facing;
      const blend = clamp((speed - YAW_MIN_SPEED) / (YAW_FULL_SPEED - YAW_MIN_SPEED), 0, 1);
      const target = facing + wrapAngle(moving - facing) * blend;
      const k = 1 - Math.exp((-this.lastDtMs / 1000) * this.view.yawGround * this.view.facing);
      this.setYaw(this.yaw + wrapAngle(target - this.yaw) * k);
      return;
    }
    if (speed < YAW_MIN_SPEED) return;
    const target = Math.atan2(vy, vx);
    const weight = clamp((speed - YAW_MIN_SPEED) / (YAW_FULL_SPEED - YAW_MIN_SPEED), 0, 1);
    const rate = (airborne ? this.view.yawAir : this.view.yawGround) * weight;
    const k = 1 - Math.exp((-this.lastDtMs / 1000) * rate);
    this.setYaw(this.yaw + wrapAngle(target - this.yaw) * k);
  }

  /** Swing around behind this heading (double tap), e.g. after stopping and turning to face the camera. */
  recenter(heading: number): void {
    this.recenterYaw = wrapAngle(heading);
  }

  private setYaw(angle: number): void {
    if (!Number.isFinite(angle)) {
      diagLog(`camera yaw ${angle}`);
      return;
    }
    this.yaw = wrapAngle(angle);
    this.fx = Math.cos(this.yaw);
    this.fy = Math.sin(this.yaw);
    // Right of the view direction (screen y grows down, so this is a clockwise quarter turn).
    this.rx = -this.fy;
    this.ry = this.fx;
  }

  /** Eases the focus toward the tracked point (raised a bit toward the view for airs), kept inside the park. */
  follow(worldX: number, worldY: number, height = 0, airborne = false): void {
    // A bad point (NaN) would stick in the focus for good (every later step eases from it): skip it, and
    // if the focus itself ever went bad, start again from the next good point.
    if (!Number.isFinite(worldX) || !Number.isFinite(worldY) || !Number.isFinite(height)) {
      diagLog(`camera.follow got ${worldX},${worldY},${height}`);
      return;
    }
    if (!Number.isFinite(this.focusX) || !Number.isFinite(this.focusY) || !Number.isFinite(this.focusZ)) {
      diagLog(`camera focus was ${this.focusX},${this.focusY},${this.focusZ}`);
      this.hasFocus = false;
    }
    const airRate = Z_RATE_AIR + (1 - this.blend) * AIR_CATCH * Math.max(0, Math.abs(height - this.focusZ) - AIR_SLACK);
    const kz = 1 - Math.exp((-this.lastDtMs / 1000) * (airborne ? airRate : Z_RATE_GROUND));
    this.focusZ = this.hasFocus ? this.focusZ + (height - this.focusZ) * kz : height;
    const cx = clamp(worldX + this.fx * this.view.lead, EDGE_INSET - OUTSIDE, PARK_W + OUTSIDE - EDGE_INSET);
    const cy = clamp(worldY + this.fy * this.view.lead, EDGE_INSET - OUTSIDE, PARK_H + OUTSIDE - EDGE_INSET);
    if (!this.hasFocus || Math.hypot(cx - this.focusX, cy - this.focusY) > SNAP_DISTANCE) {
      this.focusX = cx;
      this.focusY = cy;
      this.hasFocus = true;
      return;
    }
    const k = 1 - Math.exp(-this.lastDtMs / FOLLOW_EASE_MS);
    this.focusX += (cx - this.focusX) * k;
    this.focusY += (cy - this.focusY) * k;
  }

  /** Distance toward the camera along the floor: larger = nearer the viewer, drawn later. */
  sortKey(x: number, y: number): number {
    return -((x - this.focusX) * this.fx + (y - this.focusY) * this.fy);
  }

  /** A skater heading seen from this camera, in the fixed-camera convention the sprites were drawn for. */
  screenHeading(heading: number): number {
    return wrapAngle(heading - this.yaw - Math.PI / 2);
  }

  /** World position of the eye, for back-face culling. */
  eye(): { x: number; y: number; z: number } {
    const d = this.eyeDistance();
    const back = d * this.cos + this.slide;
    return { x: this.focusX - this.fx * back, y: this.focusY - this.fy * back, z: d * this.sin + this.focusZ + this.lift };
  }

  /**
   * Projects a world point (`h` = height above the floor) into `out`.
   * `depth` is the true distance along the view; below NEAR_DEPTH callers cull.
   */
  projectInto(x: number, y: number, h: number, out: Projected): Projected {
    const distance = this.eyeDistance();
    const wx = x - this.focusX + this.fx * this.slide;
    const wy = y - this.focusY + this.fy * this.slide;
    const right = wx * this.rx + wy * this.ry;
    const back = -(wx * this.fx + wy * this.fy);
    const hz = h - this.focusZ - this.lift;
    const camY = -back * this.sin + hz * this.cos;
    const depth = distance - back * this.cos - hz * this.sin;
    const scale = this.focal / Math.max(NEAR_DEPTH * 0.5, depth);
    out.x = this.viewW / 2 + right * scale + this.shakeX;
    out.y = this.viewH / 2 - camY * scale + this.shakeY;
    out.scale = scale;
    out.depth = depth;
    return out;
  }

  /** Distance along the view of a world point (below NEAR_DEPTH it's behind or too close to draw). */
  depthAt(x: number, y: number, h: number): number {
    const back = -((x - this.focusX) * this.fx + (y - this.focusY) * this.fy) - this.slide;
    return this.eyeDistance() - back * this.cos - (h - this.focusZ - this.lift) * this.sin;
  }

  /**
   * Flat out the view looks far ahead of you, and closes in: this moves it all back along the floor, for this
   * frame, so a point (height `z`) stays behind the lens's bottom edge: at least `min` away, and no more than
   * `reach` (radians) under the middle of the view. After `nudge`, which clears it.
   */
  keepInView(x: number, y: number, z: number, min: number, reach: number): void {
    const eye = this.eye();
    const behind = (x - eye.x) * this.fx + (y - eye.y) * this.fy;
    const angle = Math.atan2(this.sin, this.cos) + reach;
    const need = angle < Math.PI / 2 - 0.05 ? Math.max(min, (eye.z - z) / Math.tan(angle)) : min;
    // (a point that jumped, a new run: the focus catches up on its own)
    if (behind < need && need - behind < SNAP_DISTANCE) this.slide = need - behind;
  }

  /** How far the eye is, times the view's distance (the look panel, and closing in with speed). */
  zoom = 1;

  private eyeDistance(): number {
    return this.view.distance * this.zoom;
  }
}
