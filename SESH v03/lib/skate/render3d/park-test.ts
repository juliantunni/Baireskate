import * as THREE from "three";
import { ComboNitro } from "../combo-nitro";
import { PHYS } from "../constants";
import { gamepad } from "../gamepad";
import { LEVELS, graphics, pixelRatioFor, supersampleFor } from "../graphics";
import { hud } from "../hud-store";
import { controls } from "../input";
import { look, type Look } from "../look";
import { clamp } from "../math";
import { attachPlayfieldInput } from "../playfield-input";
import { SkaterSim, horizontalSpeed, type SkateEvent } from "../physics";
import { DEFAULT_BOARD } from "../../legacy/types";
import { CHARACTERS, TIMES, prefs, type TimeOfDay } from "../prefs";
import { Camera } from "../render/camera";
import { ComboTracker } from "../score";
import { AREAS, OUTSIDE, WORLD_H, WORLD_W, heightAt, outsideBy } from "../world";
import { buildBoardModel } from "./board-model";
import { applyDaylight } from "./daylight";
import { Overlay2D, PAPER, WARN, type Projector } from "./overlay";
import { loadParkDecor } from "./park-decor";
import { loadRiderModel } from "./rider-models";
import { RIDER_SIZE } from "./rider-size";
import { BOARD_SCALE, BOARD_STANDOFF, createRiderView } from "./rider-view";
import { ATMOSPHERE, buildBars, buildGround, buildObstacles, buildParkLamps, buildScenery } from "./scenery";
import { buildSkater } from "./skater3d";
import { SpeedView } from "./speed-view";
import { NO_INK_LAYER, ToonPost, addToonLights } from "./toon";

/**
 * The park being tried, as it plays in the game: its physics, controls, light, cameras, combos and nitro, falls
 * and characters (the same pieces engine3d.ts uses); no account, nobody online, no missions, no coins, no sound.
 * The engine proper is tied to Villa Luro.
 */
const STEP = 1 / 120;
const MAX_STEPS = 8;
const LOOK_AHEAD_S = 0.22;
/** How much the world outside the park is blurred (as in the game). */
const OUTSIDE_BLUR = 0.75;
/** Top of the figure over the board, for what's drawn over its head. */
const HEAD_HEIGHT = (12.5 + BOARD_STANDOFF) * RIDER_SIZE;

export interface ParkTestState {
  /** In the editor's metres (0, 0 in the middle, y up the plan). */
  x: number;
  y: number;
  z: number;
  /** The combo going, or the one just banked. */
  combo: { names: readonly string[]; base: number; multiplier: number; done: boolean } | null;
  /** The combo's nitro is pushing you. */
  nitro: boolean;
  /** The joystick's name once it's plugged in (and a button pressed: browsers don't tell before). */
  pad: string;
  time: string;
}

/** Where you were, to carry on there when the park changes under you. */
export interface ParkPlace {
  x: number;
  y: number;
  heading: number;
  high: boolean;
  rider: number;
  time?: TimeOfDay;
}

export interface ParkTest {
  stop(): void;
  place(): ParkPlace;
  /** The next character (or the one before: -1). */
  rider(step: number): void;
  /** The next time of day. */
  time(): void;
  /** Back to the start. */
  restart(): void;
  /** The other camera. */
  view(): void;
  /** Off the board, and on again. */
  foot(): void;
}

/** (they have no name in the game: here they're only a number; the cats first) */
export const RIDERS = CHARACTERS.length;

