import * as THREE from "three";
import { attachPlayfieldInput } from "../playfield-input";
import { sfx } from "../audio/sfx";
import { SESSION_SECONDS, SKATER_NAME } from "../constants";
import { cameraMode, type CameraMode } from "../camera-mode";
import { prefs, type TimeOfDay } from "../prefs";
// Saved physics test values (the sliders) apply from the start.
import "../tuning";
import { hud } from "../hud-store";
import { controls } from "../input";
import { clamp } from "../math";
import { SkaterSim, boardPose, horizontalSpeed, stallKind, type SkateEvent } from "../physics";
import { ComboTracker } from "../score";
import { session } from "../session";
import { heightAt, isSlow } from "../world";
import { Camera } from "../render/camera";
import { Overlay2D, WARN, type Projector } from "./overlay";
import { ATMOSPHERE, buildBars, buildGround, buildObstacles, buildParkLamps, buildScenery, setCeilingVisible, setShellsSeeThrough } from "./scenery";
import { buildSkater, poseSkater } from "./skater3d";
import { NO_INK_LAYER, ToonPost, addToonLights, toonMaterial } from "./toon";

const STEP = 1 / 120;
const MAX_STEPS = 8;
const LOOK_AHEAD_S = 0.22;
/** The feet stand this far above the floor (board + wheels). */
const BOARD_STANDOFF = 3;

export interface SkateEngine {
  destroy(): void;
}


/** Skater figure size (the park is in real scale; this keeps the rider small next to it). */
const SKATER_SCALE = 1;
/** Height of the top of the figure above the board, for the name tag. */
const SKATER_HEIGHT = 12.5;
/** Board size relative to its full 12-unit (80 cm) length. */
const BOARD_SCALE = 0.85;

/** One slab of the deck: the outline extruded to `thickness`, lying flat (x along the board, y up). */
function deckSlab(shape: THREE.Shape, thickness: number, material: THREE.Material): THREE.Mesh {
  const geo = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false, curveSegments: 10 });
  // Extruded along z: lay it down so the outline is in x-z and the thickness is y.
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, -thickness / 2, 0);
  return new THREE.Mesh(geo, material);
}

/** The skateboard as a real little 3D object, so flips, shuvs and manuals rotate it for real. */
function buildBoard(): THREE.Group {
  const board = new THREE.Group();
  const LENGTH = 12;
  const WIDTH = 3.4;
  const KICK = 0.38;
  const KICK_LEN = 2.4;
  // Double-sided: the nose is the tail mirrored.
  const grip = toonMaterial(0x34303e, { side: THREE.DoubleSide });
  const graphic = toonMaterial(0xf0662a, { side: THREE.DoubleSide });
  // Flat middle, plus nose and tail kicked up: three pieces, each with grip on top and the graphic below.
  const middleLen = LENGTH - KICK_LEN * 2;
  const middle = new THREE.Shape();
  middle.moveTo(-middleLen / 2, -WIDTH / 2);
  middle.lineTo(middleLen / 2, -WIDTH / 2);
  middle.lineTo(middleLen / 2, WIDTH / 2);
  middle.lineTo(-middleLen / 2, WIDTH / 2);
  middle.closePath();
  const addPiece = (shape: THREE.Shape, x: number, tilt: number) => {
    const piece = new THREE.Group();
    const top = deckSlab(shape, 0.3, grip);
    top.position.y = 0.2;
    const bottom = deckSlab(shape, 0.4, graphic);
    bottom.position.y = -0.15;
    piece.add(top, bottom);
    piece.position.x = x;
    piece.rotation.z = tilt;
    board.add(piece);
  };
  addPiece(middle, 0, 0);
  // Nose and tail: a rounded end, hinged where it meets the middle.
  const end = new THREE.Shape();
  const r = WIDTH / 2;
  end.moveTo(0, -r);
  end.lineTo(KICK_LEN - r, -r);
  end.absarc(KICK_LEN - r, 0, r, -Math.PI / 2, Math.PI / 2, false);
  end.lineTo(0, r);
  end.closePath();
  for (const side of [1, -1]) {
    const hinge = new THREE.Group();
    hinge.position.x = (side * middleLen) / 2;
    hinge.rotation.z = side * KICK;
    const piece = new THREE.Group();
    const top = deckSlab(end, 0.3, grip);
    top.position.y = 0.2;
    const bottom = deckSlab(end, 0.4, graphic);
    bottom.position.y = -0.15;
    piece.add(top, bottom);
    piece.scale.x = side;
    hinge.add(piece);
    board.add(hinge);
  }
  const wheel = toonMaterial(0xf8f0d0);
  const truck = toonMaterial(0xa8b0c8);
  for (const x of [-3.6, 3.6]) {
    const t = new THREE.Mesh(new THREE.BoxGeometry(1, 0.6, 3), truck);
    t.position.set(x, -0.65, 0);
    board.add(t);
    for (const z of [-1.4, 1.4]) {
      const w = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 0.9, 10), wheel);
      w.rotation.x = Math.PI / 2;
      w.position.set(x, -1.3, z);
      board.add(w);
    }
  }
  board.scale.setScalar(BOARD_SCALE);
  board.traverse((child: THREE.Object3D) => {
    child.castShadow = true;
  });
  return board;
}

