import * as THREE from "three";
import { DEFAULT_BOARD, type BoardDesign, type Podium, type PodiumBoards } from "../../legacy/types";
import { monthName } from "../../legacy/champion";
import type { CharacterId } from "../prefs";
import { buildBoardModel } from "./board-model";
import { applyOutfit } from "./outfit3d";
import { loadRiderModels } from "./rider-models";
import { WALK_STANDOFF, boardOffset, buildSkater, carryBoard, poseSkater } from "./skater3d";

/**
 * The Polaroid of a month's podium, drawn once into a canvas: the park out of focus, three steps with
 * the number by hand, whoever took each one standing on it (dressed as then, their board under the arm)
 * with their name overhead, and the month on the wide bottom. Nobody on it: the empty podium.
 */
export const POLAROID_W = 848;
export const POLAROID_H = 1032;
const EDGE = 44;
const SIDE = POLAROID_W - EDGE * 2;

const PAPER = "#fbf7ef";
const INK = "#1d1830";
/** The steps, in the photo's 0..1: from the left, 2nd, 1st and 3rd. */
const STEPS = [
  { place: 2, x0: 0.11, x1: 0.37, top: 0.735 },
  { place: 1, x0: 0.37, x1: 0.63, top: 0.655 },
  { place: 3, x0: 0.63, x1: 0.89, top: 0.79 },
] as const;
const STEPS_BOTTOM = 0.925;
/** How tall a rider stands in the photo, and the height of the world their little camera takes. */
const RIDER_PX = SIDE * 0.39;
const RIDER_H = 14.5;
const SHOT = 440;

const STANDING = {
  x: 0,
  y: 0,
  z: 0,
  switchStance: false,
  crouch: 0,
  pushing: false,
  pushClock: 0,
  lean: 0,
  grabbing: false,
  airborne: false,
  bail: null,
  lift: 0,
  speed: 0,
  ticTac: false,
  stall: null,
  walking: true,
  time: 0,
} as const;

const loadImage = (src: string): Promise<HTMLImageElement | null> =>
  new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });

const canvasOf = (w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] => {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return [c, c.getContext("2d")!];
};

/** Takes the Polaroids of an open gallery, one after another, with a single renderer of its own. */
export class PodiumCamera {
  private renderer: THREE.WebGLRenderer | null = null;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(16, 1, 10, 200);
  private queue: Promise<unknown> = Promise.resolve();
  private gone = false;

  /** The finished Polaroid (null: the gallery closed meanwhile). */
  take(podium: Podium, boards: PodiumBoards): Promise<HTMLCanvasElement | null> {
    const shot = this.queue.then(() => (this.gone ? null : this.develop(podium, boards)));
    this.queue = shot.catch(() => null);
    return shot;
  }

  dispose(): void {
    this.gone = true;
    this.renderer?.dispose();
    this.renderer?.forceContextLoss();
    this.renderer = null;
  }

