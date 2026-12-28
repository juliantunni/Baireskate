import * as THREE from "three";
import type { BoardDesign } from "../../legacy/types";
import type { CharacterId } from "../prefs";
import { buildBoardModel, type BoardModel } from "./board-model";
import { WALK_STANDOFF, buildSkater, poseSkater, type SkaterRig } from "./skater3d";
import { applyOutfit } from "./outfit3d";
import { hasRiderModel, loadRiderModels, riderModelsReady } from "./rider-models";
import type { Outfit } from "../../outfit/types";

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
  /** Clothes on the rider (lib/outfit). */
  setOutfit(outfit: Outfit): void;
  /** (alone) Turns the rider this much (radians): the gamepad. */
  turn(by: number): void;
  /** What it shows right now, this big (the shared picture). */
  snapshot(w: number, h: number): HTMLCanvasElement;
  dispose(): void;
}

/** (park) Where the rider and the board stand, and how tall the picture takes the rider to be. */
const PARK = { rider: -3.4, board: 5.6, tall: 15.2 } as const;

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

/**
 * `alone`: just the rider, big and standing (the clothes shop), turned by dragging on it (mouse or
 * touch); a little turn back and forth of its own until you touch it.
 * `park`: rider and board big, seen as in the home's menu, to stand on its picture (public/ui/card-park.webp).
 */
