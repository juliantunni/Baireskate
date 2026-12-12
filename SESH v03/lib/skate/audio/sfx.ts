/**
 * Tiny 16-bit style sound synth on WebAudio: square/triangle voices with
 * pitch sweeps plus filtered noise, like an SNES/GBA sound chip. Nothing is
 * loaded from the network; every effect is a few scheduled oscillators.
 */

export type SfxName =
  | "select"
  | "cancel"
  | "error"
  | "cast"
  | "swing"
  | "shoot"
  | "hit"
  | "hurt"
  | "immune"
  | "slash"
  | "arrow"
  | "fire"
  | "ice"
  | "thunder"
  | "holy"
  | "earth"
  | "poison"
  | "heal"
  | "buff"
  | "dash"
  | "mud"
  | "kill"
  | "death"
  | "pickup"
  | "item"
  | "slimePop"
  | "beep"
  | "go"
  | "fanfare"
  | "menu"
  | "pop"
  | "flip"
  | "land"
  | "grindIn"
  | "bail";

export type LoopName = "roll" | "grind" | "slide";

type Wave = OscillatorType;

interface Tone {
  wave: Wave;
  from: number;
  to?: number;
  duration: number;
  delay?: number;
  gain?: number;
}

interface Noise {
  duration: number;
  delay?: number;
  gain?: number;
  filter: BiquadFilterType;
  from: number;
  to?: number;
}

type Recipe = { tones?: Tone[]; noise?: Noise[] };

const arp = (wave: Wave, notes: number[], step: number, duration: number, gain = 0.5): Tone[] =>
  notes.map((from, i) => ({ wave, from, duration, delay: i * step, gain }));

