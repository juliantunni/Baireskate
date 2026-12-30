/**
 * The game's sound on WebAudio: Julián's recordings at the park (public/audio/skate), played as
 * one-shots (random take, pitch nudged) and loops that follow the simulation, over the park ambience.
 */
// --- Recorded samples (Julián's takes at the park, public/audio/skate) -------------------------

/** One-shots: a few takes each, one picked at random (never the same twice running), pitch nudged a little. */
export type SampleName = "pop" | "land" | "bail" | "grindIn" | "concreteIn" | "concreteOut" | "slideIn" | "revert" | "air" | "graffitiMode" | "sprayOut" | "wooo" | "whistle" | "clap" | "boardClap" | "achievement" | "questCheck" | "questDone" | "emptyCan" | "bodyHit" | "landClean" | "comboDone";
const SAMPLES: Record<SampleName, { files: string[]; gain: number; jitter: number }> = {
  pop: { files: ["pop_1", "pop_2"], gain: 0.9, jitter: 0.06 },
  land: { files: ["land_1", "land_2"], gain: 1, jitter: 0.06 },
  // Waiting for Julián's recordings (silent until their files are listed here): over `land` when a trick
  // lands straight, and closing a combo of two tricks or more, too small for the crew's cheer.
  landClean: { files: [], gain: 0.7, jitter: 0.03 },
  comboDone: { files: [], gain: 0.7, jitter: 0.03 },
  bail: { files: ["bail_tabla_1", "bail_tabla_2"], gain: 1, jitter: 0.05 },
  // The skater hitting the floor, under the board's clatter.
  bodyHit: { files: ["golpe_1", "golpe_2", "golpe_3"], gain: 0.8, jitter: 0.06 },
  grindIn: { files: ["grind_metal_in_1", "grind_metal_in_2"], gain: 0.85, jitter: 0.05 },
  // Concrete edges (gradas, the deep end's pool coping).
  concreteIn: { files: ["grind_gradas_in"], gain: 0.85, jitter: 0.07 },
  concreteOut: { files: ["grind_gradas_out"], gain: 0.8, jitter: 0.07 },
  // Graffiti: opening the mode, and a can running dry.
  graffitiMode: { files: ["modo_graffiti"], gain: 1, jitter: 0 },
  sprayOut: { files: ["aerosol_out"], gain: 0.8, jitter: 0.05 },
  // Shaken after the last sputter: the empty can's rattle.
  emptyCan: { files: ["lata_vacia"], gain: 0.7, jitter: 0.04 },
  // The crew's "wooooo" (see cheers.ts): several takes, pitch varied, under the mix.
  wooo: { files: ["woo1", "woo2", "woo3", "woo4", "woo5", "woo6"], gain: 0.55, jitter: 0.06 },
  whistle: { files: ["chiflido1", "chiflido2", "chiflido3", "chiflido4"], gain: 0.4, jitter: 0.05 },
  clap: { files: ["clap1", "clap2", "clap3", "clap4", "clap5"], gain: 0.4, jitter: 0.04 },
  // Boards slapped on the ground: the skaters' applause.
  boardClap: { files: ["tablaclap1", "tablaclap2", "tablaclap3"], gain: 0.45, jitter: 0.05 },
  // An achievement: one quick "wiki-wik" scratch of a crew "wooo" on a worn record, a beat dropping in and
  // the applause; four takes at different pitches and grit, one at random.
  achievement: { files: ["logro_1", "logro_2", "logro_3", "logro_4"], gain: 0.75, jitter: 0 },
  // A mission's task done (crossed off the list): a bright "ting" with vibrato.
  questCheck: { files: ["yesh"], gain: 0.55, jitter: 0.02 },
  // The whole mission done ("Misión cumplida"): a bit louder.
  questDone: { files: ["mision_ok"], gain: 0.85, jitter: 0 },
  slideIn: { files: ["slide_in"], gain: 0.8, jitter: 0.08 },
  // One take, so a wide random pitch keeps it from sounding the same every slide.
  revert: { files: ["revert_1"], gain: 0.8, jitter: 0.16 },
  // Wheels spinning free in the air (it winds down by itself; cut on landing).
  // At the level it was recorded (the file is normalised): a small detail, not an effect.
  air: { files: ["ruedas_aire_1"], gain: 0.058, jitter: 0.04 },
};

