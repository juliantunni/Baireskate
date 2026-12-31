import * as THREE from "three";
import { DEFAULT_BOARD, type Podium, type PodiumBoards } from "../../legacy/types";
import { toCharacter } from "../prefs";
import { heightAt } from "../world";
import { buildBoardModel, type BoardModel } from "./board-model";
import { applyOutfit } from "./outfit3d";
import { WALK_STANDOFF, boardOffset, buildSkater, carryBoard, isUnseenRider, poseSkater, type SkaterRig } from "./skater3d";
import { NO_INK_LAYER, ToonPost, shadows, toonMaterial } from "./toon";

/**
 * Takes the monthly podium's photo inside the park itself: a simple podium and its riders, set down on
 * their spot for the one frame the photo takes, seen by a camera of their own with the game's light,
 * shadows, ink and depth of field. The park the player sees never has them in it.
 */

/** Where the podium stands (park x, y) and the way it faces: the camera's in front. */
const SPOT = { x: 1012, y: 173, heading: -0.12 };
const CAMERA = { dist: 65, height: 12, look: 13.5, fov: 34 };
/** The photo's side, in pixels. */
export const PHOTO_SIDE = 760;

/** The steps as the camera sees them, left to right: across (its middle), and how high. */
const STEP_W = 10.4;
const STEP_D = 11;
const STEPS = [
  { place: 2, across: -STEP_W, h: 4.8 },
  { place: 1, across: 0, h: 7.8 },
  { place: 3, across: STEP_W, h: 3 },
] as const;

