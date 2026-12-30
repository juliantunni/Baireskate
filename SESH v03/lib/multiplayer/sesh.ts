import { legacy } from "@/lib/legacy/client";
import { hud } from "../skate/hud-store";
import { seshPodium, type SeshPodium } from "./sesh-podium";

/**
 * The SESH, the game's side (the live server runs it: realtime/sesh.mjs). Julián 30-dic: on Wednesdays and Saturdays, three phases of a
 * 20-second turn each to land the best combo. This keeps how it stands for its sign, clocks and ranking (components/sesh/sesh-event.tsx);
 * on your turn it takes you to the start of the run and sends your combos.
 */
export interface SeshRank {
  tag: string;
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
  /** 1, 2, 3; 0: waiting for people. */
  phase: number;
  phases: number;
  turn: { id: string; name: string; endsAt: number } | null;
  /** To someone's turn; `ready`: the second one, held at the start of the run. */
  countdown: { id: string; name: string; at: number; ready: boolean } | null;
  /** The "pausa de deshidratación" between phases, until then. */
  pause: number | null;
  rank: readonly SeshRank[];
  /** The one that's just ended: its ranking, till it's put away. */
  ended: { rank: readonly SeshRank[]; at: number } | null;
  /** The last line for the sign. */
  line: SeshFeed | null;
  /** A host's command the live server turned down. */
  nohost: boolean;
}

const OFF: SeshView = { on: false, phase: 0, phases: 3, turn: null, countdown: null, pause: null, rank: [], ended: null, line: null, nohost: false };
/** Where a turn starts (Julián 30-dic), facing the ring of fire (render3d/sesh-night.ts FIRE_RING). */
const START = { x: 993, y: 190, heading: Math.atan2(267 - 190, 844 - 993) };
const LATE_MS = 1500;
const ms = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, v) : 0);

const rankOf = (v: unknown): SeshRank[] =>
  Array.isArray(v) ? (v as { tag?: unknown; name?: unknown; best?: unknown }[]).map((r) => ({ tag: String(r.tag ?? ""), name: String(r.name ?? ""), best: Number(r.best) || 0 })) : [];

class Sesh {
  private view: SeshView = OFF;
  private listeners = new Set<() => void>();
  private sender: ((msg: Record<string, unknown>) => void) | null = null;
  private self: () => string = () => "";
  private lastBank = 0;
  private feedKey = 0;
  private token: string | null = null;
  /** The live server knows this one hosts (on this connection): hosts don't ride. */
  private told = false;

  get = (): SeshView => this.view;
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  private set(patch: Partial<SeshView>): void {
    this.view = { ...this.view, ...patch };
    this.listeners.forEach((l) => l());
  }
  /** The turns are on: the park's other notices hold on till it's over. */
  busy = (): boolean => (this.view.on && this.view.phase > 0) || this.view.ended !== null;
  /** Where you're held, still, till the second countdown's over: the start of the run. */
  get held(): typeof START | null {
    const c = this.view.countdown;
    return c?.ready && c.id === this.self() ? START : null;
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
    legacy.subscribe(() => this.tell());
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

  /** From the live server. */
  receive(msg: Record<string, unknown>): void {
    const now = Date.now();
    switch (msg.op) {
      case "state": {
        if (msg.on !== true) {
          this.set({ ...OFF, line: this.view.line, ended: this.view.ended });
          return;
        }
        const turn = msg.turn as { id?: unknown; name?: unknown; left?: unknown } | null;
        const count = msg.countdown as { id?: unknown; name?: unknown; in?: unknown; ready?: unknown } | null;
        const pause = msg.pause as { left?: unknown } | null;
        this.set({
          on: true,
          phase: Number(msg.phase) || 0,
          phases: Number(msg.phases) || 3,
          turn: turn ? { id: String(turn.id ?? ""), name: String(turn.name ?? ""), endsAt: now + ms(turn.left) } : null,
          countdown: count ? { id: String(count.id ?? ""), name: String(count.name ?? ""), at: now + ms(count.in), ready: count.ready === true } : null,
          pause: pause ? now + ms(pause.left) : null,
          rank: rankOf(msg.rank),
          ended: null,
        });
        this.tell();
        return;
      }
      case "end": {
        const rank = rankOf(msg.rank);
        this.set({ ended: rank.length ? { rank, at: now } : null });
        return;
      }
      case "podium":
        seshPodium.receive(msg as unknown as SeshPodium);
        return;
      case "nohost":
        this.token = null;
        this.set({ nohost: true });
        return;
      case "feed": {
        const line: SeshFeed = { key: ++this.feedKey, kind: msg.kind === "host" ? "host" : "auto", text: String(msg.text ?? "").slice(0, 300), at: now, ...(typeof msg.name === "string" ? { name: msg.name.slice(0, 24) } : {}) };
        this.set({ line });
        return;
      }
    }
  }

  /** The final ranking, put away. */
  close(): void {
    if (this.view.ended) this.set({ ended: null });
  }

  /** Hosts (moderators, signed in at /admin): start or end a sesh, or say something in the broadcast. */
  async host(op: "here" | "start" | "stop" | "say", text = ""): Promise<boolean> {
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

  /** A moderator is in with a sesh on: they host, so the turns pass them over. */
  private tell(): void {
    if (this.told || !this.view.on || !legacy.get().admin) return;
    this.told = true;
    void this.host("here").then((sent) => {
      if (!sent) setTimeout(() => ((this.told = false), this.tell()), 5000);
    });
  }

  /** The connection dropped: the live server will tell how it stands again. */
  reset(): void {
    this.told = false;
    this.set({ ...OFF, ended: this.view.ended });
  }
}

export const sesh = new Sesh();
