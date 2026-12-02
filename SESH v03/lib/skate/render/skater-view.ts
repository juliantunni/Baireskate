import { Container, Graphics, Sprite, Text } from "pixi.js";
import { SKATER_NAME } from "../constants";
import { clamp } from "../math";
import { boardPose, type Skater } from "../physics";
import { heightAt } from "../world";
import type { Camera, Projected } from "./camera";
import { PUSH_CYCLE, SPRITE_FOOT_ROW, SPRITE_H, dirForAngle, poseKey, type PushFrame, type SkaterPose, type SkaterTextures } from "./skater-sprite";

export const INK = 0x181820;
export const PAPER = 0xf8f8f0;
export const WARN = 0xf8b800;
export const GREEN = 0x30b830;
export const RED = 0xe83018;

/** Floor foreshortening seen from the low chase camera, for the board's top-down footprint. */
const FORESHORTEN = 0.4;
const BOARD_LENGTH = 12;
const BOARD_HALF_WIDTH = 1.6;
/** The feet stand this far above the floor (board + wheels). */
const BOARD_STANDOFF = 3;
const PUSH_STEP_S = 0.2;

const GRIP = 0x303038;
const GRIP_EDGE = 0x585868;
const GRAPHIC = 0xe8781c;
const GRAPHIC_DARK = 0x985020;
const WHEEL = 0xf8f0d0;

const METER_W = 46;

/**
 * The local skater: Ragnarena's billboarded GBC body standing on a pixel
 * board that is rasterized every frame from its yaw/roll, so kickflips,
 * shuvits and 360 flips really rotate. Name and balance meter are drawn in
 * screen space so they stay crisp.
 */
export class SkaterView {
  readonly root = new Container();
  readonly shadow = new Graphics();
  readonly overlay = new Container();

  private readonly sprite = new Sprite();
  private readonly board = new Graphics();
  private readonly label: Text;
  private readonly meter = new Graphics();
  private readonly p: Projected = { x: 0, y: 0, scale: 1, depth: 1 };
  private readonly g: Projected = { x: 0, y: 0, scale: 1, depth: 1 };
  private bailStarted = 0;
  private bailSide = 1;
  private wasBailing = false;

  constructor(
    private readonly textures: SkaterTextures,
    fontFamily: string,
  ) {
    // Anchored at the soles: rows below are for a foot kicking the floor.
    this.sprite.anchor.set(0.5, SPRITE_FOOT_ROW / SPRITE_H);
    this.root.addChild(this.board, this.sprite);
    this.label = new Text({
      text: SKATER_NAME,
      style: { fontFamily, fontSize: 14, fill: WARN, stroke: { color: INK, width: 4, join: "round" }, align: "center" },
      resolution: Math.min(window.devicePixelRatio || 1, 2),
    });
    this.label.anchor.set(0.5, 1);
    this.overlay.addChild(this.meter, this.label);
  }

  update(s: Skater, camera: Camera, elapsedS: number): void {
    const p = camera.projectInto(s.x, s.y, s.z, this.p);
    this.root.position.set(p.x, p.y);
    this.root.scale.set(p.scale);
    const key = camera.sortKey(s.x, s.y);
    this.root.zIndex = key + (s.mode === "grind" ? 2 : 0.6);

    const ground = s.mode === "air" || s.mode === "bail" ? heightAt(s.x, s.y) : s.z;
    const g = camera.projectInto(s.x, s.y, ground, this.g);
    const lift = Math.max(0, s.z - ground);
    const shrink = clamp(1 - lift / 60, 0.45, 1);
    this.shadow
      .clear()
      .ellipse(0, 0, 8 * shrink, 2.4 * shrink)
      .fill({ color: INK, alpha: 0.3 * shrink });
    this.shadow.position.set(g.x, g.y);
    this.shadow.scale.set(g.scale);
    this.shadow.zIndex = key + 0.1;

    const bailing = s.mode === "bail";
    if (bailing && !this.wasBailing) {
      this.bailStarted = elapsedS;
      this.bailSide = Math.cos(camera.screenHeading(s.heading)) < 0 ? -1 : 1;
    }
    this.wasBailing = bailing;

    // Board direction as the camera sees it (0 = right, PI/2 = toward the camera).
    const toScreen = (yaw: number) => yaw - camera.yaw - Math.PI / 2;
    const travel = camera.screenHeading(s.heading);
    let bodyPose: SkaterPose;
    if (s.mode === "ride" && s.pushing && !s.manual) {
      // Pushing: body square, facing where you roll; regular pushes with the right foot, switch with the left.
      const dir = dirForAngle(travel);
      const step = PUSH_CYCLE[Math.floor(s.pushClock / PUSH_STEP_S) % PUSH_CYCLE.length] ?? 0;
      const kickRight = (dir === "away") !== s.switchStance;
      const frame: PushFrame = step === 0 ? 0 : dir === "away" || dir === "toward" ? (kickRight ? 1 : 2) : 1;
      bodyPose = { kind: "push", dir, frame };
    } else {
      // Riding: sideways on the board, chest to the right of travel (left in switch), eyes on where you're going.
      const look = dirForAngle(travel);
      const chest = dirForAngle(travel + (s.switchStance ? -Math.PI / 2 : Math.PI / 2));
      bodyPose = { kind: "ride", chest, look };
    }
    const texture = this.textures.get(poseKey(bodyPose));
    if (texture) this.sprite.texture = texture;

    const pose = boardPose(s);
    this.sprite.rotation = 0;
    this.sprite.x = 0;
    this.sprite.tint = 0xffffff;
    this.sprite.scale.set(1, 1 - s.crouch * 0.16);
    this.sprite.y = -BOARD_STANDOFF - pose.lift * 0.4;

    if (bailing) {
      // Ragnarena's knock-out topple: two pixel-art steps, then lie on the floor while the board rolls away.
      const age = elapsedS - this.bailStarted;
      const step = age < 0.07 ? 0 : age < 0.14 ? 1 : 2;
      this.sprite.rotation = (step * Math.PI * this.bailSide) / 4;
      this.sprite.y = step === 2 ? -1 : -BOARD_STANDOFF;
      this.sprite.x = step === 2 ? this.bailSide * 4 : 0;
      this.sprite.scale.set(1, 1);
      this.sprite.tint = Math.floor(age / 0.08) % 2 === 0 && age < 0.4 ? 0xff7060 : 0xffffff;
      this.drawBoard(toScreen(s.heading), Math.PI, 0, -this.bailSide * (6 + Math.min(10, age * 22)), 0);
    } else {
      this.drawBoard(toScreen(pose.yaw), pose.roll, pose.lift, 0, pose.pitch);
    }

    // Screen-space overlay: name tag and the grind balance meter.
    const headY = p.y - (SPRITE_FOOT_ROW + BOARD_STANDOFF + 2) * p.scale;
    this.label.position.set(Math.round(p.x), Math.round(headY));
    this.drawMeter(s, p.x, headY - 22);
  }

