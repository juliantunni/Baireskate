import { hud } from "../skate/hud-store";

/**
 * Duels, the game's side: challenge someone (tap them, or from the list of who's
 * online), they accept and are brought to you, a countdown, then 30 seconds to
 * score the most. The live server (realtime/duel.mjs) runs the clock, checks
 * every combo and decides who won; here we show it, move the challenged player,
 * and report each combo banked during the duel.
 */

export type DuelView =
  | { phase: "idle" }
  /** You tapped someone: are you sure? */
  | { phase: "confirm"; to: string; name: string }
  | { phase: "inviting"; id: string; name: string; until: number }
  | { phase: "invited"; id: string; name: string; until: number }
  | { phase: "countdown" | "live"; id: string; rival: string; startsAt: number; endsAt: number; mine: number; theirs: number }
  | { phase: "result"; outcome: "win" | "lose" | "draw"; rival: string; mine: number; theirs: number; forfeit: boolean; until: number };

/** For the engine: things to do in the game itself (positions are the park's x, y). */
export interface DuelCommands {
  teleport: { x: number; y: number } | null;
  /** The bell: drop whatever line was going (it started before the duel). */
  discard: boolean;
  /** Time's up: bank the line if you're rolling clean. */
  finish: boolean;
}

/** After the bell, combos still landing go up for this long (the server allows a bit more). */
const LATE_MS = 1500;
const RESULT_MS = 7000;
const NOTE_MS = 3500;

class Duel {
  private view: DuelView = { phase: "idle" };
  private listeners = new Set<() => void>();
  private sender: ((msg: Record<string, unknown>) => void) | null = null;
  private timers: ReturnType<typeof setTimeout>[] = [];
  private lastBank = 0;
  /** A short line for the HUD ("Beto rechazó el duelo"…). */
  note: { text: string; until: number } | null = null;
  readonly commands: DuelCommands = { teleport: null, discard: false, finish: false };

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  get = (): DuelView => this.view;
  private set(view: DuelView): void {
    this.view = view;
    this.listeners.forEach((l) => l());
  }
  private say(text: string): void {
    this.note = { text, until: Date.now() + NOTE_MS };
    this.listeners.forEach((l) => l());
    this.later(NOTE_MS + 50, () => this.listeners.forEach((l) => l()));
  }
  private later(ms: number, fn: () => void): void {
    this.timers.push(setTimeout(fn, ms));
  }
  private clearTimers(): void {
    this.timers.forEach(clearTimeout);
    this.timers = [];
  }

  /** The live connection hands us its send (and starts reporting combos). */
  attach(send: (msg: Record<string, unknown>) => void): void {
    this.sender = send;
    this.lastBank = hud.getSnapshot().banked?.id ?? 0;
    hud.subscribe(() => {
      const banked = hud.getSnapshot().banked;
      if (!banked || banked.id === this.lastBank) return;
      this.lastBank = banked.id;
      const v = this.view;
      if ((v.phase === "live" && Date.now() <= v.endsAt + LATE_MS) && banked.points > 0) {
        this.send({ op: "combo", id: v.id, names: banked.names, base: banked.base, multiplier: banked.multiplier });
      }
    });
  }

  private send(msg: Record<string, unknown>): void {
    this.sender?.({ t: "duel", ...msg });
  }

  /** Busy with a duel (or an invite): no new challenges. */
  get busy(): boolean {
    return this.view.phase !== "idle" && this.view.phase !== "result" && this.view.phase !== "confirm";
  }

  // --- What the player does ---------------------------------------------------

  /** Tapped someone in the park: ask first. */
  ask(to: string, name: string): void {
    if (this.busy || !this.sender) return;
    this.set({ phase: "confirm", to, name });
  }

  invite(to: string, name: string): void {
    if (this.busy || !this.sender) return;
    this.send({ op: "invite", to });
    // (until the server answers)
    this.set({ phase: "inviting", id: "", name, until: Date.now() + 15_000 });
  }

  accept(): void {
    if (this.view.phase === "invited") this.send({ op: "accept", id: this.view.id });
  }

