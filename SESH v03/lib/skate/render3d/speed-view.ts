import * as THREE from "three";
import { PHYS } from "../constants";
import type { Look } from "../look";
import { WALL_H } from "../maps/types";
import type { Skater } from "../physics";
import type { Camera } from "../render/camera";
import { heightAt } from "../world";
import type { ToonPost } from "./toon";

/**
 * Speed (share of the top push speed), each camera with its own amounts (lib/skate/look.ts): from the look's
 * speedFrom the camera moves, the lens opens wider and bends more (full SPEED_SPAN later); from LINES_FROM
 * the speed lines come in. Easing in and out (ms).
 */
const SPEED_SPAN = 0.5;
const LINES_FROM = 0.92;
const LINES_SPAN = 0.25;
const SPEED_IN_MS = 500;
const SPEED_OUT_MS = 350;
/** How far over the concrete behind you the camera's line to you has to pass. */
const WALL_CLEAR = 3;
/** Flat out, looking ahead of you, the low camera still stays this far behind. */
const MIN_BEHIND = 10;
/** And you never go lower than this much of the way from the middle of the screen to its bottom. */
const IN_VIEW = 0.6;
/** From your feet up to your head, roughly: what it has to see. */
const HEAD = 12;
/** As high as the highway's columns: nothing the camera looks over. */
const COLUMN = 100;
const smooth01 = (t: number) => {
  const k = Math.max(0, Math.min(1, t));
  return k * k * (3 - 2 * k);
};

/**
 * What the look and your speed do to the camera following you: how near it is, its angle, its lens and the
 * speed lines. The game's, and the one a park is tried with (park-test.ts). Each frame: aim, (place the camera), rush, lens, kick.
 */
export class SpeedView {
  /** How much of the speed effects (0..1) and of the speed lines is on, eased: the low camera's, the high one's. */
  private low = 0;
  private high = 0;
  private lines = 0;
  private linesHigh = 0;
  /** Extra angle (degrees) the low camera takes to see you over the concrete behind you (a wall, a ramp), eased. */
  private over = 0;

  constructor(
    private readonly camera: Camera,
    private readonly camera3: THREE.PerspectiveCamera,
    private readonly post: ToonPost,
  ) {}

  private ofAll(low: number, high: number, deep: number): number {
    return low + (high + (deep - high) * this.camera.deep - low) * this.camera.blend;
  }
  private atSpeed(low: number, high: number): number {
    return low * this.low + high * this.high;
  }
  /** The concrete is out of the way between you and the camera (its eye now). */
  private seesOver(x: number, y: number, z: number): boolean {
    const eye = this.camera.eye();
    for (let t = 0.25; t <= 1; t += 0.125) {
      const ground = heightAt(x + (eye.x - x) * t, y + (eye.y - y) * t);
      // (not the map's end, where there's nothing, nor the highway's columns)
      if (ground !== WALL_H && ground < COLUMN && ground + WALL_CLEAR > z + (eye.z - z) * t) return false;
    }
    return true;
  }

  /** How far and at what angle the camera is, before asking it where (`lowCam`: the low one, following you as you play). */
  aim(s: Skater, L: Look, lowCam: boolean, dtMs: number): void {
    const camera = this.camera;
    camera.zoom = this.ofAll(L.distance, L.distanceHigh, L.distanceDeep) * (1 - this.atSpeed(L.speedZoom, L.speedZoomHigh));
    const extraPitch = this.atSpeed(L.speedPitch, L.speedPitchHigh);
    const extraLift = this.atSpeed(L.speedLift, L.speedLiftHigh);
    // The low camera, coming down a wall or a ramp, would be inside the concrete behind you: it tips up just
    // enough to see you over it, and settles back.
    const tip = (more: number) => {
      camera.nudge(extraPitch + more, extraLift);
      if (lowCam) camera.keepInView(s.x, s.y, s.z + HEAD / 2, MIN_BEHIND, ((this.camera3.fov * Math.PI) / 360) * IN_VIEW);
    };
    let over = 0;
    if (lowCam) {
      for (; over < 72; over += 6) {
        tip(over);
        if (this.seesOver(s.x, s.y, s.z + HEAD)) break;
      }
    }
    this.over += (over - this.over) * (1 - Math.exp(-dtMs / (over > this.over ? 90 : 350)));
    tip(this.over);
  }

  /** Your speed, eased in and out, for the camera it shows in (`low`, `high`; neither: it fades out). `full`: as if flat out, to tune it. */
  rush(s: Skater, L: Look, low: boolean, high: boolean, full: boolean, dtMs: number): void {
    const going = s.mode !== "bail" && !s.onFoot ? Math.hypot(s.vx, s.vy, s.vz) / PHYS.pushTopSpeed : 0;
    const fast = full ? LINES_FROM + SPEED_SPAN + LINES_SPAN + 1 : going;
    const fastLow = low ? fast : 0;
    const fastHigh = high ? fast : 0;
    const ease = (to: number, from: number) => from + (to - from) * (1 - Math.exp(-dtMs / (to > from ? SPEED_IN_MS : SPEED_OUT_MS)));
    this.low = ease(smooth01((fastLow - L.speedFrom) / SPEED_SPAN), this.low);
    this.high = ease(smooth01((fastHigh - L.speedFromHigh) / SPEED_SPAN), this.high);
    this.lines = ease(smooth01((fastLow - LINES_FROM) / LINES_SPAN), this.lines);
    this.linesHigh = ease(smooth01((fastHigh - LINES_FROM) / LINES_SPAN), this.linesHigh);
  }

  /** The lens: how wide it is (`extraFov` degrees more) and how much it bends. */
  lens(L: Look, extraFov = 0, bend = true): void {
    const fov = this.camera.fovYDegrees + this.ofAll(L.fov, L.fovHigh, L.fovDeep) + this.atSpeed(L.speedFov, L.speedFovHigh) + extraFov;
    if (Math.abs(this.camera3.fov - fov) > 0.01) {
      this.camera3.fov = fov;
      this.camera3.updateProjectionMatrix();
    }
    if (bend) this.post.setFisheye(this.ofAll(L.fisheye, L.fisheyeHigh, L.fisheyeDeep) + this.atSpeed(L.speedBend, L.speedBendHigh));
  }

  /** The speed lines; and a landed combo's kick (combo-nitro.ts): strong ones fading over its second, and a short shake. */
  kick(L: Look, boost: { at: number; k: number }, elapsed: number, shakes: boolean): void {
    const since = elapsed - boost.at;
    const burst = since < 1.2 ? (1 - since / 1.2) * (0.5 + 0.5 * boost.k) : 0;
    this.post.setSpeedLines(Math.max(this.lines * L.speedLines + this.linesHigh * L.speedLinesHigh, burst), elapsed);
    if (since < 0.35 && shakes) {
      const amp = (1 - since / 0.35) * (0.25 + 0.9 * boost.k);
      const at = this.camera3.position;
      at.x += (Math.random() - 0.5) * amp;
      at.y += (Math.random() - 0.5) * amp;
      at.z += (Math.random() - 0.5) * amp;
    }
  }
}