export function createPreview(canvas: HTMLCanvasElement, options: { character: CharacterId | null; board: BoardDesign; riderOnly?: boolean; goofy?: boolean; alone?: boolean; outfit?: Outfit; spinBoard?: boolean; park?: boolean }): Preview {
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
  // (park) The rider's and the board's shadows on the floor.
  const ground = new THREE.Group();
  if (options.park) {
    for (const [x, w, d] of [[PARK.rider, 3.6, 2], [PARK.board, 1.9, 1.2]] as const) {
      const spot = new THREE.Mesh(shadow.geometry, new THREE.MeshBasicMaterial({ color: 0x1a1226, transparent: true, opacity: 0.45, depthWrite: false }));
      spot.rotation.x = -Math.PI / 2;
      spot.scale.set(w, d, 1);
      spot.position.set(x, 0.02, 0);
      ground.add(spot);
    }
    scene.add(ground);
  }
  let goofy = options.goofy ?? false;
  // (as in the game, engine3d.ts: BOARD_RIDE 1.8, the rider on its deck)
  const DECK = (3 - 1.2 + 0.5) * 0.85;
  const BOARD_SCALE = 0.85;

  let outfit: Outfit = options.outfit ?? {};
  let kind = options.character;
  // Dragging turns the rider (alone): how far it's turned, and how fast it's still spinning when let go.
  let spin = 0;
  let spinVel = 0;
  let touched = false;
  const layout = () => {
    const withRider = rig !== null;
    if (options.alone) {
      turntable.visible = false;
      stage.visible = true;
      if (rig && rig.root.parent !== stage) stage.add(rig.root);
      if (rig) {
        rig.root.position.set(0, 0, 0);
        // Chest to us (the rig's chest is its +z).
        rig.root.rotation.y = 0;
      }
      shadow.scale.set(5, 3.4, 1);
      camera.position.set(0, 8, 40);
      camera.lookAt(0, 6.3, 0);
      return;
    }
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
    if (options.park) {
      turntable.position.set(PARK.board, 6.1, 0);
      if (rig) {
        // On foot, standing, face and chest to the camera (as in the home's menu).
        const heading = Math.PI / 2 - Math.atan2(-PARK.rider, 29);
        poseSkater(rig, { ...REST, x: PARK.rider, heading, walking: true }, WALK_STANDOFF, 1);
        bodyY = rig.body.position.y;
      }
      // (the home's camera, engine3d.ts placeMenuCamera: the floor lines up with its picture)
      camera.position.set(0, PARK.tall * 0.62, (PARK.tall * 1.12) / (2 * Math.tan((camera.fov * Math.PI) / 360)));
      camera.lookAt(0, PARK.tall * 0.5, 0);
      return;
    }
    // Rider on the left, board on the right; alone, the board in the middle.
    turntable.position.set(withRider ? 5 : 0, 6.6, 0);
    if (rig) rig.root.position.x = -4;
    camera.position.set(0, 7.5, withRider ? 34 : options.spinBoard ? 32 : 28);
    // The board alone, turning: aimed at its middle, so it sits centred in the frame.
    camera.lookAt(0, options.spinBoard && !withRider ? 6.6 : 6.2, 0);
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
      boardModel.group.position.set(0, 1.8 * BOARD_SCALE, 0);
      boardModel.group.rotation.set(0, -heading, 0);
    }
    // Turn the lot so the rider's face looks at us (every character's head looks along its own +x),
    // a touch off to one side.
    if (rig) {
      stage.rotation.y = 0;
      stage.updateMatrixWorld(true);
      // (a model rider's face: its measured skull frame, custom-rider fitClothes)
      const face = ((rig.root.userData.fitFrames as { head?: THREE.Object3D } | undefined)?.head) ?? rig.head;
      const o = face.localToWorld(new THREE.Vector3(0, 0, 0));
      const f = face.localToWorld(new THREE.Vector3(1, 0, 0)).sub(o);
      const facing = Math.atan2(f.x, f.z);
      stage.rotation.y = (goofy ? -0.2 : 0.2) - facing;
    }
  };

  const setCharacter = (next: CharacterId | null) => {
    kind = next;
    if (rig) rig.root.parent?.remove(rig.root);
    // (a Blender rider still loading: nobody yet, not the old code-built one)
    rig = kind && (riderModelsReady() || !hasRiderModel(kind)) ? buildSkater(kind) : null;
    if (rig && kind) applyOutfit(rig, kind, outfit, options.alone);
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
  // Once the Blender riders are in: again, with the real one.
  let gone = false;
  if (!riderModelsReady()) void loadRiderModels().then(() => {
    if (!gone && kind) setCharacter(kind);
  });
  setBoard(options.board);

  // Drag to turn (alone).
  let dragging = false;
  let lastX = 0;
  let lastT = 0;
  const down = (e: PointerEvent) => {
    if (!options.alone && !options.spinBoard) return;
    dragging = true;
    if (!touched) {
      spin += Math.sin(((performance.now() - start) / 1000) * 0.8) * 0.5;
      touched = true;
    }
    lastX = e.clientX;
    lastT = performance.now();
    spinVel = 0;
    canvas.setPointerCapture(e.pointerId);
  };
  const move = (e: PointerEvent) => {
    if (!dragging) return;
    const dx = e.clientX - lastX;
    const now = performance.now();
    const turn = (dx / Math.max(120, canvas.clientWidth)) * Math.PI * 2;
    spin += turn;
    spinVel = turn / Math.max(0.008, (now - lastT) / 1000);
    lastX = e.clientX;
    lastT = now;
  };
  const up = (e: PointerEvent) => {
    if (!dragging) return;
    dragging = false;
    if (performance.now() - lastT > 80) spinVel = 0;
    canvas.releasePointerCapture?.(e.pointerId);
  };
  if (options.alone || options.spinBoard) {
    canvas.style.touchAction = "none";
    canvas.addEventListener("pointerdown", down);
    canvas.addEventListener("pointermove", move);
    canvas.addEventListener("pointerup", up);
    canvas.addEventListener("pointercancel", up);
  }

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
  let last = start;
  const frame = (now: number) => {
    const t = (now - start) / 1000;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if ((options.alone || options.spinBoard) && !dragging) {
      spin += spinVel * dt;
      spinVel *= Math.exp(-dt * 3);
    }
    // The board alone, big (the shop's boards): turning slowly by itself, and by hand on top of that.
    turntable.rotation.y = options.spinBoard ? t * 0.45 + spin : t * 0.9;
    if (options.alone) {
      // Facing us, three-quarters; until touched, it shows itself turning a little.
      stage.rotation.y = 0.35 + spin + (touched ? 0 : Math.sin(t * 0.8) * 0.5);
    }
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
    setOutfit(next: Outfit) {
      outfit = next;
      if (rig && kind) applyOutfit(rig, kind, outfit, options.alone);
    },
    /** (alone) Turn it by hand: the gamepad's stick. */
    turn(by: number) {
      touched = true;
      spin += by;
    },
    snapshot(w: number, h: number) {
      const out = document.createElement("canvas");
      out.width = w;
      out.height = h;
      const ratio = renderer.getPixelRatio();
      renderer.setPixelRatio(1);
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      // (the board's graphic to us, whichever way it was turning)
      if (options.park) turntable.rotation.y = 0.5 - Math.PI / 2;
      renderer.render(scene, camera);
      out.getContext("2d")?.drawImage(canvas, 0, 0, w, h);
      renderer.setPixelRatio(ratio);
      resize();
      renderer.render(scene, camera);
      return out;
    },
    dispose() {
      gone = true;
      canvas.removeEventListener("pointerdown", down);
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerup", up);
      canvas.removeEventListener("pointercancel", up);
      cancelAnimationFrame(raf);
      observer.disconnect();
      boardModel?.dispose();
      renderer.dispose();
    },
  };
}
