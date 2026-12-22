import { LINE_MAX_S, LINE_STEP_MS, type HomeLine, type LineLook } from "../home-lines";
import type { RemotePlayer } from "../multiplayer/net";
import { diagFlag } from "./diag";
import { menuView } from "./menu-view";
import { fromWire } from "./prefs";

/**
 * The riders behind the home screen: each one repeats a line someone skated and recorded (lib/home-lines.ts),
 * drawn like any other player but with no connection, no name and no place in who's online. Also the
 * recorder those lines come from (?diag&bots, components/sesh/bot-recorder.tsx).
 */

/** Between a line's end and its next time (ms), and between one rider's first start and the next one's. */
const REST_MS = [1500, 4500] as const;
const STAGGER_MS = 1400;
const COUNTDOWN_MS = 3000;

export interface Draft {
  look: LineLook;
  t: number[];
  states: number[][];
}
export type RecorderState = { kind: "idle" } | { kind: "countdown"; until: number } | { kind: "recording"; from: number } | { kind: "draft"; draft: Draft };

interface Loop {
  player: RemotePlayer;
  t: number[];
  states: number[][];
  /** When it starts (or started), performance clock. */
  at: number;
  running: boolean;
}

export interface Place {
  x: number;
  y: number;
  heading: number;
}

export const riderOf = (id: string, look: LineLook): RemotePlayer => ({
  id,
  tag: "",
  name: "",
  lvl: 0,
  best: 0,
  voice: false,
  chat: null,
  lookRev: 0,
  drawings: null,
  samples: [],
  ...look,
  // (recorded as it goes to the others: the first cats under an older id, prefs.ts)
  char: fromWire(look.char),
});

class HomeBots {
  /** Who the engine draws (RemoteSkaters). */
  readonly players = new Map<string, RemotePlayer>();
  private loops: Loop[] = [];
  private showing: string | null = null;
  private state: RecorderState = { kind: "idle" };
  private take: Draft | null = null;
  private lastAt = 0;
  private seeing = false;
  private go: Place | null = null;
  private listeners = new Set<() => void>();

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  private emit(): void {
    this.listeners.forEach((l) => l());
  }

  // --- On the home ---------------------------------------------------------------

  /** Every frame. `home`: the empty park behind the menu is showing; `max`: riders this device can take. */
  tick(now: number, home: boolean, max: number): void {
    const want = home ? `spot:${menuView.spot().id}` : this.state.kind === "draft" ? "draft" : null;
    if (want !== this.showing) {
      this.showing = want;
      this.setLoops([], now);
      if (home) void this.load(menuView.spot().id, want!, max);
      else if (this.state.kind === "draft") this.setLoops([{ id: "draft", ...this.state.draft }], now);
    }
    for (const loop of this.loops) {
      const end = loop.at + (loop.t.at(-1) ?? 0) + 250;
      if (loop.running && now > end) {
        // (nothing to draw from: hidden until it starts over)
        loop.running = false;
        loop.player.samples = [];
        loop.at = now + REST_MS[0] + Math.random() * (REST_MS[1] - REST_MS[0]);
      } else if (!loop.running && now >= loop.at) {
        loop.running = true;
        loop.at = now;
        loop.player.samples = loop.states.map((p, i) => ({ at: now + (loop.t[i] ?? 0), p }));
      }
    }
  }

  private async load(spot: string, want: string, max: number): Promise<void> {
    try {
      const res = await fetch(`/api/home-lines?spot=${encodeURIComponent(spot)}`);
      if (!res.ok) return;
      const { lines } = (await res.json()) as { lines: HomeLine[] };
      if (this.showing === want) this.setLoops(lines.slice(0, max), performance.now());
    } catch {
      // The park's empty: fine.
    }
  }

  private setLoops(lines: (Draft & { id: string })[], now: number): void {
    this.players.clear();
    this.loops = lines.map((line, i) => {
      const player = riderOf(`bot-${line.id}`, line.look);
      this.players.set(player.id, player);
      return { player, t: line.t, states: line.states, at: now + i * STAGGER_MS, running: false };
    });
  }

  // --- The recorder ----------------------------------------------------------------

  readonly tool = (): boolean => diagFlag("bots");
  readonly recorder = (): RecorderState => this.state;

  record(look: LineLook): void {
    this.take = { look, t: [], states: [] };
    this.state = { kind: "countdown", until: performance.now() + COUNTDOWN_MS };
    this.emit();
  }

  /** Your state this frame, while a take's on (the engine; `make` is only called when it's kept). */
  feed(now: number, make: () => number[]): void {
    const { state, take } = this;
    if (!take) return;
    if (state.kind === "countdown") {
      if (now < state.until) return;
      this.state = { kind: "recording", from: now };
      this.lastAt = -Infinity;
      this.emit();
    }
    // (paused, or the tab left: what's after would be another take)
    if (this.state.kind === "recording" && this.lastAt > 0 && now - this.lastAt > 600) return this.stop();
    if (this.state.kind !== "recording" || now - this.lastAt < LINE_STEP_MS - 4) return;
    this.lastAt = now;
    take.t.push(Math.round(now - this.state.from));
    take.states.push(make());
    if (now - this.state.from >= LINE_MAX_S * 1000) this.stop();
  }

  stop(): void {
    const { take } = this;
    this.take = null;
    // (hardly anything: as if it hadn't been)
    this.state = take && take.t.length >= 20 ? { kind: "draft", draft: take } : { kind: "idle" };
    this.emit();
  }

  /** The draft from `from` to `to` (ms), as it would be saved. */
  cut(draft: Draft, from: number, to: number): Draft {
    const keep = draft.t.map((at, i) => i).filter((i) => draft.t[i]! >= from && draft.t[i]! <= to);
    const first = draft.t[keep[0] ?? 0] ?? 0;
    return { look: draft.look, t: keep.map((i) => draft.t[i]! - first), states: keep.map((i) => draft.states[i]!) };
  }

  /** What repeats in the park while you trim it. */
  preview(draft: Draft): void {
    if (this.showing === "draft") this.setLoops([{ id: "draft", ...draft }], performance.now());
  }

  discard(): void {
    this.state = { kind: "idle" };
    this.emit();
  }

  /** Looking at the home from the recorder (the menu steps aside). */
  readonly previewing = (): boolean => this.seeing;
  setPreviewing(on: boolean): void {
    this.seeing = on;
    this.emit();
  }
  /** The place's lines changed: asked for again. */
  reload(): void {
    this.showing = null;
  }

  /** Puts you there on the next frame (the recorder's starting mark). */
  goTo(place: Place): void {
    this.go = place;
  }
  takeGo(): Place | null {
    const place = this.go;
    this.go = null;
    return place;
  }
  /** Where you are (the engine sets it while the recorder's open). */
  here: Place = { x: 0, y: 0, heading: 0 };
}

export const homeBots = new HomeBots();