/** Recorded loops; each file holds the loop twice, and plays from the middle of the first copy to the middle of the second (seamless whatever the decoder's padding). */
export type SampleLoopName = "roll" | "grindMetal" | "grindConcrete" | "slide" | "sprayFine" | "sprayMid";
const SAMPLE_LOOPS: Record<SampleLoopName, { file: string; period: number; gain: number }> = {
  roll: { file: "roll_1", period: 4.6, gain: 0.72 },
  grindMetal: { file: "grind_metal_loop", period: 4.2, gain: 0.9 },
  grindConcrete: { file: "grind_gradas_1", period: 5.4, gain: 0.8 },
  slide: { file: "slide_loop", period: 6.3, gain: 0.9 },
  // The spray while you paint: thin for the fine nozzle, fuller for the regular and fat caps.
  sprayFine: { file: "aerosol_fino_loop", period: 1.4, gain: 0.6 },
  sprayMid: { file: "aerosol_mediano_loop", period: 2.25, gain: 0.6 },
};
const SAMPLE_DIR = "/audio/skate/";
/**
 * The wheels' whir in the air goes with how fast the board was rolling: silent below AIR_MIN_SPEED
 * (a trick standing still or barely moving), lower and softer when slow. null: no whir.
 */
export function airWhir(speed: number): { rate: number; gain: number } | null {
  if (speed < AIR_MIN_SPEED) return null;
  const k = Math.min(1, (speed - AIR_MIN_SPEED) / 110);
  return { rate: 0.65 + 0.4 * k, gain: 0.45 + 0.55 * k };
}
const AIR_MIN_SPEED = 25;

/**
 * The rolling wheels by speed: from silent at a standstill, fading in over the first few metres a
 * second (so a quick push and stop barely sounds, and stopping fades straight out), deeper when slow.
 */
export function rollLevel(speed: number): number {
  const fadeIn = Math.min(1, Math.max(0, (speed - 2) / 45));
  return fadeIn * fadeIn * (3 - 2 * fadeIn) * (0.3 + 0.7 * Math.min(1, speed / 200));
}
export function rollRate(speed: number): number {
  return 0.7 + 0.55 * Math.min(1, speed / 200);
}
/** Other players' sounds: full level within this distance (units; 15 = 1 m). */
const SPATIAL_REF = 45;
/** All the recorded effects together (they're normalised to full scale; this sets them in the mix). */
const SAMPLE_BUS_GAIN = 1;

const MUTE_KEY = "sesh:sfx-muted";
// The player's own levels (pause menu), 0..1: effects + park, and music. Heard only; clips record at full level.
const SFX_VOLUME_KEY = "sesh:sfx-volume";
const MUSIC_VOLUME_KEY = "sesh:music-volume";
function storedLevel(key: string): number {
  const v = Number(window.localStorage.getItem(key) ?? "1");
  return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 1;
}
/** A slider's position to a gain: squared, so the low half isn't all near silence-or-loud. */
export const levelGain = (v: number): number => v * v;
/** Pause music (SeshPause), and how low the rest of the game goes under it. */
const PAUSE_URLS = ["/audio/pause-theme.ogg", "/audio/pause-theme.mp3"];
const PAUSE_PERIOD = 1388066 / 44100;
const PAUSE_MUSIC_GAIN = 0.9;
const PAUSE_DUCK = 0.2;
/** LAME's encoder delay (samples) at the start of an MP3. */
const MP3_PRIMING = 1105;

/** The first of these files the browser decodes (OGG where it can, MP3 otherwise). */
async function loadMusic(ctx: AudioContext, urls: string[]): Promise<AudioBuffer | null> {
  for (const url of urls) {
    try {
      const response = await fetch(url);
      if (!response.ok) continue;
      return await ctx.decodeAudioData(await response.arrayBuffer());
    } catch {
      // Not this one (Safari can't decode OGG on older versions): try the next.
    }
  }
  return null;
}
const AMBIENT_URL = "/audio/ambient.mp3";
/** Low on purpose: the park murmur sits under the board and trick sounds. */
const AMBIENT_GAIN = 0.5;
const MASTER_GAIN = 0.22;

