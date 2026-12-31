/**
 * Watching instead of skating (the "Mirar" option on the start screen): the
 * camera follows another player, or flies free over the park (left stick or
 * WASD to move, drag to turn). Who to follow is picked from who's online.
 */
export type SpectateMode = "follow" | "free" | "drone" | "fixed" | "turn" | "filmer";

/**
 * /camara (moderators, to film a SESH; Julián 31-dic): a drone that flies anywhere, a camera that stays put, and
 * the SESH's rider on turn with the game's own camera. The drone's and the fixed camera's eye, in three.js'
 * terms (x, height, y) and where it looks; `at` null: it starts where the view is.
 */
export interface CameraRig {
  at: { x: number; y: number; z: number } | null;
  yaw: number;
  pitch: number;
  /** Where the drag wants it to look: it eases there (steady shots). */
  aimYaw: number;
  aimPitch: number;
  /** The drone's speed now: it picks up and slows down, it doesn't jump (Julián: "podría tener inercia"). */
  vel: { x: number; y: number; z: number };
}

export interface SpectateView {
  mode: SpectateMode;
  /** The player followed (their id in the live room), when there is one. */
  target: string | null;
  /** Their name, for the HUD. */
  name: string;
}

const START: SpectateView = { mode: "follow", target: null, name: "" };

class Spectate {
  private view: SpectateView = START;
  private listeners = new Set<() => void>();
  /** Who can be followed now (the engine keeps it up to date): id and name. */
  private riders: { id: string; name: string }[] = [];
  /** /camara: the extra modes, and the screen with nothing on it. */
  operator = false;
  private bare = false;
  readonly rig: CameraRig = { at: null, yaw: 0, pitch: 0, aimYaw: 0, aimPitch: 0, vel: { x: 0, y: 0, z: 0 } };
  /** Following someone (or the turn), the view as they see it with the default camera (Julián 31-dic); off, drag turns it round them. */
  private locked = true;
  lockedView = (): boolean => this.locked;
  /** The filmer (Julián 31-dic, "Skate Filmer / Flow Cam"): which side of the rider (1 right, -1 left), and low on the floor. */
  private filmerSide: 1 | -1 = 1;
  private filmerLow = false;
  side = (): 1 | -1 => this.filmerSide;
  low = (): boolean => this.filmerLow;
  switchSide(): void {
    this.filmerSide = this.filmerSide === 1 ? -1 : 1;
    this.listeners.forEach((l) => l());
  }
  toggleLow(): void {
    this.filmerLow = !this.filmerLow;
    this.listeners.forEach((l) => l());
  }
  toggleLock(): void {
    this.locked = !this.locked;
    this.listeners.forEach((l) => l());
  }
  /** The drone's on-screen up and down (held): 1 up, -1 down. */
  lift = 0;

  clean = (): boolean => this.bare;
  toggleClean(): void {
    this.bare = !this.bare;
    this.listeners.forEach((l) => l());
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  get = (): SpectateView => this.view;
  private set(view: SpectateView): void {
    if (view.mode === this.view.mode && view.target === this.view.target && view.name === this.view.name) return;
    this.view = view;
    this.listeners.forEach((l) => l());
  }

  get count(): number {
    return this.riders.length;
  }

  /** The engine, every frame: who's riding (and whose turn it is in a SESH). Keeps following someone who's there (or the first one). */
  setRiders(riders: { id: string; name: string }[], turn: string | null = null): void {
    this.riders = riders;
    const v = this.view;
    if (v.mode === "filmer") {
      // (the SESH's rider on turn, when there's one; otherwise whoever it was on, or the first)
      const now = (turn ? riders.find((r) => r.id === turn) : undefined) ?? riders.find((r) => r.id === v.target) ?? riders[0];
      this.set(now ? { mode: "filmer", target: now.id, name: now.name } : { mode: "filmer", target: null, name: "" });
      return;
    }
    if (v.mode === "turn") {
      // (between turns it stays on the last one)
      const now = turn ? riders.find((r) => r.id === turn) : undefined;
      if (now) this.set({ mode: "turn", target: now.id, name: now.name });
      else if (v.target && !riders.some((r) => r.id === v.target)) this.set({ mode: "turn", target: null, name: "" });
      return;
    }
    if (v.mode !== "follow") return;
    const now = riders.find((r) => r.id === v.target) ?? riders[0];
    this.set(now ? { mode: "follow", target: now.id, name: now.name } : { mode: "follow", target: null, name: "" });
  }

  /** The next (or previous) player. */
  cycle(step: 1 | -1): void {
    if (this.riders.length === 0) return;
    const i = this.riders.findIndex((r) => r.id === this.view.target);
    const next = this.riders[(((i < 0 ? 0 : i + step) % this.riders.length) + this.riders.length) % this.riders.length]!;
    this.set({ mode: this.view.mode === "filmer" ? "filmer" : "follow", target: next.id, name: next.name });
  }

  /** /camara: flying free from where the view is now. */
  drone(): void {
    if (this.view.mode !== "fixed") this.rig.at = null;
    this.set({ mode: "drone", target: null, name: "" });
  }

  /** /camara: it stays where it is (where the drone left it, or where the view was). */
  fixed(): void {
    if (this.view.mode !== "drone") this.rig.at = null;
    this.set({ mode: "fixed", target: null, name: "" });
  }

  /** /camara: the filmer, rolling beside the rider. */
  filmer(): void {
    this.set({ mode: "filmer", target: this.view.target, name: this.view.name });
  }

  /** /camara: whoever's on turn in the SESH. */
  turn(): void {
    this.set({ mode: "turn", target: null, name: "" });
  }

  free(): void {
    this.set({ mode: "free", target: null, name: "" });
  }

  follow(): void {
    const first = this.riders[0];
    this.set(first ? { mode: "follow", target: first.id, name: first.name } : { mode: "follow", target: null, name: "" });
  }

  reset(): void {
    this.rig.at = null;
    this.set(START);
  }
}

export const spectate = new Spectate();