  private async develop(podium: Podium, boards: PodiumBoards): Promise<HTMLCanvasElement | null> {
    const style = getComputedStyle(document.documentElement);
    const hand = style.getPropertyValue("--font-marker").trim() || "cursive";
    const [backdrop] = await Promise.all([
      loadImage("/podium-park.webp"),
      loadRiderModels(),
      document.fonts.load(`40px ${hand}`).catch(() => null),
    ]);
    if (this.gone) return null;

    const [card, ctx] = canvasOf(POLAROID_W, POLAROID_H);
    ctx.fillStyle = PAPER;
    ctx.fillRect(0, 0, POLAROID_W, POLAROID_H);
    ctx.save();
    ctx.translate(EDGE, EDGE);
    ctx.beginPath();
    ctx.rect(0, 0, SIDE, SIDE);
    ctx.clip();
    ctx.fillStyle = "#6d6a78";
    ctx.fillRect(0, 0, SIDE, SIDE);
    if (backdrop) ctx.drawImage(backdrop, 0, 0, SIDE, SIDE);

    // The podium in one piece, so the see-through steps don't show where they meet.
    ctx.beginPath();
    ctx.moveTo(STEPS[0].x0 * SIDE, STEPS_BOTTOM * SIDE);
    for (const s of STEPS) {
      ctx.lineTo(s.x0 * SIDE, s.top * SIDE);
      ctx.lineTo(s.x1 * SIDE, s.top * SIDE);
    }
    ctx.lineTo(STEPS[2].x1 * SIDE, STEPS_BOTTOM * SIDE);
    ctx.closePath();
    ctx.fillStyle = "rgba(196,190,196,0.82)";
    ctx.fill();
    ctx.textAlign = "center";
    for (const s of STEPS) {
      const x = ((s.x0 + s.x1) / 2) * SIDE;
      ctx.fillStyle = "#15131c";
      ctx.font = `56px ${hand}`;
      ctx.fillText(String(s.place), x, s.top * SIDE + 72);
    }

    for (const s of STEPS) {
      const entry = podium.top.find((e) => e.place === s.place);
      if (!entry) continue;
      const x = ((s.x0 + s.x1) / 2) * SIDE;
      const floor = s.top * SIDE;
      const rider = await this.rider(entry.char as CharacterId, entry.outfit, boards[s.place]);
      if (this.gone || !rider) return null;
      ctx.fillStyle = "rgba(20,16,30,0.28)";
      ctx.beginPath();
      ctx.ellipse(x, floor + 2, 62, 8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.drawImage(rider.shot, x - rider.w / 2, floor - rider.feet, rider.w, rider.h);
      name(ctx, entry.name, x, floor - rider.feet + rider.top - 14, (s.x1 - s.x0) * SIDE + 16, hand);
    }
    ctx.restore();
    // (the picture's edge, a hair darker than the paper)
    ctx.strokeStyle = "rgba(29,24,48,0.25)";
    ctx.lineWidth = 2;
    ctx.strokeRect(EDGE, EDGE, SIDE, SIDE);

    ctx.textAlign = "center";
    ctx.fillStyle = INK;
    ctx.font = `64px ${hand}`;
    ctx.fillText(monthName(podium.month), POLAROID_W / 2, EDGE + SIDE + 132, SIDE);
    return card;
  }

  /** One rider standing, from the front, with the game's ink round them. */
  private async rider(kind: CharacterId, outfit: Podium["top"][number]["outfit"], design: BoardDesign | undefined) {
    // Colours as the game draws them (see preview.ts).
    THREE.ColorManagement.enabled = false;
    if (!this.renderer) {
      this.renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
      this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
      this.renderer.setPixelRatio(1);
      this.renderer.setSize(SHOT, SHOT, false);
      this.renderer.setClearColor(0x000000, 0);
      this.scene.add(new THREE.AmbientLight(0xcfd0da, Math.PI * 0.55));
      const sun = new THREE.DirectionalLight(0xfff4e6, Math.PI * 0.55);
      sun.position.set(14, 16, 8);
      this.scene.add(sun);
    }
    const rig = buildSkater(kind);
    applyOutfit(rig, kind, outfit);
    const board = buildBoardModel(design ?? DEFAULT_BOARD);
    board.group.scale.setScalar(0.85);
    poseSkater(rig, { ...STANDING, heading: 0 }, WALK_STANDOFF, 1);
    carryBoard(board.group, 0, 0, 0, 0, 0, 1);
    boardOffset(rig, board.group, false);
    this.scene.add(rig.root, board.group);
    // (the board's drawing comes in on its own: a moment for it once it can be read)
    if (design?.bottom) {
      await loadImage(design.bottom);
      await new Promise((r) => setTimeout(r, 60));
    }
    const { renderer } = this;
    let shot: HTMLCanvasElement | null = null;
    if (renderer) {
      const dist = (RIDER_H * 1.3) / (2 * Math.tan((this.camera.fov * Math.PI) / 360));
      this.camera.position.set(dist, RIDER_H * 0.62, dist * 0.06);
      this.camera.lookAt(0, RIDER_H * 0.5, 0);
      this.camera.updateMatrixWorld();
      renderer.render(this.scene, this.camera);
      shot = inked(renderer.domElement);
    }
    this.scene.remove(rig.root, board.group);
    board.dispose();
    if (!shot) return null;
    // Where the ground and the top of the head fell in the picture.
    const box = opaqueRows(shot);
    const ground = (0.5 - new THREE.Vector3(0, 0, 0).project(this.camera).y / 2) * SHOT;
    const k = RIDER_PX / (SHOT / 1.3);
    return { shot, w: SHOT * k, h: SHOT * k, feet: ground * k, top: box * k };
  }
}

/** The picture with an ink line round its outline, as the game draws it. */
function inked(picture: HTMLCanvasElement): HTMLCanvasElement {
  const [shape, s] = canvasOf(SHOT, SHOT);
  s.drawImage(picture, 0, 0);
  s.globalCompositeOperation = "source-in";
  s.fillStyle = INK;
  s.fillRect(0, 0, SHOT, SHOT);
  const [out, ctx] = canvasOf(SHOT, SHOT);
  for (let i = 0; i < 16; i++) ctx.drawImage(shape, Math.cos((i / 8) * Math.PI) * 3, Math.sin((i / 8) * Math.PI) * 3);
  ctx.drawImage(picture, 0, 0);
  return out;
}

/** The first row with something drawn (the top of the ears, or of a hat). */
function opaqueRows(c: HTMLCanvasElement): number {
  const { data, width, height } = c.getContext("2d")!.getImageData(0, 0, c.width, c.height);
  for (let i = 3; i < data.length; i += 4) if (data[i]! > 128) return Math.floor(i / 4 / width);
  return height;
}

/** A name over a head: as big as fits its step, cut short if it's too long even small. */
function name(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, room: number, font: string): void {
  let size = 38;
  const wide = () => {
    ctx.font = `${size}px ${font}`;
    return ctx.measureText(text).width;
  };
  while (size > 24 && wide() > room) size -= 1;
  while (wide() > room && text.length > 2) text = `${text.replace(/…$/, "").slice(0, -1).trimEnd()}…`;
  ctx.lineJoin = "round";
  ctx.lineWidth = 9;
  ctx.strokeStyle = INK;
  ctx.strokeText(text, x, y);
  ctx.fillStyle = "#ffffff";
  ctx.fillText(text, x, y);
}
