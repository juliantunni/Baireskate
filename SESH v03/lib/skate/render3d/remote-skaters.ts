import { champion } from "../../legacy/champion";
import * as THREE from "three";
import { DEFAULT_BOARD } from "../../legacy/types";
import type { RemotePlayer } from "../../multiplayer/net";
import { GRAB_NAMES, GRIND_FAMILIES, TRICK_IDS } from "../poses";
import type { RemoteSound } from "../audio/remote-audio";
import { buildBoardModel, type BoardModel } from "./board-model";
import { buildSkater, isUnseenRider, poseSkater, riderBuilt, type SkaterPoseInput, type SkaterRig } from "./skater3d";
import { applyOutfit } from "./outfit3d";
import { riderReady } from "./rider-models";
import { decodeOutfit } from "../../outfit/types";

/**
 * Other players in the park: each one's rider and board, placed from the
 * states they send (~12 a second) and smoothed by showing them a little in the
 * past, between the two states around that moment.
 *
 * A state is the rider's and board's final transforms (so slopes, the pipe's
 * walls and bails come out exactly as they look for that player) plus the few
 * pose values the limbs need.
 */

const STALLS: SkaterPoseInput["stall"][] = [null, "axle", "tail", "nose", "rock", "invert", "disaster", "blunt", "noseblunt"];
const FLAG = { pushing: 1, grabbing: 2, airborne: 4, switchStance: 8, ticTac: 16, visible: 32, walking: 64 } as const;
/** What the board is grinding, for the others' sound (two bits; older clients send 0). */
const GRIND_SHIFT = 7;
const GRIND_MASK = 3 << GRIND_SHIFT;
/** Powersliding, and a stall's spot is concrete (gradas, the deep end): for the others' sound. */
const POWERSLIDE = 1 << 9;
const STALL_CONCRETE = 1 << 10;
/** In a manual (tail or nose), and in a flip or a shove-it (how far into it: the state's slot 22). */
const MANUAL = 1 << 11;
const NOSE_MANUAL = 1 << 12;
const TRICK_FLIP = 1 << 13;

/** Shown this far in the past, so there's nearly always a state on each side. */
const DELAY_MS = 130;
/** Further apart than this between two states: a teleport, no gliding across the park. */
const SNAP = 60;
/** No states for this long: gone quiet (closed tab, lost signal), hidden. */
const STALE_MS = 12_000;

export type PoseState = Omit<SkaterPoseInput, "x" | "y" | "z" | "heading" | "time">;

const r2 = (v: number) => Math.round(v * 100) / 100;
const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** Your state for the others: rider and board transforms, then the pose. */
export function encodeState(
  root: THREE.Object3D,
  board: THREE.Object3D,
  pose: PoseState,
  visible: boolean,
  sound: { grind: RemoteSound["grind"]; powerslide: boolean; stallConcrete: boolean } = { grind: 0, powerslide: false, stallConcrete: false },
): number[] {
  const flags =
    (sound.grind << GRIND_SHIFT) |
    (sound.powerslide ? POWERSLIDE : 0) |
    (sound.stallConcrete ? STALL_CONCRETE : 0) |
    (pose.pushing ? FLAG.pushing : 0) |
    (pose.grabbing ? FLAG.grabbing : 0) |
    (pose.airborne ? FLAG.airborne : 0) |
    (pose.switchStance ? FLAG.switchStance : 0) |
    (pose.ticTac ? FLAG.ticTac : 0) |
    (pose.walking ? FLAG.walking : 0) |
    (visible ? FLAG.visible : 0) |
    (pose.manual === "tail" ? MANUAL : pose.manual === "nose" ? NOSE_MANUAL : 0) |
    (pose.trick ? TRICK_FLIP : 0);
  const { position: rp, quaternion: rq } = root;
  const { position: bp, quaternion: bq } = board;
  return [
    r2(rp.x), r2(rp.y), r2(rp.z), r3(rq.x), r3(rq.y), r3(rq.z), r3(rq.w),
    r2(bp.x), r2(bp.y), r2(bp.z), r3(bq.x), r3(bq.y), r3(bq.z), r3(bq.w),
    r2(pose.crouch), r2(pose.lean), r2(pose.pushClock), flags, Math.max(0, STALLS.indexOf(pose.stall)), r2(pose.lift), r2(pose.speed), pose.bail === null ? -1 : r2(pose.bail),
    pose.trick ? r2(pose.trick.t) : 0,
    r2(pose.landing ?? 0),
    pose.trick ? TRICK_IDS.indexOf(pose.trick.id) : -1,
    pose.grind ? GRIND_FAMILIES.indexOf(pose.grind) : -1,
    pose.grabName ? GRAB_NAMES.indexOf(pose.grabName) : -1,
    // (slot 27, added later: a turning grind's FS posture; older players don't send it, so BS)
    pose.grindFS ? 1 : 0,
  ];
}