class SfxEngine {
  private ctx: AudioContext | null = null;
  /** Effects at their level; feeds the mix. */
  private master: GainNode | null = null;
  /** Effects + ambience, before the mute: what a clip records, so clips keep their sound with the game muted. */
  private mix: GainNode | null = null;
  /** The mute: duck -> speakers. */
  private out: GainNode | null = null;
  /** Ducks the game under the pause music: mix -> duck -> volume -> out (clips record the mix, before it). */
  private duck: GainNode | null = null;
  /** The player's effects volume. */
  private sfxVol: GainNode | null = null;
  sfxLevel = 1;
  musicLevel = 1;
  private listeners = new Set<() => void>();
  muted = false;

  constructor() {
    if (typeof window === "undefined") return;
    this.muted = window.localStorage.getItem(MUTE_KEY) === "1";
    this.sfxLevel = storedLevel(SFX_VOLUME_KEY);
    this.musicLevel = storedLevel(MUSIC_VOLUME_KEY);
  }

  /** Browsers only allow audio after a user gesture; call from input handlers. */
  unlock(): void {
    if (typeof window === "undefined") return;
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      this.ctx = new Ctor();
      this.out = this.ctx.createGain();
      this.out.gain.value = this.muted ? 0 : 1;
      this.out.connect(this.ctx.destination);
      this.sfxVol = this.ctx.createGain();
      this.sfxVol.gain.value = levelGain(this.sfxLevel);
      this.sfxVol.connect(this.out);
      this.duck = this.ctx.createGain();
      this.duck.connect(this.sfxVol);
      this.mix = this.ctx.createGain();
      this.mix.connect(this.duck);
      this.master = this.ctx.createGain();
      this.master.gain.value = MASTER_GAIN;
      this.master.connect(this.mix);
      this.loadSamples(this.ctx);
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    window.localStorage.setItem(MUTE_KEY, muted ? "1" : "0");
    if (this.out) this.out.gain.value = muted ? 0 : 1;
    this.listeners.forEach((listener) => listener());
  }

  /** Effects and park volume, 0..1 (kept on this device). */
  setSfxVolume(level: number): void {
    this.sfxLevel = Math.max(0, Math.min(1, level));
    window.localStorage.setItem(SFX_VOLUME_KEY, String(this.sfxLevel));
    if (this.ctx && this.sfxVol) this.sfxVol.gain.setTargetAtTime(levelGain(this.sfxLevel), this.ctx.currentTime, 0.03);
    this.listeners.forEach((listener) => listener());
  }

  /** Music volume (menu and pause), 0..1 (kept on this device). */
  setMusicVolume(level: number): void {
    this.musicLevel = Math.max(0, Math.min(1, level));
    window.localStorage.setItem(MUSIC_VOLUME_KEY, String(this.musicLevel));
    if (this.ctx && this.pauseGain && this.pauseOn) this.pauseGain.gain.setTargetAtTime(PAUSE_MUSIC_GAIN * levelGain(this.musicLevel), this.ctx.currentTime, 0.03);
    this.listeners.forEach((listener) => listener());
  }

  sfxVolume = (): number => this.sfxLevel;
  musicVolume = (): number => this.musicLevel;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** The game's sound as a stream (effects and ambience), for recording a clip; null without audio. */
  private tap: MediaStreamAudioDestinationNode | null = null;
  recordingStream(): MediaStream | null {
    this.unlock();
    const ctx = this.ctx;
    if (!ctx || !this.mix || typeof ctx.createMediaStreamDestination !== "function") return null;
    if (!this.tap) {
      this.tap = ctx.createMediaStreamDestination();
      this.mix.connect(this.tap);
    }
    return this.tap.stream;
  }

  stopRecordingStream(): void {
    if (!this.tap) return;
    try {
      this.mix?.disconnect(this.tap);
    } catch {
      // Already apart.
    }
    this.tap = null;
  }

  isMuted = (): boolean => this.muted;

  // Ambient park recording: a quiet bed under the effects, on its own gain so the sfx stay on top.
  private ambientGain: GainNode | null = null;
  private ambientSource: AudioBufferSourceNode | null = null;
  private ambientLoading = false;
  private ambientOn = false;

  // --- Pause music -----------------------------------------------------------
  // SeshPause on a loop while the game is paused, with the park and the effects ducked under it.
  // Played through WebAudio (not an <audio>): iPhones ignore an audio element's volume, so no fades there.

