/**
 * Watching instead of skating (the "Mirar" option on the start screen): the
 * camera follows another player, or flies free over the park (left stick or
 * WASD to move, drag to turn). Who to follow is picked from who's online.
 */
export type SpectateMode = "follow" | "free";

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

  /** The engine, every frame: who's riding. Keeps following someone who's there (or the first one). */
  setRiders(riders: { id: string; name: string }[]): void {
    this.riders = riders;
    const v = this.view;
    if (v.mode !== "follow") return;
    const now = riders.find((r) => r.id === v.target) ?? riders[0];
    this.set(now ? { mode: "follow", target: now.id, name: now.name } : { mode: "follow", target: null, name: "" });
  }

  /** The next (or previous) player. */
  cycle(step: 1 | -1): void {
    if (this.riders.length === 0) return;
    const i = this.riders.findIndex((r) => r.id === this.view.target);
    const next = this.riders[(((i < 0 ? 0 : i + step) % this.riders.length) + this.riders.length) % this.riders.length]!;
    this.set({ mode: "follow", target: next.id, name: next.name });
  }

  free(): void {
    this.set({ mode: "free", target: null, name: "" });
  }

  follow(): void {
    const first = this.riders[0];
    this.set(first ? { mode: "follow", target: first.id, name: first.name } : { mode: "follow", target: null, name: "" });
  }

  reset(): void {
    this.set(START);
  }
}

export const spectate = new Spectate();
