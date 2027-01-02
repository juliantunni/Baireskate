import * as THREE from "three";
import { gamepad } from "../gamepad";
import { controls } from "../input";
import { clamp } from "../math";
import { attachPlayfieldInput } from "../playfield-input";
import { SkaterSim, boardPose, horizontalSpeed, stallKind } from "../physics";
import { DEFAULT_BOARD } from "../../legacy/types";
import { CHARACTERS } from "../prefs";
import { Camera } from "../render/camera";
import { AREAS, OUTSIDE, WORLD_H, WORLD_W, floorSlope, heightAt, outsideBy } from "../world";
import { buildBoardModel } from "./board-model";
import { loadParkDecor } from "./park-decor";
import { loadRiderModel } from "./rider-models";
import { RIDER_SIZE } from "./rider-size";
import { ATMOSPHERE, buildBars, buildGround, buildObstacles, buildScenery, updateShellOcclusion } from "./scenery";
import { buildSkater, poseSkater } from "./skater3d";
import { ToonPost, addToonLights } from "./toon";

/**
 * The park being tried, with the game's own physics, controls and drawing and nothing else: no account,
 * nobody online, no missions, no coins. The engine proper (engine3d.ts) is tied to Villa Luro.
 */
const STEP = 1 / 120;
const BOARD_SCALE = 0.85 * RIDER_SIZE;
const BOARD_RIDE = 1.8;
/** How high the feet stand over the ride height (the engine's deckStand). */
const DECK_STAND = 2.3;
const LOOK_AHEAD_S = 0.22;
const HEAD = 16;

export interface ParkTestState {
  /** In the editor's metres (0, 0 in the middle, y up the plan). */
  x: number;
  y: number;
  z: number;
  speed: number;
  trick: string;
  high: boolean;
}

/** Where you were, to carry on there when the park changes under you. */
export interface ParkPlace {
  x: number;
  y: number;
  heading: number;
  high: boolean;
  rider: number;
}

export interface ParkTest {
  stop(): void;
  place(): ParkPlace;
  /** The next character (or the one before: -1). */
  rider(step: number): void;
}

/** (they have no name in the game: here they're only a number) */
export const RIDERS = CHARACTERS.length;
const GUEST = CHARACTERS.findIndex((c) => c.id === "cucaracha");