  private pauseGain: GainNode | null = null;
  private pauseSource: AudioBufferSourceNode | null = null;
  private pauseBuffer: Promise<AudioBuffer | null> | null = null;
  private pauseOn = false;

  private reviewOn = false;

  /** Watching a clip you just filmed: the park and the effects go quiet so you hear the clip alone. */
  setClipReview(on: boolean): void {
    if (this.reviewOn === on) return;
    this.reviewOn = on;
    this.applyDuck(on ? 0.08 : 0.3);
  }

  private applyDuck(ease: number): void {
    if (!this.ctx || !this.duck) return;
    const level = this.reviewOn ? 0 : this.pauseOn ? PAUSE_DUCK : 1;
    this.duck.gain.setTargetAtTime(level, this.ctx.currentTime, ease);
  }

  setPauseMusic(on: boolean): void {
    this.pauseOn = on;
    const ctx = this.ctx;
    if (!ctx || !this.out || !this.duck) return;
    const t = ctx.currentTime;
    this.applyDuck(on ? 0.15 : 0.3);
    if (!this.pauseGain) {
      this.pauseGain = ctx.createGain();
      this.pauseGain.gain.value = 0;
      this.pauseGain.connect(this.out);
    }
    this.pauseGain.gain.setTargetAtTime(on ? PAUSE_MUSIC_GAIN * levelGain(this.musicLevel) : 0, t, on ? 0.35 : 0.2);
    if (!on || this.pauseSource) return;
    this.pauseBuffer ??= loadMusic(ctx, PAUSE_URLS);
    void this.pauseBuffer.then((buffer) => {
      if (!buffer || this.pauseSource || !this.pauseOn || !this.pauseGain) return;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      // MP3 adds silence at the start (and pads the end): loop the music itself, not the padding.
      const extra = buffer.duration - PAUSE_PERIOD;
      if (extra > 0.001) {
        source.loopStart = Math.min(extra, MP3_PRIMING / buffer.sampleRate);
        source.loopEnd = source.loopStart + PAUSE_PERIOD;
      }
      source.connect(this.pauseGain);
      source.start(0, source.loopStart);
      this.pauseSource = source;
    });
  }

  /** Starts (or fades out) the looping park ambience. */
  setAmbient(on: boolean): void {
    this.ambientOn = on;
    const ctx = this.ctx;
    if (!ctx || !this.mix) return;
    if (!this.ambientGain) {
      this.ambientGain = ctx.createGain();
      this.ambientGain.gain.value = 0;
      this.ambientGain.connect(this.mix);
    }
    if (on && !this.ambientSource && !this.ambientLoading) {
      this.ambientLoading = true;
      fetch(AMBIENT_URL)
        .then((response) => response.arrayBuffer())
        .then((data) => ctx.decodeAudioData(data))
        .then((buffer) => {
          const source = ctx.createBufferSource();
          source.buffer = buffer;
          source.loop = true;
          source.connect(this.ambientGain!);
          source.start();
          this.ambientSource = source;
          this.applyAmbient();
        })
        .catch(() => undefined)
        .finally(() => {
          this.ambientLoading = false;
        });
    }
    this.applyAmbient();
  }

  private applyAmbient(): void {
    const ctx = this.ctx;
    const gain = this.ambientGain;
    if (!ctx || !gain) return;
    const level = this.ambientOn ? AMBIENT_GAIN : 0;
    gain.gain.setTargetAtTime(level, ctx.currentTime, 0.6);
  }

  // --- Samples ---------------------------------------------------------------

  private buffers = new Map<string, AudioBuffer>();
  private lastTake = new Map<SampleName, number>();
  private samplesLoading = false;

  private loadSamples(ctx: AudioContext): void {
    if (this.samplesLoading) return;
    this.samplesLoading = true;
    const files = new Set([...Object.values(SAMPLES).flatMap((s) => s.files), ...Object.values(SAMPLE_LOOPS).map((l) => l.file)]);
    files.forEach((file) => {
      fetch(`${SAMPLE_DIR}${file}.mp3`)
        .then((response) => (response.ok ? response.arrayBuffer() : Promise.reject(new Error(String(response.status)))))
        .then((data) => ctx.decodeAudioData(data))
        .then((buffer) => {
          this.buffers.set(file, buffer);
        })
        .catch(() => undefined);
    });
  }

