import { L } from "../../i18n";
import { RIDER_SIZE } from "./rider-size";
import * as THREE from "three";
import { diagEnabled, diagFlag, diagLog, diagStatus } from "../diag";
import { loadGroundFile } from "./ground-file";
import { simplifyFloor } from "./simplify";
import { attachPlayfieldInput } from "../playfield-input";
import { DOUBLE_TAP_MS, DoubleTap } from "../double-tap";
import { airWhir, rollLevel, rollRate, sfx, type SampleName } from "../audio/sfx";
import { remoteAudio } from "../audio/remote-audio";
import { BIG_COMBO, HUGE_COMBO, cheer } from "../audio/cheers";
import { PHYS, SESSION_SECONDS, SKATER_NAME } from "../constants";
import { LEVELS, graphics, pixelRatioFor, supersampleFor } from "../graphics";
import { cameraMode, type CameraMode } from "../camera-mode";
import { pickedRider, prefs, type CharacterId, type TimeOfDay } from "../prefs";
import { hud } from "../hud-store";
import { controls } from "../input";
import { clamp } from "../math";
import { SkaterSim, boardPose, horizontalSpeed, stallKind, type SkateEvent } from "../physics";
import { ComboTracker } from "../score";
import { session } from "../session";
import { spectate } from "../spectate";
import { clipCamera } from "../clip-camera";
import { gamepad } from "../gamepad";
import { parkClock } from "../clock";
import { clips } from "../clip";
import { ORBIT_DIST, flyFree, focusDistance, focusSlider, photo } from "../photo";
import { by } from "../device-words";
import { forDevice } from "../input-device";
import { WALL_H } from "../maps/types";
import { whereStore } from "../where";
import { AREAS, OUTSIDE, SHELLS, WORLD_H, WORLD_W, deckAt, floorAt, floorSlope, heightAt, inVertBowl, isBlocked, isSlow, outsideBy, slopeAt } from "../world";
import { Camera } from "../render/camera";
import { LOOK_ON_PHONE, look, type Look } from "../look";
import { Overlay2D, PAPER, WARN, type Projector } from "./overlay";
import { PODIUM_RANGE, PODIUM_WALL, buildPodiumWall } from "./podium-wall";
import { buildSeshBoard } from "./sesh-board";
import { SESH_BOARD, SESH_BOARD_RANGE, SESH_BOARD_SEEN, seshBoard } from "../../sesh-board";
import { SESH_TIMES, nextSesh } from "../../weekly";
import { glossary } from "../../glossary/store";
import { PodiumStudio } from "./podium-studio";
import { markerFont } from "./podium-photo";
import { podiums } from "../../legacy/podiums";
import { ATMOSPHERE, buildBars, buildGround, buildObstacles, buildParkLamps, buildScenery, ceilingVisible, groundGeometry, setCeilingVisible, updateShellOcclusion } from "./scenery";
import { TRICKS } from "../tricks";
import { WALK_STANDOFF, boardOffset, buildSkater, carryBoard, isUnseenRider, poseSkater } from "./skater3d";
import { applyOutfit } from "./outfit3d";
import { loadFirstRiders, loadRiderModels, onRiderModel, riderModelsReady, riderReady } from "./rider-models";
import { testRiderForGame, type CustomRider } from "./custom-rider";
import { grindBoardTurn, grindFamily, loadTriedPostures } from "../poses";
import { encodeOutfit } from "../../outfit/types";
import { NO_INK_LAYER, ToonPost, addToonLights, toonMaterial } from "./toon";
import { WearLayer } from "./wear";
import { buildBoardModel, type BoardModel } from "./board-model";
import { GraffitiPainter } from "./graffiti-paint";
import { legacy } from "../../legacy/client";
import { comp } from "../../multiplayer/comp";
import { duel } from "../../multiplayer/duel";
import { RACE_RINGS, ringOfPass, throughRing } from "../../comp/course";
import { buildRace } from "./race3d";
import { net } from "../../multiplayer/net";
import { playerMenu } from "../../multiplayer/player-menu";
import { RemoteSkaters, encodeState, type PoseState, type RemoteTag } from "./remote-skaters";
import { DIOGENES_BUBBLE, NPCS, NPC_BY_ID, npc } from "../../quests/npc";
import type { NpcId } from "../../quests/types";
import { LINES_PER_SPOT } from "../../home-lines";
import { ghostRun } from "../ghost-run";
import { chill } from "../chill";
import { haptics } from "../haptics";
import { homeBots } from "../home-bots";
import { startPoint } from "../start-point";
import { tanda } from "../tanda";
import { MENU_PARK_FOV, MENU_RIDER, menuView } from "../menu-view";
import { anchors, questGuide, radialMenu, tapTargets, tutorGuide, type GuidePoint } from "../screen-anchor";
import { quests } from "../../quests/tracker";
import type { QuestSample } from "../../quests/types";
import { mergeJoints, tileForCulling } from "./merge-static";
import { buildFountains } from "./fountains";
import { buildDrainPipe } from "./drain-pipe";
import { Puddles } from "./puddles";
import { ComicImpacts } from "./comic-impact";
import { blendFromSnapshot, Ragdoll, snapshotRig } from "./ragdoll";
import { animateNpc, animateProfe, watchFrom } from "./npc3d";
import { buildSeshNight } from "./sesh-night";
import { sesh } from "../../multiplayer/sesh";
import { seshFireOn } from "../../weekly";
import { buildNpc, loadNpcModel, npcReady } from "./npc-models";

