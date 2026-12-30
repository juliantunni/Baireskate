import { hud } from "../skate/hud-store";
import { whereStore } from "../skate/where";
import { AREAS } from "../skate/world";

/**
 * The SESH, the game's side (the live server runs it: realtime/sesh.mjs). Julián 30-dic: on Wednesdays and Saturdays, 30 minutes of
 * 20-second turns to land the best combo. This keeps how it stands for the broadcast (components/sesh/sesh-broadcast.tsx): whose turn,
 * the countdown, the ranking, and whether you're being asked to go next; on your turn it takes you to the entrance and sends your combos.
 * The feed's lines (the automatic ones and the host's) also go to the chat (net.ts).
 */
export interface SeshRank {
  name: string;
  best: number;
}
export interface SeshFeed {
  key: number;
  kind: "auto" | "host";
  name?: string;
  text: string;
  at: number;
}
export interface SeshView {
  on: boolean;
  endsAt: number;
  turn: { id: string; name: string; endsAt: number } | null;
  countdown: { id: string; name: string; at: number } | null;
  next: { id: string; name: string } | null;
  rank: readonly SeshRank[];
  host: string | null;
  /** You're asked whether you go next, until then. */
  ask: number | null;
  /** The last lines, newest last. */
  feed: readonly SeshFeed[];
  /** A host's command the live server turned down. */
  nohost: boolean;
}

const OFF: SeshView = { on: false, endsAt: 0, turn: null, countdown: null, next: null, rank: [], host: null, ask: null, feed: [], nohost: false };
const FEED = 6;
const LATE_MS = 1500;
const ms = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, v) : 0);

class Sesh {
  private view: SeshView = OFF;
  private listeners = new Set<() => void>();
  private sender: ((msg: Record<string, unknown>) => void) | null = null;
  private self: () => string = () => "";
  private lastBank = 0;
  private feedKey = 0;
  private token: string | null = null;

  get = (): SeshView => this.view;
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  private set(patch: Partial<SeshView>): void {
    this.view = { ...this.view, ...patch };
    this.listeners.forEach((l) => l());
  }
  /** Your id on the live server. */
  me = (): string => this.self();
  /** Is it your go right now? */
  mine(): boolean {
    const t = this.view.turn;
    return !!t && t.id === this.self() && Date.now() <= t.endsAt + LATE_MS;
  }

  attach(send: (msg: Record<string, unknown>) => void, self: () => string): void {
    this.sender = send;
    this.self = self;
    this.lastBank = hud.getSnapshot().banked?.id ?? 0;
    hud.subscribe(() => {
      const banked = hud.getSnapshot().banked;
      if (!banked || banked.id === this.lastBank) return;
      this.lastBank = banked.id;
      if (this.mine() && banked.points > 0) this.send({ op: "combo", names: banked.names, base: banked.base, multiplier: banked.multiplier });
    });
  }
  private send(msg: Record<string, unknown>): void {
    this.sender?.({ t: "sesh", ...msg });
  }

  /** From the live server. Returns a feed line, for the chat. */
  receive(msg: Record<string, unknown>): SeshFeed | null {
    const now = Date.now();
    switch (msg.op) {
      case "state": {
        if (msg.on !== true) {
          this.set({ ...OFF, feed: this.view.feed });
          return null;
        }
        const turn = msg.turn as { id?: unknown; name?: unknown; left?: unknown } | null;
        const count = msg.countdown as { id?: unknown; name?: unknown; in?: unknown } | null;
        const next = msg.next as { id?: unknown; name?: unknown } | null;
        const rank = Array.isArray(msg.rank) ? (msg.rank as { name?: unknown; best?: unknown }[]).map((r) => ({ name: String(r.name ?? ""), best: Number(r.best) || 0 })) : [];
        this.set({
          on: true,
          endsAt: now + ms(msg.endsIn),
          turn: turn ? { id: String(turn.id ?? ""), name: String(turn.name ?? ""), endsAt: now + ms(turn.left) } : null,
          countdown: count ? { id: String(count.id ?? ""), name: String(count.name ?? ""), at: now + ms(count.in) } : null,
          next: next ? { id: String(next.id ?? ""), name: String(next.name ?? "") } : null,
          rank,
          host: typeof msg.host === "string" ? msg.host : null,
        });
        return null;
      }
      case "ask":
        this.set({ ask: now + ms(msg.in) });
        return null;
      case "asked":
        this.set({ ask: null });
        return null;
      case "go": {
        // Your turn: to the park's entrance, to start your run.
        const start = AREAS[0];
        if (start) whereStore.go(start.x, start.y, undefined, start.heading);
        return null;
      }
      case "nohost":
        this.token = null;
        this.set({ nohost: true });
        return null;
      case "feed": {
        const line: SeshFeed = { key: ++this.feedKey, kind: msg.kind === "host" ? "host" : "auto", text: String(msg.text ?? "").slice(0, 300), at: now, ...(typeof msg.name === "string" ? { name: msg.name.slice(0, 24) } : {}) };
        this.set({ feed: [...this.view.feed, line].slice(-FEED) });
        return line;
      }
    }
    return null;
  }

  /** Go next? */
  answer(yes: boolean): void {
    if (this.view.ask === null) return;
    this.set({ ask: null });
    this.send({ op: yes ? "yes" : "no" });
  }

  /** Hosts (moderators, signed in at /admin): start or end a sesh, or say something in the broadcast. */
  async host(op: "start" | "stop" | "say", text = ""): Promise<boolean> {
    if (!this.token) {
      try {
        const res = await fetch("/api/admin/host", { method: "POST" });
        if (!res.ok) return false;
        this.token = String(((await res.json()) as { token?: unknown }).token ?? "") || null;
      } catch {
        return false;
      }
    }
    if (!this.token) return false;
    this.set({ nohost: false });
    this.send({ op, token: this.token, ...(op === "say" ? { text } : {}) });
    return true;
  }

  /** The connection dropped: the live server will tell how it stands again. */
  reset(): void {
    this.set({ ...OFF, feed: this.view.feed });
  }
}

export const sesh = new Sesh();