  /** Whether a sample has loaded (until then the chip sound stands in). */
  hasSample(name: SampleName): boolean {
    return SAMPLES[name].files.some((f) => this.buffers.has(f));
  }

  /**
   * Plays one take of a recorded sound. gain and rate scale it (rate 1 = as recorded). Returns a stop
   * function (fades it out), or null if it didn't play.
   */
  playSample(name: SampleName, opts: { gain?: number; rate?: number; delay?: number } = {}, out?: AudioNode): (() => void) | null {
    const ctx = this.ctx;
    const master = out ?? this.master;
    if (!ctx || !master || ctx.state !== "running") return null;
    const spec = SAMPLES[name];
    const ready = spec.files.map((f, i) => [i, this.buffers.get(f)] as const).filter(([, b]) => b);
    if (ready.length === 0) return null;
    const last = this.lastTake.get(name);
    const pool = ready.length > 1 ? ready.filter(([i]) => i !== last) : ready;
    const [take, buffer] = pool[Math.floor(Math.random() * pool.length)]!;
    this.lastTake.set(name, take);
    const source = ctx.createBufferSource();
    source.buffer = buffer!;
    source.playbackRate.value = (opts.rate ?? 1) * (1 + (Math.random() * 2 - 1) * spec.jitter);
    const gain = ctx.createGain();
    gain.gain.value = spec.gain * (opts.gain ?? 1) * SAMPLE_BUS_GAIN;
    source.connect(gain).connect(master);
    source.start(ctx.currentTime + (opts.delay ?? 0));
    return () => {
      const t = ctx.currentTime;
      gain.gain.cancelScheduledValues(t);
      gain.gain.setValueAtTime(gain.gain.value, t);
      gain.gain.linearRampToValueAtTime(0, t + 0.08);
      try {
        source.stop(t + 0.1);
      } catch {
        // Already stopped.
      }
    };
  }

  /** A clock's peep (the last seconds of a SESH turn); `last`: the one at zero, higher and longer. */
  peep(last = false): void {
    const ctx = this.ctx;
    if (!ctx || !this.mix || ctx.state !== "running") return;
    const t = ctx.currentTime;
    const length = last ? 0.45 : 0.12;
    const osc = ctx.createOscillator();
    osc.type = "square";
    osc.frequency.value = last ? 1320 : 880;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(0.09, t + 0.005);
    gain.gain.setValueAtTime(0.09, t + length - 0.03);
    gain.gain.linearRampToValueAtTime(0, t + length);
    osc.connect(gain).connect(this.mix);
    osc.start(t);
    osc.stop(t + length + 0.02);
  }

  private distant: AudioNode | null = null;