  /** Turn down an invite, or call off yours. */
  decline(): void {
    const v = this.view;
    if ((v.phase === "invited" || v.phase === "inviting") && v.id) this.send({ op: "decline", id: v.id });
    if (v.phase === "invited" || v.phase === "inviting" || v.phase === "confirm" || v.phase === "result") this.set({ phase: "idle" });
  }

  // --- What the server says -----------------------------------------------------

  receive(msg: Record<string, unknown>): void {
    const id = String(msg.id ?? "");
    const v = this.view;
    switch (msg.op) {
      case "pending":
        this.set({ phase: "inviting", id, name: String(msg.name ?? "Skater"), until: Date.now() + Number(msg.ms ?? 15_000) });
        return;
      case "invited":
        // On the start screen (not in the park yet): no.
        if (hud.getSnapshot().phase === "intro" || hud.getSnapshot().phase === "watching") {
          this.send({ op: "decline", id });
          return;
        }
        if (this.busy) return;
        this.set({ phase: "invited", id, name: String(msg.name ?? "Skater"), until: Date.now() + Number(msg.ms ?? 15_000) });
        return;
      case "declined":
        if (v.phase === "inviting") this.set({ phase: "idle" });
        this.say(`${String(msg.name ?? "Skater")} rechazó el duelo.`);
        return;
      case "cancelled":
        if (v.phase === "invited" || v.phase === "inviting") this.set({ phase: "idle" });
        this.say(`${String(msg.name ?? "Skater")} canceló el duelo.`);
        return;
      case "expired":
        if (v.phase === "invited" || v.phase === "inviting") this.set({ phase: "idle" });
        if (v.phase === "inviting") this.say("No respondió al duelo.");
        return;
      case "closed":
        if (v.phase === "invited" || v.phase === "inviting") this.set({ phase: "idle" });
        return;
      case "error":
        if (v.phase === "inviting") this.set({ phase: "idle" });
        this.say(String(msg.text ?? "No se pudo."));
        return;
      case "start": {
        this.clearTimers();
        const startsAt = Date.now() + Number(msg.countdownMs ?? 4000);
        const endsAt = startsAt + Number(msg.durationMs ?? 30_000);
        const rival = String((msg.rival as { name?: string } | undefined)?.name ?? "Skater");
        // The challenged player goes to the challenger (the first numbers of their state: x, height, y).
        const spot = Array.isArray(msg.spot) ? (msg.spot as number[]) : null;
        if (spot && Number.isFinite(spot[0]) && Number.isFinite(spot[2])) this.commands.teleport = { x: spot[0]!, y: spot[2]! };
        this.set({ phase: "countdown", id, rival, startsAt, endsAt, mine: 0, theirs: 0 });
        this.later(startsAt - Date.now(), () => {
          const now = this.view;
          if (now.phase !== "countdown" || now.id !== id) return;
          this.commands.discard = true;
          this.set({ ...now, phase: "live" });
        });
        this.later(endsAt - Date.now(), () => {
          if (this.view.phase === "live" && this.view.id === id) this.commands.finish = true;
        });
        return;
      }
      case "score":
        if ((v.phase === "live" || v.phase === "countdown") && v.id === id) this.set({ ...v, mine: Number(msg.mine) || 0, theirs: Number(msg.theirs) || 0 });
        return;
      case "result": {
        this.clearTimers();
        const rival = v.phase === "live" || v.phase === "countdown" ? v.rival : "Skater";
        const outcome = msg.outcome === "win" || msg.outcome === "lose" ? msg.outcome : "draw";
        this.set({ phase: "result", outcome, rival, mine: Number(msg.mine) || 0, theirs: Number(msg.theirs) || 0, forfeit: msg.forfeit === true, until: Date.now() + RESULT_MS });
        this.later(RESULT_MS, () => {
          if (this.view.phase === "result") this.set({ phase: "idle" });
        });
        return;
      }
    }
  }

  /** The connection dropped: the server ends whatever we were in. */
  reset(): void {
    this.clearTimers();
    if (this.view.phase !== "idle") this.set({ phase: "idle" });
    this.commands.teleport = null;
  }
}

export const duel = new Duel();
