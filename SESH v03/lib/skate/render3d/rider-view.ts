import * as THREE from "three";
import { controls } from "../input";
import { clamp } from "../math";
import { boardPose, horizontalSpeed, stallKind, type SkaterSim } from "../physics";
import { grindBoardTurn, grindFamily } from "../poses";
import { prefs } from "../prefs";
import { TRICKS } from "../tricks";
import { floorAt, floorSlope } from "../world";
import { ComicImpacts } from "./comic-impact";
import { Ragdoll, blendFromSnapshot, snapshotRig } from "./ragdoll";
import type { PoseState } from "./remote-skaters";
import { RIDER_SIZE } from "./rider-size";
import { updateShellOcclusion } from "./scenery";
import { WALK_STANDOFF, boardOffset, carryBoard, poseSkater, type SkaterRig } from "./skater3d";

/** The feet stand this far above the floor (board + wheels). */
export const BOARD_STANDOFF = 3;
/** Board size relative to its full 12-unit (80 cm) length. */
export const BOARD_SCALE = 0.85 * RIDER_SIZE;
/** The board's centre above the floor (model units): its wheels (bottom at -1.9) sink in just a little. */
const BOARD_RIDE = 1.8;
/** On a rail, ledge or coping the trucks sit on it (the axle at -1.3), as before. */
const BOARD_GRIND = 1.3;
/** Grinds (on the trucks, not a slide on the deck): a touch higher, the trucks resting on the edge, not sunk in it. */
const BOARD_TRUCKS = 1.8;
/** Seconds getting up takes, from where the fall left you back into the posture. */
const RAGDOLL_OUT_S = 0.35;
/** Seconds the landing posture takes to ease back into rolling. */
const LAND_S = 0.4;
/** Where the rider's feet go: on the deck, raised with the board. */
const deckStand = (ride: number) => BOARD_STANDOFF - 1.2 + (ride - BOARD_GRIND);
const UP = new THREE.Vector3(0, 1, 0);

export interface RiderView {
  /** When the rider last touched down (elapsed s): the landing posture eases out from there. */
  landedAt: number;
  /** This frame's pose, also sent to the other players. */
  readonly pose: PoseState | null;
  /** Your rider and board where the physics has them, in their posture (`shows`: false with nobody in the park). */
  update(elapsed: number, camera: THREE.Vector3, shows?: boolean): void;
}

/** Draws your own skater: postures, slopes, falls. The game's, and the one a park is tried with (park-test.ts). */
export function createRiderView(scene: THREE.Scene, sim: SkaterSim, on: { rig: () => SkaterRig; board: () => THREE.Object3D; dust: (x: number, y: number, z: number, count: number, power: number) => void }): RiderView {
  const shellFwd = new THREE.Vector3();
  const shellUp = new THREE.Vector3();
  const shellSide = new THREE.Vector3();
  const shellBasis = new THREE.Matrix4();
  const shellQuat = new THREE.Quaternion();
  // Rolling on a slope (a bowl's wall, the deep end, a quarter): the rider leans with the surface.
  // The tilt (world up onto the surface's up) is eased so grid seams don't twitch it.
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

  const update = (elapsed: number, camera: THREE.Vector3, shows = true) => {
    const s = sim.s;
    const rig = on.rig();
    const board = on.board();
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
    poseSkater(rig, input, s.onFoot ? WALK_STANDOFF * RIDER_SIZE : deckStand(ride) * BOARD_SCALE, RIDER_SIZE);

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
      carryBoard(board, s.x, s.y, s.z, s.heading, s.pushClock, RIDER_SIZE);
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
        on.dust(hit.at.x, hit.at.z, hit.at.y - 1.5, Math.round(8 + 10 * hit.strength), 0.8 + hit.strength);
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
    if (!shows) riderAt.copy(camera);
    else if (s.frame && !bailing) riderAt.set(s.x + s.frame.ux * 5, s.z + s.frame.uz * 5, s.y + s.frame.uy * 5);
    else riderAt.set(s.x, s.z + 5, s.y);
    // (on a shell's wall, over the rider is along its up, not the world's)
    if (s.frame && !bailing) riderUp.set(s.frame.ux, s.frame.uz, s.frame.uy);
    else riderUp.set(0, 1, 0);
    updateShellOcclusion(camera, riderAt, riderUp);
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

  return {
    get landedAt() {
      return landedAt;
    },
    set landedAt(at) {
      landedAt = at;
    },
    get pose() {
      return lastPose;
    },
    update,
  };
}
