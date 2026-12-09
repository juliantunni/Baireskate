import * as THREE from "three";
import type { BoardDesign } from "../../legacy/types";
import type { CharacterId } from "../prefs";
import { buildBoardModel, type BoardModel } from "./board-model";
import { buildSkater, poseSkater, type SkaterRig } from "./skater3d";

/**
 * A little turntable for menus: the chosen rider standing, and their board
 * stood up on its tail beside them, turning slowly so you see the grip on
 * one side and the graphic on the other. Its own renderer on its own canvas
 * (transparent, over the menu panel).
 */
export interface Preview {
  setCharacter(kind: CharacterId | null): void;
  setBoard(design: BoardDesign): void;
  /** Rider on the board: goofy stands the other way round (left foot back). */
  setGoofy(goofy: boolean): void;
  dispose(): void;
}

/** Standing still, for the menus. */
const REST = {
  x: 0,
  y: 0,
  z: 0,
  heading: 0,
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
  time: 0,
} as const;

export function createPreview(canvas: HTMLCanvasElement, options: { character: CharacterId | null; board: BoardDesign; riderOnly?: boolean; goofy?: boolean }): Preview {
  // Colours as the game draws them (no colour management, linear out): with it on they come out washed.
  THREE.ColorManagement.enabled = false;
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.setClearColor(0x000000, 0);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 1, 200);
  // The game's light (toon.ts), a touch brighter.
  scene.add(new THREE.AmbientLight(0xcfd0da, Math.PI * 0.6));
  const sun = new THREE.DirectionalLight(0xfff4e6, Math.PI * 0.55);
  sun.position.set(-8, 14, 12);
  scene.add(sun);
  const fill = new THREE.DirectionalLight(0xc4d2ff, Math.PI * 0.2);
  fill.position.set(10, 6, -6);
  scene.add(fill);

  let rig: SkaterRig | null = null;
  let bodyY = 0;
  let boardModel: BoardModel | null = null;
  // The board stands on its tail (long axis up) and turns about it.
  const turntable = new THREE.Group();
  scene.add(turntable);
  // Rider on the board (riderOnly): both in one group, turned three-quarters to us, a shadow under it.
  const stage = new THREE.Group();
  scene.add(stage);
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(1, 32), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.22, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.scale.set(7.5, 3, 1);
  shadow.position.y = 0.02;
  stage.add(shadow);
  let goofy = options.goofy ?? false;
  const DECK = (3 - 1.2) * 0.85;
  const BOARD_SCALE = 0.85;

  const layout = () => {
    const withRider = rig !== null;
    stage.visible = !!options.riderOnly;
    // The rider on their board, in the middle (the start screen's character picker).
    if (options.riderOnly) {
      turntable.visible = false;
      if (rig && rig.root.parent !== stage) stage.add(rig.root);
      if (boardModel && boardModel.group.parent !== stage) stage.add(boardModel.group);
      poseOnBoard();
      camera.position.set(0, 9, 34);
      camera.lookAt(0, 6.2, 0);
      return;
    }
    turntable.visible = true;
    // Rider on the left, board on the right; alone, the board in the middle.
    turntable.position.set(withRider ? 5 : 0, 6.6, 0);
    if (rig) rig.root.position.x = -4;
    camera.position.set(0, 7.5, withRider ? 34 : 28);
    camera.lookAt(0, 6.2, 0);
  };

  /** Rides it facing us (the rig's chest is its -z): nose to our left (regular) or right (goofy, mirrored). */
  const poseOnBoard = () => {
    const heading = goofy ? 0 : Math.PI;
    if (rig) {
      poseSkater(rig, { ...REST, heading, switchStance: goofy }, DECK, 1);
      bodyY = rig.body.position.y;
    }
    if (boardModel) {
      boardModel.group.scale.setScalar(BOARD_SCALE);
      boardModel.group.position.set(0, 1.3 * BOARD_SCALE, 0);
      boardModel.group.rotation.set(0, -heading, 0);
    }
    // Turn the lot so the rider's face looks at us (every character's head looks along its own +x),
    // a touch off to one side.
    if (rig) {
      stage.rotation.y = 0;
      stage.updateMatrixWorld(true);
      const o = rig.head.localToWorld(new THREE.Vector3(0, 0, 0));
      const f = rig.head.localToWorld(new THREE.Vector3(1, 0, 0)).sub(o);
      const facing = Math.atan2(f.x, f.z);
      stage.rotation.y = (goofy ? -0.2 : 0.2) - facing;
    }
  };

  const setCharacter = (kind: CharacterId | null) => {
    if (rig) rig.root.parent?.remove(rig.root);
    rig = kind ? buildSkater(kind) : null;
    if (rig) {
      scene.add(rig.root);
      poseSkater(rig, { ...REST, heading: -Math.PI / 2 }, 0, 1);
      // Facing us, a quarter turn toward the board.
      rig.root.rotation.y = Math.PI * 1.5 + 0.35;
      bodyY = rig.body.position.y;
      if (options.riderOnly) scene.remove(rig.root);
    }
    layout();
  };

  const setBoard = (design: BoardDesign) => {
    if (boardModel) {
      boardModel.group.parent?.remove(boardModel.group);
      boardModel.dispose();
    }
    boardModel = buildBoardModel(design);
    // Nose up: the board's length (local x) turned to stand vertical.
    boardModel.group.rotation.z = Math.PI / 2;
    turntable.add(boardModel.group);
    layout();
  };

  setCharacter(options.character);
  setBoard(options.board);

  const resize = () => {
    const w = canvas.clientWidth || 1;
    const h = canvas.clientHeight || 1;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  resize();

  let raf = 0;
  const start = performance.now();
  const frame = (now: number) => {
    const t = (now - start) / 1000;
    turntable.rotation.y = t * 0.9;
    // Breathing.
    if (rig) rig.body.position.y = bodyY + Math.sin(t * 2) * 0.08;
    renderer.render(scene, camera);
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);

  return {
    setCharacter,
    setBoard,
    setGoofy(next: boolean) {
      goofy = next;
      layout();
    },
    dispose() {
      cancelAnimationFrame(raf);
      observer.disconnect();
      boardModel?.dispose();
      renderer.dispose();
    },
  };
}