interface Remote {
  rig: SkaterRig;
  board: BoardModel;
  lookRev: number;
  /** How far in the past it's shown (ms): longer for riders whose states come less often. */
  delay: number;
}

/** (scratch, for the heading) */
const facing = new THREE.Vector3();

export interface RemoteTag {
  /** The player's id in the live room (to challenge them). */
  id: string;
  x: number;
  y: number;
  h: number;
  name: string;
  chat: string | null;
  lvl: number;
  color?: string;
  /** Last month's champion (a crown by the name). */
  champ?: boolean;
  /** The way they face (radians, like the sim's heading): for /camara's player's view. */
  heading?: number;
}

const qa = new THREE.Quaternion();
const qb = new THREE.Quaternion();

const GHOST_OPACITY = 0.45;
/** A ghost's look: its own copies of the materials, see-through (the originals are shared with everyone). */
function seeThrough(root: THREE.Object3D): void {
  const copies = new Map<THREE.Material, THREE.Material>();
  const copy = (m: THREE.Material) => {
    let c = copies.get(m);
    if (!c) {
      c = m.clone();
      c.transparent = true;
      c.opacity = m.opacity * GHOST_OPACITY;
      copies.set(m, c);
    }
    return c;
  };
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.material = Array.isArray(o.material) ? o.material.map(copy) : copy(o.material);
    o.castShadow = false;
  });
}

