import { account } from "../account";
import { GHOST_ID, GHOST_OVER_S, GHOST_PARAM, GHOST_S, type Ghost, type GhostStart, type GhostTake } from "../ghost";
import { LINE_STEP_MS, type LineLook } from "../home-lines";
import { legacy } from "../legacy/client";
import type { RemotePlayer } from "../multiplayer/net";
import { track } from "../metrics";
import { riderOf } from "./home-bots";
import { hud } from "./hud-store";
import { prefs } from "./prefs";
import { tanda } from "./tanda";

/**
 * Skating a ghost (lib/ghost.ts): recording yours to send its link, or against one whose link you opened.
 * Both go the same way: you're put on the start, 3-2-1, and the same time to make points (a combo
 * going at the end may be finished). The engine calls `frame` and holds you on the start while `held`.
 */
const COUNTDOWN_MS = 3000;
/** The other riders are drawn this far in the past (RemoteSkaters): the ghost isn't. */
const DRAWN_LATE_MS = 130;

export type GhostState =
  | { kind: "idle" }
  /** The menu: record yours, or the challenge you came with. */
  | { kind: "menu" }
  | { kind: "countdown"; vs: Ghost | null; left: number }
  | { kind: "run"; vs: Ghost | null; left: number; points: number; theirs: number }
  /** Recorded: to send, or not. */
  | { kind: "take"; take: GhostTake; points: number; saving: boolean; error: string | null }
  | { kind: "sent"; id: string; points: number }
  | { kind: "result"; vs: Ghost; points: number };

class GhostRun {
  /** Who the engine draws, see-through. */
  readonly players = new Map<string, RemotePlayer>();
  private state: GhostState = { kind: "idle" };
  /** The one whose link you opened. */
  private rival: Ghost | null = null;
  private asked = false;
  private loading = false;
  private missing: string | null = null;
  private offered = false;
  private start: GhostStart | null = null;
  private look: LineLook | null = null;
  private take: GhostTake | null = null;
  private from = 0;
  private lastAt = 0;
  private limit = GHOST_S * 1000;
  private bank = 0;
  private stopping = false;
  private listeners = new Set<() => void>();
  /** Where you are (the engine keeps it). */
  here: GhostStart = { x: 0, y: 0, heading: 0 };

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  get = (): GhostState => this.state;
  challenge = (): Ghost | null => this.rival;
  /** Why the link's ghost can't be skated, if so. */
  problem = (): string | null => this.missing;

  private set(state: GhostState): void {
    this.state = state;
    this.listeners.forEach((l) => l());
  }

  /** On the start, waiting for the 3-2-1: nobody moves. */
  get held(): GhostStart | null {
    return this.state.kind === "countdown" ? this.start : null;
  }
  /** Counting down or skating it (missions and the rest of the HUD step aside). */
  get busy(): boolean {
    return this.state.kind === "countdown" || this.state.kind === "run";
  }

  // --- The link --------------------------------------------------------------------

  /** Opened with a ghost's link? It's kept for this tab (signing in with Google comes back without it). */
  async load(): Promise<void> {
    if (this.asked || typeof window === "undefined") return;
    this.asked = true;
    let id = "";
    try {
      const url = new URL(window.location.href);
      const param = url.searchParams.get(GHOST_PARAM);
      if (param !== null) {
        url.searchParams.delete(GHOST_PARAM);
        window.history.replaceState(null, "", url.toString());
        sessionStorage.setItem("sesh-fantasma", param);
      }
      id = param ?? sessionStorage.getItem("sesh-fantasma") ?? "";
    } catch {
      // No storage: only this page.
    }
    if (!id) return;
    if (await this.fetch(id)) this.offer();
  }

  /** A challenge from the chat: its menu comes up. */
  async accept(id: string): Promise<void> {
    if (this.busy || this.loading) return;
    this.loading = true;
    const found = await this.fetch(id);
    this.loading = false;
    // (nothing of yours goes: a take not sent yet, or a line you've started meanwhile)
    if (found && (this.state.kind === "idle" || this.state.kind === "result" || this.state.kind === "sent")) this.open();
  }

  /** The ghost to skate against, by its id. */
  private async fetch(id: string): Promise<boolean> {
    if (!GHOST_ID.test(id)) return this.lost("Ese link de fantasma no es válido.");
    try {
      const res = await fetch(`/api/ghost?id=${id}`);
      const body = (await res.json()) as { ghost?: Ghost; error?: string };
      if (!body.ghost) return this.lost(body.error ?? "Ese fantasma ya no está.");
      this.rival = body.ghost;
      this.missing = null;
      track("ghost_open", { id });
      this.listeners.forEach((l) => l());
      return true;
    } catch {
      return this.lost("No se pudo cargar el fantasma. Probá de nuevo.");
    }
  }
  private lost(text: string): false {
    this.missing = text;
    this.listeners.forEach((l) => l());
    return false;
  }
  /** Why it couldn't be skated, read. */
  readProblem(): void {
    this.missing = null;
    this.listeners.forEach((l) => l());
  }

  /** In the park with a challenge pending: it comes up on its own, once. */
  offer(): void {
    if (this.offered || !this.rival || this.state.kind !== "idle" || hud.getSnapshot().phase !== "playing") return;
    this.offered = true;
    this.set({ kind: "menu" });
  }