const RECIPES: Record<SfxName, Recipe> = {
  select: { tones: [{ wave: "square", from: 880, to: 1320, duration: 0.05, gain: 0.35 }] },
  cancel: { tones: [{ wave: "square", from: 660, to: 330, duration: 0.08, gain: 0.35 }] },
  error: { tones: [{ wave: "square", from: 150, duration: 0.07, gain: 0.4 }, { wave: "square", from: 150, duration: 0.07, delay: 0.1, gain: 0.4 }] },
  cast: { tones: arp("triangle", [440, 554, 659, 880], 0.04, 0.06, 0.4) },
  swing: {
    tones: [{ wave: "square", from: 260, to: 120, duration: 0.07, gain: 0.25 }],
    noise: [{ duration: 0.07, filter: "highpass", from: 2500, to: 5000, gain: 0.35 }],
  },
  shoot: { tones: [{ wave: "square", from: 1400, to: 500, duration: 0.07, gain: 0.25 }] },
  hit: {
    tones: [{ wave: "square", from: 200, to: 70, duration: 0.06, gain: 0.3 }],
    noise: [{ duration: 0.05, filter: "lowpass", from: 2200, gain: 0.35 }],
  },
  hurt: {
    tones: [{ wave: "square", from: 140, to: 55, duration: 0.14, gain: 0.45 }],
    noise: [{ duration: 0.08, filter: "lowpass", from: 1400, gain: 0.4 }],
  },
  immune: { tones: [{ wave: "triangle", from: 1568, duration: 0.05, gain: 0.4 }, { wave: "triangle", from: 2093, duration: 0.08, delay: 0.05, gain: 0.35 }] },
  slash: {
    tones: [{ wave: "square", from: 520, to: 180, duration: 0.09, gain: 0.3 }],
    noise: [{ duration: 0.1, filter: "highpass", from: 1800, to: 6000, gain: 0.4 }],
  },
  arrow: { tones: [{ wave: "square", from: 1600, to: 400, duration: 0.09, gain: 0.25 }, { wave: "triangle", from: 900, to: 300, duration: 0.06, delay: 0.05, gain: 0.25 }] },
  fire: {
    tones: [{ wave: "square", from: 110, to: 45, duration: 0.35, gain: 0.35 }],
    noise: [{ duration: 0.45, filter: "lowpass", from: 1800, to: 180, gain: 0.55 }],
  },
  ice: { tones: arp("triangle", [2093, 1760, 2349, 1976, 2637], 0.035, 0.07, 0.3), noise: [{ duration: 0.3, filter: "highpass", from: 5000, gain: 0.18 }] },
  thunder: {
    tones: [
      { wave: "square", from: 1200, to: 200, duration: 0.05, gain: 0.3 },
      { wave: "square", from: 1000, to: 150, duration: 0.05, delay: 0.06, gain: 0.3 },
      { wave: "square", from: 1400, to: 100, duration: 0.07, delay: 0.12, gain: 0.3 },
    ],
    noise: [{ duration: 0.25, filter: "bandpass", from: 3000, to: 800, gain: 0.45 }],
  },
  holy: { tones: arp("triangle", [784, 988, 1175, 1568], 0.05, 0.18, 0.35) },
  earth: {
    tones: [{ wave: "square", from: 90, to: 40, duration: 0.25, gain: 0.4 }],
    noise: [{ duration: 0.25, filter: "lowpass", from: 600, to: 150, gain: 0.5 }],
  },
  poison: { tones: [{ wave: "square", from: 180, to: 140, duration: 0.18, gain: 0.25 }], noise: [{ duration: 0.2, filter: "bandpass", from: 900, gain: 0.3 }] },
  heal: { tones: arp("triangle", [523, 659, 784, 1046], 0.06, 0.12, 0.4) },
  buff: { tones: arp("square", [392, 523, 659, 784], 0.045, 0.06, 0.25) },
  dash: { noise: [{ duration: 0.18, filter: "bandpass", from: 600, to: 3200, gain: 0.45 }] },
  mud: { tones: [{ wave: "square", from: 120, to: 80, duration: 0.12, gain: 0.3 }, { wave: "square", from: 100, to: 70, duration: 0.12, delay: 0.12, gain: 0.25 }] },
  kill: { tones: arp("square", [659, 523, 392, 262], 0.07, 0.08, 0.35) },
  death: { tones: arp("square", [523, 466, 392, 330, 262, 196], 0.09, 0.12, 0.35) },
  pickup: { tones: [{ wave: "square", from: 988, duration: 0.06, gain: 0.3 }, { wave: "square", from: 1319, duration: 0.14, delay: 0.06, gain: 0.3 }] },
  item: { tones: arp("triangle", [659, 880, 1175], 0.05, 0.08, 0.4) },
  slimePop: { tones: [{ wave: "square", from: 280, to: 900, duration: 0.09, gain: 0.3 }, { wave: "triangle", from: 600, to: 1200, duration: 0.08, delay: 0.07, gain: 0.25 }] },
  beep: { tones: [{ wave: "square", from: 660, duration: 0.1, gain: 0.35 }] },
  go: { tones: [{ wave: "square", from: 1320, duration: 0.28, gain: 0.35 }] },
  fanfare: { tones: arp("square", [523, 659, 784, 1046, 784, 1046], 0.1, 0.12, 0.3) },
  menu: { tones: [{ wave: "triangle", from: 587, duration: 0.05, gain: 0.35 }, { wave: "triangle", from: 880, duration: 0.07, delay: 0.05, gain: 0.35 }] },
  pop: {
    tones: [{ wave: "square", from: 220, to: 90, duration: 0.05, gain: 0.4 }],
    noise: [{ duration: 0.04, filter: "bandpass", from: 2400, gain: 0.55 }],
  },
  flip: { noise: [{ duration: 0.12, filter: "bandpass", from: 1800, to: 4200, gain: 0.2 }] },
  land: {
    tones: [{ wave: "square", from: 110, to: 50, duration: 0.08, gain: 0.45 }],
    noise: [{ duration: 0.07, filter: "lowpass", from: 1600, gain: 0.5 }],
  },
  grindIn: {
    tones: [{ wave: "square", from: 1900, to: 1400, duration: 0.05, gain: 0.18 }],
    noise: [{ duration: 0.06, filter: "highpass", from: 3500, gain: 0.4 }],
  },
  bail: {
    tones: arp("square", [330, 262, 196, 131], 0.06, 0.08, 0.35),
    noise: [{ duration: 0.25, filter: "lowpass", from: 1200, to: 300, gain: 0.5 }],
  },
};