export class RemoteSkaters {
  private readonly remotes = new Map<string, Remote>();
  /** This frame's sound state of everyone shown (see remote-audio). */
  readonly sounds: RemoteSound[] = [];
  /** Out of sight for now, though still followed (a picture without them). */
  hidden = false;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly opts: { skaterScale: number; boardScale: number; headHeight: number; ghost?: boolean },
  ) {}

  private build(player: RemotePlayer): Remote {
    const rig = buildSkater(player.char);
    applyOutfit(rig, player.char, decodeOutfit(player.fit));
    const board = buildBoardModel({ ...DEFAULT_BOARD, ...player.board, top: player.drawings?.top ?? null, bottom: player.drawings?.bottom ?? null });
    board.group.scale.setScalar(this.opts.boardScale);
    if (this.opts.ghost) for (const o of [rig.root, board.group]) seeThrough(o);
    this.scene.add(rig.root, board.group);
    return { rig, board, lookRev: player.lookRev, delay: DELAY_MS };
  }

  private remove(id: string): void {
    const r = this.remotes.get(id);
    if (!r) return;
    this.scene.remove(r.rig.root, r.board.group);
    r.board.dispose();
    this.remotes.delete(id);
  }

  /** Places everyone for this frame; returns their name tags (and chat lines) for the overlay. */
  update(players: ReadonlyMap<string, RemotePlayer>, now: number, time: number): RemoteTag[] {
    for (const id of this.remotes.keys()) if (!players.has(id)) this.remove(id);
    const tags: RemoteTag[] = [];
    this.sounds.length = 0;
    const wall = Date.now();
    for (const player of players.values()) {
      let r = this.remotes.get(player.id);
      // (built before their model was in: again, now that it is)
      if (r && (r.lookRev !== player.lookRev || (isUnseenRider(r.rig) && riderBuilt(player.char)))) {
        this.remove(player.id);
        r = undefined;
      }
      // (its model's still on its way, just after the park opens: they show up with it)
      if (!r && !riderReady(player.char)) continue;
      r ??= this.build(player);
      this.remotes.set(player.id, r);

      const samples = player.samples;
      const latest = samples.at(-1);
      const shown = latest !== undefined && ((latest.p[17] ?? 0) & FLAG.visible) !== 0 && now - latest.at < STALE_MS;
      r.rig.root.visible = shown && !this.hidden && !isUnseenRider(r.rig);
      r.board.group.visible = shown && !this.hidden;
      if (!shown || !latest) continue;

      // The two states around (now - delay). Riders far away come fewer times a second (the live server
      // sends them less): shown a little further in the past, so they still glide.
      const n = Math.min(samples.length - 1, 4);
      const gap = n > 0 ? (latest.at - (samples[samples.length - 1 - n]?.at ?? latest.at)) / n : 0;
      // (a rider standing still is only repeated every few seconds: that isn't a slow stream)
      if (gap < 600) r.delay += (Math.max(DELAY_MS, gap * 1.25 + 40) - r.delay) * 0.05;
      const t = now - r.delay;
      let i = samples.length - 1;
      while (i > 0 && (samples[i]?.at ?? 0) > t) i -= 1;
      const a = samples[i] ?? latest;
      const b = samples[i + 1] ?? a;
      const far = Math.hypot((b.p[0] ?? 0) - (a.p[0] ?? 0), (b.p[1] ?? 0) - (a.p[1] ?? 0), (b.p[2] ?? 0) - (a.p[2] ?? 0)) > SNAP;
      const k = a === b || far ? (far ? 1 : 0) : THREE.MathUtils.clamp((t - a.at) / Math.max(1, b.at - a.at), 0, 1);
      const pa = a.p;
      const pb = b.p;
      const lerp = (n: number) => (pa[n] ?? 0) + ((pb[n] ?? 0) - (pa[n] ?? 0)) * k;
      const near = k < 0.5 ? pa : pb;
      const flags = near[17] ?? 0;
      const bail = near[21] ?? -1;

      poseSkater(
        r.rig,
        {
          x: 0,
          y: 0,
          z: 0,
          heading: 0,
          switchStance: (flags & FLAG.switchStance) !== 0,
          crouch: lerp(14),
          lean: lerp(15),
          pushClock: lerp(16),
          pushing: (flags & FLAG.pushing) !== 0,
          grabbing: (flags & FLAG.grabbing) !== 0,
          airborne: (flags & FLAG.airborne) !== 0,
          ticTac: (flags & FLAG.ticTac) !== 0,
          walking: (flags & FLAG.walking) !== 0,
          stall: STALLS[near[18] ?? 0] ?? null,
          lift: lerp(19),
          speed: lerp(20),
          bail: bail < 0 ? null : bail,
          landing: lerp(23),
          grind: GRIND_FAMILIES[near[25] ?? -1] ?? null,
          grindFS: near[27] === 1,
          grabName: GRAB_NAMES[near[26] ?? -1] ?? null,
          manual: flags & MANUAL ? "tail" : flags & NOSE_MANUAL ? "nose" : null,
          trick: flags & TRICK_FLIP && TRICK_IDS[near[24] ?? -1] ? { id: TRICK_IDS[near[24]!]!, t: lerp(22) } : null,
          time,
        },
        0,
        this.opts.skaterScale,
      );
      // Then where they really are (the pose above only bends the limbs).
      r.rig.root.position.set(lerp(0), lerp(1), lerp(2));
      qa.set(pa[3] ?? 0, pa[4] ?? 0, pa[5] ?? 0, pa[6] ?? 1).normalize();
      qb.set(pb[3] ?? 0, pb[4] ?? 0, pb[5] ?? 0, pb[6] ?? 1).normalize();
      r.rig.root.quaternion.slerpQuaternions(qa, qb, k);
      r.board.group.position.set(lerp(7), lerp(8), lerp(9));
      qa.set(pa[10] ?? 0, pa[11] ?? 0, pa[12] ?? 0, pa[13] ?? 1).normalize();
      qb.set(pb[10] ?? 0, pb[11] ?? 0, pb[12] ?? 0, pb[13] ?? 1).normalize();
      r.board.group.quaternion.slerpQuaternions(qa, qb, k);

      // World (x, y, h) is three (x, h, y).
      const root = r.rig.root.position;
      const bp = r.board.group.position;
      this.sounds.push({
        id: player.id,
        x: bp.x,
        y: bp.y,
        z: bp.z,
        speed: lerp(20),
        airborne: (flags & FLAG.airborne) !== 0,
        walking: (flags & FLAG.walking) !== 0,
        pushing: (flags & FLAG.pushing) !== 0,
        bailing: bail >= 0,
        grind: ((flags & GRIND_MASK) >> GRIND_SHIFT) as RemoteSound["grind"],
        stall: STALLS[near[18] ?? 0] ?? null,
        stallConcrete: (flags & STALL_CONCRETE) !== 0,
        powerslide: (flags & POWERSLIDE) !== 0,
      });
      tags.push({
        id: player.id,
        x: root.x,
        y: root.z,
        h: root.y + this.opts.headHeight,
        name: player.name || "Skater",
        chat: player.chat && player.chat.until > wall ? player.chat.text : null,
        lvl: player.lvl,
        champ: !!player.tag && player.tag === champion.tag(),
        heading: Math.atan2(facing.set(1, 0, 0).applyQuaternion(r.rig.root.quaternion).z, facing.x),
      });
    }
    return tags;
  }

  dispose(): void {
    for (const id of [...this.remotes.keys()]) this.remove(id);
  }
}