  /**
   * "Over there": a bus that dulls a sound (highs rolled off) and puts it in a small room (a short
   * reverb made here, no file), for something heard from across the park.
   */
  distantOut(): AudioNode | null {
    const ctx = this.ctx;
    if (!ctx || !this.master) return null;
    if (this.distant) return this.distant;
    const input = ctx.createBiquadFilter();
    input.type = "lowpass";
    input.frequency.value = 2200;
    const dry = ctx.createGain();
    dry.gain.value = 0.55;
    const wet = ctx.createGain();
    wet.gain.value = 0.5;
    const verb = ctx.createConvolver();
    // 1.2 s of decaying noise, a little different on each side: an open, concrete-ish space.
    const len = Math.round(ctx.sampleRate * 1.2);
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
    }
    verb.buffer = ir;
    input.connect(dry).connect(this.master);
    input.connect(verb).connect(wet).connect(this.master);
    this.distant = input;
    return input;
  }

  /** A loop's source and gain on `out` (stopped and dropped with `stopLoop`). */
  makeLoop(name: SampleLoopName, out: AudioNode): { gain: GainNode; source: AudioBufferSourceNode } | null {
    const ctx = this.ctx;
    const spec = SAMPLE_LOOPS[name];
    const buffer = this.buffers.get(spec.file);
    if (!ctx || !buffer) return null;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.loopStart = spec.period * 0.5;
    source.loopEnd = Math.min(buffer.duration, spec.period * 1.5);
    const gain = ctx.createGain();
    gain.gain.value = 0;
    source.connect(gain).connect(out);
    // From a random spot, so two loops started together don't line up.
    source.start(0, source.loopStart + Math.random() * spec.period * 0.9);
    return { gain, source };
  }

  /** Sets a loop made with makeLoop: level (0 silences it) and playback rate. */
  driveLoop(name: SampleLoopName, loop: { gain: GainNode; source: AudioBufferSourceNode }, level: number, rate = 1): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    loop.gain.gain.setTargetAtTime(Math.max(0, Math.min(1.5, level)) * SAMPLE_LOOPS[name].gain * SAMPLE_BUS_GAIN, t, 0.05);
    loop.source.playbackRate.setTargetAtTime(Math.max(0.5, Math.min(2, rate)), t, 0.1);
  }

  // --- 3D: other players' sounds, placed in the park ---------------------------------------------

  /** A panner into the effects bus, for one sound source in the park (three.js coordinates). */
  spatialOut(): PannerNode | null {
    const ctx = this.ctx;
    if (!ctx || !this.master || ctx.state !== "running") return null;
    const panner = ctx.createPanner();
    panner.panningModel = "equalpower";
    panner.distanceModel = "inverse";
    // 15 units = 1 m: full level within ~3 m, half at ~7 m, faint across the park.
    panner.refDistance = SPATIAL_REF;
    panner.rolloffFactor = 1.3;
    panner.maxDistance = 2000;
    panner.connect(this.master);
    return panner;
  }

  /** Where you hear from (your skater) and which way is forward (the camera's view), in three.js coordinates. */
  setListener(x: number, y: number, z: number, fx: number, fy: number, fz: number): void {
    const ctx = this.ctx;
    // (the first frames can have no camera yet)
    if (!ctx || ![x, y, z, fx, fy, fz].every(Number.isFinite)) return;
    const l = ctx.listener;
    if (l.positionX) {
      const t = ctx.currentTime;
      l.positionX.setValueAtTime(x, t);
      l.positionY.setValueAtTime(y, t);
      l.positionZ.setValueAtTime(z, t);
      l.forwardX.setValueAtTime(fx, t);
      l.forwardY.setValueAtTime(fy, t);
      l.forwardZ.setValueAtTime(fz, t);
      l.upX.setValueAtTime(0, t);
      l.upY.setValueAtTime(1, t);
      l.upZ.setValueAtTime(0, t);
    } else {
      // Older Safari.
      (l as unknown as { setPosition(x: number, y: number, z: number): void }).setPosition(x, y, z);
      (l as unknown as { setOrientation(a: number, b: number, c: number, d: number, e: number, f: number): void }).setOrientation(fx, fy, fz, 0, 1, 0);
    }
  }

  private sampleLoops = new Map<SampleLoopName, { gain: GainNode; source: AudioBufferSourceNode }>();

  /** A recorded loop's level (0 silences it) and speed (playback rate, 1 = as recorded); started on first use. */
  setSampleLoop(name: SampleLoopName, level: number, rate = 1): void {
    const ctx = this.ctx;
    const master = this.master;
    if (!ctx || !master || ctx.state !== "running") return;
    const spec = SAMPLE_LOOPS[name];
    let loop = this.sampleLoops.get(name);
    if (!loop) {
      if (level <= 0) return;
      const buffer = this.buffers.get(spec.file);
      if (!buffer) return;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.loopStart = spec.period * 0.5;
      source.loopEnd = Math.min(buffer.duration, spec.period * 1.5);
      const gain = ctx.createGain();
      gain.gain.value = 0;
      source.connect(gain).connect(master);
      // From a random spot, so two loops started together don't line up.
      source.start(0, source.loopStart + Math.random() * spec.period * 0.9);
      loop = { gain, source };
      this.sampleLoops.set(name, loop);
    }
    const t = ctx.currentTime;
    loop.gain.gain.setTargetAtTime(Math.max(0, Math.min(1.5, level)) * spec.gain * SAMPLE_BUS_GAIN, t, 0.05);
    loop.source.playbackRate.setTargetAtTime(Math.max(0.5, Math.min(2, rate)), t, 0.1);
  }

  silenceLoops(): void {
    this.sampleLoops.forEach((_, name) => this.setSampleLoop(name, 0));
  }
}

export const sfx = new SfxEngine();
