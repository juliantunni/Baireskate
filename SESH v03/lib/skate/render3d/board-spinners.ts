import * as THREE from "three";
import type { BoardDesign } from "../../legacy/types";
import { buildBoardModel, type BoardModel } from "./board-model";

/**
 * The shop's board tiles, each one's board standing on its tail and turning (like the big preview),
 * all drawn by one small offscreen renderer and copied into each tile's own 2D canvas: a page of
 * boards costs one WebGL context, not one each.
 */

const W = 120;
const H = 200;

interface Entry {
  ctx: CanvasRenderingContext2D;
  key: string;
  model: BoardModel;
  holder: THREE.Group;
  phase: number;
}

let stage: { renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.PerspectiveCamera } | null = null;
const entries = new Map<HTMLCanvasElement, Entry>();
let raf = 0;

function getStage() {
  if (stage) return stage;
  THREE.ColorManagement.enabled = false;
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.setPixelRatio(1);
  renderer.setSize(W, H, false);
  renderer.setClearColor(0x000000, 0);
  const scene = new THREE.Scene();
  // The menus' light (preview.ts).
  scene.add(new THREE.AmbientLight(0xcfd0da, Math.PI * 0.6));
  const sun = new THREE.DirectionalLight(0xfff4e6, Math.PI * 0.55);
  sun.position.set(-8, 14, 12);
  scene.add(sun);
  const fill = new THREE.DirectionalLight(0xc4d2ff, Math.PI * 0.2);
  fill.position.set(10, 6, -6);
  scene.add(fill);
  const camera = new THREE.PerspectiveCamera(30, W / H, 1, 200);
  camera.position.set(0, 1.5, 27);
  camera.lookAt(0, 0, 0);
  stage = { renderer, scene, camera };
  return stage;
}

const keyOf = (d: BoardDesign) => [d.deck, d.grip, d.wheels, d.trucks ?? "", d.shape ?? "", d.top?.length ?? 0, d.top?.slice(-24) ?? "", d.bottom?.length ?? 0, d.bottom?.slice(-24) ?? ""].join("|");

function frame(now: number) {
  const { renderer, scene, camera } = getStage();
  const t = now / 1000;
  for (const e of entries.values()) e.holder.visible = false;
  for (const e of entries.values()) {
    e.holder.visible = true;
    e.holder.rotation.y = t * 0.9 + e.phase;
    renderer.render(scene, camera);
    e.ctx.clearRect(0, 0, W, H);
    e.ctx.drawImage(renderer.domElement, 0, 0);
    e.holder.visible = false;
  }
  raf = entries.size ? requestAnimationFrame(frame) : 0;
}

/** Shows `design` turning in `canvas` (its size is set here) until the returned function is called. */
export function spinBoard(canvas: HTMLCanvasElement, design: BoardDesign): () => void {
  const { scene } = getStage();
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return () => {};
  const old = entries.get(canvas);
  if (old && old.key === keyOf(design)) return () => drop(canvas);
  if (old) drop(canvas);
  const model = buildBoardModel(design);
  // Nose up: the board's length (local x) turned to stand vertical.
  model.group.rotation.z = Math.PI / 2;
  const holder = new THREE.Group();
  holder.add(model.group);
  holder.visible = false;
  scene.add(holder);
  entries.set(canvas, { ctx, key: keyOf(design), model, holder, phase: entries.size * 0.7 });
  if (!raf) raf = requestAnimationFrame(frame);
  return () => drop(canvas);
}

function drop(canvas: HTMLCanvasElement) {
  const e = entries.get(canvas);
  if (!e) return;
  entries.delete(canvas);
  e.holder.removeFromParent();
  e.model.dispose();
}
