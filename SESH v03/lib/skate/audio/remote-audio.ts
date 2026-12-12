import { airWhir, sfx, type SampleLoopName } from "./sfx";

/**
 * Other players' sounds, heard from where they are in the park: each nearby
 * player gets a panner, their wheels, grinds and slides loop under it, and
 * pops, landings, pushes and falls play as their state changes (the states
 * come ~12 a second and are shown a little in the past, so this follows the
 * same interpolated view the screen does).
 */

/** What a remote player is doing this frame (three.js coordinates). */
export interface RemoteSound {
  id: string;
  x: number;
  y: number;
  z: number;
  speed: number;
  airborne: boolean;
  walking: boolean;
  pushing: boolean;
  bailing: boolean;
  /** 0 none, 1 grinding metal, 2 grinding concrete, 3 sliding. */
  grind: 0 | 1 | 2 | 3;
  /** A stall on a coping or edge (axle, tail, nose, rock, invert), and whether that's concrete. */
  stall: string | null;
  stallConcrete: boolean;
  powerslide: boolean;
}

/** Heard within this far (units; 15 = 1 m); beyond, their voice is let go. */
const HEAR = 600;
/** Only the nearest few get sound (each is a handful of audio nodes). */
const MAX_VOICES = 6;
/** Remote players a touch under your own board. */
const REMOTE_GAIN = 0.8;

interface Voice {
  panner: PannerNode;
  loops: Partial<Record<SampleLoopName, { gain: GainNode; source: AudioBufferSourceNode }>>;
  last: RemoteSound | null;
  stopAir: (() => void) | null;
}

const LOOPS = ["roll", "grindMetal", "grindConcrete", "slide"] as const satisfies readonly SampleLoopName[];
type SkateLoop = (typeof LOOPS)[number];

class RemoteAudio {
  private voices = new Map<string, Voice>();

  /** Each frame: everyone visible, and where you hear from. */
  update(players: RemoteSound[], listener: { x: number; y: number; z: number }): void {
    const near = players
      .map((p) => ({ p, d: Math.hypot(p.x - listener.x, p.y - listener.y, p.z - listener.z) }))
      .filter((n) => n.d < HEAR)
      .sort((a, b) => a.d - b.d)
      .slice(0, MAX_VOICES)
      .map((n) => n.p);
    const keep = new Set(near.map((p) => p.id));
    for (const id of [...this.voices.keys()]) if (!keep.has(id)) this.drop(id);
    for (const p of near) {
      let v = this.voices.get(p.id);
      if (!v) {
        const panner = sfx.spatialOut();
        if (!panner) continue;
        v = { panner, loops: {}, last: null, stopAir: null };
        this.voices.set(p.id, v);
      }
      this.drive(v, p);
    }
  }

  private drive(v: Voice, p: RemoteSound): void {
    const pn = v.panner;
    if (pn.positionX) {
      pn.positionX.value = p.x;
      pn.positionY.value = p.y;
      pn.positionZ.value = p.z;
    } else (pn as unknown as { setPosition(x: number, y: number, z: number): void }).setPosition(p.x, p.y, p.z);

    const was = v.last;
    v.last = p;
    const onBoard = !p.walking;
    const rollK = Math.min(1, p.speed / 200);
    const rolling = onBoard && !p.airborne && !p.bailing && p.grind === 0 && p.speed > 8;
    const grindLevel = 0.6 + Math.min(0.5, p.speed / 400);
    const grindRate = 0.85 + 0.3 * Math.min(1, p.speed / 300);
    const levels: Record<SkateLoop, [number, number]> = {
      roll: [rolling ? (0.25 + 0.75 * rollK) * (p.powerslide ? 0.4 : 1) : 0, 0.8 + 0.45 * rollK],
      grindMetal: [p.grind === 1 ? grindLevel : 0, grindRate],
      grindConcrete: [p.grind === 2 ? grindLevel : 0, grindRate],
      slide: [p.grind === 3 ? grindLevel : 0, grindRate],
    };
    for (const name of LOOPS) {
      const [level, rate] = levels[name];
      let loop = v.loops[name];
      if (!loop && level > 0) loop = v.loops[name] = sfx.makeLoop(name, pn) ?? undefined;
      if (loop) sfx.driveLoop(name, loop, level * REMOTE_GAIN, rate);
    }

    if (!was || !onBoard) {
      if (!onBoard) this.endAir(v);
      return;
    }
    const play = (name: Parameters<typeof sfx.playSample>[0], gain = 1) => sfx.playSample(name, { gain: gain * REMOTE_GAIN }, pn);
    if (p.airborne && !was.airborne && p.grind === 0) {
      play("pop");
      this.endAir(v);
      const whir = airWhir(p.speed);
      if (whir) v.stopAir = sfx.playSample("air", { rate: whir.rate, gain: whir.gain * REMOTE_GAIN }, pn);
    } else if (!p.airborne && was.airborne) {
      this.endAir(v);
      if (!p.bailing && p.grind === 0) play("land");
    }
    if (p.grind !== 0 && was.grind === 0) {
      this.endAir(v);
      play(p.grind === 3 ? "slideIn" : p.grind === 2 ? "concreteIn" : "grindIn");
    } else if (p.grind === 0 && was.grind === 2) play("concreteOut");
    // Into a stall: the trucks (or tail) hitting the edge; an invert's wheels spin up top.
    if (p.stall && !was.stall) {
      this.endAir(v);
      play(p.stallConcrete ? "concreteIn" : "grindIn");
      if (p.stall === "invert") v.stopAir = play("air");
    } else if (!p.stall && was.stall === "invert") this.endAir(v);
    if (p.powerslide && !was.powerslide) play("revert", 0.7 + 0.5 * rollK);
    if (p.bailing && !was.bailing) {
      this.endAir(v);
      play("bail");
    } else if (!p.bailing && was.bailing) this.endAir(v);
    if (p.pushing && !was.pushing && !p.airborne) play("push");
  }

  private endAir(v: Voice): void {
    v.stopAir?.();
    v.stopAir = null;
  }

  private drop(id: string): void {
    const v = this.voices.get(id);
    if (!v) return;
    this.voices.delete(id);
    this.endAir(v);
    for (const loop of Object.values(v.loops)) {
      if (!loop) continue;
      loop.gain.gain.setTargetAtTime(0, loop.gain.context.currentTime, 0.05);
      try {
        loop.source.stop(loop.gain.context.currentTime + 0.3);
      } catch {
        // Already stopped.
      }
    }
    setTimeout(() => v.panner.disconnect(), 400);
  }

  /** Everyone quiet (leaving the park, pause). */
  clear(): void {
    for (const id of [...this.voices.keys()]) this.drop(id);
  }
}

export const remoteAudio = new RemoteAudio();