export async function runParkTest(container: HTMLElement, decor: ArrayBuffer | null, onState: (s: ParkTestState) => void, from: ParkPlace | null = null): Promise<ParkTest> {
  THREE.ColorManagement.enabled = false;
  let who = clamp(Math.round(from?.rider ?? GUEST), 0, RIDERS - 1);
  await loadRiderModel(CHARACTERS[who]!.id);
  gamepad.start();
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const ratio = Math.min(window.devicePixelRatio, 1.5);
  renderer.setPixelRatio(ratio);
  const canvas = renderer.domElement;
  Object.assign(canvas.style, { display: "block", width: "100%", height: "100%", touchAction: "none" });
  container.appendChild(canvas);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(ATMOSPHERE.background);
  scene.fog = new THREE.Fog(ATMOSPHERE.fog, ATMOSPHERE.near, ATMOSPHERE.far);
  scene.add(buildGround(), buildObstacles(), buildBars(), buildScenery());
  if (decor) scene.add(await loadParkDecor(decor, WORLD_W, WORLD_H));
  const lights = addToonLights(scene);
  let rig = buildSkater(CHARACTERS[who]!.id);
  const rider = (step: number) => {
    who = (who + step + RIDERS) % RIDERS;
    const id = CHARACTERS[who]!.id;
    void loadRiderModel(id).then(() => {
      if (CHARACTERS[who]!.id !== id) return;
      scene.remove(rig.root);
      rig = buildSkater(id);
      scene.add(rig.root);
    });
  };
  const board = buildBoardModel(DEFAULT_BOARD).group;
  board.scale.setScalar(BOARD_SCALE);
  scene.add(rig.root, board);

  const camera3 = new THREE.PerspectiveCamera(50, 1, 3, 4000);
  const camera = new Camera();
  let high = from?.high ?? false;
  camera.setBlend(high ? 1 : 0);
  const post = new ToonPost({ fxaa: true });
  const resize = () => {
    const w = container.clientWidth || 1;
    const h = container.clientHeight || 1;
    renderer.setSize(w, h, false);
    post.resize(w, h, ratio);
    camera.resize(w, h);
    camera3.aspect = w / h;
    camera3.fov = camera.fovYDegrees;
    camera3.updateProjectionMatrix();
  };
  resize();
  const watcher = new ResizeObserver(resize);
  watcher.observe(container);

  const sim = new SkaterSim();
  let area = 0;
  const start = (i = area) => {
    area = i;
    const a = AREAS[i] ?? AREAS[0]!;
    sim.reset();
    Object.assign(sim.s, { x: a.x, y: a.y, z: heightAt(a.x, a.y), heading: a.heading, vx: 0, vy: 0, vz: 0 });
    camera.snapYaw(a.heading);
  };
  start();
  if (from && outsideBy(from.x, from.y) < OUTSIDE) {
    Object.assign(sim.s, { x: from.x, y: from.y, z: heightAt(from.x, from.y), heading: from.heading });
    camera.snapYaw(from.heading);
  }

  let elapsed = 0;
  const playfield = attachPlayfieldInput(canvas, { playing: () => true, now: () => elapsed, recenter: () => camera.recenter(sim.s.heading), unlock: () => undefined });
  const down = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === "KeyR") start();
    else if (e.code === "KeyC" && !e.repeat) rider(e.shiftKey ? -1 : 1);
    else if (e.code === "KeyV" && !e.repeat) {
      high = !high;
      camera.setBlend(high ? 1 : 0);
      camera3.fov = camera.fovYDegrees;
      camera3.updateProjectionMatrix();
    } else if (/^Digit[1-4]$/.test(e.code)) {
      const i = Number(e.code.slice(5)) - 1;
      if (AREAS[i]) start(i);
    } else if (controls.keyDown(e.code)) e.preventDefault();
  };
  const up = (e: KeyboardEvent) => controls.keyUp(e.code);
  const leave = () => controls.releaseAll();
  window.addEventListener("keydown", down);
  window.addEventListener("keyup", up);
  window.addEventListener("blur", leave);

  let trick = "";
  let trickAt = -10;
  const say = (t: string) => {
    trick = t;
    trickAt = elapsed;
  };
  const UP = new THREE.Vector3(0, 1, 0);
  const tilt = new THREE.Quaternion();
  const want = new THREE.Quaternion();
  const normal = new THREE.Vector3();
  const pivot = new THREE.Vector3();
  const drawSkater = () => {
    const s = sim.s;
    const pose = boardPose(s);
    const along = pose.along * RIDER_SIZE;
    const lift = pose.lift * RIDER_SIZE;
    const x = s.x + Math.cos(pose.yaw) * along;
    const y = s.y + Math.sin(pose.yaw) * along;
    const bailing = s.mode === "bail";
    poseSkater(
      rig,
      {
        x, y, z: s.z, heading: s.heading + s.turnLag, switchStance: s.switchStance, crouch: s.crouch, pushing: s.mode === "ride" && s.pushing && !s.manual, pushClock: s.pushClock,
        lean: s.mode === "ride" ? controls.steer() : 0, grabbing: s.grab !== null, airborne: s.mode === "air", bail: bailing ? 0.5 : null, lift: lift * 0.4, stall: stallKind(s),
        speed: horizontalSpeed(s), ticTac: s.mode === "ride" && s.ticTacNose, walking: s.onFoot, time: elapsed,
      },
      DECK_STAND * BOARD_SCALE,
      RIDER_SIZE,
    );
    board.position.set(x, s.z + BOARD_RIDE * BOARD_SCALE + lift, y);
    board.rotation.set(0, -pose.yaw, 0);
    board.rotateX(pose.roll);
    if (pose.pitch !== 0) board.rotateZ(pose.pitch * 0.32);
    if (s.mode === "ride" && !s.onFoot) {
      const g = floorSlope(s.x, s.y, s.z);
      want.setFromUnitVectors(UP, normal.set(-g.x, 1, -g.y).normalize());
    } else want.identity();
    tilt.slerp(want, 0.35);
    pivot.set(s.x, s.z, s.y);
    for (const o of [rig.root, board]) {
      o.position.sub(pivot).applyQuaternion(tilt).add(pivot);
      o.quaternion.premultiply(tilt);
    }
  };

  let last = performance.now();
  let behind = 0;
  let frame = 0;
  let raf = 0;
  const loop = (now: number) => {
    raf = requestAnimationFrame(loop);
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    elapsed += dt;
    behind += dt;
    for (; behind >= STEP; behind -= STEP) {
      controls.onFoot = sim.s.onFoot;
      sim.step(STEP, true);
      for (const e of sim.drain()) {
        if (e.type === "trick") say(e.trick.name);
        else if (e.type === "grindStart" || e.type === "manualStart" || e.type === "grabStart") say(e.name);
        else if (e.type === "bail") say("¡Al piso!");
      }
    }
    const s = sim.s;
    // (out past the open ground: back to the start, as in the game)
    if (outsideBy(s.x, s.y) > OUTSIDE) start();
    drawSkater();
    lights.follow(s.x, s.z, s.y);
    camera.update(dt * 1000);
    camera.steer(s.vx, s.vy, s.mode === "air", s.mode === "bail" || (s.mode === "air" && s.vert), s.fakie ? s.heading + Math.PI : s.heading);
    camera.follow(s.x + s.vx * LOOK_AHEAD_S, s.y + s.vy * LOOK_AHEAD_S, s.z, s.mode === "air" || s.mode === "bail");
    const eye = camera.eye();
    const at = camera.focusPoint();
    camera3.position.set(eye.x, Math.max(eye.z, heightAt(eye.x, eye.y) + 6), eye.y);
    camera3.lookAt(at.x, at.z, at.y);
    camera3.updateMatrixWorld();
    updateShellOcclusion(camera3.position, pivot.set(s.x, s.z + HEAD / 2, s.y));
    post.render(renderer, scene, camera3, elapsed);
    if (++frame % 6 === 0) onState({ x: (s.x - WORLD_W / 2) / 15, y: (WORLD_H / 2 - s.y) / 15, z: s.z / 15, speed: horizontalSpeed(s), trick: elapsed - trickAt < 1.6 ? trick : "", high });
  };
  raf = requestAnimationFrame(loop);
  // (for the automatic check: drive it without a keyboard, look from above)
  Object.assign(window, { __parkTest: { sim, scene, renderer, camera3, post, start, rider } });

  const stop = () => {
    cancelAnimationFrame(raf);
    watcher.disconnect();
    playfield.detach();
    window.removeEventListener("keydown", down);
    window.removeEventListener("keyup", up);
    window.removeEventListener("blur", leave);
    controls.releaseAll();
    post.dispose();
    renderer.dispose();
    canvas.remove();
  };
  return { stop, rider, place: () => ({ x: sim.s.x, y: sim.s.y, heading: sim.s.heading, high, rider: who }) };
}