/** Continuous textures (wheels on bricks, truck on metal); their volume follows the simulation every frame. */
const LOOPS: Record<LoopName, { filter: BiquadFilterType; frequency: number; q: number }> = {
  roll: { filter: "lowpass", frequency: 520, q: 0.7 },
  grind: { filter: "bandpass", frequency: 3200, q: 2.5 },
  slide: { filter: "bandpass", frequency: 1300, q: 1.4 },
};

// --- Recorded samples (Julián's takes at the park, public/audio/skate) -------------------------

/** One-shots: a few takes each, one picked at random (never the same twice running), pitch nudged a little. */
export type SampleName = "pop" | "land" | "push" | "bail" | "grindIn" | "slideIn" | "revert" | "air";
const SAMPLES: Record<SampleName, { files: string[]; gain: number; jitter: number }> = {
  pop: { files: ["pop_1", "pop_2"], gain: 0.9, jitter: 0.06 },
  land: { files: ["land_1", "land_2"], gain: 1, jitter: 0.06 },
  push: { files: ["push_1", "push_2"], gain: 0.55, jitter: 0.05 },
  bail: { files: ["bail_tabla_1", "bail_tabla_2"], gain: 1, jitter: 0.05 },
  grindIn: { files: ["grind_metal_in_1", "grind_metal_in_2"], gain: 0.85, jitter: 0.05 },
  slideIn: { files: ["slide_in"], gain: 0.8, jitter: 0.08 },
  // One take, so a wide random pitch keeps it from sounding the same every slide.
  revert: { files: ["revert_1"], gain: 0.8, jitter: 0.16 },
  // Wheels spinning free in the air (it winds down by itself; cut on landing).
  air: { files: ["ruedas_aire_1"], gain: 0.9, jitter: 0.04 },
};

/** Recorded loops; each file holds the loop twice, and plays from the middle of the first copy to the middle of the second (seamless whatever the decoder's padding). */
export type SampleLoopName = "roll" | "grindMetal" | "grindLedge" | "slide";
const SAMPLE_LOOPS: Record<SampleLoopName, { file: string; period: number; gain: number }> = {
  roll: { file: "roll_1", period: 4.6, gain: 0.9 },
  grindMetal: { file: "grind_metal_loop", period: 4.2, gain: 0.9 },
  grindLedge: { file: "grind_gradas_1", period: 5.4, gain: 0.8 },
  slide: { file: "slide_loop", period: 6.3, gain: 0.9 },
};
const SAMPLE_DIR = "/audio/skate/";
/** Samples sit louder than the chip voices (they're normalised to full scale); this trims them to the same mix. */
const SAMPLE_BUS_GAIN = 1.6;

const MUTE_KEY = "sesh:sfx-muted";
const AMBIENT_URL = "/audio/ambient.mp3";
/** Low on purpose: the park murmur sits under the board and trick sounds. */
const AMBIENT_GAIN = 0.5;
const MASTER_GAIN = 0.22;
/** The same effect fired twice within this window plays once (multi-hit spam, AoE hitting 5 people). */
const DEDUPE_MS = 45;

class SfxEngine {
  private ctx: AudioContext | null = null;
  /** Effects at their level; feeds the mix. */
  private master: GainNode | null = null;
  /** Effects + ambience, before the mute: what a clip records, so clips keep their sound with the game muted. */
  private mix: GainNode | null = null;
  /** The mute: mix -> speakers. */
  private out: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private lastPlayed = new Map<SfxName, number>();
  private listeners = new Set<() => void>();
  muted = false;