/**
 * The 3D engine, toon version (v03): same game (physics, input, score, HUD,
 * sound), cel-shaded at full resolution with hard sun shadows and ink lines,
 * a 3D squirrel, and the high Ragnarena-style camera.
 */
export async function createSkateEngine3D(container: HTMLElement, fontFamily: string): Promise<SkateEngine> {
  // Keep the palette colours as written: no colour-space conversions.
  THREE.ColorManagement.enabled = false;
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  // Full resolution (capped so phones stay fluid): the toon look wants clean edges.
  const pixelRatio = Math.min(window.devicePixelRatio || 1, 1.75);
  renderer.setPixelRatio(pixelRatio);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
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
  scene.add(buildGround());
  scene.add(buildObstacles());
  scene.add(buildBars());
  scene.add(buildScenery());
  const lights = addToonLights(scene);
  const lamps = buildParkLamps();
  scene.add(lamps);
  const fog = scene.fog as THREE.Fog;
  const background = scene.background as THREE.Color;

  /** Morning (the default light), sunset (low warm sun) or night (dim moonlight, the park's lamps on). */
  const applyTime = (time: TimeOfDay) => {
    if (time === "atardecer") {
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

  let rig = buildSkater(prefs.get().character);
  scene.add(rig.root);
  let riderKind = prefs.get().character;
  applyTime(prefs.get().time);
  // Picks on the start screen: a new rider, a new light.
  const unsubscribePrefs = prefs.subscribe(() => {
    const p = prefs.get();
    if (p.character !== riderKind) {
      scene.remove(rig.root);
      rig = buildSkater(p.character);
      riderKind = p.character;
      scene.add(rig.root);
    }
    applyTime(p.time);
  });
  const board = buildBoard();
  board.rotation.order = "YXZ";
  scene.add(board);
  const camera = new Camera();
  const camera3 = new THREE.PerspectiveCamera(50, 1, 3, 4000);
  camera3.layers.enable(NO_INK_LAYER);
  const post = new ToonPost();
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
  const observer = new ResizeObserver(resize);
  observer.observe(container);

  const sim = new SkaterSim();
  const combo = new ComboTracker();
  // Dev-only test hook: put {"x","y","heading", ...} in <body data-sesh-teleport> and fire a "sesh:teleport"
  // event to move the skater (works from browser tooling that can't reach page globals).
  const onTeleport = () => {
    try {
      const data = JSON.parse(document.body.dataset.seshTeleport ?? "{}") as Partial<typeof sim.s>;
      Object.assign(sim.s, { vx: 0, vy: 0, vz: 0, mode: "ride" }, data);
      sim.s.z = data.z ?? heightAt(sim.s.x, sim.s.y);
      camera.snapYaw(sim.s.heading);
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
  let timeLeft = SESSION_SECONDS;
  let accumulator = 0;
  let elapsed = 0;

  // --- Keyboard ---------------------------------------------------------------
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.target instanceof HTMLElement && (event.target.tagName === "INPUT" || event.target.tagName === "TEXTAREA")) return;
    const phase = hud.getSnapshot().phase;
    if (event.code === "KeyR" && phase === "playing") {
      camera.recenter(sim.s.heading);
      return;
    }
    if (event.code === "KeyV" && !event.repeat) {
      cameraMode.toggle();
      return;
    }
    if (event.code === "Escape" || event.code === "KeyP") {
      if (phase === "playing") session.pause();
      else if (phase === "paused") session.resume();
      return;
    }
    if (phase !== "playing") return;
    if (event.repeat && event.code === "Space") {
      event.preventDefault();
      return;
    }
    if (controls.keyDown(event.code)) event.preventDefault();
  };
  const onKeyUp = (event: KeyboardEvent) => controls.keyUp(event.code);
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
  const playfield = attachPlayfieldInput(canvas, {
    playing: () => hud.getSnapshot().phase === "playing",
    now: () => elapsed,
    recenter: () => camera.recenter(sim.s.heading),
    unlock: () => sfx.unlock(),
  });
  const trail = playfield.trail;

  // --- Events -> audio, effects, score -----------------------------------------
  const handle = (event: SkateEvent) => {
    combo.handle(event);
    const s = sim.s;
    switch (event.type) {
      case "pop":
        sfx.play("pop");
        overlay.dust(s.x, s.y, s.z, 5, 0.7);
        break;
      case "trick":
        if (event.trick.roll !== 0 || event.trick.yaw !== 0) sfx.play("flip");
        overlay.label(event.trick.name, s.x, s.y, s.z);
        break;
      case "land":
        sfx.play("land");
        overlay.dust(s.x, s.y, s.z, event.hard ? 12 : 7, event.hard ? 1.4 : 1);
        if (event.spin) overlay.label(event.spin.name, s.x, s.y, s.z, WARN);
        if (event.hard) camera.shake();
        break;
      case "stance":
        sfx.play("select");
        overlay.label(`${event.switchStance ? "Switch" : "Regular"} · ${event.stance === "nollie" ? "Nollie" : "Ollie"}`, s.x, s.y, s.z);
        break;
      case "manualStart":
      case "grabStart":
        overlay.label(event.name, s.x, s.y, s.z, WARN);
        break;
      case "grindStart":
        sfx.play("grindIn");
        overlay.label(event.name, s.x, s.y, s.z, WARN);
        overlay.sparks(s.x, s.y, s.z, Math.cos(s.heading), Math.sin(s.heading), 10);
        break;
      case "bail":
        sfx.play("bail");
        post.hit(elapsed);
        camera.shake();
        overlay.dust(s.x, s.y, s.z, 14, 1.5);
        break;
      case "wallTap":
        sfx.play("hit");
        break;
      default:
        break;
    }
  };

  const resetRun = () => {
    sim.reset();
    camera.snapYaw(sim.s.heading);
    combo.reset();
    timeLeft = SESSION_SECONDS;
    accumulator = 0;
    controls.releaseAll();
    hud.update({ timeLeft: SESSION_SECONDS });
  };

  // World -> CSS pixels for the overlay (approximate near the edges: it ignores the fisheye).
  const v = new THREE.Vector3();
  const project: Projector = (x, y, h) => {
    v.set(x, h, y).applyMatrix4(camera3.matrixWorldInverse);
    if (v.z > -3) return null;
    const depth = -v.z;
    v.applyMatrix4(camera3.projectionMatrix);
    const scale = viewH / (2 * Math.tan((camera3.fov * Math.PI) / 360) * depth);
    return { x: ((v.x + 1) / 2) * viewW, y: ((1 - v.y) / 2) * viewH, scale };
  };

  const shellFwd = new THREE.Vector3();
  const shellUp = new THREE.Vector3();
  const shellSide = new THREE.Vector3();
  const shellBasis = new THREE.Matrix4();
  const shellQuat = new THREE.Quaternion();
  let bailStarted = 0;
  let wasBailing = false;

  const updateSkater = () => {
    const s = sim.s;
    const pose = boardPose(s);
    const stall = stallKind(s);
    const bailing = s.mode === "bail";
    if (bailing && !wasBailing) bailStarted = elapsed;
    wasBailing = bailing;

    poseSkater(
      rig,
      {
        x: s.x + Math.cos(s.heading) * pose.along,
        y: s.y + Math.sin(s.heading) * pose.along,
        z: s.z,
        heading: s.heading,
        // Goofy riders stand the other way round (mirrored), like riding switch for a regular.
        switchStance: s.switchStance !== prefs.goofy(),
        crouch: s.crouch,
        pushing: s.mode === "ride" && s.pushing && !s.manual,
        pushClock: s.pushClock,
        lean: s.mode === "ride" ? controls.steer() : 0,
        grabbing: s.grab !== null,
        airborne: s.mode === "air",
        bail: bailing ? elapsed - bailStarted : null,
        lift: stall === "invert" ? 0 : stall === "tail" ? pose.lift : pose.lift * 0.4,
        stall,
        speed: s.shell ? Math.hypot(s.vx, s.vy, s.vz) : horizontalSpeed(s),
        ticTac: s.mode === "ride" && s.ticTacNose,
        time: elapsed,
      },
      (BOARD_STANDOFF - 1.2) * BOARD_SCALE,
      SKATER_SCALE,
    );

    const ax = Math.cos(s.heading) * pose.along;
    const ay = Math.sin(s.heading) * pose.along;
    board.position.set(s.x + ax, s.z + 1.3 * BOARD_SCALE + pose.lift, s.y + ay);
    board.rotation.set(0, -pose.yaw, 0);
    // Roll around the board's long axis (kickflips): the deck's length runs along local x.
    board.rotateX(pose.roll);
    // Manuals: nose (local +x) up, or tail up for a nose manual.
    if (pose.pitch !== 0) board.rotateZ(pose.pitch * 0.32);
    if (bailing) {
      board.rotation.set(Math.PI, -s.heading, 0);
      board.position.y = s.z + 1;
    }
    // On a shell (the pipe, the cradle): stand on its wall, whichever way up that is.
    setShellsSeeThrough(s.shell !== null);
    if (s.frame && !bailing) {
      const f = s.frame;
      // World (x, y, h) is three (x, h, y).
      shellFwd.set(f.fx, f.fz, f.fy);
      shellUp.set(f.ux, f.uz, f.uy);
      shellSide.crossVectors(shellFwd, shellUp);
      shellBasis.makeBasis(shellFwd, shellUp, shellSide);
      shellQuat.setFromRotationMatrix(shellBasis);
      const lift = (BOARD_STANDOFF - 1.2) * BOARD_SCALE + pose.lift * 0.4;
      rig.root.quaternion.copy(shellQuat);
      rig.root.position.set(s.x + f.ux * lift, s.z + f.uz * lift, s.y + f.uy * lift);
      board.quaternion.copy(shellQuat);
      board.rotateX(pose.roll);
      const up = 1.3 * BOARD_SCALE + pose.lift;
      board.position.set(s.x + f.ux * up, s.z + f.uz * up, s.y + f.uy * up);
    }
  };

  let last = performance.now();
  let raf = 0;
  let currentView: CameraMode | null = null;
  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    const dtMs = Math.min(100, now - last);
    last = now;
    elapsed += dtMs / 1000;
    if (session.consumeReset()) resetRun();
    // Camera picked in the HUD: the high view, or the chase cam through a fisheye.
    const view = cameraMode.get();
    if (view !== currentView) {
      currentView = view;
      camera.setView(view);
      post.setFisheye(view === "seguir");
      setCeilingVisible(view === "seguir");
      resize();
    }

    const phase = hud.getSnapshot().phase;
    const playing = phase === "playing";
    if (phase !== "paused") {
      accumulator = Math.min(accumulator + dtMs / 1000, STEP * MAX_STEPS);
      while (accumulator >= STEP) {
        sim.step(STEP, playing);
        if (debugTrace) {
          const t = sim.s;
          debugTrace.push(`${(now / 1000).toFixed(2)} ${t.mode} ${t.x.toFixed(1)},${t.y.toFixed(1)},${t.z.toFixed(1)} v${t.vx.toFixed(0)},${t.vy.toFixed(0)},${(t.vz ?? 0).toFixed(0)} g${heightAt(t.x, t.y).toFixed(1)}`);
          if (debugTrace.length > 1200) debugTrace.splice(0, 200);
        }
        for (const event of sim.drain()) handle(event);
        combo.tick(STEP, sim.s.mode);
        accumulator -= STEP;
      }
    }

    const s = sim.s;
    if (playing) {
      timeLeft -= dtMs / 1000;
      if (timeLeft <= 0) {
        timeLeft = 0;
        combo.finish(s.mode);
        controls.releaseAll();
        sfx.silenceLoops();
        sfx.play("fanfare");
        hud.update({ phase: "over", timeLeft: 0 });
      } else {
        hud.update({ timeLeft: Math.ceil(timeLeft) });
      }
    }
    hud.update({
      grinding: playing && s.mode === "grind",
      manualing: playing && s.mode === "ride" && s.manual !== null,
      stance: s.stance,
      switchStance: s.switchStance,
    });

    if (playing) {
      const speed = horizontalSpeed(s);
      const rolling = s.mode === "ride" && speed > 8;
      sfx.setLoop("roll", rolling && !s.powerslide ? clamp(speed / 220, 0, 1) * (isSlow(s.x, s.y) ? 0.25 : 0.75) : 0);
      const grind = s.mode === "grind" ? s.grind : null;
      const powerslide = s.mode === "ride" && s.powerslide && speed > 10;
      sfx.setLoop("grind", grind && grind.style !== "slide" && grind.style !== "stall" ? 0.45 + clamp(grind.speed / 400, 0, 0.5) : 0);
      sfx.setLoop("slide", grind && grind.style === "slide" ? 0.5 + clamp(grind.speed / 400, 0, 0.5) : powerslide ? 0.3 + clamp(speed / 400, 0, 0.4) : 0);
      if (powerslide && Math.random() < 0.5) overlay.dust(s.x, s.y, s.z, 1, 0.5);
      if (grind && grind.style !== "stall" && Math.random() < clamp(grind.speed / 140, 0.25, 1)) {
        overlay.sparks(s.x, s.y, s.z, Math.cos(s.heading), Math.sin(s.heading), grind.style === "slide" ? 1 : 2);
      }
    }

    // Same chase-cam logic as the 2.5D engine, fed into a real perspective camera.
    camera.update(dtMs);
    camera.steer(s.vx, s.vy, s.mode === "air", s.mode === "bail" || (s.mode === "air" && s.vert));
    camera.follow(s.x + s.vx * LOOK_AHEAD_S, s.y + s.vy * LOOK_AHEAD_S, s.z, s.mode === "air" || s.mode === "bail");
    const eye = camera.eye();
    const focus = camera.focusPoint();
    // High camera: it looks down over the fence, so it needs no pulling in near the walls.
    camera3.position.set(eye.x, eye.z, eye.y);
    camera3.lookAt(focus.x, focus.z, focus.y);
    camera3.updateMatrixWorld();

    updateSkater();
    lights.follow(s.x, s.z, s.y);
    post.render(renderer, scene, camera3, elapsed);

    while (trail.length > 0 && elapsed - (trail[0]?.t ?? elapsed) > 0.35) trail.shift();
    const grindBalance = s.mode === "grind" && s.grind && s.grind.style !== "stall" ? s.grind.balance : null;
    const manualBalance = s.mode === "ride" && s.manual ? s.manual.balance : null;
    overlay.update(
      dtMs / 1000,
      project,
      { x: s.x, y: s.y, z: s.z, name: SKATER_NAME, headHeight: SKATER_HEIGHT * SKATER_SCALE + BOARD_STANDOFF, balance: grindBalance ?? manualBalance },
      trail.map((p) => ({ x: p.x, y: p.y, age: elapsed - p.t })),
    );
  };
  raf = requestAnimationFrame(frame);

  return {
    destroy() {
      cancelAnimationFrame(raf);
      observer.disconnect();
      unsubscribePrefs();
      window.removeEventListener("sesh:teleport", onTeleport);
      window.removeEventListener("sesh:dump", onDump);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      playfield.detach();
      document.removeEventListener("visibilitychange", onVisibility);
      sfx.silenceLoops();
      scene.traverse((object: THREE.Object3D) => {
        const mesh = object as THREE.Mesh;
        mesh.geometry?.dispose?.();
        const material = mesh.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(material)) material.forEach((m) => m.dispose());
        else material?.dispose?.();
      });
      post.dispose();
      renderer.dispose();
      canvas.remove();
      overlay.destroy();
    },
  };
}

