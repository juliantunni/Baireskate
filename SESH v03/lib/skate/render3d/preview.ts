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
  dispose(): void;
}

export function createPreview(canvas: HTMLCanvasElement, options: { character: CharacterId | null; board: BoardDesign; riderOnly?: boolean }): Preview {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.setClearColor(0x000000, 0);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 1, 200);
  scene.add(new THREE.AmbientLight(0xe6e4ee, Math.PI * 0.7));
  const sun = new THREE.DirectionalLight(0xfff4e6, Math.PI * 0.6);
  sun.position.set(-8, 14, 12);
  scene.add(sun);
  const fill = new THREE.DirectionalLight(0xc4d2ff, Math.PI * 0.25);
  fill.position.set(10, 6, -6);
  scene.add(fill);

  let rig: SkaterRig | null = null;
  let bodyY = 0;
  let boardModel: BoardModel | null = null;
  // The board stands on its tail (long axis up) and turns about it.
  const turntable = new THREE.Group();
  scene.add(turntable);

  const layout = () => {
    const withRider = rig !== null;
    // Just the rider, in the middle (the start screen's character picker).
    if (options.riderOnly && rig) {
      turntable.visible = false;
      rig.root.position.x = 0;
      camera.position.set(0, 7.5, 30);
      camera.lookAt(0, 7, 0);
      return;
    }
    turntable.visible = true;
    // Rider on the left, board on the right; alone, the board in the middle.
    turntable.position.set(withRider ? 5 : 0, 6.6, 0);
    if (rig) rig.root.position.x = -4;
    camera.position.set(0, 7.5, withRider ? 34 : 28);
    camera.lookAt(0, 6.2, 0);
  };

  const setCharacter = (kind: CharacterId | null) => {
    if (rig) scene.remove(rig.root);
    rig = kind ? buildSkater(kind) : null;
    if (rig) {
      scene.add(rig.root);
      poseSkater(
        rig,
        {
          x: 0,
          y: 0,
          z: 0,
          heading: -Math.PI / 2,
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
        },
        0,
        1,
      );
      // Facing us, a quarter turn toward the board.
      rig.root.rotation.y = Math.PI * 1.5 + 0.35;
      bodyY = rig.body.position.y;
    }
    layout();
  };

  const setBoard = (design: BoardDesign) => {
    if (boardModel) {
      turntable.remove(boardModel.group);
      boardModel.dispose();
    }
    boardModel = buildBoardModel(design);
    // Nose up: the board's length (local x) turned to stand vertical.
    boardModel.group.rotation.z = Math.PI / 2;
    turntable.add(boardModel.group);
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
    dispose() {
      cancelAnimationFrame(raf);
      observer.disconnect();
      boardModel?.dispose();
      renderer.dispose();
    },
  };
}