  /** Into the park, or out of it (the engine's reset): whatever was on is off, and the challenge comes up again. */
  restarted(): void {
    this.close();
    this.offered = false;
    this.offer();
  }

  // --- Skating it ------------------------------------------------------------------

  open(): void {
    if (!this.busy) this.set({ kind: "menu" });
  }
  close(): void {
    this.players.clear();
    this.take = null;
    if (this.state.kind !== "idle") this.set({ kind: "idle" });
  }

  /** From where you are (or from `start`: the same place again). */
  record(look: LineLook, start: GhostStart = { ...this.here }): void {
    this.begin(null, start, look);
  }
  /** Against the ghost you came for. */
  race(): void {
    if (this.rival) this.begin(this.rival, this.rival.start, null);
  }
  /** Where the last one started. */
  get lastStart(): GhostStart | null {
    return this.start;
  }

  private begin(vs: Ghost | null, start: GhostStart, look: LineLook | null): void {
    tanda.cancel();
    this.players.clear();
    this.start = start;
    this.look = look;
    this.take = null;
    this.stopping = false;
    this.from = performance.now() + COUNTDOWN_MS;
    this.lastAt = performance.now();
    this.limit = GHOST_S * 1000;
    this.set({ kind: "countdown", vs, left: 3 });
  }

  /** "Listo": the time's up now (a combo going may still be finished). */
  stop(): void {
    this.stopping = true;
  }

  /** Every frame in the park. `make`: your state now, only called when it's kept. */
  frame(now: number, make: () => number[]): void {
    const s = this.state;
    if (s.kind !== "countdown" && s.kind !== "run") return;
    // (paused, or the tab left: it wouldn't be the same line)
    if (now - this.lastAt > 1500) return this.close();
    this.lastAt = now;
    if (s.kind === "countdown") {
      if (now < this.from) {
        const left = Math.max(1, Math.ceil((this.from - now) / 1000));
        if (left !== s.left) this.set({ ...s, left });
        return;
      }
      this.go(now, s.vs);
      this.keep(now, make);
      return;
    }
    const at = now - this.from;
    const { banked, combo } = hud.getSnapshot();
    let { points } = s;
    if (banked && banked.id !== this.bank) {
      this.bank = banked.id;
      points += banked.points;
      if (this.take && banked.line) this.take.combos.push({ at: Math.round(at), line: banked.line });
    }
    this.keep(now, make);
    if (this.stopping) {
      this.stopping = false;
      this.limit = Math.min(this.limit, at);
    }
    if (at >= this.limit && (!combo || at >= this.limit + GHOST_OVER_S * 1000)) return this.end(s.vs, points);
    const left = Math.max(0, Math.ceil((this.limit - at) / 1000));
    const theirs = s.vs ? s.vs.marks.reduce((sum, m) => (m.at <= at ? sum + m.points : sum), 0) : 0;
    if (left !== s.left || points !== s.points || theirs !== s.theirs) this.set({ ...s, left, points, theirs });
  }

  private go(now: number, vs: Ghost | null): void {
    this.from = now;
    this.bank = hud.getSnapshot().banked?.id ?? 0;
    if (vs) {
      const player = riderOf(`fantasma-${vs.id}`, vs.look);
      player.name = vs.name;
      player.samples = vs.states.map((p, i) => ({ at: now + (vs.t[i] ?? 0) - DRAWN_LATE_MS, p }));
      this.players.set(player.id, player);
    } else if (this.look && this.start) this.take = { look: this.look, start: this.start, t: [], states: [], combos: [] };
    this.set({ kind: "run", vs, left: GHOST_S, points: 0, theirs: 0 });
  }

  private keep(now: number, make: () => number[]): void {
    const { take } = this;
    if (!take) return;
    const at = Math.round(now - this.from);
    if (take.t.length && at - take.t.at(-1)! < LINE_STEP_MS - 4) return;
    take.t.push(at);
    take.states.push(make());
  }

  private end(vs: Ghost | null, points: number): void {
    this.players.clear();
    if (vs) {
      track("ghost_race", { id: vs.id, won: points > vs.points ? 1 : 0, points });
      this.set({ kind: "result", vs, points });
    } else if (this.take) this.set({ kind: "take", take: this.take, points, saving: false, error: null });
    this.take = null;
  }

  /** Saves the take: its link. */
  async send(): Promise<void> {
    const s = this.state;
    if (s.kind !== "take" || s.saving) return;
    if (!account.earns()) return;
    this.set({ ...s, saving: true, error: null });
    let error = "Sin conexión. Probá de nuevo.";
    try {
      const res = await fetch("/api/ghost", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ player: legacy.player, name: prefs.get().name, take: s.take }),
      });
      const body = (await res.json()) as { id?: string; points?: number; error?: string };
      if (this.state.kind !== "take" || this.state.take !== s.take) return;
      if (body.id) {
        track("ghost_save", { id: body.id, points: body.points ?? s.points });
        return this.set({ kind: "sent", id: body.id, points: body.points ?? s.points });
      }
      error = body.error ?? error;
    } catch {
      // (said below)
    }
    if (this.state.kind === "take" && this.state.take === s.take) this.set({ ...s, saving: false, error });
  }
}

export const ghostRun = new GhostRun();