export async function runParkTest(container: HTMLElement, decor: ArrayBuffer | null, onState: (s: ParkTestState) => void, from: ParkPlace | null = null): Promise<ParkTest> {
  THREE.ColorManagement.enabled = false;
  let who = clamp(Math.round(from?.rider ?? 0), 0, RIDERS - 1);
  await loadRiderModel(CHARACTERS[who]!.id);
  // (the joystick skates only while the game is being played: here, always. Its photo mode has nothing to open)
  const playing = () => {
    if (hud.getSnapshot().phase !== "playing") hud.update({ phase: "playing" });
  };
  hud.reset("playing");
  const unsubscribePhase = hud.subscribe(playing);
  gamepad.start();

  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  const level = LEVELS[graphics.level()];
  const ratio = pixelRatioFor(graphics.level());
  const inkBase = supersampleFor(graphics.level());
  renderer.shadowMap.enabled = level.shadows > 0;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.setPixelRatio(ratio);
  const canvas = renderer.domElement;
  Object.assign(canvas.style, { display: "block", width: "100%", height: "100%", touchAction: "none" });
  container.appendChild(canvas);
  const overlay = new Overlay2D("system-ui, sans-serif");
  container.appendChild(overlay.canvas);

  const scene = new THREE.Scene();
  const background = new THREE.Color(ATMOSPHERE.background);
  const fog = new THREE.Fog(ATMOSPHERE.fog, ATMOSPHERE.near, ATMOSPHERE.far);
  scene.background = background;
  scene.fog = fog;
  scene.add(buildGround(), buildObstacles(), buildBars(), buildScenery());
  if (decor) scene.add(await loadParkDecor(decor, WORLD_W, WORLD_H));
  const lights = addToonLights(scene);
  if (level.shadows > 0) lights.sun.shadow.mapSize.set(level.shadows, level.shadows);
  const lamps = buildParkLamps();
  scene.add(lamps);
  let hour = Math.max(0, TIMES.findIndex((t) => t.id === (from?.time ?? prefs.get().time)));
  const light = () => applyDaylight(TIMES[hour]!.id, { lights, background, fog, lamps });
  light();
  const time = () => {
    hour = (hour + 1) % TIMES.length;
    light();
  };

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
  camera3.layers.enable(NO_INK_LAYER);
  const camera = new Camera();
  let high = from?.high ?? false;
  const post = new ToonPost({ fxaa: level.fxaa });
  post.map.set(WORLD_W, WORLD_H, OUTSIDE);
  const speedView = new SpeedView(camera, camera3, post);
  let viewW = 1;
  let viewH = 1;
  const resize = () => {
    viewW = container.clientWidth || 1;
    viewH = container.clientHeight || 1;
    renderer.setSize(viewW, viewH, false);
    post.resize(viewW, viewH, ratio);
    overlay.resize(viewW, viewH);
    camera.resize(viewW, viewH);
    camera3.aspect = viewW / viewH;
    camera3.updateProjectionMatrix();
  };
  let appliedLook: Look | null = null;
  const setView = () => {
    appliedLook = look.get();
    camera.tune = appliedLook;
    camera.setBlend(high ? 1 : 0);
  };
  const view = () => {
    high = !high;
    setView();
  };
  resize();
  const watcher = new ResizeObserver(resize);
  watcher.observe(container);

  const sim = new SkaterSim();
  sim.goofy = prefs.goofy();
  controls.goofy = sim.goofy;
  const combo = new ComboTracker();
  let elapsed = 0;
  const nitro = new ComboNitro(sim, () => elapsed);
  const riderView = createRiderView(scene, sim, { rig: () => rig, board: () => board, dust: (x, y, z, n, power) => overlay.dust(x, y, z, n, power) });
  let area = 0;
  /** The tricks of this jump, shown over you once it's done. */
  let names: { text: string; color: string }[] = [];
  let lastFlick = -1;
  const start = (i = area) => {
    area = i;
    const a = AREAS[i] ?? AREAS[0]!;
    sim.reset();
    combo.reset();
    names = [];
    Object.assign(sim.s, { x: a.x, y: a.y, z: heightAt(a.x, a.y), heading: a.heading, vx: 0, vy: 0, vz: 0 });
    camera.snapYaw(a.heading);
  };
  start();
  if (from && outsideBy(from.x, from.y) < OUTSIDE) {
    Object.assign(sim.s, { x: from.x, y: from.y, z: heightAt(from.x, from.y), heading: from.heading });
    camera.snapYaw(from.heading);
  }

  const playfield = attachPlayfieldInput(canvas, { playing: () => true, now: () => elapsed, recenter: () => camera.recenter(sim.s.heading), unlock: () => undefined });
  /** The joystick's buttons come as the game's keys (gamepad.ts): its "Acciones" here only gets you off the board and on. */
  const keyOf = (e: KeyboardEvent) => (e.code === "KeyM" ? "KeyB" : e.code);
  const down = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    // (R on the keyboard: back to the start; the joystick's "centrar la cámara" sends it too)
    if (e.code === "KeyR" && !e.isTrusted) camera.recenter(sim.s.heading);
    else if (e.code === "KeyR" || e.code === "Escape") start();
    else if (e.code === "KeyC" && !e.repeat) rider(e.shiftKey ? -1 : 1);
    else if (e.code === "KeyT" && !e.repeat) time();
    else if (e.code === "KeyV" && !e.repeat) {
      view();
    } else if (/^Digit[1-4]$/.test(e.code)) {
      const i = Number(e.code.slice(5)) - 1;
      if (AREAS[i]) start(i);
    } else if (controls.keyDown(keyOf(e))) e.preventDefault();
  };
  const up = (e: KeyboardEvent) => controls.keyUp(keyOf(e));
  const leave = () => controls.releaseAll();
  window.addEventListener("keydown", down);
  window.addEventListener("keyup", up);
  window.addEventListener("blur", leave);

  let doneAt = -10;
  let lastBank = hud.getSnapshot().banked?.id ?? -1;
  const unsubscribeCombo = hud.subscribe(() => {
    const { banked, combo: going } = hud.getSnapshot();
    if (banked && banked.id !== lastBank) {
      lastBank = banked.id;
      doneAt = elapsed;
      const k = nitro.landed(banked.points);
      if (k !== null) overlay.sparks(sim.s.x, sim.s.y, sim.s.z, Math.cos(sim.s.heading), Math.sin(sim.s.heading), Math.round(8 + 16 * k));
    }
    nitro.combo(going?.names.length ?? 0);
  });
  const showNames = () => {
    names.forEach((n, i) => overlay.label(n.text, sim.s.x, sim.s.y, sim.s.z, n.color, i * 7));
    names = [];
    lastFlick = -1;
  };
  /** What a combination or a spin's one name stands in for. */
  const replaceFlick = () => {
    if (lastFlick >= 0 && lastFlick < names.length) names.splice(lastFlick, 1);
  };
  const handle = (e: SkateEvent) => {
    combo.handle(e);
    const s = sim.s;
    switch (e.type) {
      case "pop":
        overlay.dust(s.x, s.y, s.z, 5, 0.7);
        showNames();
        break;
      case "trick":
        if (e.replaces) replaceFlick();
        lastFlick = names.length;
        names.push({ text: e.trick.name, color: PAPER });
        break;
      case "land":
        riderView.landedAt = elapsed;
        if (e.feel === "clean") overlay.ring(s.x, s.y, s.z);
        overlay.dust(s.x, s.y, s.z, e.hard ? 12 : 7, e.hard ? 1.4 : 1);
        if (e.spin) {
          if (e.spin.replaces) replaceFlick();
          names.push({ text: e.spin.name, color: WARN });
        }
        showNames();
        if (e.hard) camera.shake();
        break;
      case "stance":
        overlay.label(`${e.switchStance ? "Switch" : "Regular"} · ${e.stance === "nollie" ? "Nollie" : "Ollie"}`, s.x, s.y, s.z);
        break;
      case "grabStart":
        names.push({ text: e.name, color: WARN });
        break;
      case "manualStart":
      case "grindStart":
        showNames();
        names.push({ text: e.name, color: WARN });
        if (e.type === "grindStart" && e.style !== "slide") overlay.sparks(s.x, s.y, s.z, Math.cos(s.heading), Math.sin(s.heading), 10);
        break;
      case "bail":
        names = [];
        lastFlick = -1;
        post.hit(elapsed);
        camera.shake();
        overlay.dust(s.x, s.y, s.z, 14, 1.5);
        break;
      case "foot":
        overlay.label(e.on ? "A pie" : "A la tabla", s.x, s.y, s.z);
        break;
      default:
        break;
    }
  };

  // World -> CSS pixels, through the fisheye like the picture (the engine's).
  const v = new THREE.Vector3();
  const project: Projector = (x, y, h) => {
    v.set(x, h, y).applyMatrix4(camera3.matrixWorldInverse);
    if (v.z > -3) return null;
    const depth = -v.z;
    v.applyMatrix4(camera3.projectionMatrix);
    const lens = post.throughLens(v.x, v.y);
    return { x: ((lens.x + 1) / 2) * viewW, y: ((1 - lens.y) / 2) * viewH, scale: (viewH / (2 * Math.tan((camera3.fov * Math.PI) / 360) * depth)) * lens.grow };
  };

  let last = performance.now();
  let behind = 0;
  let rolling = 0;
  let frame = 0;
  let raf = 0;
  const loop = (now: number) => {
    raf = requestAnimationFrame(loop);
    const dtMs = clamp(now - last, 0, 100);
    const dt = dtMs / 1000;
    last = now;
    elapsed += dt;
    controls.onFoot = sim.s.onFoot;
    behind = Math.min(behind + dt, STEP * MAX_STEPS);
    for (; behind >= STEP; behind -= STEP) {
      sim.comboManuals = combo.manuals;
      sim.step(STEP, true);
      rolling = sim.s.mode === "ride" && !sim.s.manual ? rolling + STEP : 0;
      if (names.length && rolling >= 0.2) showNames();
      for (const e of sim.drain()) handle(e);
      combo.tick(STEP, sim.s.mode);
    }
    const s = sim.s;
    hud.update({ onFoot: s.onFoot, grinding: s.mode === "grind", manualing: s.mode === "ride" && s.manual !== null, stance: s.stance, switchStance: s.switchStance });
    // (out past the open ground: back to the start, as in the game)
    if (outsideBy(s.x, s.y) > OUTSIDE) start();
    const grind = s.mode === "grind" ? s.grind : null;
    if (grind && grind.style !== "stall" && grind.style !== "slide" && Math.random() < clamp(grind.speed / 140, 0.25, 1)) overlay.sparks(s.x, s.y, s.z, Math.cos(s.heading), Math.sin(s.heading), 2);
    if (s.powerslide && s.mode === "ride" && horizontalSpeed(s) > 10 && Math.random() < 0.5) overlay.dust(s.x, s.y, s.z, 1, 0.5, 0.4);
    lights.follow(s.x, s.z, s.y);

    const L = look.get();
    if (L !== appliedLook) setView();
    camera.update(dtMs);
    camera.steer(s.vx, s.vy, s.mode === "air", s.mode === "bail" || (s.mode === "air" && s.vert), s.mode === "ride" || s.mode === "grind" ? (s.fakie ? s.heading + Math.PI : s.heading) : undefined);
    camera.follow(s.x + s.vx * LOOK_AHEAD_S, s.y + s.vy * LOOK_AHEAD_S, s.z, s.mode === "air" || s.mode === "bail");
    speedView.aim(s, L, !high, dtMs);
    post.inkScale = inkBase * L.ink;
    post.setGrade(L);
    post.setFog(L.fogNear * 15, L.fogFar * 15, L.fogAmount * (1 + (L.fogHigh - 1) * camera.blend));
    const eye = camera.eye();
    const at = camera.focusPoint();
    camera3.position.set(eye.x, eye.z, eye.y);
    camera3.lookAt(at.x, at.z, at.y);
    speedView.rush(s, L, !high, high, false, dtMs);
    speedView.lens(L);
    speedView.kick(L, nitro.boost, elapsed, true);
    camera3.updateMatrixWorld();
    riderView.update(elapsed, camera3.position);
    post.haze.copy(fog.color);
    if (level.outsideBlur) post.outside += (OUTSIDE_BLUR - post.outside) * Math.min(1, dtMs / 400);
    post.render(renderer, scene, camera3, elapsed);
    const balance = grind ? grind.balance : s.mode === "ride" && s.manual ? s.manual.balance : null;
    overlay.update(dt, project, { x: s.x, y: s.y, z: s.z, name: "", headHeight: HEAD_HEIGHT, balance }, []);

    if (++frame % 6 === 0) {
      const { combo: going, banked } = hud.getSnapshot();
      const pad = gamepad.get();
      onState({
        x: (s.x - WORLD_W / 2) / 15,
        y: (WORLD_H / 2 - s.y) / 15,
        z: s.z / 15,
        combo: going ? { ...going, done: false } : banked && elapsed - doneAt < 2 ? { ...banked, done: true } : null,
        nitro: s.mode !== "bail" && Math.hypot(s.vx, s.vy) > PHYS.pushTopSpeed * 1.02 && elapsed - nitro.boost.at < 2.5,
        pad: pad.connected ? pad.name : "",
        time: TIMES[hour]!.name,
      });
    }
  };
  raf = requestAnimationFrame(loop);
  // (for the automatic check: drive it without a keyboard, look from above)
  Object.assign(window, { __parkTest: { sim, scene, renderer, camera3, post, start, rider, nitro, combo } });

  const stop = () => {
    cancelAnimationFrame(raf);
    watcher.disconnect();
    playfield.detach();
    unsubscribePhase();
    unsubscribeCombo();
    hud.reset("intro");
    window.removeEventListener("keydown", down);
    window.removeEventListener("keyup", up);
    window.removeEventListener("blur", leave);
    controls.releaseAll();
    overlay.destroy();
    post.dispose();
    renderer.dispose();
    canvas.remove();
    overlay.canvas.remove();
  };
  return { stop, rider, time, restart: () => start(), view, foot: () => controls.toggleFoot(), place: () => ({ x: sim.s.x, y: sim.s.y, heading: sim.s.heading, high, rider: who, time: TIMES[hour]!.id }) };
}
