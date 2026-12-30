import type { Podium, PodiumBoards, Podiums } from "./types";
import type { PodiumPhoto } from "../skate/render3d/podium-studio";

/**
 * The Polaroids of every month's podium, stuck on the fence by the entrance: whether you're next to
 * them, whether you're looking at them, and the podiums as the server has them (/api/park?podiums=1).
 */
export interface PodiumsView {
  /** Close enough to look at them. */
  near: boolean;
  open: boolean;
  data: Podiums | null;
  failed: boolean;
}

interface Pose {
  podium: Podium;
  boards: PodiumBoards;
  /** Not for the gallery (a SESH's): taken whether it's open or not. */
  apart: boolean;
  done: (photo: PodiumPhoto) => void;
  failed: (error: unknown) => void;
}

class PodiumStore {
  /** Photos asked for and not taken yet: the game takes one a frame, in the park. */
  private posing: Pose[] = [];
  private view: PodiumsView = { near: false, open: false, data: null, failed: false };
  private listeners = new Set<() => void>();
  private boards = new Map<string, Promise<PodiumBoards>>();

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  get = (): PodiumsView => this.view;
  private set(patch: Partial<PodiumsView>): void {
    this.view = { ...this.view, ...patch };
    this.listeners.forEach((l) => l());
  }

  /** Some month has closed: until then there's nothing on the fence, nor a gallery. */
  get any(): boolean {
    return !!this.view.data?.podiums.length;
  }

  private timer: ReturnType<typeof setTimeout> | undefined;
  /** The game's on: what there is, and again when the month closes (a while after: not everyone at once). */
  start(): void {
    void this.load().then(() => {
      const { data } = this.view;
      clearTimeout(this.timer);
      const wait = data ? Math.max(60_000, data.next.endsAt - Date.now()) + Math.random() * 120_000 : 5 * 60_000;
      this.timer = setTimeout(() => this.start(), Math.min(wait, 24 * 3_600_000));
    });
  }
  stop(): void {
    clearTimeout(this.timer);
  }

  setNear(near: boolean): void {
    if (near !== this.view.near) this.set({ near });
  }

  open(): void {
    if (this.view.open || !this.any) return;
    this.set({ open: true });
  }

  close(): void {
    this.posing = this.posing.filter((p) => p.apart);
    if (this.view.open) this.set({ open: false });
  }

  async load(): Promise<void> {
    try {
      const res = await fetch("/api/park?podiums=1", { cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      this.set({ data: (await res.json()) as Podiums, failed: false });
    } catch {
      this.set({ failed: true });
    }
  }

  /** Has the game take a podium's photo (never answers if the gallery closes first). */
  photograph(podium: Podium, boards: PodiumBoards, apart = false): Promise<PodiumPhoto> {
    return new Promise((done, failed) => this.posing.push({ podium, boards, apart, done, failed }));
  }
  /** Some photo to take. */
  get wanted(): boolean {
    return this.view.open || this.posing.length > 0;
  }
  /** The next photo to take, if any (the game asks every frame). */
  nextPose(): Pose | undefined {
    return this.posing.shift();
  }

  /** The boards of a month's podium (none if they can't be had: the stock one then). */
  boardsOf(month: string): Promise<PodiumBoards> {
    const known = this.boards.get(month);
    if (known) return known;
    const asked = fetch(`/api/park?podium=${encodeURIComponent(month)}`)
      .then((res) => {
        if (!res.ok) throw new Error(String(res.status));
        return res.json() as Promise<PodiumBoards>;
      })
      .catch(() => {
        // (asked again the next time it's shown)
        this.boards.delete(month);
        return {};
      });
    this.boards.set(month, asked);
    return asked;
  }
}

export const podiums = new PodiumStore();