const STANDING = {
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

export interface PodiumPhoto {
  picture: HTMLCanvasElement;
  /** Over each head, in the photo's pixels. */
  heads: { place: number; x: number; y: number }[];
}

export interface StudioPark {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  /** What's always in the park (and its lights): anything else in the scene stays out of the photo. */
  setting: ReadonlySet<THREE.Object3D>;
  /** Lights the park for the photo, centred on the podium; what it returns puts it back as it was. */
  light: (x: number, h: number, y: number) => () => void;
}

export class PodiumStudio {
  private post: ToonPost | null = null;
  private out: THREE.WebGLRenderTarget | null = null;
  private readonly camera = new THREE.PerspectiveCamera(CAMERA.fov, 1, 3, 4000);
  private readonly podium: THREE.Group;
  private readonly floor = heightAt(SPOT.x, SPOT.y);
  private digits: THREE.CanvasTexture[] = [];

  constructor(
    private readonly park: StudioPark,
    /** The font the numbers are written with. */
    private readonly hand: string,
  ) {
    this.podium = this.buildPodium();
    const { x, y, heading } = SPOT;
    this.camera.position.set(x + Math.cos(heading) * CAMERA.dist, this.floor + CAMERA.height, y + Math.sin(heading) * CAMERA.dist);
    this.camera.lookAt(x, this.floor + CAMERA.look, y);
    this.camera.layers.enable(NO_INK_LAYER);
    this.camera.updateMatrixWorld();
  }

  /** A point of the podium's own axes (across: to the camera's right; ahead: toward it) on the park. */
  private at(across: number, ahead: number): { x: number; y: number } {
    const c = Math.cos(SPOT.heading);
    const s = Math.sin(SPOT.heading);
    return { x: SPOT.x + c * ahead + s * across, y: SPOT.y + s * ahead - c * across };
  }

  private buildPodium(): THREE.Group {
    const g = new THREE.Group();
    const wood = toonMaterial(0xd9d2d3);
    for (const step of STEPS) {
      const { x, y } = this.at(step.across, 0);
      const block = new THREE.Mesh(new THREE.BoxGeometry(STEP_D, step.h, STEP_W), wood);
      block.position.set(x, this.floor + step.h / 2, y);
      block.rotation.y = -SPOT.heading;
      shadows(block);
      g.add(block);
      const number = this.digit(step.place);
      const front = this.at(step.across, STEP_D / 2 + 0.08);
      // (the lowest step has little front: its number goes smaller)
      const size = Math.min(5, step.h * 0.95);
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(size, size), number);
      sign.position.set(front.x, this.floor + step.h - size * 0.5 - (step.h - size) * 0.35, front.y);
      sign.rotation.y = Math.PI / 2 - SPOT.heading;
      sign.layers.set(NO_INK_LAYER);
      g.add(sign);
    }
    return g;
  }

  /** A number written by hand. */
  private digit(n: number): THREE.MeshBasicMaterial {
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const ctx = c.getContext("2d")!;
    ctx.font = `112px ${this.hand}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = "#15131c";
    ctx.fillText(String(n), 64, 104);
    const map = new THREE.CanvasTexture(c);
    this.digits.push(map);
    return new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false });
  }

  /** One frame of the park with this podium in it. Call it before the game draws its own: it uses its canvas. */
  shoot(podium: Podium, boards: PodiumBoards): PodiumPhoto {
    const { renderer, scene, setting } = this.park;
    const { rigs, models, stage } = this.dressStage(podium, boards);
    const hidden = scene.children.filter((o) => !setting.has(o) && o.visible);
    for (const o of hidden) o.visible = false;
    scene.add(stage);
    const relight = this.park.light(SPOT.x, this.floor, SPOT.y);

    if (!this.post || !this.out) {
      this.post = new ToonPost();
      this.post.resize(PHOTO_SIDE, PHOTO_SIDE, 1);
      this.post.blurScale = 1.5;
      this.out = new THREE.WebGLRenderTarget(PHOTO_SIDE, PHOTO_SIDE, { depthBuffer: false });
    }
    this.post.dof = { amount: 1, focus: CAMERA.dist, sharpNear: 20, sharpFar: 14, fade: 90 };
    const data = new Uint8Array(PHOTO_SIDE * PHOTO_SIDE * 4);
    try {
      this.post.render(renderer, scene, this.camera, 0, this.out);
      renderer.readRenderTargetPixels(this.out, 0, 0, PHOTO_SIDE, PHOTO_SIDE, data);
    } finally {
      renderer.setRenderTarget(null);
      relight();
      scene.remove(stage);
      for (const o of hidden) o.visible = true;
      models.forEach((m) => m.dispose());
    }
    return { picture: pictureOf(data), heads: rigs.map(({ place, rig }) => ({ place, ...this.overhead(rig) })) };
  }

  dispose(): void {
    this.post?.dispose();
    this.out?.dispose();
    this.post = this.out = null;
    this.digits.forEach((t) => t.dispose());
    this.podium.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    });
  }

  /** The podium with each rider standing on their step, dressed as they were, the board under the arm. */
  private dressStage(podium: Podium, boards: PodiumBoards) {
    const stage = new THREE.Group();
    stage.add(this.podium);
    const rigs: { place: number; rig: SkaterRig }[] = [];
    const models: BoardModel[] = [];
    for (const step of STEPS) {
      const entry = podium.top.find((e) => e.place === step.place);
      if (!entry) continue;
      // (an old id, as saved or sent: the cat it stands for)
      const kind = toCharacter(entry.char);
      const rig = buildSkater(kind);
      // Never anyone but their own model: no photo rather than a stand-in.
      if (isUnseenRider(rig)) throw new Error(`rider model missing: ${kind}`);
      applyOutfit(rig, kind, entry.outfit);
      const board = buildBoardModel(boards[step.place] ?? DEFAULT_BOARD);
      board.group.scale.setScalar(0.85);
      const { x, y } = this.at(step.across, 0);
      const z = this.floor + step.h;
      // (the ones at the sides turned a touch to the middle)
      const heading = SPOT.heading + Math.sign(step.across) * 0.1;
      poseSkater(rig, { ...STANDING, x, y, z, heading }, WALK_STANDOFF, 1);
      carryBoard(board.group, x, y, z, heading, 0, 1);
      boardOffset(rig, board.group, false);
      shadows(rig.root);
      shadows(board.group);
      stage.add(rig.root, board.group);
      rigs.push({ place: step.place, rig });
      models.push(board);
    }
    return { stage, rigs, models };
  }

  /** Just over a rider's head (hat and ears included), on the photo. */
  private overhead(rig: SkaterRig): { x: number; y: number } {
    rig.root.updateMatrixWorld(true);
    const top = new THREE.Box3().setFromObject(rig.root).max.y;
    const p = new THREE.Vector3(rig.root.position.x, top, rig.root.position.z).project(this.camera);
    return { x: ((p.x + 1) / 2) * PHOTO_SIDE, y: ((1 - p.y) / 2) * PHOTO_SIDE };
  }
}

/** The pixels read off the GPU (bottom row first) as a picture. */
function pictureOf(data: Uint8Array): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = c.height = PHOTO_SIDE;
  const ctx = c.getContext("2d")!;
  const img = ctx.createImageData(PHOTO_SIDE, PHOTO_SIDE);
  const row = PHOTO_SIDE * 4;
  for (let y = 0; y < PHOTO_SIDE; y++) img.data.set(data.subarray((PHOTO_SIDE - 1 - y) * row, (PHOTO_SIDE - y) * row), y * row);
  for (let i = 3; i < img.data.length; i += 4) img.data[i] = 255;
  ctx.putImageData(img, 0, 0);
  return c;
}