  private drawBoard(yaw: number, roll: number, lift: number, offsetX: number, pitch: number): void {
    const g = this.board.clear();
    const ax = Math.cos(yaw);
    const ay = Math.sin(yaw) * FORESHORTEN;
    const px = -Math.sin(yaw);
    const py = Math.cos(yaw) * FORESHORTEN;
    const cr = Math.cos(roll);
    const sr = Math.sin(roll);
    // Rolling around the long axis: the across axis shrinks on the floor and stands up on screen,
    // and the deck's up normal (where the wheels are not) tips over with it.
    const wx = px * cr;
    const wy = py * cr + sr;
    const wheelDrop = 1.4;
    const wheelX = -px * sr * wheelDrop;
    const wheelY = (cr - py * sr) * wheelDrop;
    const baseY = -1 - lift;
    const showGrip = cr >= 0;
    const seen = new Set<number>();
    const pixel = (x: number, y: number, color: number) => {
      const ix = Math.round(x + offsetX);
      const iy = Math.round(y + baseY);
      const key = (ix + 64) * 256 + (iy + 64);
      if (seen.has(key)) return;
      seen.add(key);
      g.rect(ix - 0.5, iy - 0.5, 1, 1).fill(color);
    };

    const half = BOARD_LENGTH / 2;
    // Manual (pitch 1): tail on the floor, nose up. Nose manual (pitch -1): the other way.
    const raise = (u: number) => (pitch > 0 ? (u + half) * 0.32 : pitch < 0 ? (half - u) * 0.32 : 0);
    const wheels = () => {
      for (const u of [-0.62, 0.62]) {
        for (const w of [-1.1, 1.1]) pixel(ax * u * half + wx * w + wheelX, ay * u * half + wy * w + wheelY - raise(u * half), WHEEL);
      }
    };
    // Grip side up: wheels peek out under the deck. Upside down they sit on top, drawn after it.
    if (showGrip) wheels();

    for (let u = -half; u <= half; u += 0.5) {
      const tip = Math.abs(u) > half - 1.2;
      for (let w = -BOARD_HALF_WIDTH; w <= BOARD_HALF_WIDTH; w += 0.5) {
        const edge = Math.abs(w) > BOARD_HALF_WIDTH - 0.6 || tip;
        const color = showGrip ? (edge ? GRIP_EDGE : GRIP) : edge ? GRAPHIC_DARK : GRAPHIC;
        const kick = tip ? -0.8 : 0;
        pixel(ax * u + wx * w, ay * u + wy * w + kick - raise(u), color);
      }
    }

    if (!showGrip) wheels();
  }

  private drawMeter(s: Skater, centerX: number, y: number): void {
    const g = this.meter.clear();
    const grind = s.mode === "grind" ? s.grind : null;
    const manual = s.mode === "ride" ? s.manual : null;
    const balance = grind?.balance ?? manual?.balance;
    if (balance === undefined) return;
    const left = Math.round(centerX - METER_W / 2);
    const top = Math.round(y);
    const b = clamp(balance, -1, 1);
    const danger = Math.abs(b);
    g.rect(left - 2, top - 2, METER_W + 4, 10).fill(INK);
    g.rect(left, top, METER_W, 6).fill(PAPER);
    g.rect(left, top, 8, 6).fill(RED);
    g.rect(left + METER_W - 8, top, 8, 6).fill(RED);
    g.rect(left + 8, top, 8, 6).fill(WARN);
    g.rect(left + METER_W - 16, top, 8, 6).fill(WARN);
    g.rect(left + 16, top, METER_W - 32, 6).fill(GREEN);
    const markerX = Math.round(centerX + b * (METER_W / 2 - 2));
    const color = danger > 0.66 ? RED : danger > 0.33 ? WARN : INK;
    g.rect(markerX - 2, top - 5, 4, 3).fill(color);
    g.rect(markerX - 1, top - 2, 2, 10).fill(INK);
    g.rect(markerX - 2, top + 8, 4, 3).fill(color);
  }

  destroy(): void {
    this.root.destroy({ children: true });
    this.shadow.destroy();
    this.overlay.destroy({ children: true });
  }
}
