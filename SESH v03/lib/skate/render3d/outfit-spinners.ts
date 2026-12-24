import * as THREE from "three";
import type { OutfitItem } from "../../outfit/catalog";
import type { CharacterId } from "../prefs";
import { applyOutfit, wearerFor } from "./outfit3d";
import { loadRiderModel } from "./rider-models";
import { buildSkater, poseSkater } from "./skater3d";
import { ToonPost } from "./toon";

/**
 * The shop's clothes tiles: each piece alone, turning (like the board tiles, board-spinners.ts), cut
 * to the rider it's for (outfit3d.ts fits it to each one) with the rider itself hidden, cel-shaded and
 * inked like the game. One small offscreen renderer draws every tile in turn, each frame.
 */

const SIZE = 256;
/** The tiles' paper (--card): the ink pass draws an opaque picture. */
const PAPER = 0xf8f8f0;
const REST = { x: 0, y: 0, z: 0, heading: 0, switchStance: false, crouch: 0, pushing: false, pushClock: 0, lean: 0, grabbing: false, airborne: false, bail: null, lift: 0, speed: 0, ticTac: false, stall: null, time: 0 } as const;

interface Entry {
  ctx: CanvasRenderingContext2D;
  holder: THREE.Group;
  /** How far the camera stands for this piece (its size). */
  distance: number;
  phase: number;
  dispose: () => void;
}

let stage: { renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.PerspectiveCamera; post: ToonPost } | null = null;
const entries = new Map<HTMLCanvasElement, Entry>();
let raf = 0;

function getStage() {
  if (stage) return stage;
  THREE.ColorManagement.enabled = false;
  const renderer = new THREE.WebGLRenderer({ antialias: false });
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.setPixelRatio(1);
  renderer.setSize(SIZE, SIZE, false);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(PAPER);
  // The menus' light (preview.ts).
  scene.add(new THREE.AmbientLight(0xcfd0da, Math.PI * 0.6));
  const sun = new THREE.DirectionalLight(0xfff4e6, Math.PI * 0.55);
  sun.position.set(8, 14, 12);
  scene.add(sun);
  const fill = new THREE.DirectionalLight(0xc4d2ff, Math.PI * 0.2);
  fill.position.set(-10, 6, -6);
  scene.add(fill);
  const camera = new THREE.PerspectiveCamera(26, 1, 0.5, 400);
  const post = new ToonPost({ fxaa: false });
  post.resize(SIZE, SIZE, 1);
  stage = { renderer, scene, camera, post };
  return stage;
}

function frame(now: number) {
  const { renderer, scene, camera, post } = getStage();
  const t = now / 1000;
  for (const e of entries.values()) e.holder.visible = false;
  for (const e of entries.values()) {
    e.holder.visible = true;
    e.holder.rotation.y = t * 0.9 + e.phase;
    // A little from above, straight on (the piece turns, not the camera).
    camera.position.set(0, e.distance * 0.3, e.distance);
    camera.far = e.distance + 60;
    camera.updateProjectionMatrix();
    camera.lookAt(0, 0, 0);
    post.render(renderer, scene, camera, 0);
    e.ctx.drawImage(renderer.domElement, 0, 0);
    e.holder.visible = false;
  }
  raf = entries.size ? requestAnimationFrame(frame) : 0;
}

/** Shows `item` alone, turning, in `canvas` (its size is set here) until the returned function is called. */
export function spinOutfit(canvas: HTMLCanvasElement, item: OutfitItem, rider: CharacterId): () => void {
  const kind = wearerFor(rider);
  let live = true;
  // (cut to their model: once it's in)
  void loadRiderModel(kind).then(() => {
    if (live) start(canvas, item, kind);
  });
  return () => {
    live = false;
    drop(canvas);
  };
}

function start(canvas: HTMLCanvasElement, item: OutfitItem, kind: CharacterId): void {
  const { scene, camera } = getStage();
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  drop(canvas);
  const rig = buildSkater(kind);
  poseSkater(rig, REST, 0, 1);
  // The rider's own meshes, hidden: only what the piece added shows.
  const bare = new Set<THREE.Object3D>();
  rig.root.traverse((o) => bare.add(o));
  applyOutfit(rig, kind, { [item.category]: item.id });
  rig.root.updateMatrixWorld(true);
  const box = new THREE.Box3();
  rig.root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    if (bare.has(o)) o.visible = false;
    else if (o.visible) box.expandByObject(o);
  });
  const centre = box.isEmpty() ? new THREE.Vector3() : box.getCenter(new THREE.Vector3());
  const size = box.isEmpty() ? new THREE.Vector3(4, 4, 4) : box.getSize(new THREE.Vector3());
  // Turning about its own middle.
  rig.root.position.sub(centre);
  const holder = new THREE.Group();
  holder.add(rig.root);
  holder.visible = false;
  scene.add(holder);
  // Far enough that it stays in frame whichever way it's turned.
  const radius = Math.max(0.5, Math.hypot(size.x, size.z) * 0.5, size.y * 0.5) * 1.1;
  const distance = radius / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  entries.set(canvas, {
    ctx,
    holder,
    distance,
    phase: entries.size * 0.7,
    dispose: () => applyOutfit(rig, kind, {}),
  });
  if (!raf) raf = requestAnimationFrame(frame);
}

function drop(canvas: HTMLCanvasElement) {
  const e = entries.get(canvas);
  if (!e) return;
  entries.delete(canvas);
  e.holder.removeFromParent();
  e.dispose();
}
