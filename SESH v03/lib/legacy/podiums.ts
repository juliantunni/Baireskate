import type { PodiumBoards, Podiums } from "./types";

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

class PodiumStore {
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

  setNear(near: boolean): void {
    if (near !== this.view.near) this.set({ near });
  }

  open(): void {
    if (this.view.open) return;
    this.set({ open: true });
    void this.load();
  }

  close(): void {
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