  constructor() {
    if (typeof window === "undefined") return;
    this.muted = window.localStorage.getItem(MUTE_KEY) === "1";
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
      this.mix = this.ctx.createGain();
      this.mix.connect(this.out);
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

  play(name: SfxName, delayMs = 0): void {
    const ctx = this.ctx;
    const master = this.master;
    // Muted still plays (into the mix, not the speakers) so a clip recorded muted has its sound.
    if (!ctx || !master || ctx.state !== "running") return;
    const nowMs = performance.now() + delayMs;
    if (nowMs - (this.lastPlayed.get(name) ?? Number.NEGATIVE_INFINITY) < DEDUPE_MS) return;
    this.lastPlayed.set(name, nowMs);

    const start = ctx.currentTime + delayMs / 1000;
    const recipe = RECIPES[name];
    recipe.tones?.forEach((tone) => this.tone(ctx, master, tone, start));
    recipe.noise?.forEach((noise) => this.noise(ctx, master, noise, start));
  }

  // Ambient park recording: a quiet bed under the effects, on its own gain so the sfx stay on top.
  private ambientGain: GainNode | null = null;
  private ambientSource: AudioBufferSourceNode | null = null;
  private ambientLoading = false;
  private ambientOn = false;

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
  playSample(name: SampleName, opts: { gain?: number; rate?: number } = {}): (() => void) | null {
    const ctx = this.ctx;
    const master = this.master;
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
    source.start();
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

  private loops = new Map<LoopName, GainNode>();

  /** Sets a looping texture's volume (0 silences it); the loop is created lazily on first use. */
  setLoop(name: LoopName, level: number): void {
    const ctx = this.ctx;
    const master = this.master;
    if (!ctx || !master || ctx.state !== "running") return;
    let gain = this.loops.get(name);
    if (!gain) {
      const source = ctx.createBufferSource();
      source.buffer = this.getNoiseBuffer(ctx);
      source.loop = true;
      const spec = LOOPS[name];
      const filter = ctx.createBiquadFilter();
      filter.type = spec.filter;
      filter.frequency.value = spec.frequency;
      filter.Q.value = spec.q;
      gain = ctx.createGain();
      gain.gain.value = 0;
      source.connect(filter).connect(gain).connect(master);
      source.start();
      this.loops.set(name, gain);
    }
    gain.gain.setTargetAtTime(Math.max(0, Math.min(1, level)) * 0.5, ctx.currentTime, 0.04);
  }

  silenceLoops(): void {
    this.loops.forEach((_, name) => this.setLoop(name, 0));
    this.sampleLoops.forEach((_, name) => this.setSampleLoop(name, 0));
  }

  private tone(ctx: AudioContext, out: AudioNode, tone: Tone, start: number): void {
    const t0 = start + (tone.delay ?? 0);
    const t1 = t0 + tone.duration;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = tone.wave;
    osc.frequency.setValueAtTime(tone.from, t0);
    if (tone.to !== undefined) osc.frequency.exponentialRampToValueAtTime(Math.max(20, tone.to), t1);
    // Hard attack, quick linear release: the chiptune envelope.
    gain.gain.setValueAtTime(tone.gain ?? 0.5, t0);
    gain.gain.linearRampToValueAtTime(0, t1);
    osc.connect(gain).connect(out);
    osc.start(t0);
    osc.stop(t1 + 0.01);
  }

  private noise(ctx: AudioContext, out: AudioNode, noise: Noise, start: number): void {
    const t0 = start + (noise.delay ?? 0);
    const t1 = t0 + noise.duration;
    const source = ctx.createBufferSource();
    source.buffer = this.getNoiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = noise.filter;
    filter.frequency.setValueAtTime(noise.from, t0);
    if (noise.to !== undefined) filter.frequency.exponentialRampToValueAtTime(Math.max(20, noise.to), t1);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(noise.gain ?? 0.5, t0);
    gain.gain.linearRampToValueAtTime(0, t1);
    source.connect(filter).connect(gain).connect(out);
    source.start(t0);
    source.stop(t1 + 0.01);
  }

  /** Stepped (sample-and-hold) noise sounds crunchier and more "chip" than white noise. */
  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer) return this.noiseBuffer;
    const length = ctx.sampleRate;
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let value = 0;
    for (let i = 0; i < length; i++) {
      if (i % 4 === 0) value = Math.random() * 2 - 1;
      data[i] = value;
    }
    this.noiseBuffer = buffer;
    return buffer;
  }
}

export const sfx = new SfxEngine();