const STEP = 1 / 120;
/** How close (px) to another player a tap must land to pick them. */
const PICK_PX = 36;
const ZONE_PICK_PX = 26;
/** A zombie's name over its head (Mancha zombi). */
const ZOMBIE_RED = "#ff4b4b";
const MAX_STEPS = 8;
/** Watching: how fast the free camera flies (units a second), and the keys that fly it. */
const WATCH_SPEED = 260;
const WATCH_KEYS = new Set(["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]);
const LOOK_AHEAD_S = 0.22;
/** The bubbles over whoever (or whatever) you're next to. */
const TO_TALK = by("PRESIONÁ PARA HABLAR", "CLICK O E PARA HABLAR", "%interact% PARA HABLAR");
const TO_LOOK = L(by("PRESIONÁ PARA VER", "CLICK O E PARA VER", "%interact% PARA VER"), by("PRESS TO LOOK", "CLICK OR E TO LOOK", "%interact% TO LOOK"));
/** The feet stand this far above the floor (board + wheels). */
const BOARD_STANDOFF = 3;
/** The board's centre above the floor (model units): its wheels (bottom at -1.9) sink in just a little. */
const BOARD_RIDE = 1.8;
/** On a rail, ledge or coping the trucks sit on it (the axle at -1.3), as before. */
const BOARD_GRIND = 1.3;
/** Grinds (on the trucks, not a slide on the deck): a touch higher, the trucks resting on the edge, not sunk in it. */
const BOARD_TRUCKS = 1.8;
/** Seconds getting up takes, from where the fall left you back into the posture. */
const RAGDOLL_OUT_S = 0.35;
/**
 * Speed (share of the top push speed), each camera with its own amounts (lib/skate/look.ts): from the look's
 * speedFrom the camera moves, the lens opens wider and bends more (full SPEED_SPAN later); from LINES_FROM
 * the speed lines come in. Easing in and out (ms).
 */
const SPEED_SPAN = 0.5;
const LINES_FROM = 0.92;
const LINES_SPAN = 0.25;
const SPEED_IN_MS = 500;
const SPEED_OUT_MS = 350;
const smooth01 = (t: number) => {
  const k = Math.max(0, Math.min(1, t));
  return k * k * (3 - 2 * k);
};
/** Where the rider's feet go: on the deck, raised with the board. */
const deckStand = (ride: number) => BOARD_STANDOFF - 1.2 + (ride - BOARD_GRIND);

export interface SkateEngine {
  destroy(): void;
}

/** The combo nitro: from this many tricks within NITRO_WINDOW_S, and only rolling at NITRO_MIN_SPEED or more. */
const NITRO_TRICKS = 3;
const NITRO_WINDOW_S = 5;
const NITRO_MIN_SPEED = 20;
/** The NPCs' size (Christian and the rest): as built. */
const NPC_SCALE = 1;
/** Skater figure size (the park is in real scale; this keeps the rider small next to it). */
const SKATER_SCALE = RIDER_SIZE;
/** How high the feet stand on the board, in the park's units. */
const STANDOFF = BOARD_STANDOFF * RIDER_SIZE;
/** Height of the top of the figure above the board, for the name tag. */
const SKATER_HEIGHT = 12.5;
/** The bubble over the fence's Polaroids, this far above their middle. */
const WALL_BUBBLE = 10;
/** Board size relative to its full 12-unit (80 cm) length. */
const BOARD_SCALE = 0.85 * RIDER_SIZE;
/** Seconds the landing posture takes to ease back into rolling. */
const LAND_S = 0.4;

/** How much the world outside the park is blurred while you play (1 = as much as the pause). */
const OUTSIDE_BLUR = 0.75;
/** The longest side (px) a dictionary shot may be drawn at (photo.shotRatio): phones cope with this. */
const SHOT_MAX_SIDE = 4096;
/** Seconds the haze takes to clear when you're back in the park from its limit. */
const BACK_IN_S = 0.7;

/**
 * The 3D engine, toon version (v03): same game (physics, input, score, HUD,
 * sound), cel-shaded at full resolution with hard sun shadows and ink lines,
 * Julián's riders, and the high Ragnarena-style camera.
 */
/** When each part of the start was done (ms since the page opened), for the load metric. */
export const loadTimes = { riders: 0, light: 0 };

export async function createSkateEngine3D(container: HTMLElement, fontFamily: string): Promise<SkateEngine> {
  // Keep the palette colours as written: no colour-space conversions.
  THREE.ColorManagement.enabled = false;
  // The riders made in Blender: only who can skate right away; the rest come once the park's up (below).
  // (and Christian: he's at the entrance, the first one you see)
  const bakedFloor = diagFlag("nosimplify") ? Promise.resolve(null) : loadGroundFile();
  await Promise.all([loadFirstRiders(pickedRider()), loadNpcModel("christian")]);
  loadTimes.riders = Math.round(performance.now());
  // WebGL: as fast as it gets; if that's refused (an old phone, an in-app browser, no hardware
  // acceleration), the lightest it can be, and the game at its lowest graphics.
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
  } catch (first) {
    try {
      renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "low-power", failIfMajorPerformanceCaveat: false, precision: "mediump" });
      graphics.forceLow();
      loadTimes.light = 1;
    } catch {
      throw first;
    }
  }
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  // Full resolution (capped so phones stay fluid): the toon look wants clean edges.
  // (set by the graphics setting: applyGraphics below)
  let pixelRatio = pixelRatioFor(graphics.level());
  renderer.setPixelRatio(pixelRatio);
  renderer.shadowMap.enabled = true;
  // (PCFSoftShadowMap is gone in three r18x; PCF with the light's radius is what it fell back to anyway.)
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const canvas = renderer.domElement;
  Object.assign(canvas.style, { display: "block", width: "100%", height: "100%", touchAction: "none" });
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", "Skatepark");
  container.appendChild(canvas);
  const overlay = new Overlay2D(fontFamily);
  container.appendChild(overlay.canvas);

  // --- Scene -------------------------------------------------------------------
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(ATMOSPHERE.background);
  scene.fog = new THREE.Fog(ATMOSPHERE.fog, ATMOSPHERE.near, ATMOSPHERE.far);
  // The floor comes ready made (ground-file.ts); worked out here if the file isn't this park's or didn't come.
  let floor = await bakedFloor;
  if (diagEnabled()) diagLog(`floor ${floor ? "from its file" : "worked out here"}`);
  if (!floor) {
    floor = groundGeometry();
    // Its flat stretches don't need their fine grid (it was most of the triangles drawn).
    if (!diagFlag("nosimplify")) await simplifyFloor(floor);
  }
  const ground = buildGround(floor);
  const obstacles = buildObstacles();
  const bars = buildBars();
  const scenery = buildScenery();
  scene.add(obstacles, bars, scenery, buildFountains(), buildDrainPipe());
  // Water round the fountains, and the wet marks you leave after riding through it.
  const puddles = new Puddles();
  scene.add(puddles.group);
  // Legacy: the floor wears with use and the park can be painted; both kept on the park server.
  const wear = new WearLayer(ground);
  // (in tiles, so the half of the park behind the camera isn't drawn)
  scene.add(tileForCulling(ground, 340));
  scene.add(wear.group);
  legacy.start();
  const lights = addToonLights(scene);
  const lamps = buildParkLamps();
  scene.add(lamps);
  // The SESH's night (sesh-night.ts): its stage while it's on, and its fire (the ring, the barrels) until dawn.
  const night = buildSeshNight();
  scene.add(night.group);
  let seshLit = false;
  const fog = scene.fog as THREE.Fog;
  const background = scene.background as THREE.Color;

  /** Morning (the default light), sunset (low warm sun) or night (dim moonlight, the park's lamps on). */
  let menuLight = false;
  const applyTime = (picked: TimeOfDay) => {
    // (the menu's park is always at sunset: the logo reads on it at any hour)
    const time = menuLight ? "atardecer" : picked;
    // The SESH on: the park goes dark whatever the time, its stage's lights in place of the lamps.
    seshLit = !menuLight && sesh.get().on;
    night.stage(seshLit);
    if (seshLit) {
      background.setHex(0x0a0716);
      fog.color.setHex(0x140b26);
      // (dark, but you still see the park: Julián 30-dic)
      lights.ambient.color.setHex(0x6a5c9c);
      lights.ambient.intensity = Math.PI * 0.3;
      lights.fill.color.setHex(0x7a44d0);
      lights.fill.intensity = Math.PI * 0.16;
      lights.sun.color.setHex(0x9f8cff);
      lights.sun.intensity = Math.PI * 0.12;
      lights.sunDir.set(0.4, 0.9, -0.3).normalize();
      lamps.visible = false;
    } else if (time === "atardecer") {
      background.setHex(0xf2a77a);
      fog.color.setHex(0xe9b08e);
      lights.ambient.color.setHex(0xb79ec8);
      lights.ambient.intensity = Math.PI * 0.5;
      lights.fill.color.setHex(0x8f8ce0);
      lights.fill.intensity = Math.PI * 0.2;
      lights.sun.color.setHex(0xffa25a);
      lights.sun.intensity = Math.PI * 0.66;
      lights.sunDir.set(-0.92, 0.6, 0.3).normalize();
      lamps.visible = false;
    } else if (time === "noche") {
      background.setHex(0x121830);
      fog.color.setHex(0x161c34);
      lights.ambient.color.setHex(0x55608c);
      lights.ambient.intensity = Math.PI * 0.32;
      lights.fill.color.setHex(0x3c58a0);
      lights.fill.intensity = Math.PI * 0.1;
      lights.sun.color.setHex(0xa8b8ff);
      lights.sun.intensity = Math.PI * 0.12;
      lights.sunDir.set(0.4, 0.9, -0.3).normalize();
      lamps.visible = true;
    } else {
      background.setHex(ATMOSPHERE.background);
      fog.color.setHex(ATMOSPHERE.fog);
      lights.ambient.color.setHex(0xcfd0da);
      lights.ambient.intensity = Math.PI * 0.56;
      lights.fill.color.setHex(0xc4d2ff);
      lights.fill.intensity = Math.PI * 0.2;
      lights.sun.color.setHex(0xfff4e6);
      lights.sun.intensity = Math.PI * 0.5;
      lights.sunDir.set(-0.62, 1.15, 0.45).normalize();
      lamps.visible = false;
    }
  };

  // What's always in the park, before anyone comes in: all the podium photos show besides the podium.
  const setting = new Set(scene.children);
  let studio: PodiumStudio | null = null;
  /** Every podium's photo is taken in the afternoon, whenever you look at it: warm, the sun low on their faces. */
  const podiumLight = () => {
    background.setHex(0xf4bf92);
    fog.color.setHex(0xeec6a2);
    lights.ambient.color.setHex(0xd9c6c4);
    lights.ambient.intensity = Math.PI * 0.6;
    lights.fill.color.setHex(0xa9a4e0);
    lights.fill.intensity = Math.PI * 0.12;
    lights.sun.color.setHex(0xffd09a);
    lights.sun.intensity = Math.PI * 0.6;
    lights.sunDir.set(0.8, 0.62, 0.5).normalize();
    lamps.visible = false;
  };
  /** The monthly podiums' photos, one a frame while their gallery is open. */
  const takePodiumPhoto = () => {
    if (!podiums.wanted) {
      studio?.dispose();
      studio = null;
      return;
    }
    // (the winners' models are in a moment after the park)
    if (!riderModelsReady()) return;
    const pose = podiums.nextPose();
    if (!pose) return;
    try {
      studio ??= new PodiumStudio(
        {
          renderer,
          scene,
          setting,
          light(x, h, y) {
            const ceiling = ceilingVisible();
            setCeilingVisible(true);
            podiumLight();
            lights.follow(x, h, y);
            return () => {
              setCeilingVisible(ceiling);
              applyTime(prefs.get().time);
            };
          },
        },
        markerFont(),
      );
      pose.done(studio.shoot(pose.podium, pose.boards));
    } catch (error) {
      pose.failed(error);
    }
  };

  // Postures being tried in the editor (/admin → ?poses): only on this device.
  loadTriedPostures();
  let rig = buildSkater(prefs.get().character);
  scene.add(rig.root);
  // A model being tried (/admin → ?pj): your rider, only on this device, without clothes.
  let testRider: CustomRider | null = null;
  let disposed = false;
  const makeRig = (kind: CharacterId) => testRider?.build() ?? buildSkater(kind);

  // Christian at the entrance (no collision: he never gets in the way), and the quest markers.
  quests.start();
  // The park's regulars (lib/quests/npc.ts): Christian, the rat, the fly, the pigeon.
  const settle = (def: (typeof NPCS)[number]) => {
    const rig = buildNpc(def.id);
    // Dozens of small pieces each, drawn three times a frame (picture, ink, shadow): one per moving part.
    mergeJoints(rig.root, [rig.body, rig.head, ...(rig.joints ?? [])]);
    if (rig.prop) mergeJoints(rig.prop, []);
    rig.root.scale.setScalar(NPC_SCALE * (rig.size ?? 1));
    rig.root.position.set(def.x, heightAt(def.x, def.y), def.y);
    rig.root.rotation.y = -def.heading;
    scene.add(rig.root);
    // (the fly's backpack, the rat's cans: on the floor, on their own)
    if (rig.prop) {
      rig.prop.scale.setScalar(NPC_SCALE * (rig.size ?? 1));
      scene.add(rig.prop);
    }
    return { def, rig, facing: def.heading, look: 0 };
  };
  // (one whose model is on its way comes in with it, below)
  const people = NPCS.filter((def) => npcReady(def.id)).map(settle);
  // The monthly podiums' Polaroids, on the fence by the entrance.
  // (nothing there until the first month closes)
  const podiumWall = buildPodiumWall();
  podiumWall.visible = false;
  scene.add(podiumWall);
  podiums.start();
  // The next meet-up's sign, on the railing of the entrepiso's stairs.
  const seshSign = SESH_TIMES.length ? buildSeshBoard(markerFont()) : null;
  if (seshSign) scene.add(seshSign.group);
  let seshNow = false;
  let seshNowAt = -Infinity;
  // The race course (shown while you race).
  const race = buildRace(scene);
  let racePrev = { x: 0, y: 0 };
  const markerMaterial = new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.75, depthWrite: false, side: THREE.DoubleSide });
  const markerMeshes: THREE.Mesh[] = [];
  const showMarkers = (time: number) => {
    const list = quests.markers();
    while (markerMeshes.length < list.length) {
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.82, 1, 40), markerMaterial);
      ring.rotation.x = -Math.PI / 2;
      ring.renderOrder = 3;
      ring.layers.set(NO_INK_LAYER);
      scene.add(ring);
      markerMeshes.push(ring);
    }
    markerMeshes.forEach((ring, i) => {
      const m = list[i];
      ring.visible = m !== undefined;
      if (!m) return;
      const pulse = 1 + Math.sin(time * 3) * 0.05;
      ring.scale.set(m.r * pulse, m.r * pulse, 1);
      ring.position.set(m.x, heightAt(m.x, m.y) + 0.4, m.y);
    });
  };
  /** The tube (the full pipe without a bridge) among the shells, for the quests and achievements. */
  const TUBE_SHELL = SHELLS.findIndex((sh) => sh.kind === "pipe" && !sh.bridge);
  /** What the quests see of the skater this step. */
  const questSample = (): QuestSample => {
    const s = sim.s;
    return {
      x: s.x,
      y: s.y,
      z: s.z,
      speed: horizontalSpeed(s),
      heading: s.heading,
      mode: s.mode,
      braking: s.braking,
      manual: s.mode === "ride" && s.manual ? { nose: s.manual.nose, time: s.manual.time } : null,
      grind: s.mode === "grind" && s.grind ? { style: s.grind.style, time: s.grind.time, line: s.grind.line.id, at: s.grind.s } : null,
      time: elapsed,
      shell: s.shell && s.frame ? { tube: s.shell.id === TUBE_SHELL, upZ: s.frame.uz } : null,
    };
  };
  // Gamepads (they send key events and drive the sticks; see gamepad.ts).
  gamepad.start();
  let riderKind = prefs.get().character;
  // Your clothes (the hanger's shop): put on again whenever you change them or the rider.
  let wornFit = "";
  const dress = () => {
    const outfit = legacy.get().outfit;
    wornFit = encodeOutfit(outfit);
    if (!testRider) applyOutfit(rig, riderKind, outfit);
  };
  dress();
  void testRiderForGame().then((r) => {
    if (!r || disposed) return;
    testRider = r;
    scene.remove(rig.root);
    rig = r.build();
    scene.add(rig.root);
  });
  const unsubscribeOutfit = legacy.subscribe(() => {
    if (encodeOutfit(legacy.get().outfit) !== wornFit) dress();
  });
  /** Your rider again from scratch (another pick, or its model just in). */
  const remakeRig = () => {
    scene.remove(rig.root);
    rig = makeRig(riderKind);
    dress();
    scene.add(rig.root);
  };
  const unsubscribeModels = onRiderModel((kind) => {
    if (kind === riderKind && !testRider) remakeRig();
  });
  applyTime(prefs.get().time);
  // The light follows the time where you are (or a moderator's pick).
  parkClock.start();
  // Picks on the start screen: a new rider, a new light.
  const unsubscribePrefs = prefs.subscribe(() => {
    const p = prefs.get();
    if (p.character !== riderKind) {
      riderKind = p.character;
      remakeRig();
    }
    applyTime(p.time);
  });
  // The board you ride: the one picked in your collection (rebuilt when you pick another or retune it).
  let boardModel: BoardModel = buildBoardModel(legacy.activeBoard());
  let board = boardModel.group;
  let boardDesign = legacy.activeBoard();
  const dressBoard = () => {
    board.scale.setScalar(BOARD_SCALE);
    board.rotation.order = "YXZ";
    scene.add(board);
  };
  dressBoard();
  const unsubscribeBoard = legacy.subscribe(() => {
    const next = legacy.activeBoard();
    if (next === boardDesign) return;
    boardDesign = next;
    scene.remove(board);
    boardModel.dispose();
    boardModel = buildBoardModel(next);
    board = boardModel.group;
    dressBoard();
  });
  // Other players riding the park right now.
  const remotes = new RemoteSkaters(scene, { skaterScale: SKATER_SCALE, boardScale: BOARD_SCALE, headHeight: SKATER_HEIGHT * SKATER_SCALE + STANDOFF });
  // (a ghost to beat, see-through)
  const ghostSkaters = new RemoteSkaters(scene, { skaterScale: SKATER_SCALE, boardScale: BOARD_SCALE, headHeight: SKATER_HEIGHT * SKATER_SCALE + STANDOFF, ghost: true });
  const botSkaters = new RemoteSkaters(scene, { skaterScale: SKATER_SCALE, boardScale: BOARD_SCALE, headHeight: SKATER_HEIGHT * SKATER_SCALE + STANDOFF });
  net.start();
  const camera = new Camera();
  const camera3 = new THREE.PerspectiveCamera(50, 1, 3, 4000);
  camera3.layers.enable(NO_INK_LAYER);
  const post = new ToonPost({ fxaa: !diagFlag("nofxaa") });
  post.map.set(WORLD_W, WORLD_H, OUTSIDE);
  let viewW = 1;
  let viewH = 1;
  const resize = () => {
    viewW = Math.max(1, container.clientWidth);
    viewH = Math.max(1, container.clientHeight);
    renderer.setSize(viewW, viewH, false);
    camera.resize(viewW, viewH);
    camera3.aspect = viewW / viewH;
    camera3.fov = camera.fovYDegrees;
    camera3.updateProjectionMatrix();
    post.resize(viewW, viewH, pixelRatio);
    overlay.resize(viewW, viewH);
  };
  resize();
  // Graphics (the pause menu): resolution, the sun's shadows and FXAA, changed as you play.
  let inkBase = 1;
  const applyGraphics = () => {
    const level = LEVELS[graphics.level()];
    pixelRatio = pixelRatioFor(graphics.level());
    renderer.setPixelRatio(pixelRatio);
    // (supersampled, the ink samples as far in screen pixels as it does at 1x: the same line, smoother)
    inkBase = supersampleFor(graphics.level());
    resize();
    post.fxaaOn = level.fxaa && !diagFlag("nofxaa");
    const shadows = level.shadows > 0 && !diagFlag("noshadow");
    if (renderer.shadowMap.enabled !== shadows) {
      renderer.shadowMap.enabled = shadows;
      // (the materials' shaders are built with or without shadows)
      scene.traverse((o) => {
        const m = (o as THREE.Mesh).material;
        for (const mat of Array.isArray(m) ? m : m ? [m] : []) mat.needsUpdate = true;
      });
    }
    if (shadows && lights.sun.shadow.mapSize.x !== level.shadows) {
      lights.sun.shadow.mapSize.set(level.shadows, level.shadows);
      lights.sun.shadow.map?.dispose();
      lights.sun.shadow.map = null;
    }
  };
  applyGraphics();
  const unsubscribeGraphics = graphics.subscribe(applyGraphics);
  // Depth of field: how much now (eases in and out), the strong look (pause, clip editor) or the soft one (filming).
  // Photo mode (photo.ts): on, and the camera placed from its settings each frame.
  let photoing = false;
  // The photo's lens flare: from the light the camera sees. The park is under a roof, so that's the
  // outside through its windows and openings (the sky's colour on the picture), brighter toward the
  // sun, and at night the lamps (the brightest spots): read off a tiny copy of the frame every few frames.
  const flareProbe = document.createElement("canvas");
  flareProbe.width = 48;
  flareProbe.height = 27;
  const flareCtx = flareProbe.getContext("2d", { willReadFrequently: true });
  const flareDir = new THREE.Vector3();
  const flareAt = new THREE.Vector3();
  let flareFrame = 0;
  let flareWant: { x: number; y: number; k: number } | null = null;
  const probeFlare = () => {
    if (!flareCtx || flareFrame++ % 4 !== 0) return;
    const W = flareProbe.width;
    const H = flareProbe.height;
    flareCtx.drawImage(canvas, 0, 0, W, H);
    const px = flareCtx.getImageData(0, 0, W, H).data;
    const night = lights.sun.intensity < Math.PI * 0.2;
    const bg = background;
    const br = bg.r * 255, bgG = bg.g * 255, bb = bg.b * 255;
    // Light per cell: the sky seen through an opening (by day), or a lamp (at night).
    const light = new Float32Array(W * H);
    let total = 0;
    for (let i = 0; i < W * H; i++) {
      const r = px[i * 4]!, g = px[i * 4 + 1]!, b = px[i * 4 + 2]!;
      const lum = (0.3 * r + 0.59 * g + 0.11 * b) / 255;
      const v = night ? (lum > 0.8 ? lum : 0) : Math.hypot(r - br, g - bgG, b - bb) < 38 && lum > 0.45 ? lum : 0;
      light[i] = v;
      total += v;
    }
    if (total < 0.5) {
      flareWant = null;
      return;
    }
    // The brightest patch (3x3 cells), and the light's centre round it.
    let best = -1;
    let bi = 0;
    for (let y = 1; y < H - 1; y++)
      for (let x = 1; x < W - 1; x++) {
        let sum = 0;
        for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) sum += light[(y + j) * W + x + k]!;
        if (sum > best) {
          best = sum;
          bi = y * W + x;
        }
      }
    const bx = bi % W;
    const by = Math.floor(bi / W);
    let sx = 0, sy = 0, sw = 0;
    for (let y = Math.max(0, by - 4); y <= Math.min(H - 1, by + 4); y++)
      for (let x = Math.max(0, bx - 4); x <= Math.min(W - 1, bx + 4); x++) {
        const v = light[y * W + x]!;
        sx += (x + 0.5) * v;
        sy += (y + 0.5) * v;
        sw += v;
      }
    const fx = sx / sw / W;
    const fy = sy / sw / H;
    // Toward the sun it flares more (the light coming in is the sun's).
    flareAt.set(fx * 2 - 1, 1 - fy * 2, 0.5).unproject(camera3);
    flareDir.copy(flareAt).sub(camera3.position).normalize();
    // Only looking toward the sun (within ~60° of it): the light through a window with the sun behind you
    // makes no flare. At night, the lamps.
    const toward = night ? 0.6 : Math.max(0, (flareDir.dot(lights.sunDir) - 0.5) / 0.5) ** 1.5;
    const size = Math.min(1, (sw / 9) * 1.2);
    flareWant = { x: fx, y: fy, k: Math.min(1, size * toward * (night ? 0.55 : 1.1)) };
  };
  const updateFlare = () => {
    const prev = photo.flare;
    const want = flareWant;
    const k = (prev?.k ?? 0) + ((want?.k ?? 0) - (prev?.k ?? 0)) * 0.2;
    if (!want && k < 0.01) {
      photo.flare = null;
      return;
    }
    const x = want ? (prev ? prev.x + (want.x - prev.x) * 0.35 : want.x) : prev!.x;
    const y = want ? (prev ? prev.y + (want.y - prev.y) * 0.35 : want.y) : prev!.y;
    photo.flare = { x, y, k, color: `#${lights.sun.color.getHexString()}` };
  };

  /** /camara's drone and fixed camera (lib/skate/spectate.ts): they start where the view is. */
  const DRONE_SPEED = 70;
  const placeRigCamera = (dt: number) => {
    const rig = spectate.rig;
    if (!rig.at) {
      const dir = new THREE.Vector3();
      camera3.getWorldDirection(dir);
      rig.at = { x: camera3.position.x, y: camera3.position.y, z: camera3.position.z };
      rig.yaw = rig.aimYaw = Math.atan2(dir.z, dir.x);
      rig.pitch = rig.aimPitch = Math.asin(clamp(dir.y, -1, 1));
      rig.vel = { x: 0, y: 0, z: 0 };
    }
    const at = rig.at;
    if (spectate.get().mode === "drone") {
      const k = (n: string) => (droneKeys.has(n) ? 1 : 0);
      // (the right stick turns it too)
      rig.aimYaw += gamepad.look() * 1.2 * dt;
      rig.aimPitch = clamp(rig.aimPitch + (k("KeyR") - k("KeyF")) * 0.9 * dt, -1.4, 1.4);
      // The look eases to where it's aimed, and the speed to what's held: no jerks on the footage.
      const ease = (rate: number) => 1 - Math.exp(-rate * dt);
      rig.yaw += (rig.aimYaw - rig.yaw) * ease(6);
      rig.pitch += (rig.aimPitch - rig.pitch) * ease(6);
      const move = controls.moveVector();
      const top = DRONE_SPEED * (k("ShiftLeft") || k("ShiftRight") ? 3 : 1);
      // On the level, square to where it looks: forward doesn't dive, up is up.
      const fx = Math.cos(rig.yaw);
      const fz = Math.sin(rig.yaw);
      const want = {
        x: (fx * -move.y - fz * move.x) * top,
        z: (fz * -move.y + fx * move.x) * top,
        y: clamp(Math.max(k("KeyE"), k("Space")) - Math.max(k("KeyQ"), k("KeyC")) + spectate.lift, -1, 1) * top,
      };
      const v = rig.vel;
      v.x += (want.x - v.x) * ease(2.2);
      v.y += (want.y - v.y) * ease(2.2);
      v.z += (want.z - v.z) * ease(2.2);
      at.x += v.x * dt;
      at.y += v.y * dt;
      at.z += v.z * dt;
      at.x = clamp(at.x, -200, WORLD_W + 200);
      at.z = clamp(at.z, -200, WORLD_H + 200);
      at.y = Math.min(600, Math.max(at.y, heightAt(at.x, at.z) + 1.5));
    }
    camera3.position.set(at.x, at.y, at.z);
    const cp = Math.cos(rig.pitch);
    camera3.lookAt(at.x + Math.cos(rig.yaw) * cp, at.y + Math.sin(rig.pitch), at.z + Math.sin(rig.yaw) * cp);
    camera3.updateProjectionMatrix();
    camera3.updateMatrixWorld();
  };

  /**
   * /camara's filmer (Julián 31-dic, "Skate Filmer / Flow Cam"): rolling beside and behind the rider like someone
   * filming on a board. Each axis eases on its own (the height slower), the look eases apart from the body (the
   * filmer's wrist) to a bit ahead of them, and a faint sway with speed. Three heights: low (on the floor: ollies
   * don't lift it, only a big drop or a ramp does), normal, and in the air (up after them, a little late). The park's
   * height map keeps it out of the concrete, and lifts it where a wall would come between them.
   */
  const FILM = (() => {
    const tall = SKATER_HEIGHT * SKATER_SCALE + STANDOFF;
    // (Gemini's (-1.6, 0.7, -2.4) m for someone 1.8 m tall, as the rider's height here.) On a phone, further out and
    // wider: on the small screen the rider filled it and there was little park to see (Julián 31-dic).
    const far = LOOK_ON_PHONE ? 1.4 : 1;
    return { side: tall * 0.9 * (LOOK_ON_PHONE ? 1.25 : 1), up: tall * 0.4 * (LOOK_ON_PHONE ? 1.7 : 1), back: tall * 1.35 * far, low: tall * 0.25, lift: tall * 4, fov: LOOK_ON_PHONE ? 78 : 70, fisheye: 0.12, tall };
  })();
  const film = {
    on: false,
    id: "",
    pos: new THREE.Vector3(),
    look: new THREE.Vector3(),
    yaw: 0,
    side: 1,
    floor: 0,
    /** The floor they last rolled on: in the air it stays down there and looks up at them. */
    base: 0,
    /** Which of the spots it's using (see `spots`), and for how long the first one's been clear again. */
    pick: 0,
    backFor: 0,
    /** Where it's headed (as an offset from them), eased itself: switching spots glides, it doesn't jump (Julián 31-dic). */
    goal: new THREE.Vector3(),
    /** 0 rolling … 1 in the air, eased (going over a lip flickers between the two). */
    airK: 0,
    prev: { x: 0, y: 0 },
    vel: { x: 0, y: 0 },
    clock: 0,
  };
  /** Who it films: a rider's id, where they are (their feet's height), the way they face, and the side it goes (you: the side
   * your chest faces, regular on the right, goofy on the left; Julián 31-dic). */
  type Filmed = { id: string; x: number; y: number; feet: number; heading?: number; side?: 1 | -1 };
  const filmedRider = (): Filmed | null => {
    const them = lastTags.find((t) => t.id === spectate.get().target);
    return them ? { id: them.id, x: them.x, y: them.y, feet: them.h - FILM.tall, heading: them.heading } : null;
  };
  /**
   * The concrete's highest point round (x, y): in a bowl the walls curve up steeply right beside the camera, and
   * clearing only the floor under it left the lens inside the transition (Julián 31-dic).
   */
  const FILM_REACH = 7;
  const highAround = (x: number, y: number): number => {
    let top = heightAt(x, y);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const h = heightAt(x + Math.cos(a) * FILM_REACH, y + Math.sin(a) * FILM_REACH);
      // (not the map's end, nor the highway's columns)
      if (h !== WALL_H && h < CEILING_VIEW && h > top) top = h;
    }
    return top;
  };
  /** Nothing between the camera (three's x, height, y) and the rider's middle. */
  const filmSees = (cx: number, cz: number, cy: number, x: number, y: number, z: number): boolean => {
    for (let t = 0.15; t < 1; t += 0.12) {
      const ground = heightAt(x + (cx - x) * t, y + (cy - y) * t);
      if (ground !== WALL_H && ground < CEILING_VIEW && ground + 2 > z + (cz - z) * t) return false;
    }
    return true;
  };
  const placeFilmerCamera = (dt: number, them: Filmed | null): boolean => {
    if (!them || dt <= 0) return false;
    const damp = (from: number, to: number, rate: number) => from + (to - from) * (1 - Math.exp(-rate * dt));
    const feet = them.feet;
    const ground = heightAt(them.x, them.y);
    const air = feet > ground + 4;
    const fresh = !film.on || film.id !== them.id;
    // Their speed, smoothed (positions come in steps).
    const vx = fresh ? 0 : (them.x - film.prev.x) / dt;
    const vy = fresh ? 0 : (them.y - film.prev.y) / dt;
    film.vel.x = fresh ? 0 : damp(film.vel.x, vx, 5);
    film.vel.y = fresh ? 0 : damp(film.vel.y, vy, 5);
    film.prev = { x: them.x, y: them.y };
    const speed = Math.hypot(film.vel.x, film.vel.y);
    // Behind where they go (the way they face when slow), turning smoothly.
    const going = speed > 25 ? Math.atan2(film.vel.y, film.vel.x) : (them.heading ?? film.yaw);
    film.airK = fresh ? (air ? 1 : 0) : damp(film.airK, air ? 1 : 0, 4);
    if (fresh) film.yaw = going;
    else film.yaw += Math.atan2(Math.sin(going - film.yaw), Math.cos(going - film.yaw)) * (1 - Math.exp(-(2.6 - 1.8 * film.airK) * dt));
    const side = them.side ?? spectate.side();
    film.side = fresh ? side : damp(film.side, side, 1.6);
    const fx = Math.cos(film.yaw);
    const fy = Math.sin(film.yaw);
    // (right of the way they go, in the park's x, y)
    const rx = -fy;
    const ry = fx;
    // The floor it films from: low, it stays on the ground under them unless they go well up or down.
    if (fresh || !air) film.base = air ? ground : feet;
    // (in the air, out of a bowl: up a little with them, not all the way; it looks up at the air instead. Julián 31-dic)
    if (fresh) film.floor = ground;
    else if (!spectate.low()) film.floor = air ? damp(film.floor, Math.min(feet, film.base + FILM.tall * 0.8), 2.2) : damp(film.floor, feet, 4);
    else if (Math.abs(ground - film.floor) > FILM.lift || (!air && Math.abs(feet - film.floor) > FILM.lift)) film.floor = damp(film.floor, air ? ground : feet, 1.2);
    const up = spectate.low() ? FILM.low : FILM.up;
    // Where it would stand, that far out (1 = all the way): on a floor not much higher than theirs, with
    // nothing between them and it. Against a wall or a ramp it comes in closer, rather than up over it.
    const spot = (k: number, side = film.side, raise = 0) => {
      const x = them.x + (-fx * FILM.back + rx * FILM.side * side) * k;
      const y = them.y + (-fy * FILM.back + ry * FILM.side * side) * k;
      const z = Math.max(film.floor, highAround(x, y)) + up + raise;
      let clear = highAround(x, y) <= Math.max(film.floor, feet) + FILM.tall * 0.5;
      for (let i = 1; i <= 6 && clear; i++) {
        const t = i / 7;
        const line = feet + FILM.tall * 0.6 + (z - feet - FILM.tall * 0.6) * t;
        if (heightAt(them.x + (x - them.x) * t, them.y + (y - them.y) * t) + 2 > line) clear = false;
      }
      return { x, y, z, clear };
    };
    // Up a bowl's wall, the clear side is the one the floor falls away to: out over the bowl, looking back at them.
    const downhill = (k: number) => {
      const e = 4;
      const gx = heightAt(them.x + e, them.y) - heightAt(them.x - e, them.y);
      const gy = heightAt(them.x, them.y + e) - heightAt(them.x, them.y - e);
      const g = Math.hypot(gx, gy);
      if (g < 1) return null;
      const x = them.x - (gx / g) * FILM.back * k;
      const y = them.y - (gy / g) * FILM.back * k;
      const z = Math.max(highAround(x, y), feet - FILM.tall) + up + FILM.tall * 0.6;
      return { x, y, z, clear: filmSees(x, z, y, them.x, them.y, feet + FILM.tall * 0.6) && highAround(x, y) <= feet + FILM.tall * 0.5 };
    };
    // The spots, best first: out to the side; a bit higher, looking down over a lip; out over the bowl; closer;
    // right behind. It keeps the one it has while that one stays clear, and goes back to the first only once
    // that's been clear for a moment: no flicking between them on a bowl's lip.
    const spots: (() => { x: number; y: number; z: number; clear: boolean } | null)[] = [
      () => spot(1),
      () => spot(1, film.side, FILM.tall * 0.8),
      () => spot(0.8, film.side, FILM.tall * 0.8),
      () => downhill(1.2),
      () => downhill(0.9),
      () => spot(0.6, film.side, FILM.tall * 1.2),
      () => spot(1, 0, FILM.tall * 0.5),
      () => spot(0.45),
      () => spot(0.32, film.side, FILM.tall * 0.5),
    ];
    if (fresh) film.pick = 0;
    let at = spots[film.pick]?.() ?? null;
    if (film.pick > 0) {
      const first = spots[0]!();
      film.backFor = first?.clear ? film.backFor + dt : 0;
      if (film.backFor > 0.7) {
        film.pick = 0;
        at = first;
      }
    }
    if (!at?.clear) {
      at = null;
      for (let i = 0; i < spots.length; i++) {
        const c = spots[i]!();
        if (c?.clear) {
          at = c;
          film.pick = i;
          film.backFor = 0;
          break;
        }
      }
    }
    // (still nothing: right up close, a bit higher)
    if (!at) at = { ...spot(0.25, film.side, FILM.tall * 0.6), clear: true };
    // (the offset from them is what's eased: following stays tight, a change of spot glides)
    const ox = at.x - them.x;
    const oy = at.y - them.y;
    const oz = at.z - feet;
    if (fresh) film.goal.set(ox, oz, oy);
    else film.goal.set(damp(film.goal.x, ox, 2.6), damp(film.goal.y, oz, 2.6), damp(film.goal.z, oy, 2.6));
    const x = them.x + film.goal.x;
    const y = them.y + film.goal.z;
    let z = Math.max(feet + film.goal.y, at.z - FILM.tall);
    // Rolling: the wheels' faint sway, more the faster.
    film.clock += dt * (1 + speed / 60);
    const rolling = air ? 0 : Math.min(1, speed / 140);
    z += Math.sin(film.clock * 3.7) * 0.35 * rolling;
    // Three is (x, height, y).
    if (fresh) film.pos.set(x, z, y);
    else {
      // (with a wall come between them, it hurries to the clear spot instead of drifting through the concrete)
      const blocked = !filmSees(film.pos.x, film.pos.y, film.pos.z, them.x, them.y, feet + FILM.tall * 0.6);
      const k = blocked ? 1.6 : 1;
      const zRate = (spectate.low() ? 3 : 4) + (2.5 - (spectate.low() ? 3 : 4)) * film.airK;
      film.pos.set(damp(film.pos.x, x, 5 * k), damp(film.pos.y, z, zRate * k), damp(film.pos.z, y, 5 * k));
    }
    // Clear of the concrete round it: eased up to it (a hard step read as a jolt), and never right into it.
    const clearOf = highAround(film.pos.x, film.pos.z) + 2.5;
    if (film.pos.y < clearOf) film.pos.y = fresh ? clearOf : damp(film.pos.y, clearOf, 12);
    film.pos.y = Math.max(film.pos.y, heightAt(film.pos.x, film.pos.z) + 0.8);
    // The look: a little ahead of them, at the chest, on its own easing (the wrist).
    const ax = them.x + film.vel.x * 0.3;
    const ay = them.y + film.vel.y * 0.3;
    const az = feet + FILM.tall * 0.55;
    if (fresh) film.look.set(ax, az, ay);
    else film.look.set(damp(film.look.x, ax, 7), damp(film.look.y, az, 6 - 2 * film.airK), damp(film.look.z, ay, 7));
    camera3.position.copy(film.pos);
    camera3.lookAt(film.look);
    camera3.rotateZ(Math.sin(film.clock * 2.1) * 0.006 * rolling);
    // (a phone upright: the same angle across as on its side, not a narrow slit)
    const aspect = camera3.aspect;
    camera3.fov = aspect >= 1 ? FILM.fov : Math.min(110, (2 * Math.atan(Math.tan((FILM.fov * Math.PI) / 360) / aspect) * 180) / Math.PI * 0.75);
    camera3.updateProjectionMatrix();
    camera3.updateMatrixWorld();
    post.setFisheye(FILM.fisheye);
    film.on = true;
    film.id = them.id;
    return true;
  };

  const photoPivot = new THREE.Vector3();
  /** The picture shifted for the Polaroid's window (cleared when it isn't). */
  let photoShifted = false;
  let freeAt = 0;
  const placePhotoCamera = () => {
    const pc = photo.camera;
    const s = sim.s;
    const tall = SKATER_HEIGHT * SKATER_SCALE + STANDOFF;
    const film = photo.film;
    if (film) {
      // Filming a crew mate: the camera's anchor is them (as they ride; it stays where they were if they go).
      const them = lastTags.find((t) => t.id === film.id);
      if (them) photoPivot.set(them.x, them.h - tall * 0.45, them.y);
      if (!them !== film.lost) {
        film.lost = !them;
        photo.changed();
      }
      if (!them && !pc.placed) photoPivot.set(s.x, s.z + tall * 0.55, s.y);
    } else photoPivot.set(s.x, s.z + tall * 0.55, s.y);
    if (!pc.placed) {
      // It starts where the chase cam was: that angle round the skater, that far.
      const off = camera3.position.clone().sub(photoPivot);
      pc.yaw = Math.atan2(off.z, off.x);
      pc.dist = Math.min(ORBIT_DIST.max, Math.max(ORBIT_DIST.min, off.length()));
      pc.pitch = Math.min(1.45, Math.max(-0.15, Math.asin(Math.min(1, Math.max(-1, off.y / (off.length() || 1))))));
      pc.lookYaw = pc.yaw + Math.PI;
      pc.lookPitch = -0.05;
      // (for the dictionary, all sharp: what's shown is the park)
      pc.focus = photo.dictionary ? 0 : focusSlider(pc.dist);
      pc.placed = true;
      photo.changed();
    }
    if (pc.view === "free") {
      // Filming (or for the dictionary), the free camera: it starts where the view was, looking the same way.
      if (!pc.at) {
        const dir = new THREE.Vector3();
        camera3.getWorldDirection(dir);
        pc.at = { x: camera3.position.x, y: camera3.position.y, z: camera3.position.z };
        pc.lookYaw = Math.atan2(dir.z, dir.x);
        pc.lookPitch = Math.asin(Math.min(1, Math.max(-1, dir.y)));
        pc.fov = camera.fovYDegrees;
      }
      const now = performance.now();
      flyFree(pc, pc.move, pc.turn, 0, Math.min(0.05, freeAt ? (now - freeAt) / 1000 : 0));
      freeAt = now;
      // (not under the floor, nor off into the sky)
      pc.at.y = Math.min(400, Math.max(pc.at.y, heightAt(pc.at.x, pc.at.z) + 1.5));
      camera3.position.set(pc.at.x, pc.at.y, pc.at.z);
      const cp = Math.cos(pc.lookPitch);
      camera3.lookAt(pc.at.x + Math.cos(pc.lookYaw) * cp, pc.at.y + Math.sin(pc.lookPitch), pc.at.z + Math.sin(pc.lookYaw) * cp);
      camera3.fov = pc.fov;
    } else if (pc.view === "orbit") {
      freeAt = 0;
      const cp = Math.cos(pc.pitch);
      camera3.position.set(photoPivot.x + Math.cos(pc.yaw) * cp * pc.dist, photoPivot.y + Math.sin(pc.pitch) * pc.dist, photoPivot.z + Math.sin(pc.yaw) * cp * pc.dist);
      // (not under the floor)
      camera3.position.y = Math.max(camera3.position.y, heightAt(camera3.position.x, camera3.position.z) + 1.5);
      camera3.lookAt(photoPivot);
      camera3.fov = camera.fovYDegrees;
      // The Polaroid's (or the dictionary's) window isn't the middle of the screen: the picture is shifted so the skater sits
      // in the middle of the window, not low in it (Julián, 26-dic).
      const f = photo.polaroid || photo.dictionary ? photo.frame : null;
      if (f) {
        camera3.setViewOffset(viewW, viewH, viewW / 2 - (f.x + f.w / 2) * viewW, viewH / 2 - (f.y + f.h / 2) * viewH, viewW, viewH);
        photoShifted = true;
      }
    } else {
      // Through the skater's eyes: the camera turns on itself.
      camera3.position.set(s.x, s.z + tall * 0.92, s.y);
      const cp = Math.cos(pc.lookPitch);
      camera3.lookAt(camera3.position.x + Math.cos(pc.lookYaw) * cp, camera3.position.y + Math.sin(pc.lookPitch), camera3.position.z + Math.sin(pc.lookYaw) * cp);
      camera3.fov = pc.fov;
    }
    camera3.updateProjectionMatrix();
    camera3.updateMatrixWorld();
    post.setFisheye(pc.fisheye * 0.6);
  };
  // --- The menu's park (menu-view.ts) --------------------------------------------
  /** Your character standing for the menu, or nobody (the empty park). */
  const stageMenu = () => {
    const s = sim.s;
    if (menuView.stage() === "rider") {
      const { x, y, heading } = MENU_RIDER;
      Object.assign(s, { x, y, z: heightAt(x, y), vx: 0, vy: 0, vz: 0, heading, mode: "ride", onFoot: true, pushing: false, pushClock: 0 });
      return;
    }
    // The empty park: nobody's drawn, the light just stays on what the camera sees.
    const { x, y } = menuView.spot().to;
    Object.assign(s, { x, y, z: heightAt(x, y), vx: 0, vy: 0, vz: 0, heading: 0, mode: "ride", onFoot: true, pushing: false, pushClock: 0 });
  };
  const placeMenuCamera = () => {
    post.setFisheye(menuView.stage() === "park" ? 0.35 : 0);
    if (menuView.stage() === "rider") {
      const { x, y, heading, fov } = MENU_RIDER;
      const tall = SKATER_HEIGHT * SKATER_SCALE;
      const floor = heightAt(x, y);
      // The space the menu leaves them: they fill its height, centred in it (the picture is shifted, not tilted).
      const r = menuView.rect() ?? { x: 0, y: viewH * 0.18, w: viewW, h: viewH * 0.34 };
      const room = Math.max(60, Math.min(r.h, r.w * 1.25));
      const dist = (tall * 1.12 * viewH) / room / (2 * Math.tan((fov * Math.PI) / 360));
      const sway = Math.sin(elapsed * 0.35) * 0.05;
      camera3.position.set(x + Math.cos(heading + sway) * dist, floor + tall * 0.62, y + Math.sin(heading + sway) * dist);
      camera3.lookAt(x, floor + tall * 0.5, y);
      camera3.fov = fov;
      camera3.setViewOffset(viewW, viewH, viewW / 2 - (r.x + r.w / 2), viewH / 2 - (r.y + r.h / 2), viewW, viewH);
    } else {
      const { from, to } = menuView.spot();
      // (a slow drift, so it never looks like a picture)
      const t = elapsed * 0.12;
      camera3.clearViewOffset();
      camera3.position.set(from.x + Math.sin(t) * 8, from.z + Math.sin(t * 1.7) * 2, from.y + Math.cos(t) * 8);
      camera3.lookAt(to.x + Math.sin(t * 0.8) * 14, to.z, to.y);
      camera3.fov = MENU_PARK_FOV;
    }
    camera3.updateProjectionMatrix();
    camera3.updateMatrixWorld();
    setCeilingVisible(true);
  };
  let dofAmount = 0;
  let dofStrong = true;
  const dofFocusAt = new THREE.Vector3();
  // Auto: a slow stretch while playing (under ~35 fps for 4 s) takes it one level down.
  let slowFor = 0;
  let frameAvg = 16.7;
  const observer = new ResizeObserver(resize);
  observer.observe(container);

  const painter = new GraffitiPainter({ scene, canvas, camera: camera3, targets: [obstacles, bars, scenery], wear });
  scene.add(painter.group);
  setting.add(painter.group);
  let painting = false;

  const sim = new SkaterSim();
  const combo = new ComboTracker();
  // Dev-only test hook: put {"x","y","heading", ...} in <body data-sesh-teleport> and fire a "sesh:teleport"
  // event to move the skater (works from browser tooling that can't reach page globals).
  const placeAt = (data: Partial<typeof sim.s>) => {
    Object.assign(sim.s, { vx: 0, vy: 0, vz: 0, mode: "ride" }, data);
    sim.s.z = data.z ?? heightAt(sim.s.x, sim.s.y);
    camera.snapYaw(sim.s.heading);
  };
  const onTeleport = () => {
    try {
      const data = JSON.parse(document.body.dataset.seshTeleport ?? "{}") as Partial<typeof sim.s>;
      placeAt(data);
      document.body.dataset.seshState = JSON.stringify({ x: sim.s.x, y: sim.s.y, z: sim.s.z, mode: sim.s.mode });
    } catch {
      // Ignore malformed test input.
    }
  };
  if (process.env.NODE_ENV !== "production") window.addEventListener("sesh:teleport", onTeleport);
  // Dev-only: the last few seconds of physics, one line per step; fire "sesh:dump" to copy it into <body data-sesh-trace>.
  const debugTrace: string[] | null = process.env.NODE_ENV !== "production" ? [] : null;
  const onDump = () => {
    if (debugTrace) document.body.dataset.seshTrace = debugTrace.join("\n");
  };
  if (debugTrace) window.addEventListener("sesh:dump", onDump);
  let accumulator = 0;
  let elapsed = 0;

  // --- Keyboard ---------------------------------------------------------------
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.target instanceof HTMLElement && (event.target.tagName === "INPUT" || event.target.tagName === "TEXTAREA")) return;
    const phase = hud.getSnapshot().phase;
    // Looking at Christian's boards: that panel has the keys.
    if (npc.get().shop || podiums.get().open) return;
    // Reading the meet-ups' board: Esc, E or Space put it away.
    if (seshBoard.get().open && phase === "playing") {
      if (event.code === "KeyE" || event.code === "Space" || event.code === "Escape") seshBoard.close();
      event.preventDefault();
      return;
    }
    // Talking to someone: E (or Space) goes on, Esc walks away; the board waits.
    if (npc.talking && phase === "playing") {
      if (event.code === "KeyE" || event.code === "Space") npc.interact();
      else if (event.code === "Escape") npc.close();
      event.preventDefault();
      return;
    }
    if (event.code === "KeyE" && !event.repeat && phase === "playing" && npc.get().near) {
      npc.interact();
      return;
    }
    if (event.code === "KeyE" && !event.repeat && phase === "playing" && podiums.get().near) {
      podiums.open();
      return;
    }
    if (event.code === "KeyE" && !event.repeat && phase === "playing" && seshBoard.get().near) {
      seshBoard.open();
      return;
    }
    if (event.code === "KeyR" && phase === "playing") {
      camera.recenter(sim.s.heading);
      return;
    }
    if (event.code === "KeyV" && !event.repeat) {
      cameraMode.toggle();
      return;
    }
    if (event.code === "KeyG" && !event.repeat && (phase === "playing" || phase === "graffiti")) {
      if (phase === "playing") session.graffiti();
      else session.closeGraffiti();
      return;
    }
    if (phase === "graffiti") {
      if (event.code === "Escape") session.closeGraffiti();
      return;
    }
    if (phase === "photo") {
      // (with the Polaroid paid for, the screen's own X asks first)
      if (event.code === "Escape" && !photo.polaroidPaid) session.closePhoto();
      return;
    }
    // Watching: Esc back to the menu, Tab / N the next player, WASD or arrows fly the free camera, Q / E turn it.
    if (phase === "watching") {
      if (event.code === "Escape") session.quit();
      else if ((event.code === "Tab" || event.code === "KeyN") && !event.repeat) {
        event.preventDefault();
        spectate.cycle(event.shiftKey ? -1 : 1);
      } else if (spectate.operator && cameraKey(event)) event.preventDefault();
      else if (event.code === "KeyQ" || event.code === "KeyE") watchTurn = event.code === "KeyQ" ? -1 : 1;
      else if (WATCH_KEYS.has(event.code) && controls.keyDown(event.code)) event.preventDefault();
      return;
    }
    if (event.code === "Escape" || event.code === "KeyP") {
      if (phase === "playing") session.pause();
      else if (phase === "paused") session.resume();
      return;
    }
    if (phase !== "playing") return;
    // M (Acciones on the pad): the menu round your skater.
    if (event.code === "KeyM" && !event.repeat) {
      radialMenu.toggle();
      return;
    }
    if (event.repeat && event.code === "Space") {
      event.preventDefault();
      return;
    }
    if (controls.keyDown(event.code)) event.preventDefault();
  };
  const onKeyUp = (event: KeyboardEvent) => {
    controls.keyUp(event.code);
    if (event.code === "KeyQ" || event.code === "KeyE") watchTurn = 0;
    droneKeys.delete(event.code);
  };
  // /camara: 1 drone, 2 fixed, 3 the SESH's turn, 4 following someone; H the screen with nothing on it;
  // flying, E / Q (or Space / C) up and down, R / F tilt, Shift fast.
  const droneKeys = new Set<string>();
  const DRONE_KEYS = new Set(["KeyE", "KeyQ", "Space", "KeyC", "KeyR", "KeyF", "ShiftLeft", "ShiftRight"]);
  const cameraKey = (event: KeyboardEvent): boolean => {
    if (event.repeat && !DRONE_KEYS.has(event.code)) return true;
    if (event.code === "Digit1") spectate.drone();
    else if (event.code === "Digit2") spectate.fixed();
    else if (event.code === "Digit3") spectate.turn();
    else if (event.code === "Digit4") spectate.follow();
    else if (event.code === "Digit5") spectate.filmer();
    else if (event.code === "KeyX" && spectate.get().mode === "filmer") spectate.switchSide();
    else if (event.code === "KeyG" && spectate.get().mode === "filmer") spectate.toggleLow();
    else if (event.code === "KeyH") spectate.toggleClean();
    else if (event.code === "KeyL") spectate.toggleLock();
    else if (DRONE_KEYS.has(event.code) && spectate.get().mode === "drone") droneKeys.add(event.code);
    else return false;
    return true;
  };
  // Watching with a free camera: drag on the park to turn it.
  let watchTurn = 0;
  let watchDrag: { x: number; y: number; id: number } | null = null;
  const watchingFree = () => hud.getSnapshot().phase === "watching" && spectate.get().mode === "free";
  const watchingDrone = () => hud.getSnapshot().phase === "watching" && spectate.get().mode === "drone";
  // (/camara following someone with the view unlocked: drag turns it round them)
  const watchingLoose = () => hud.getSnapshot().phase === "watching" && spectate.operator && !spectate.lockedView() && (spectate.get().mode === "follow" || spectate.get().mode === "turn");
  const onWatchDown = (event: PointerEvent) => {
    if (!watchingFree() && !watchingDrone() && !watchingLoose()) return;
    watchDrag = { x: event.clientX, y: event.clientY, id: event.pointerId };
  };
  const onWatchMove = (event: PointerEvent) => {
    if (!watchDrag || watchDrag.id !== event.pointerId) return;
    if (watchingDrone()) {
      // (drag the park the way you want to look; slow, for steady shots)
      const rig = spectate.rig;
      rig.aimYaw += (event.clientX - watchDrag.x) * 0.004;
      rig.aimPitch = clamp(rig.aimPitch - (event.clientY - watchDrag.y) * 0.004, -1.4, 1.4);
    } else if (watchingFree() || watchingLoose()) camera.snapYaw(camera.yaw + (event.clientX - watchDrag.x) * 0.006);
    else return;
    watchDrag.x = event.clientX;
    watchDrag.y = event.clientY;
  };
  const onWatchUp = (event: PointerEvent) => {
    if (watchDrag?.id === event.pointerId) watchDrag = null;
  };
  canvas.addEventListener("pointerdown", onWatchDown);
  window.addEventListener("pointermove", onWatchMove);
  window.addEventListener("pointerup", onWatchUp);
  window.addEventListener("pointercancel", onWatchUp);
  const onBlur = () => {
    controls.releaseAll();
    session.pause();
  };
  const onVisibility = () => {
    if (document.hidden) onBlur();
  };
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", onBlur);
  document.addEventListener("visibilitychange", onVisibility);

  // --- Playfield: drag = right stick; with a mouse, right button = push + left stick --
  // Two taps on yourself open your menu (one alone is the start of a trick, or nothing); the bubble over
  // someone you're next to, a talk; another player, a duel (after asking).
  const twice = new DoubleTap();
  let menuOpenedAt = -Infinity;
  /** On your skater. Over the gesture zone, where taps in a row are pushes, only right on them. */
  const onMe = (at: { x: number; y: number }, inZone = false): boolean => {
    const me = project(sim.s.x, sim.s.y, sim.s.z + (SKATER_HEIGHT * SKATER_SCALE + STANDOFF) * 0.55);
    if (!me) return false;
    if (Math.hypot(me.x - at.x, me.y - at.y) < (inZone ? ZONE_PICK_PX : Math.max(PICK_PX, me.scale * 7))) return true;
    // (the "!" over their head: crew-ui.tsx)
    const head = me.y - 30 * Math.max(0.6, Math.min(1.6, me.scale));
    return tapTargets.bubble && Math.abs(me.x - at.x) < 26 && at.y > head - 50 && at.y <= me.y;
  };
  const tapSelf = (at: { x: number; y: number }, now: number, inZone: boolean): boolean => {
    if (hud.getSnapshot().phase !== "playing" || radialMenu.get()) return false;
    if (!onMe(at, inZone)) {
      twice.reset();
      return false;
    }
    if (!twice.tap(now)) return false;
    menuOpenedAt = now;
    radialMenu.set(true);
    return true;
  };
  const pickAt = (at: { x: number; y: number }, now: number): boolean => {
    if (hud.getSnapshot().phase !== "playing") return false;
    // Your menu is open: a tap anywhere just closes it (no push, no talk). Not a third one in a row.
    if (radialMenu.get()) {
      if (now - menuOpenedAt > DOUBLE_TAP_MS) radialMenu.set(false);
      return true;
    }
    if (onMe(at)) return false;
    // The one you're next to: their bubble (drawn just over their head, up to ~110 px wide and 40
    // tall) or their body. Generous: small ones (the pigeon) are hard to hit otherwise.
    const near = npc.get().near;
    if (near && !npc.talking) {
      const def = NPCS.find((n) => n.id === near)!;
      const ground = heightAt(def.x, def.y);
      const head = project(def.x, def.y, ground + def.height);
      const middle = project(def.x, def.y, ground + def.height * 0.5);
      const onBubble = head && Math.abs(at.x - head.x) < 120 && at.y > head.y - 56 && at.y < head.y + 8;
      const onBody = middle && Math.hypot(at.x - middle.x, at.y - middle.y) < Math.max(PICK_PX * 1.6, middle.scale * 9);
      if (onBubble || onBody) {
        npc.interact(near);
        return true;
      }
    }
    // The Polaroids on the fence, or the bubble over them.
    if (podiums.get().near && !npc.talking) {
      const wall = project(PODIUM_WALL.x, PODIUM_WALL.y, PODIUM_WALL.h);
      const top = project(PODIUM_WALL.x, PODIUM_WALL.y, PODIUM_WALL.h + WALL_BUBBLE);
      const onWall = wall && Math.hypot(at.x - wall.x, at.y - wall.y) < Math.max(PICK_PX, wall.scale * 8);
      const onBubble = top && Math.abs(at.x - top.x) < 120 && at.y > top.y - 56 && at.y < top.y + 8;
      if (onWall || onBubble) {
        podiums.open();
        return true;
      }
    }
    // The meet-ups' board, or the bubble over it.
    if (seshBoard.get().near && !npc.talking) {
      const ground = heightAt(SESH_BOARD.x, SESH_BOARD.y);
      const top = project(SESH_BOARD.x, SESH_BOARD.y, ground + SESH_BOARD.height);
      const middle = project(SESH_BOARD.x, SESH_BOARD.y, ground + SESH_BOARD.middle);
      const onBubble = top && Math.abs(at.x - top.x) < 120 && at.y > top.y - 56 && at.y < top.y + 8;
      const onBoard = middle && Math.hypot(at.x - middle.x, at.y - middle.y) < Math.max(PICK_PX, middle.scale * 8);
      if (onBubble || onBoard) {
        seshBoard.open();
        return true;
      }
    }
    let best: { id: string; name: string; d: number } | null = null;
    for (const tag of lastTags) {
      // Anywhere from their feet to their head.
      for (const h of [tag.h, tag.h * 0.5]) {
        const s = project(tag.x, tag.y, h);
        if (!s) continue;
        const d = Math.hypot(s.x - at.x, s.y - at.y);
        if (d < PICK_PX && (!best || d < best.d)) best = { id: tag.id, name: tag.name, d };
      }
    }
    if (!best) return false;
    const who = net.players.get(best.id);
    playerMenu.open({ id: best.id, name: best.name, tag: who?.tag ?? "" });
    return true;
  };
  // (the gesture zone asks too: see tapTargets)
  tapTargets.pick = pickAt;
  tapTargets.self = tapSelf;
  const playfield = attachPlayfieldInput(canvas, {
    playing: () => hud.getSnapshot().phase === "playing",
    now: () => elapsed,
    recenter: () => camera.recenter(sim.s.heading),
    unlock: () => sfx.unlock(),
    pick: (at, now) => pickAt(at, now),
    onSelf: (at) => onMe(at),
    tap: (at, now) => void tapSelf(at, now, false),
  });
  const trail = playfield.trail;
  let lastTags: RemoteTag[] = [];

  /** Duel and competition commands: go to the start (or the challenger), drop the line at the bell, bank it at the end. */
  const duelCommands = () => {
    for (const c of [duel.commands, comp.commands] as { teleport: { x: number; y: number; heading?: number | null } | null; discard: boolean; finish: boolean }[]) runCommands(c);
    if (comp.commands.nitro) {
      comp.commands.nitro = false;
      sim.nitro = PHYS.nitroSeconds;
    }
    // (out of the race, no nitro left running)
    if (sim.nitro > 0 && !comp.racing) sim.nitro = 0;
  };
  const runCommands = (c: { teleport: { x: number; y: number; heading?: number | null } | null; discard: boolean; finish: boolean }) => {
    if (c.teleport || c.discard) {
      // A duel starting pulls you out of graffiti mode or the pause menu.
      const phase = hud.getSnapshot().phase;
      if (phase === "graffiti") session.closeGraffiti();
      else if (phase === "paused") session.resume();
    }
    if (c.teleport) {
      const { x, y } = c.teleport;
      const facing = c.teleport.heading;
      c.teleport = null;
      // A place on the start (with its heading) exactly; otherwise next to them, on the same surface
      // they're on (not up on a ledge or down a bowl).
      const ground = heightAt(x, y);
      const spot =
        typeof facing === "number" ? { x, y } : ([[10, 0], [-10, 0], [0, 10], [0, -10], [0, 0]].map(([dx, dy]) => ({ x: x + dx!, y: y + dy! })).find((p) => Math.abs(heightAt(p.x, p.y) - ground) < 1) ?? { x, y });
      const { stance, switchStance } = sim.s;
      const heading = typeof facing === "number" ? facing : sim.s.heading;
      sim.reset();
      Object.assign(sim.s, { x: spot.x, y: spot.y, stance, switchStance, heading });
      racePrev = { x: spot.x, y: spot.y };
      sim.s.z = heightAt(spot.x, spot.y);
      combo.discard();
      camera.snapYaw(sim.s.heading);
    }
    if (c.discard) {
      c.discard = false;
      combo.discard();
    }
    if (c.finish) {
      c.finish = false;
      combo.finish(sim.s.mode);
    }
  };

  // --- Events -> audio, effects, score -----------------------------------------
  /**
   * Trick names over the skater show once the trick is done: landed and rolling away, or chained into the
   * next (a grind, a manual, a pop off it). Until then they wait here; a bail drops them.
   */
  let pendingNames: { text: string; color: string }[] = [];
  /** Where the jump's last flick waits in pendingNames (-1: none, or already shown). */
  let lastFlickLabel = -1;
  let rollingFor = 0;
  const showNames = () => {
    const s = sim.s;
    pendingNames.forEach((n, i) => overlay.label(n.text, s.x, s.y, s.z, n.color, i * 7));
    pendingNames = [];
    lastFlickLabel = -1;
  };
  const hit = (sample: SampleName, opts?: { gain?: number; rate?: number }) => {
    sfx.playSample(sample, opts);
  };
  // Wheels spinning free (big airs and inverts): its stop, while it plays.
  let stopAir: (() => void) | null = null;
  let airOnInvert = false;
  let airChecked = false;
  const endAir = () => {
    stopAir?.();
    stopAir = null;
    airOnInvert = false;
  };
  let wasPowerslide = false;
  const listenDir = new THREE.Vector3();
  // The grind in progress is on concrete (gradas, the deep end's pool coping): its own in, loop and out.
  let concreteGrind = false;
  const onConcrete = (line: { id: string; pool?: boolean }) => line.pool === true || line.id.startsWith("gradas");
  /** S.K.A.T.E: flat ground (no ramp, bank or bowl under you). */
  const flatGround = (x: number, y: number) => {
    const g = slopeAt(x, y);
    return Math.hypot(g.x, g.y) < 0.05 && !inVertBowl(x, y);
  };
  /** Not up on the entrepiso: the marks are the ground's. */
  const onGround = () => deckAt(sim.s.x, sim.s.y, sim.s.z) === null;
  // A big combo banked: the crew cheers.
  let lastBank = hud.getSnapshot().banked?.id ?? -1;
  const unsubscribeCheer = hud.subscribe(() => {
    const banked = hud.getSnapshot().banked;
    if (!banked || banked.id === lastBank) return;
    lastBank = banked.id;
    if (banked.points >= BIG_COMBO) cheer(true, banked.points >= HUGE_COMBO ? "big" : "small");
    // (a smaller one: its own sound, bigger with the points. Julián's, once it's recorded)
    else if (banked.multiplier >= 2) hit("comboDone", { gain: 0.6 + 0.4 * Math.min(1, banked.points / BIG_COMBO) });
    if (banked.multiplier >= 2) haptics.play(banked.points >= BIG_COMBO ? "bigCombo" : "combo");
    // Landing it: a last boost up to the combo top speed (200), a shake, a burst of speed lines and
    // sparks under the board; the bigger the combo, the stronger the shake and the burst.
    // (only after a nitro got going: 3 tricks within 5 s, rolling, not in a S.K.A.T.E)
    if (sim.s.mode === "bail" || banked.points <= 0 || !nitroOn || chill.on()) return;
    nitroOn = false;
    if (comp.skating || Math.hypot(sim.s.vx, sim.s.vy) < NITRO_MIN_SPEED) return;
    // (barely anything for a small one; only a combo of 180.000 or more takes you all the way to 200)
    const k = Math.min(1, Math.max(0, Math.log10(banked.points / 300) / Math.log10(PHYS.comboFull / 300)));
    sim.comboBoost(0.9, (PHYS.comboTopSpeed - PHYS.pushTopSpeed) * k * k, 60 + 120 * k, PHYS.comboTopSpeed);
    boostFx = { at: elapsed, k };
    overlay.sparks(sim.s.x, sim.s.y, sim.s.z, Math.cos(sim.s.heading), Math.sin(sim.s.heading), Math.round(8 + 16 * k));
  });
  // The game's core (Julián, 23-dic; races too, no nitro bar): every trick added to a combo speeds you
  // up a little more, up to the top speed; landing the combo (above) gives the last boost.
  // It gets going only from the 3rd trick within 5 s, already rolling (an ollie standing still doesn't
  // move you), and never in a S.K.A.T.E (Julián, 23-dic).
  let comboTricks = 0;
  /** When the recent tricks were landed in the combo (elapsed s). */
  let trickTimes: number[] = [];
  /** This combo's nitro got going (so landing it gives the last boost). */
  let nitroOn = false;
  // (the SESH starting or ending: its light)
  const unsubscribeSesh = sesh.subscribe(() => {
    if (sesh.get().on !== seshLit && !menuLight) applyTime(prefs.get().time);
  });
  /** Flames off the board after the SESH's ring, until then (elapsed s). */
  let flamesUntil = -1;
  let fireCheckAt = -10;
  const ringFrom = { x: 0, y: 0, z: 0 };
  const unsubscribeBoost = hud.subscribe(() => {
    const n = hud.getSnapshot().combo?.names.length ?? 0;
    if (n === 0 && comboTricks > 0) {
      trickTimes = [];
      nitroOn = false;
    }
    if (n > comboTricks && sim.s.mode !== "bail") {
      trickTimes = [...trickTimes.filter((t) => elapsed - t <= NITRO_WINDOW_S), elapsed];
      const moving = Math.hypot(sim.s.vx, sim.s.vy) >= NITRO_MIN_SPEED;
      // (not in "modo chill": no nitro at all)
      if (trickTimes.length >= NITRO_TRICKS && moving && !comp.skating && !chill.on()) {
        nitroOn = true;
        sim.comboBoost(1.2, PHYS.comboTrickBoost, 90);
      }
    }
    comboTricks = n;
  });
  /** The last landed combo's kick (comboBoost): when and how strong, for the shake and the speed lines. */
  let boostFx = { at: -10, k: 0 };
  const handle = (event: SkateEvent) => {
    combo.handle(event);
    if (hud.getSnapshot().phase === "playing") quests.event({ kind: "event", e: event, s: questSample() });
    const s = sim.s;
    switch (event.type) {
      case "pop":
        comp.ground("pop", flatGround(s.x, s.y), s.z);
        hit("pop");
        haptics.play("pop");
        overlay.dust(s.x, s.y, s.z, 5, 0.7);
        // Popping out of a manual or off a grind: that one's done.
        showNames();
        break;
      case "trick":
        // A combination takes the place of the jump's last flick (two shuvits: one 360 Shove-it).
        if (event.replaces && lastFlickLabel >= 0 && lastFlickLabel < pendingNames.length) pendingNames.splice(lastFlickLabel, 1);
        lastFlickLabel = pendingNames.length;
        pendingNames.push({ text: event.trick.name, color: PAPER });
        break;
      case "land":
        landedAt = elapsed;
        comp.ground("land", flatGround(s.x, s.y), s.z);
        endAir();
        // A clean one rings brighter, one you barely saved duller (landClean: Julián's, once it's recorded).
        hit("land", event.hard ? { gain: 1.3, rate: 0.88 } : event.feel === "clean" ? { rate: 1.1 } : event.feel === "sketchy" ? { gain: 1.1, rate: 0.82 } : undefined);
        if (event.feel === "clean") {
          hit("landClean");
          overlay.ring(s.x, s.y, s.z);
        }
        haptics.play(event.hard ? "hard" : event.feel === "clean" ? "clean" : "land");
        overlay.dust(s.x, s.y, s.z, event.hard ? 12 : 7, event.hard ? 1.4 : 1);
        if (event.spin) {
          // Spun with the jump's one flick: one name ("FS 180 Kickflip") in place of the flick's.
          if (event.spin.replaces && lastFlickLabel >= 0 && lastFlickLabel < pendingNames.length) pendingNames.splice(lastFlickLabel, 1);
          pendingNames.push({ text: event.spin.name, color: WARN });
        }
        lastFlickLabel = -1;
        // Landed: the tricks of that jump are done.
        showNames();
        if (event.hard) {
          camera.shake();
          if (onGround()) wear.scrape(s.x, s.y, s.vx, s.vy, 0.6);
        }
        break;
      case "stance":
        overlay.label(`${event.switchStance ? "Switch" : "Regular"} · ${event.stance === "nollie" ? "Nollie" : "Ollie"}`, s.x, s.y, s.z);
        break;
      case "manualStart":
        // Into a manual: what came before is done (chained); the manual shows when it is.
        showNames();
        pendingNames.push({ text: event.name, color: WARN });
        break;
      case "grabStart":
        pendingNames.push({ text: event.name, color: WARN });
        break;
      case "grindStart":
        endAir();
        concreteGrind = s.grind ? onConcrete(s.grind.line) : false;
        if (event.style === "slide") hit("slideIn");
        else hit(concreteGrind ? "concreteIn" : "grindIn");
        // An invert: upside down on the coping, the wheels spin in the air.
        if (event.style === "stall" && /invert/i.test(event.name)) {
          stopAir = sfx.playSample("air");
          airOnInvert = stopAir !== null;
        }
        haptics.play("grind");
        showNames();
        pendingNames.push({ text: event.name, color: WARN });
        // (metal on the edge only: a slide is wood)
        if (event.style !== "slide") overlay.sparks(s.x, s.y, s.z, Math.cos(s.heading), Math.sin(s.heading), 10);
        break;
      case "grindEnd":
        if (concreteGrind) hit("concreteOut");
        concreteGrind = false;
        break;
      case "bail":
        // Not done: nothing to show.
        pendingNames = [];
        lastFlickLabel = -1;
        if (onGround()) wear.scrape(s.x, s.y, s.vx, s.vy, 1);
        endAir();
        hit("bail");
        hit("bodyHit");
        haptics.play("bail");
        post.hit(elapsed);
        camera.shake();
        overlay.dust(s.x, s.y, s.z, 14, 1.5);
        break;
      case "wallTap":
        break;
      case "foot":
        overlay.label(event.on ? "A pie" : "A la tabla", s.x, s.y, s.z);
        break;
      case "hop":
        break;
      default:
        break;
    }
  };

  /** Seconds left of the haze clearing (see BACK_IN_S). */
  let backIn = 0;
  /** On the board at the start, standing on its floor. */
  const toStart = () => {
    sim.reset();
    quests.resetRun();
    // Start in the area picked on the start screen, standing on its floor.
    const area = AREAS.find((a) => a.id === prefs.get().area) ?? AREAS[0];
    if (area) {
      const at = startPoint(area);
      sim.s.x = at.x;
      sim.s.y = at.y;
      sim.s.heading = at.heading;
      sim.s.z = heightAt(at.x, at.y);
    }
    racePrev = { x: sim.s.x, y: sim.s.y };
    camera.snapYaw(sim.s.heading);
    accumulator = 0;
  };
  /** Past the limit out there: back in the park as if you'd restarted (the session goes on: best combo, coins). */
  const backInside = () => {
    toStart();
    combo.discard();
    pendingNames = [];
    lastFlickLabel = -1;
    trail.length = 0;
    endAir();
    sfx.silenceLoops();
    backIn = BACK_IN_S;
  };
  const resetRun = () => {
    toStart();
    combo.reset();
    backIn = 0;
    controls.releaseAll();
    hud.update({ timeLeft: SESSION_SECONDS });
  };

  // World -> CSS pixels for the overlay, through the fisheye like the picture (names stay on the riders).
  const v = new THREE.Vector3();
  const project: Projector = (x, y, h) => {
    v.set(x, h, y).applyMatrix4(camera3.matrixWorldInverse);
    if (v.z > -3) return null;
    const depth = -v.z;
    v.applyMatrix4(camera3.projectionMatrix);
    const lens = post.throughLens(v.x, v.y);
    const scale = (viewH / (2 * Math.tan((camera3.fov * Math.PI) / 360) * depth)) * lens.grow;
    return { x: ((lens.x + 1) / 2) * viewW, y: ((1 - lens.y) / 2) * viewH, scale };
  };

  const shellFwd = new THREE.Vector3();
  const shellUp = new THREE.Vector3();
  const shellSide = new THREE.Vector3();
  const shellBasis = new THREE.Matrix4();
  const shellQuat = new THREE.Quaternion();
  // Rolling on a slope (a bowl's wall, the deep end, a quarter): the rider leans with the surface.
  // The tilt (world up onto the surface's up) is eased so grid seams don't twitch it.
  const UP = new THREE.Vector3(0, 1, 0);
  const surfaceUp = new THREE.Vector3();
  const tiltTarget = new THREE.Quaternion();
  const tilt = new THREE.Quaternion();
  const pivot = new THREE.Vector3();
  const offset = new THREE.Vector3();
  const riderAt = new THREE.Vector3();
  const riderUp = new THREE.Vector3(0, 1, 0);
  let bailStarted = 0;
  /** When the rider last touched down (the landing posture eases out from there). */
  let landedAt = -10;
  let wasBailing = false;
  /** Falls with physics (ragdoll.ts): the one going now, the speed you had before it, and the ease back out. */
  let ragdoll: Ragdoll | null = null;
  let ragdollT = 0;
  const preBailVel = new THREE.Vector3();
  const boardLast = new THREE.Object3D();
  /** The comic book hits where a fall lands. */
  const comics = new ComicImpacts(scene);
  let comicsT = 0;
  const comicRider = new THREE.Vector3();
  let ragdollLast: ReturnType<typeof snapshotRig> | null = null;
  let ragdollOut: { snap: ReturnType<typeof snapshotRig>; at: number } | null = null;
  /** This frame's pose, also sent to the other players. */
  let lastPose: PoseState | null = null;
  /** The powerslide posture: how far in (eased), the side it's on (FS +1, BS -1, the rider's frame), and when last eased. */
  let slideMix = 0;
  let slidePosture = 1;
  let slideAt = 0;

  const updateSkater = () => {
    const s = sim.s;
    const pose = boardPose(s, prefs.goofy());
    // (the board's shifts and lifts are for a full-size board: smaller riders, smaller shifts)
    pose.along *= RIDER_SIZE;
    pose.lift *= RIDER_SIZE;
    const stall = stallKind(s);
    const bailing = s.mode === "bail";
    if (bailing && !wasBailing) bailStarted = elapsed;
    const bailBegan = bailing && !wasBailing;
    wasBailing = bailing;
    if (!bailing) preBailVel.set(s.vx, s.vz, s.vy);

    // Powersliding: its FS or BS posture, eased in and out (the side kept while it eases out).
    const sliding = s.powerslide && !s.onFoot && s.mode !== "air" && s.mode !== "grind" && s.mode !== "bail";
    if (sliding) slidePosture = s.slideSide * (s.switchStance !== prefs.goofy() ? -1 : 1) >= 0 ? 1 : -1;
    slideMix = clamp(slideMix + (sliding ? 1 : -1) * Math.min(0.1, elapsed - slideAt) / 0.12, 0, 1);
    slideAt = elapsed;
    const input = {
        x: s.x + Math.cos(pose.yaw) * pose.along,
        y: s.y + Math.sin(pose.yaw) * pose.along,
        z: s.z,
        // (plus the board still swinging round after a turnaround from fakie; grinding fakie the rider
        // stands the board's way round, going backwards, while the sim's heading follows the travel)
        heading:
          s.heading +
          s.turnLag +
          ((s.mode === "grind" && s.grind?.fakie && s.grind.style !== "stall") || stall === "noseblunt" ? Math.PI : 0),
        // Goofy riders stand the other way round (mirrored), like riding switch for a regular.
        switchStance: s.switchStance !== prefs.goofy(),
        crouch: s.crouch,
        pushing: s.mode === "ride" && s.pushing && !s.manual,
        pushClock: s.pushClock,
        lean: s.mode === "ride" ? controls.steer() : 0,
        grabbing: s.grab !== null,
        airborne: s.mode === "air",
        bail: bailing ? elapsed - bailStarted : null,
        lift: stall === "invert" ? 0 : stall === "tail" || stall === "blunt" ? pose.lift : pose.lift * 0.4,
        stall,
        speed: s.shell ? Math.hypot(s.vx, s.vy, s.vz) : horizontalSpeed(s),
        ticTac: s.mode === "ride" && s.ticTacNose,
        powerslide: slideMix * slidePosture,
        grind: s.mode === "grind" && s.grind && s.grind.style !== "stall" ? grindFamily(s.grind.name) : null,
        // (a turning grind: the FS posture when the board turns the FS way, in the rider's own frame,
        // mirrored itself riding switch or goofy, and without the half turn of a fakie)
        grindFS: (() => {
          const f = s.mode === "grind" && s.grind && s.grind.style !== "stall" ? grindFamily(s.grind.name) : null;
          if (!f || !s.grind) return false;
          const off = s.grind.boardOffset - (s.grind.fakie ? Math.PI : 0);
          const got = Math.sign(Math.sin(off)) * (s.switchStance !== prefs.goofy() ? -1 : 1);
          return got !== 0 && got === grindBoardTurn(f, true);
        })(),
        grabName: s.grab?.name ?? null,
        landing: s.mode === "ride" ? Math.max(0, 1 - (elapsed - landedAt) / LAND_S) ** 2 : 0,
        manual: s.mode === "ride" && s.manual ? (s.manual.nose ? ("nose" as const) : ("tail" as const)) : null,
        trick:
          s.trick && s.trick.def.duration > 0 && s.trick.def.id in TRICKS && s.mode === "air"
            ? { id: s.trick.def.id, t: s.trick.t / s.trick.def.duration }
            : null,
        walking: s.onFoot,
        time: elapsed,
      };
    if (s.onFoot) {
      // On foot: standing on the ground, the board under the arm.
      Object.assign(input, { x: s.x, y: s.y, crouch: 0, pushing: false, lean: 0, lift: 0, stall: null, ticTac: false, powerslide: 0, manual: null, trick: null, landing: 0, grind: null, grabName: null, heading: s.heading, airborne: s.z > floorAt(s.x, s.y, s.z) + 0.3 });
    }
    lastPose = input;
    const ride = s.grind ? (s.grind.style === "grind" || s.grind.style === "crooked" ? BOARD_TRUCKS : BOARD_GRIND) : BOARD_RIDE;
    poseSkater(rig, input, s.onFoot ? WALK_STANDOFF * RIDER_SIZE : deckStand(ride) * BOARD_SCALE, SKATER_SCALE);

    const ax = Math.cos(pose.yaw) * pose.along;
    const ay = Math.sin(pose.yaw) * pose.along;
    board.position.set(s.x + ax, s.z + ride * BOARD_SCALE + pose.lift, s.y + ay);
    board.rotation.set(0, -pose.yaw, 0);
    // Roll around the board's long axis (kickflips): the deck's length runs along local x.
    board.rotateX(pose.roll);
    // Manuals: nose (local +x) up, or tail up for a nose manual.
    if (pose.pitch !== 0) board.rotateZ(pose.pitch * 0.32);
    // The posture's own change to the board (lib/skate/poses.ts: the postures editor).
    if (!s.onFoot && !bailing && !s.frame) boardOffset(rig, board, input.switchStance, stall === "noseblunt");
    if (bailing && !ragdoll && !bailBegan) {
      board.rotation.set(Math.PI, -s.heading, 0);
      board.position.y = s.z + 1;
    }
    if (s.onFoot) {
      // Carried at the side, then moved as the walking postures say (the postures editor).
      carryBoard(board, s.x, s.y, s.z, s.heading, s.pushClock, SKATER_SCALE);
      boardOffset(rig, board, false);
    }
    // On a slope: tilt rider and board about where the wheels touch, so they stand square to it.
    if (s.mode === "ride" && !bailing && !s.frame && !s.onFoot) {
      const g = floorSlope(s.x, s.y, s.z);
      surfaceUp.set(-g.x, 1, -g.y).normalize();
      tiltTarget.setFromUnitVectors(UP, surfaceUp);
    } else if (s.mode === "grind" && s.grind && s.grind.style !== "stall" && !bailing && s.grind.line.hb !== s.grind.line.h) {
      // Grinding down (or up) a sloped rail or hubba: rider and board pitched along it, the wheels on it.
      const l = s.grind.line;
      const k = (l.hb - l.h) / (l.length || 1);
      surfaceUp.set(-l.dx * k, 1, -l.dy * k).normalize();
      tiltTarget.setFromUnitVectors(UP, surfaceUp);
    } else {
      tiltTarget.identity();
    }
    tilt.slerp(tiltTarget, 0.35);
    if (Math.abs(tilt.w) < 0.99999) {
      pivot.set(s.x, s.z, s.y);
      for (const obj of [rig.root, board]) {
        offset.copy(obj.position).sub(pivot).applyQuaternion(tilt);
        obj.position.copy(pivot).add(offset);
        obj.quaternion.premultiply(tilt);
      }
    }
    // Bailing: the body falls with physics from the pose it had (the board flies off on its own); up
    // again, it eases back into the posture.
    if (bailBegan && !s.onFoot) {
      ragdoll = new Ragdoll(rig, preBailVel, board);
      ragdollT = elapsed;
      ragdollOut = null;
    }
    if (ragdoll && !bailing) {
      ragdoll = null;
      if (ragdollLast) ragdollOut = { snap: ragdollLast, at: elapsed };
      ragdollLast = null;
    }
    comicRider.set(s.x, s.z, s.y);
    comics.update(elapsed - comicsT, comicRider);
    comicsT = elapsed;
    if (ragdoll) {
      const dt = elapsed - ragdollT;
      ragdollT = elapsed;
      const hit = ragdoll.step(dt, { x: s.x, z: s.y, vx: s.vx, vz: s.vy }, floorAt, board);
      if (hit) {
        comics.spawn(hit.at, hit.strength, comicRider);
        overlay.dust(hit.at.x, hit.at.z, hit.at.y - 1.5, Math.round(8 + 10 * hit.strength), 0.8 + hit.strength);
      }
      ragdollLast = snapshotRig(rig);
      boardLast.position.copy(board.position);
      boardLast.quaternion.copy(board.quaternion);
    } else if (ragdollOut) {
      const k = (elapsed - ragdollOut.at) / RAGDOLL_OUT_S;
      if (k >= 1 || bailing) ragdollOut = null;
      else {
        const e = k * k * (3 - 2 * k);
        blendFromSnapshot(rig, ragdollOut.snap, e);
        // (the board comes back to your feet as you get up)
        board.position.lerpVectors(boardLast.position, board.position, e);
        board.quaternion.slerpQuaternions(boardLast.quaternion, board.quaternion.clone(), e);
      }
    }
    // On a shell (the pipe, the cradle): stand on its wall, whichever way up that is.
    // Only what stands between the camera and the rider goes see-through.
    // (nobody there in the menu's empty park: nothing to see through)
    if (hud.getSnapshot().phase === "intro" && menuView.stage() === "park") riderAt.copy(camera3.position);
    else if (s.frame && !bailing) riderAt.set(s.x + s.frame.ux * 5, s.z + s.frame.uz * 5, s.y + s.frame.uy * 5);
    else riderAt.set(s.x, s.z + 5, s.y);
    // (on a shell's wall, over the rider is along its up, not the world's)
    if (s.frame && !bailing) riderUp.set(s.frame.ux, s.frame.uz, s.frame.uy);
    else riderUp.set(0, 1, 0);
    updateShellOcclusion(camera3.position, riderAt, riderUp);
    painter.syncFade();
    if (s.frame && !bailing) {
      const f = s.frame;
      // World (x, y, h) is three (x, h, y).
      shellFwd.set(f.fx, f.fz, f.fy);
      shellUp.set(f.ux, f.uz, f.uy);
      shellSide.crossVectors(shellFwd, shellUp);
      shellBasis.makeBasis(shellFwd, shellUp, shellSide);
      shellQuat.setFromRotationMatrix(shellBasis);
      const lift = deckStand(BOARD_RIDE) * BOARD_SCALE + pose.lift * 0.4;
      rig.root.quaternion.copy(shellQuat);
      rig.root.position.set(s.x + f.ux * lift, s.z + f.uz * lift, s.y + f.uy * lift);
      board.quaternion.copy(shellQuat);
      // Powersliding round the wall: the board goes sideways.
      if (s.powerslide) board.rotateY(Math.PI / 2);
      board.rotateX(pose.roll);
      const up = BOARD_RIDE * BOARD_SCALE + pose.lift;
      board.position.set(s.x + f.ux * up, s.z + f.uz * up, s.y + f.uy * up);
      boardOffset(rig, board, input.switchStance, stall === "noseblunt");
    }
  };

  let last = performance.now();
  let raf = 0;
  let currentView: CameraMode | null = null;
  /** 0 = chase cam, 1 = high view (eased between them going in and out of the deep end). */
  let camBlend = cameraMode.get() === "alta" ? 1 : 0;
  /** What the top of that is: the high view (0), or the low camera's own view of the deep end (1). */
  let deepTop = 0;
  /** How much of the speed effects (0..1) and of the speed lines is on, eased: the low camera's, the high one's. */
  let speedFx = 0;
  let speedFxHigh = 0;
  let linesFx = 0;
  let linesFxHigh = 0;
  /** Extra angle (degrees) the low camera takes to see you over the concrete behind you (a wall, a ramp), eased. */
  let overWall = 0;
  let appliedBlend = -1;
  let appliedDeep = -1;
  let appliedLook: Look | null = null;
  let inDeep = false;
  /** Seconds the camera takes to rise out of (or settle back into) the chase view. */
  const CAM_BLEND_S = 0.7;
  /** In past the deep end's rim, and below the deck by this much, before the camera rises. */
  const DEEP_ENTER_IN = 3;
  const DEEP_ENTER_DROP = 6;
  /** Out past its rim by this much before it settles back. */
  const DEEP_EXIT_OUT = 2;
  /** Lowest the camera's focus goes while it's up over the deep end. */
  const DEEP_CAM_FLOOR = -12;
  /**
   * The cradle (Julián 28-dic): from behind you the camera would be inside its hood or see through it, so while you're in there it
   * eases to a spot out in front of its mouth, over the bowl, and looks in at you (look's "Cradle").
   */
  const CRADLE = SHELLS.find((sh) => sh.kind === "sphere");
  const CRADLE_RIM = CRADLE ? Math.sqrt(Math.max(0, CRADLE.r ** 2 - CRADLE.cz ** 2)) : 0;
  /** 0: the usual camera, 1: the cradle's, eased. */
  let cradleCam = 0;
  let inCradle = false;
  const CRADLE_CAM_S = 0.45;
  /** In under its hood (on its wall, or in the air there). */
  const cradleHas = (x: number, y: number, margin: number): boolean => {
    if (!CRADLE || CRADLE.kind !== "sphere") return false;
    const dx = x - CRADLE.cx;
    const dy = y - CRADLE.cy;
    // (the hood's half: towards where it faces)
    return Math.hypot(dx, dy) < CRADLE_RIM + margin && dx * CRADLE.dx + dy * CRADLE.dy > -margin;
  };
  /** The concrete is out of the way between you and the camera (its eye now). */
  const seesOver = (x: number, y: number, z: number): boolean => {
    const eye = camera.eye();
    for (let t = 0.25; t <= 1; t += 0.125) {
      const ground = heightAt(x + (eye.x - x) * t, y + (eye.y - y) * t);
      // (not the map's end, where there's nothing, nor the highway's columns)
      if (ground !== WALL_H && ground < CEILING_VIEW && ground + WALL_CLEAR > z + (eye.z - z) * t) return false;
    }
    return true;
  };
  /** How far over the concrete that has to pass. */
  const WALL_CLEAR = 3;
  /** Flat out, looking ahead of you, the low camera still stays this far behind. */
  const MIN_BEHIND = 10;
  /** And you never go lower than this much of the way from the middle of the screen to its bottom. */
  const IN_VIEW = 0.6;
  /** From your feet up to your head, roughly: what it has to see. */
  const HEAD = 12;
  /** Below this height the highway's underside stays in view. */
  const CEILING_VIEW = 100;
  let wasShown = false;
  /** Watching: where the camera's point is (the free camera flies it; following, it's the player's). */
  const watchPoint: { x: number; y: number; z: number; vx: number; vy: number; air: boolean; steer: boolean; facing?: number } = { x: AREAS[0]!.x, y: AREAS[0]!.y, z: 0, vx: 0, vy: 0, air: false, steer: false };
  let watchPrev: { id: string; x: number; y: number } | null = null;
  const watchSubject = (dt: number) => {
    const v = spectate.get();
    const target = v.mode === "follow" || v.mode === "turn" ? lastTags.find((t) => t.id === v.target) : undefined;
    if (target) {
      const feet = target.h - SKATER_HEIGHT * SKATER_SCALE - STANDOFF;
      const same = watchPrev?.id === target.id;
      const vx = same && dt > 0 ? (target.x - watchPrev!.x) / dt : 0;
      const vy = same && dt > 0 ? (target.y - watchPrev!.y) / dt : 0;
      // (smoothed: positions arrive in steps)
      watchPoint.vx += (vx - watchPoint.vx) * Math.min(1, dt * 6);
      watchPoint.vy += (vy - watchPoint.vy) * Math.min(1, dt * 6);
      watchPrev = { id: target.id, x: target.x, y: target.y };
      Object.assign(watchPoint, { x: target.x, y: target.y, air: feet > heightAt(target.x, target.y) + 4, steer: !spectate.operator || spectate.lockedView(), facing: spectate.operator ? target.heading : undefined });
      watchPoint.z = feet;
      return watchPoint;
    }
    watchPrev = null;
    // (the drone and the fixed camera place themselves; between turns, it stays where it was)
    if (v.mode !== "free") {
      watchPoint.vx = 0;
      watchPoint.vy = 0;
      watchPoint.steer = false;
      return watchPoint;
    }
    // Free: the stick (or WASD) moves the point along the floor, relative to where the camera looks.
    const move = controls.moveVector();
    const turn = clamp(watchTurn + gamepad.look(), -1, 1);
    if (turn) camera.snapYaw(camera.yaw + turn * dt * 1.8);
    const fx = Math.cos(camera.yaw);
    const fy = Math.sin(camera.yaw);
    const ahead = -move.y * WATCH_SPEED;
    const side = move.x * WATCH_SPEED;
    watchPoint.vx = 0;
    watchPoint.vy = 0;
    watchPoint.x = clamp(watchPoint.x + (fx * ahead - fy * side) * dt, 20, WORLD_W - 20);
    watchPoint.y = clamp(watchPoint.y + (fy * ahead + fx * side) * dt, 20, WORLD_H - 20);
    watchPoint.z = Math.max(0, heightAt(watchPoint.x, watchPoint.y));
    watchPoint.air = false;
    watchPoint.steer = false;
    return watchPoint;
  };
  const diag = diagEnabled();
  // Diag: the scene and renderer on window, to measure triangles and draw calls from the console.
  if (diag) Object.assign(window as unknown as Record<string, unknown>, { __sesh: { scene, renderer, camera: camera3, post, puddles, sim, overlay, wear, painter } });
  let diagFrame = 0;
  /** On a ghost's start line, counting down. */
  let holding = false;
  const botTool = homeBots.tool();
  const diagNoPost = diagFlag("nopost");
  if (diagFlag("noshadow")) renderer.shadowMap.enabled = false;
  const frame = (now: number) => {
    // ("modo chill": a bit slower at the top, and no nitro)
    const chilling = chill.on();
    sim.topScale = chilling ? PHYS.chillSpeed : 1;
    sim.pushScale = chilling ? PHYS.chillPush : 1;
    sim.kickScale = chilling ? PHYS.chillKick : 1;
    raf = requestAnimationFrame(frame);
    // (the first frame's timestamp can be a little before `last`: a negative step broke the camera for good)
    const dtMs = Math.max(0, Math.min(100, now - last));
    last = now;
    elapsed += dtMs / 1000;
    if (session.consumeReset()) {
      resetRun();
      tanda.cancel();
      ghostRun.restarted();
    }
    const go = botTool ? homeBots.takeGo() : null;
    if (go) placeAt(go);
    // The moderators' teleporter (lib/skate/where.ts), and where you are for its readout.
    const trip = whereStore.takeTrip();
    if (trip) placeAt({ ...trip, heading: trip.heading ?? sim.s.heading });
    whereStore.set(sim.s.x, sim.s.y, sim.s.z);
    // The SESH's fire: on (or off) every few seconds; through the ring, the nitro's top speed and flames off the board.
    if (elapsed - fireCheckAt > 3) {
      fireCheckAt = elapsed;
      night.fire(!menuLight && (sesh.get().on || seshFireOn()));
    }
    if (night.crossed(ringFrom.x, ringFrom.y, ringFrom.z, sim.s.x, sim.s.y, sim.s.z) && sim.s.mode !== "bail" && hud.getSnapshot().phase === "playing") {
      sim.comboBoost(1.4, PHYS.nitroTopSpeed - PHYS.pushTopSpeed, 220, PHYS.nitroTopSpeed);
      boostFx = { at: elapsed, k: 1 };
      flamesUntil = elapsed + 3;
      haptics.play("bigCombo");
      hit("comboDone", { gain: 1 });
    }
    ringFrom.x = sim.s.x;
    ringFrom.y = sim.s.y;
    ringFrom.z = sim.s.z;
    if (elapsed < flamesUntil && sim.s.mode !== "bail") night.trail(sim.s.x, sim.s.y, sim.s.z, Math.cos(sim.s.heading), Math.sin(sim.s.heading), dtMs / 1000);
    night.tick(dtMs / 1000, elapsed, renderer.domElement.height);
    // Camera picked in the HUD: the high view, or the chase cam through a fisheye. Down in the deep end the
    // chase cam would be inside its walls, so there it eases up to a view of its own (the look's "Deep end")
    // and back down once you're out of it, flying out or rolling back into the next bowl.
    const view = cameraMode.get();
    const ds = sim.s;
    if (view !== "alta" && !look.get().deepFollow) {
      if (!inDeep && inVertBowl(ds.x, ds.y, DEEP_ENTER_IN) && ds.z < -DEEP_ENTER_DROP) inDeep = true;
      else if (inDeep && !inVertBowl(ds.x, ds.y, -DEEP_EXIT_OUT)) inDeep = false;
    } else {
      inDeep = false;
    }
    const showing = look.showing();
    const asDeep = inDeep || (showing === "deep" && view !== "alta");
    const target = view === "alta" || asDeep ? 1 : 0;
    if (view !== currentView) {
      currentView = view;
      post.setFisheye(view === "alta" ? look.get().fisheyeHigh : look.get().fisheye);
      // (a new chase view to ease from)
      appliedBlend = -1;
      // Switching by hand is instant; only the deep end eases.
      if (!asDeep) camBlend = target;
    }
    const step = dtMs / 1000 / CAM_BLEND_S;
    // (down at the low camera it doesn't show: straight to it; from the high one, eased)
    const top = asDeep ? 1 : view === "alta" ? 0 : deepTop;
    if (camBlend === 0 || view === "alta") deepTop = top;
    else deepTop = top > deepTop ? Math.min(top, deepTop + step) : Math.max(top, deepTop - step);
    camBlend = target > camBlend ? Math.min(target, camBlend + step) : Math.max(target, camBlend - step);
    // (the look panel moved an angle or a height)
    const tuned = look.get();
    if (tuned !== appliedLook) {
      appliedLook = tuned;
      camera.tune = tuned;
      camera.setBlend(camera.blend);
    }
    if (camBlend !== appliedBlend || deepTop !== appliedDeep) {
      appliedBlend = camBlend;
      appliedDeep = deepTop;
      camera.deep = deepTop;
      camera.setBlend(camBlend * camBlend * (3 - 2 * camBlend));
      resize();
    }

    const phase = hud.getSnapshot().phase;
    const playing = phase === "playing";
    // The menu: the park (or your character) behind it, with its own camera and light.
    const menu = phase === "intro";
    if (menu !== menuLight) {
      menuLight = menu;
      applyTime(prefs.get().time);
      if (!menu) {
        // Back to the picked camera (its lens and its field of view).
        camera3.clearViewOffset();
        currentView = null;
        appliedBlend = -1;
        resize();
      }
    }
    menuView.setHome(menu);
    if (menu) stageMenu();
    // Graffiti mode: the game stands still, the camera orbits and the fisheye is off (so paint lands where you point).
    if ((phase === "graffiti") !== painting) {
      painting = phase === "graffiti";
      if (painting) {
        wear.settle();
        post.setFisheye(0);
        painter.enter(new THREE.Vector3(sim.s.x, sim.s.z + 5, sim.s.y), new THREE.Vector3(sim.s.x, sim.s.z, sim.s.y));
      } else {
        painter.exit();
        // Back to the picked camera (and its lens).
        currentView = null;
        appliedBlend = -1;
      }
    }
    // Photo mode: the game stands still like painting; the camera is placed from photo.camera below.
    if ((phase === "photo") !== photoing) {
      photoing = phase === "photo";
      if (photoing) wear.settle();
      else {
        // Back to the picked camera (its lens and its field of view).
        currentView = null;
        appliedBlend = -1;
        resize();
      }
    }
    overlay.canvas.style.visibility = photoing || menu ? "hidden" : "";
    duelCommands();
    // A competition starts: your own tanda or ghost steps aside.
    if (comp.playing) {
      tanda.cancel();
      if (ghostRun.busy) ghostRun.close();
    }
    if (tanda.takeFresh()) combo.discard();
    const hold = playing ? (ghostRun.held ?? sesh.held) : null;
    if (hold) {
      if (!holding) {
        sim.reset();
        sfx.silenceLoops();
        pendingNames = [];
        trail.length = 0;
      }
      if (!holding || sim.s.x !== hold.x || sim.s.y !== hold.y) placeAt(hold);
      combo.discard();
    } else if (holding) {
      // (what was pressed during the countdown isn't a trick at the go)
      while (controls.takeKick());
      controls.clearTricks();
    }
    holding = hold !== null;
    const watching = phase === "watching";
    // The filmer: /camara's, or filming your own clip with it (Julián 31-dic).
    // (a clip goes with the camera picked for it; otherwise the HUD's third camera, to try: Julián 31-dic)
    const clipFilmer = playing && (clips.recording ? clipCamera.filmer() : cameraMode.filmer());
    const filming = (watching && spectate.get().mode === "filmer") || clipFilmer;
    // A clip just filmed, open in the editor: the skater stands still (like painting) and the game goes quiet.
    const clipKind = clips.get().kind;
    const reviewing = clipKind !== "idle" && clipKind !== "recording";
    sfx.setClipReview(reviewing);
    if (reviewing) {
      sfx.silenceLoops();
      // (taps on the editor don't queue up pushes or tricks for later)
      while (controls.takeKick());
      controls.clearTricks();
    }
    sim.goofy = prefs.goofy();
    controls.goofy = sim.goofy;
    controls.onFoot = sim.s.onFoot;
    if (!menu && phase !== "paused" && phase !== "graffiti" && phase !== "photo" && !watching && !reviewing) {
      accumulator = Math.min(accumulator + dtMs / 1000, STEP * MAX_STEPS);
      while (accumulator >= STEP) {
        sim.comboManuals = combo.manuals;
        sim.step(STEP, playing && !npc.talking && !podiums.get().open && !seshBoard.get().open && !comp.frozen && !holding);
        // On the start line for the countdown: nobody moves.
        if (comp.frozen || holding) Object.assign(sim.s, { vx: 0, vy: 0 });
        // Carrera: through the next ring?
        const pass = comp.racePass;
        if (pass !== null) {
          const ring = ringOfPass(pass);
          const i = RACE_RINGS.indexOf(ring);
          if (throughRing(i, racePrev, sim.s, sim.s.z - floorAt(sim.s.x, sim.s.y, sim.s.z))) {
            comp.passed(pass);
            // (the race ring has no sound for now)
          }
        }
        racePrev = { x: sim.s.x, y: sim.s.y };
        // Rolling away clean (off a grind or out of a manual with no pop): it's done.
        rollingFor = sim.s.mode === "ride" && !sim.s.manual ? rollingFor + STEP : 0;
        if (pendingNames.length && rollingFor >= 0.2) showNames();
        if (debugTrace) {
          const t = sim.s;
          debugTrace.push(`${(now / 1000).toFixed(2)} ${t.mode} ${t.x.toFixed(1)},${t.y.toFixed(1)},${t.z.toFixed(1)} v${t.vx.toFixed(0)},${t.vy.toFixed(0)},${(t.vz ?? 0).toFixed(0)} g${heightAt(t.x, t.y).toFixed(1)}`);
          if (debugTrace.length > 1200) debugTrace.splice(0, 200);
        }
        for (const event of sim.drain()) handle(event);
        combo.tick(STEP, sim.s.mode);
        if (playing) quests.step(questSample(), STEP);
        accumulator -= STEP;
      }
      if (playing && !npc.talking) tanda.tick(dtMs / 1000);
      if (OUTSIDE > 0 && outsideBy(sim.s.x, sim.s.y) > OUTSIDE) backInside();
    }

    const s = sim.s;
    // Free session: no clock, it never ends on its own.
    hud.update({
      grinding: playing && s.mode === "grind",
      manualing: playing && s.mode === "ride" && s.manual !== null,
      stance: s.stance,
      switchStance: s.switchStance,
    });

    if (playing && document.visibilityState === "visible") {
      frameAvg += (dtMs - frameAvg) * 0.05;
      slowFor = frameAvg > 28 ? slowFor + dtMs : 0;
      if (slowFor > 4000) {
        slowFor = 0;
        frameAvg = 16.7;
        if (graphics.stepDown() && diag) diagLog(`graficos: auto -> ${graphics.level()}`);
      }
    }
    if (playing) wear.track(s, horizontalSpeed(s), dtMs / 1000);
    if (playing) {
      puddles.update(s, dtMs / 1000);
      // Through a puddle at some speed: drops off the wheels (a little at a cruise, a spray when flying).
      const v = horizontalSpeed(s) / PHYS.pushTopSpeed;
      if (v > 0.4 && puddles.inPuddle(s)) {
        const fast = v > 0.85;
        const n = (fast ? 6 : 2) * (dtMs / 16.7);
        const count = Math.floor(n) + (Math.random() < n % 1 ? 1 : 0);
        const dir = Math.atan2(s.vy, s.vx);
        overlay.splash(s.x, s.y, s.z, Math.cos(dir), Math.sin(dir), count, fast ? 1.6 : 0.8);
      }
    } else {
      wear.settle();
      wear.upload(dtMs / 1000);
    }

    if (playing) {
      const speed = horizontalSpeed(s);
      const rolling = s.mode === "ride" && !s.onFoot && speed > 2;
      if ((hud.getSnapshot().onFoot ?? false) !== s.onFoot) hud.update({ onFoot: s.onFoot });
      // Recorded wheels: louder and higher with speed; softer while powersliding (the revert carries it).
      // (no separate push sound: a kick's speed-up comes through the wheels, a little louder while it pushes)
      sfx.setSampleLoop("roll", rolling ? rollLevel(speed) * (s.kickLeft > 0 ? 1.15 : 1) * (isSlow(s.x, s.y) ? 0.35 : 1) * (s.powerslide ? 0.4 : 1) : 0, rollRate(speed));
      const grind = s.mode === "grind" ? s.grind : null;
      // (on a wall or a shell the speed that counts is the full one, up and down it too)
      const slideSpeed = s.wall || s.shell ? Math.hypot(s.vx, s.vy, s.vz) : speed;
      const powerslide = (s.mode === "ride" || s.wall !== null) && s.powerslide && slideSpeed > 10;
      // The powerslide's scrape, once as it starts (pitch varies each time).
      if (powerslide && !wasPowerslide) sfx.playSample("revert", { gain: 0.7 + 0.5 * clamp(speed / 200, 0, 1) });
      wasPowerslide = powerslide;
      const grinding = grind && grind.style !== "slide" && grind.style !== "stall";
      const grindLevel = grind ? 0.6 + clamp(grind.speed / 400, 0, 0.5) : 0;
      const grindRate = grind ? 0.85 + 0.3 * clamp(grind.speed / 300, 0, 1) : 1;
      // Bars, copings and the metal-edged cajón and hubbas ring like metal; gradas and the deep end's rim are concrete.
      const concrete = grind ? onConcrete(grind.line) : false;
      sfx.setSampleLoop("grindMetal", grinding && !concrete ? grindLevel : 0, grindRate);
      sfx.setSampleLoop("grindConcrete", grinding && concrete ? grindLevel : 0, grindRate);
      sfx.setSampleLoop("slide", grind && grind.style === "slide" ? grindLevel : 0, grindRate);
      // The wheels' whir, quietly, from the moment the board leaves the ground, pitched by the speed (none
      // standing still or barely rolling). An invert keeps its own (grindStart).
      // (set once at takeoff: not again while airborne, even if it didn't play)
      if (s.mode === "air" && !airChecked) {
        airChecked = true;
        // (straight up off a transition the board was rolling up the wall: count that speed too)
        const whir = airWhir(s.vert ? Math.hypot(s.vx, s.vy, s.vz) : speed);
        if (whir && !stopAir) stopAir = sfx.playSample("air", whir);
      }
      if (s.mode !== "air") airChecked = false;
      if (stopAir && !airOnInvert && s.mode !== "air") endAir();
      else if (airOnInvert && s.mode !== "grind") endAir();
      if (powerslide && Math.random() < 0.5) overlay.dust(s.x, s.y, s.z, 1, 0.5, 0.4);
      if (grind && grind.style !== "stall" && grind.style !== "slide" && Math.random() < clamp(grind.speed / 140, 0.25, 1)) {
        overlay.sparks(s.x, s.y, s.z, Math.cos(s.heading), Math.sin(s.heading), 2);
      }
    }

    // Same chase-cam logic as the 2.5D engine, fed into a real perspective camera.
    camera.update(dtMs);
    if (watching) {
      // Spectating: the camera goes after someone else, or flies free.
      const w = watchSubject(dtMs / 1000);
      // (/camara, the view locked: as the default camera does for the one riding, round behind the way they face)
      if (w.steer) camera.steer(w.vx, w.vy, w.air, false, w.facing);
      camera.follow(w.x + w.vx * LOOK_AHEAD_S, w.y + w.vy * LOOK_AHEAD_S, w.z, w.air);
    } else if (menu) {
      // (waiting where you'll start, whatever the menu shows)
      const area = AREAS[0]!;
      camera.follow(area.x, area.y, heightAt(area.x, area.y), false);
    } else {
      // Riding fakie the board faces back: the way you roll is the other end.
      const facing = s.fakie ? s.heading + Math.PI : s.heading;
      camera.steer(s.vx, s.vy, s.mode === "air", s.mode === "bail" || (s.mode === "air" && s.vert), s.mode === "ride" || s.mode === "grind" ? facing : undefined);
      // Down in the deep end the high view stays up at about deck height and looks down into it
      // (sinking with you it would end up behind the highway's pillars).
      const camZ = inDeep ? Math.max(s.z, DEEP_CAM_FLOOR) : s.z;
      camera.follow(s.x + s.vx * LOOK_AHEAD_S, s.y + s.vy * LOOK_AHEAD_S, camZ, s.mode === "air" || s.mode === "bail");
    }
    // The look panel (lib/skate/look.ts), and closing in on you with speed (chase cams).
    const L = look.get();
    const ofAll = (low: number, high: number, deep: number) => low + (high + (deep - high) * camera.deep - low) * camera.blend;
    const atSpeed = (low: number, high: number) => low * speedFx + high * speedFxHigh;
    camera.zoom = ofAll(L.distance, L.distanceHigh, L.distanceDeep) * (1 - atSpeed(L.speedZoom, L.speedZoomHigh));
    const extraPitch = atSpeed(L.speedPitch, L.speedPitchHigh);
    const extraLift = atSpeed(L.speedLift, L.speedLiftHigh);
    // The low camera, coming down a wall or a ramp, would be inside the concrete behind you: it tips up just
    // enough to see you over it, and settles back.
    const lowCam = view !== "alta" && camBlend === 0 && playing && !watching;
    const tip = (more: number) => {
      camera.nudge(extraPitch + more, extraLift);
      if (lowCam) camera.keepInView(s.x, s.y, s.z + HEAD / 2, MIN_BEHIND, ((camera3.fov * Math.PI) / 360) * IN_VIEW);
    };
    let over = 0;
    if (lowCam) {
      for (; over < 72; over += 6) {
        tip(over);
        if (seesOver(s.x, s.y, s.z + HEAD)) break;
      }
    }
    overWall += (over - overWall) * (1 - Math.exp(-dtMs / (over > overWall ? 90 : 350)));
    tip(overWall);
    post.inkScale = inkBase * L.ink;
    post.setGrade(L);
    post.setFog(L.fogNear * 15, L.fogFar * 15, L.fogAmount * (1 + (L.fogHigh - 1) * camera.blend));
    let eye = camera.eye();
    let focus = camera.focusPoint();
    // In the cradle: out in front of its mouth, looking in at you.
    if (CRADLE && CRADLE.kind === "sphere") {
      const riding = playing && !watching && !painting && !photoing && L.cradleCam > 0;
      const onIt = s.shell !== null && SHELLS[s.shell.id]?.kind === "sphere";
      if (!riding) inCradle = false;
      else if (!inCradle && (onIt || (cradleHas(s.x, s.y, -4) && s.z < CRADLE.cz))) inCradle = true;
      else if (inCradle && !onIt && !cradleHas(s.x, s.y, 10)) inCradle = false;
      const cstep = dtMs / 1000 / CRADLE_CAM_S;
      cradleCam = inCradle ? Math.min(1, cradleCam + cstep) : Math.max(0, cradleCam - cstep);
      if (cradleCam > 0) {
        const k = cradleCam * cradleCam * (3 - 2 * cradleCam);
        // (across the mouth: how far you are to one side of its middle)
        const side = (s.x - CRADLE.cx) * -CRADLE.dy + (s.y - CRADLE.cy) * CRADLE.dx;
        const out = L.cradleOut;
        const at = {
          x: CRADLE.cx - CRADLE.dx * out - CRADLE.dy * side * L.cradleSide,
          y: CRADLE.cy - CRADLE.dy * out + CRADLE.dx * side * L.cradleSide,
          z: L.cradleUp,
        };
        const aim = { x: s.x, y: s.y, z: s.z + HEAD / 2 };
        eye = { x: eye.x + (at.x - eye.x) * k, y: eye.y + (at.y - eye.y) * k, z: eye.z + (at.z - eye.z) * k };
        focus = { x: focus.x + (aim.x - focus.x) * k, y: focus.y + (aim.y - focus.y) * k, z: focus.z + (aim.z - focus.z) * k };
      }
    }
    // High camera: it looks down over the fence, so it needs no pulling in near the walls.
    camera3.position.set(eye.x, eye.z, eye.y);
    camera3.lookAt(focus.x, focus.z, focus.y);
    // The ceiling only goes while the camera is up through it (the deep end's view, tuned high enough).
    if (!menu && !painting && !photoing) setCeilingVisible(view !== "alta" && eye.z < CEILING_VIEW);
    // Speed: picking it up the camera moves, the lens opens wider and bends more; flat out, white lines rush
    // in from the edges. Each camera has its own amounts (none in the deep end's view).
    const inRun = playing && !watching && !painting && !photoing;
    const going = s.mode !== "bail" && !s.onFoot ? Math.hypot(s.vx, s.vy, s.vz) / PHYS.pushTopSpeed : 0;
    const fast = showing === "speed" ? LINES_FROM + SPEED_SPAN + LINES_SPAN + 1 : going;
    const fastLow = inRun && view !== "alta" && camBlend < 0.5 ? fast : 0;
    const fastHigh = inRun && view === "alta" ? fast : 0;
    const ease = (to: number, from: number) => from + (to - from) * (1 - Math.exp(-dtMs / (to > from ? SPEED_IN_MS : SPEED_OUT_MS)));
    speedFx = ease(smooth01((fastLow - L.speedFrom) / SPEED_SPAN), speedFx);
    speedFxHigh = ease(smooth01((fastHigh - L.speedFromHigh) / SPEED_SPAN), speedFxHigh);
    linesFx = ease(smooth01((fastLow - LINES_FROM) / LINES_SPAN), linesFx);
    linesFxHigh = ease(smooth01((fastHigh - LINES_FROM) / LINES_SPAN), linesFxHigh);
    // (/camara's filmer places itself last: its own lens)
    if (filming && placeFilmerCamera(dtMs / 1000, clipFilmer ? { id: "self", x: s.x, y: s.y, feet: s.z, heading: s.fakie ? s.heading + Math.PI : s.heading, side: prefs.goofy() ? -1 : 1 } : filmedRider())) setCeilingVisible(camera3.position.y < CEILING_VIEW);
    else if (!menu && !painting && !photoing) {
      const fov = camera.fovYDegrees + ofAll(L.fov, L.fovHigh, L.fovDeep) + atSpeed(L.speedFov, L.speedFovHigh) + L.cradleFov * cradleCam;
      if (Math.abs(camera3.fov - fov) > 0.01) {
        camera3.fov = fov;
        camera3.updateProjectionMatrix();
      }
      if (currentView) post.setFisheye(ofAll(L.fisheye, L.fisheyeHigh, L.fisheyeDeep) + atSpeed(L.speedBend, L.speedBendHigh));
    }
    // A landed combo's kick: strong speed lines fading over its second, and a short shake.
    const sinceBoost = elapsed - boostFx.at;
    const boostLines = sinceBoost < 1.2 ? (1 - sinceBoost / 1.2) * (0.5 + 0.5 * boostFx.k) : 0;
    post.setSpeedLines(Math.max(linesFx * L.speedLines + linesFxHigh * L.speedLinesHigh, boostLines), elapsed);
    if (sinceBoost < 0.35 && inRun && !photoing) {
      const amp = (1 - sinceBoost / 0.35) * (0.25 + 0.9 * boostFx.k);
      camera3.position.x += (Math.random() - 0.5) * amp;
      camera3.position.y += (Math.random() - 0.5) * amp;
      camera3.position.z += (Math.random() - 0.5) * amp;
    }
    camera3.updateMatrixWorld();
    if (painting) {
      painter.updateCamera();
      // Up under the highway the ceiling stays; flying above it, it goes.
      setCeilingVisible(camera3.position.y < CEILING_VIEW);
    }
    if (photoShifted) {
      photoShifted = false;
      camera3.clearViewOffset();
    }
    if (photoing) {
      placePhotoCamera();
      setCeilingVisible(camera3.position.y < CEILING_VIEW);
    }
    if (!filming) film.on = false;
    if (watching && (spectate.get().mode === "drone" || spectate.get().mode === "fixed")) {
      placeRigCamera(dtMs / 1000);
      setCeilingVisible(camera3.position.y < CEILING_VIEW);
    }

    if (menu) placeMenuCamera();

    updateSkater();
    // A picture for the dictionary may leave out people and graffiti.
    const hides = photo.hides;
    remotes.hidden = ghostSkaters.hidden = botSkaters.hidden = hides.others;
    painter.group.visible = !hides.graffiti && !diagFlag("nopaint");
    // Watching, or the menu's empty park: no skater of your own.
    const nobody = watching || (menu && menuView.stage() === "park");
    rig.root.visible = !nobody && (testRider !== null || (riderReady(riderKind) && !isUnseenRider(rig))) && !(photoing && photo.camera.view === "first") && !hides.me;
    board.visible = !nobody && !hides.me;
    // You, for the others (hidden on the start screen and while watching); then them.
    const shown = phase !== "intro" && !watching;
    const sg = sim.s.mode === "grind" ? sim.s.grind : null;
    const grindSound = !sg || sg.style === "stall" ? 0 : sg.style === "slide" ? 3 : onConcrete(sg.line) ? 2 : 1;
    const sound = { grind: grindSound, powerslide: wasPowerslide, stallConcrete: sg !== null && sg.style === "stall" && onConcrete(sg.line) } as const;
    if (lastPose && (shown || wasShown)) net.sendState(now, encodeState(rig.root, board, lastPose, shown, sound), shown !== wasShown);
    wasShown = shown;
    if (botTool && playing) {
      homeBots.here = { x: sim.s.x, y: sim.s.y, heading: sim.s.heading };
      const pose = lastPose;
      if (pose) homeBots.feed(now, () => encodeState(rig.root, board, pose, true, sound));
    }
    if (playing) {
      ghostRun.here = { x: sim.s.x, y: sim.s.y, heading: sim.s.heading };
      const pose = lastPose;
      if (pose) ghostRun.frame(now, () => encodeState(rig.root, board, pose, true, sound));
    }
    const ghostTags = ghostSkaters.update(ghostRun.players, now, elapsed);
    // The riders behind the home (once the park's up: they don't hold it back).
    const home = menu && menuView.stage() === "park" && menuView.ready();
    homeBots.tick(now, home, graphics.level() === "baja" ? 1 : LINES_PER_SPOT);
    botSkaters.update(homeBots.players, now, elapsed);
    const zombies = comp.zombies;
    const tags = remotes.update(net.players, now, elapsed).map((t) => (zombies.includes(t.id) ? { ...t, color: ZOMBIE_RED } : t));
    lastTags = tags;
    // The others' sounds, heard from your skater (or the camera's focus, watching) facing the way the camera looks.
    {
      const f = camera.focusPoint();
      const lx = watching ? f.x : sim.s.x;
      const ly = watching ? f.y : sim.s.y;
      const lz = watching ? f.z : sim.s.z;
      camera3.getWorldDirection(listenDir);
      sfx.setListener(lx, lz, ly, listenDir.x, listenDir.y, listenDir.z);
      remoteAudio.update(remotes.sounds, { x: lx, y: lz, z: ly });
    }
    spectate.setRiders(
      tags.map((t) => ({ id: t.id, name: t.name })),
      sesh.get().turn?.id ?? null,
    );
    {
      const v = comp.get();
      race.update({ on: (v.phase === "countdown" || v.phase === "live") && v.mode === "race" && v.in, pass: v.phase === "countdown" ? 0 : comp.racePass }, elapsed);
    }

    // The regulars: who you're next to; they turn to face you when you come over.
    if (playing) npc.update(s.x, s.y);
    else npc.close();
    // (someone to talk to goes first)
    podiumWall.visible = podiums.any;
    podiums.setNear(podiums.any && playing && !npc.get().near && Math.hypot(s.x - PODIUM_WALL.x, s.y - PODIUM_WALL.y) < PODIUM_RANGE);
    if (!playing) podiums.close();
    const toBoard = Math.hypot(s.x - SESH_BOARD.x, s.y - SESH_BOARD.y);
    if (playing) Object.assign(glossary.here, { x: s.x, y: s.y });
    seshBoard.setNear(!!seshSign && playing && !npc.get().near && !podiums.get().near && s.x > SESH_BOARD.x && toBoard < SESH_BOARD_RANGE);
    if (!playing) seshBoard.close();
    if (elapsed - seshNowAt > 30) {
      seshNowAt = elapsed;
      seshNow = nextSesh() === "ahora";
      seshSign?.refresh();
    }
    const npcView = npc.get();
    const npcTags = people.map((p) => {
      const near = npcView.near === p.def.id;
      const want = near && !p.rig.seated && !p.rig.still ? Math.atan2(s.y - p.def.y, s.x - p.def.x) : p.def.heading;
      p.facing += Math.atan2(Math.sin(want - p.facing), Math.cos(want - p.facing)) * Math.min(1, (dtMs / 1000) * 3);
      p.rig.root.rotation.y = -p.facing;
      p.rig.root.visible = !hides.others;
      if (p.rig.prop) p.rig.prop.visible = !hides.others;
      // (Diógenes moves every day: his spot comes from the date)
      p.rig.root.position.set(p.def.x, heightAt(p.def.x, p.def.y), p.def.y);
      if (p.rig.prop) {
        // On the floor where they stand (the fly's backpack, the rat's cans), turned to their resting heading.
        p.rig.prop.position.set(p.def.x, heightAt(p.def.x, p.def.y), p.def.y);
        p.rig.prop.rotation.y = -p.def.heading;
      }
      if (p.rig.seated) p.look += (watchFrom(s.x - p.def.x, s.y - p.def.y, p.def.heading) - p.look) * (1 - Math.exp((-dtMs / 1000) * 5));
      if (p.def.id === "christian") animateProfe(p.rig, elapsed, p.look, 0);
      else animateNpc(p.rig, elapsed, 0);
      const talkingHere = npcView.dialog?.npc === p.def.id || (npcView.shop && p.def.id === "christian");
      return {
        id: `npc:${p.def.id}`,
        npc: true,
        x: p.def.x,
        y: p.def.y,
        h: heightAt(p.def.x, p.def.y) + p.def.height,
        name: "",
        // Next to them: the bubble to tap (or E); otherwise "!" if they have something for you.
        // (the tutorial's next one has its own pin instead)
        // (the "!" only from close enough to matter, not through half the park's walls)
        chat: !playing || talkingHere ? null : near ? (p.def.id === "diogenes" ? DIOGENES_BUBBLE : forDevice(TO_TALK)) : npcView.hasQuest.includes(p.def.id) && npcView.tutor !== p.def.id && Math.hypot(s.x - p.def.x, s.y - p.def.y) < 220 ? "!" : null,
      };
    });
    if (podiums.get().near && !podiums.get().open) npcTags.push({ id: "npc:podium", npc: true, x: PODIUM_WALL.x, y: PODIUM_WALL.y, h: PODIUM_WALL.h + WALL_BUBBLE, name: "", chat: forDevice(TO_LOOK) });
    if (seshSign && playing && !seshBoard.get().open && !comp.playing && toBoard < SESH_BOARD_SEEN) {
      const chat = seshBoard.get().near ? forDevice(TO_LOOK) : seshNow ? "¡SESH AHORA!" : "!";
      // (the bare "!" not under the arrow to whoever you have to talk to: Christian's right behind it)
      if (chat !== "!" || !npcView.tutor) npcTags.push({ id: "npc:sesh", npc: true, x: SESH_BOARD.x, y: SESH_BOARD.y, h: heightAt(SESH_BOARD.x, SESH_BOARD.y) + SESH_BOARD.height, name: "", chat });
    }
    showMarkers(elapsed);
    takePodiumPhoto();
    lights.follow(s.x, s.z, s.y);
    if (diag) {
      renderer.info.autoReset = false;
      renderer.info.reset();
    }
    // Depth of field ("Alta" only): the park blurred behind the pause menu and the clip editor, and a soft
    // background while filming (only far behind, so what's coming up stays sharp to skate).
    {
      const dofOn = LEVELS[graphics.level()].dof && !diagFlag("nodof");
      const photoFocus = photoing ? focusDistance(photo.camera.focus) : null;
      const target = menu ? (menuView.stage() === "rider" ? 0.8 : 0) : photoing ? (photoFocus === null ? 0 : 0.9) : !dofOn ? 0 : phase === "paused" || reviewing ? 1 : clips.recording ? 0.7 : 0;
      const ease = Math.min(1, dtMs / 250);
      dofAmount += (target - dofAmount) * ease;
      if (target === 0 && dofAmount < 0.01) dofAmount = 0;
      if (target > 0) dofStrong = target >= 1;
      dofFocusAt.set(s.x, s.z + SKATER_HEIGHT * SKATER_SCALE * 0.5, s.y).applyMatrix4(camera3.matrixWorldInverse);
      const focus = Math.max(10, -dofFocusAt.z);
      post.dof = photoFocus !== null
        ? { amount: dofAmount, focus: photoFocus, sharpNear: photoFocus * 0.25, sharpFar: photoFocus * 0.35, fade: Math.max(40, photoFocus * 1.5) }
        : dofStrong
        ? { amount: dofAmount, focus, sharpNear: 25, sharpFar: 20, fade: 160 }
        : { amount: dofAmount, focus, sharpNear: focus, sharpFar: 120, fade: 400 };
    }
    // The world outside the park, blurred while you ride (so the eye stays on the park).
    {
      const on = LEVELS[graphics.level()].outsideBlur && !diagFlag("nodof") && !photoing && (phase === "playing" || phase === "watching" || phase === "paused");
      post.outside += ((on ? OUTSIDE_BLUR : 0) - post.outside) * Math.min(1, dtMs / 400);
      if (!on && post.outside < 0.01) post.outside = 0;
    }
    // The haze round it, in the sky's colour; closing in on you at the limit, and clearing once you're back in.
    post.haze.copy(fog.color);
    backIn = Math.max(0, backIn - dtMs / 1000);
    {
      const near = menu || watching || OUTSIDE <= 0 ? 0 : THREE.MathUtils.smoothstep(outsideBy(s.x, s.y), OUTSIDE * 0.7, OUTSIDE);
      post.veil = Math.max(near * 0.95, menu ? 0 : backIn / BACK_IN_S);
    }
    // Photo mode: the lens flare (photo-film.ts), eased toward where the light was last seen.
    if (photoing && photo.get().kind === "framing") updateFlare();
    else if (photo.flare) photo.flare = null;
    // The dictionary's shot: this one frame drawn bigger, so its window has the picture's full size.
    const shotRatio = Math.min(photo.shotRatio(viewW) ?? 0, SHOT_MAX_SIDE / Math.max(viewW, viewH));
    const sharpShot = shotRatio > pixelRatio;
    if (sharpShot) {
      renderer.setPixelRatio(shotRatio);
      post.resize(viewW, viewH, shotRatio);
      // (the ink as thick against the picture as on the screen)
      post.inkScale *= shotRatio / pixelRatio;
    }
    if (diagNoPost) {
      renderer.setRenderTarget(null);
      renderer.render(scene, camera3);
    } else post.render(renderer, scene, camera3, elapsed);
    menuView.drawn();
    if (diag && ++diagFrame % 30 === 0) {
      const c = camera3.position;
      const r = renderer.info.render;
      const size = renderer.getDrawingBufferSize(new THREE.Vector2());
      diagStatus(
        `skater ${s.x.toFixed(1)},${s.y.toFixed(1)},${s.z.toFixed(1)} h${s.heading.toFixed(2)} v${s.vx.toFixed(1)},${s.vy.toFixed(1)} lag${s.turnLag} yaw${camera.yaw.toFixed(2)} dt${dtMs.toFixed(1)} ${s.mode}${s.onFoot ? " foot" : ""} · cam ${c.x.toFixed(1)},${c.y.toFixed(1)},${c.z.toFixed(1)} fov ${camera3.fov.toFixed(0)} near ${camera3.near} far ${camera3.far} · calls ${r.calls} tris ${r.triangles} · buffer ${size.x}x${size.y} · programs ${renderer.info.programs?.length ?? "?"} · view ${cameraMode.get()}`,
      );
    }

    while (trail.length > 0 && elapsed - (trail[0]?.t ?? elapsed) > 0.35) trail.shift();
    const grindBalance = s.mode === "grind" && s.grind ? s.grind.balance : null;
    const manualBalance = s.mode === "ride" && s.manual ? s.manual.balance : null;
    // The speedometer: riding or in the air (not walking, bailing or watching), 1 = top push speed.
    const riding = shown && !s.onFoot && s.mode !== "bail";
    const speed = !riding ? null : (s.mode === "grind" && s.grind ? Math.abs(s.grind.speed) : Math.hypot(s.vx, s.vy)) / PHYS.pushTopSpeed;
    const ownChat = net.ownChat && net.ownChat.until > Date.now() && shown ? net.ownChat.text : null;
    overlay.update(
      dtMs / 1000,
      project,
      { x: s.x, y: s.y, z: s.z, name: SKATER_NAME, headHeight: SKATER_HEIGHT * SKATER_SCALE + STANDOFF, balance: grindBalance ?? manualBalance, chat: ownChat, speed },
      trail.map((p) => ({ x: p.x, y: p.y, age: elapsed - p.t })),
      // (/camara with the screen clean: not even the names)
      watching && spectate.clean() ? [] : [...tags, ...ghostTags, ...npcTags],
    );
    // Recording a clip: this frame, while the WebGL picture is still there to copy.
    if (clips.recording) clips.frame(canvas, overlay.canvas);
    // (after it: the chat is for the screen, not for the clip)
    overlay.bubbles();
    // Photo mode's flare: where the light is on this frame (as drawn), then the shutter.
    if (photoing && photo.get().kind === "framing") probeFlare();
    if (photo.wantsShot) photo.take(canvas);
    if (sharpShot) {
      renderer.setPixelRatio(pixelRatio);
      post.resize(viewW, viewH, pixelRatio);
    }
    // For HTML that follows the skater (the menu round them).
    if (anchors.watched) {
      anchors.set("skater", shown ? project(s.x, s.y, s.z + (SKATER_HEIGHT * SKATER_SCALE + STANDOFF) * 0.55) : null);
      // The quest's arrow: a pin over the spot when it's in view, an arrow at the edge pointing to it when not.
      const guideTo = (x: number, y: number, up: number): GuidePoint => {
        const h = heightAt(x, y) + up;
        const dist = Math.hypot(x - s.x, y - s.y) / 15;
        const p = project(x, y, h);
        const margin = 36;
        if (p && p.x > margin && p.x < viewW - margin && p.y > margin + 40 && p.y < viewH - margin) return { x: p.x, y: p.y, angle: 0, onScreen: true, dist };
        v.set(x, h, y).applyMatrix4(camera3.matrixWorldInverse);
        const angle = Math.atan2(v.x, -v.z);
        // (clear of the HUD, up top: the clock, the steps, the buttons)
        const ry = viewH / 2 - Math.max(70, viewH * 0.2);
        return { x: viewW / 2 + Math.sin(angle) * (viewW / 2 - 44), y: viewH / 2 - Math.cos(angle) * ry, angle, onScreen: false, dist };
      };
      // (a place asked for in the dictionary goes first, till you're there)
      const place = glossary.target();
      if (place && Math.hypot(place.x - s.x, place.y - s.y) < 45) glossary.go(null);
      const target = shown ? (glossary.target() ?? quests.target()) : null;
      questGuide.at = target ? guideTo(target.x, target.y, 10) : null;
      // The tutorial's, over who to talk to (not once you're next to them: their bubble says it).
      const tutor = shown && npcView.tutor && npcView.near !== npcView.tutor ? NPC_BY_ID.get(npcView.tutor) : undefined;
      tutorGuide.at = tutor ? guideTo(tutor.x, tutor.y, tutor.height + 5) : null;
      anchors.flush();
    }
  };
  raf = requestAnimationFrame(frame);
  // The park's up: the other riders now (your friends', the home's), each shown as its model comes in.
  void loadRiderModels();
  for (const def of NPCS) {
    if (npcReady(def.id)) continue;
    void loadNpcModel(def.id).then(() => {
      if (!disposed) people.push(settle(def));
    });
  }

  return {
    destroy() {
      disposed = true;
      cancelAnimationFrame(raf);
      if (tapTargets.pick === pickAt) tapTargets.pick = null;
      if (tapTargets.self === tapSelf) tapTargets.self = null;
      observer.disconnect();
      painter.dispose();
      remotes.dispose();
      botSkaters.dispose();
      ghostSkaters.dispose();
      wear.dispose();
      unsubscribeBoard();
      unsubscribeCheer();
      unsubscribeBoost();
      unsubscribeSesh();
      boardModel.dispose();
      unsubscribePrefs();
      unsubscribeModels();
      unsubscribeGraphics();
      unsubscribeOutfit();
      window.removeEventListener("sesh:teleport", onTeleport);
      window.removeEventListener("sesh:dump", onDump);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      canvas.removeEventListener("pointerdown", onWatchDown);
      window.removeEventListener("pointermove", onWatchMove);
      window.removeEventListener("pointerup", onWatchUp);
      window.removeEventListener("pointercancel", onWatchUp);
      window.removeEventListener("blur", onBlur);
      playfield.detach();
      document.removeEventListener("visibilitychange", onVisibility);
      sfx.silenceLoops();
      endAir();
      remoteAudio.clear();
      scene.traverse((object: THREE.Object3D) => {
        const mesh = object as THREE.Mesh;
        mesh.geometry?.dispose?.();
        const material = mesh.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(material)) material.forEach((m) => m.dispose());
        else material?.dispose?.();
      });
      podiums.stop();
      studio?.dispose();
      post.dispose();
      renderer.dispose();
      canvas.remove();
      overlay.destroy();
    },
  };
}

