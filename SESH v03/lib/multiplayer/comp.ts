import { RACE_PASSES } from "../comp/course";
import { legacy } from "../legacy/client";
import { hud } from "../skate/hud-store";

/**
 * Group competitions, the game's side (the live server, realtime/comp.mjs,
 * runs them): pick a mode and everyone in the park is invited; join from the
 * banner; a countdown (frozen in place, after being moved to the start), then
 * the race, the mancha zombi or the combo battle; the result for everyone.
 * Winners claim their prestige from the game's server, which checks with the
 * live server first.
 */

export type CompMode = "race" | "zombie" | "combo";
export const COMP_MODES: readonly { id: CompMode; name: string; blurb: string }[] = [
  { id: "race", name: "Carrera", blurb: "Dos vueltas al park pasando por los aros (los altos, con ollie). Los trucos cargan el nitro. Termina cuando se completa el podio." },
  { id: "zombie", name: "Mancha zombi", blurb: "40 segundos. El zombi contagia pasando cerca. Los que sigan humanos ganan 5 por zombi; cada zombi, 5 por humano que contagió. De a 2, la mancha se pasa: el que la tiene al final no gana nada." },
  { id: "combo", name: "Batalla de combos", blurb: "Como el duelo, entre todos: 30 segundos, gana el que más puntos hace." },
];
export const modeName = (mode: CompMode): string => COMP_MODES.find((m) => m.id === mode)?.name ?? "Competencia";

export interface CompPlayer {
  id: string;
  name: string;
}

export interface PodiumEntry {
  id: string;
  name: string;
  place?: number;
  ms?: number;
  done?: boolean;
  rings?: number;
  score?: number;
  zombie?: boolean;
  first?: boolean;
  turned?: number;
}

export type CompView =
  | { phase: "idle" }
  /** Choosing a mode (`to`: a 1 vs 1 challenge to that player). */
  | { phase: "pick"; to?: CompPlayer }
  /** One is being put together: you're in it (`joined`) or invited to it. */
  | {
      phase: "lobby";
      id: string;
      mode: CompMode;
      host: CompPlayer;
      players: CompPlayer[];
      until: number;
      joined: boolean;
      mine: boolean;
      min: number;
      max: number;
      /** A 1 vs 1 challenge: only `to` can accept it. */
      to?: CompPlayer;
    }
  /** You said no to it: nothing on screen until it's over. */
  | { phase: "ignored"; id: string }
  | {
      phase: "countdown" | "live";
      id: string;
      mode: CompMode;
      players: CompPlayer[];
      /** You're racing / playing (others see it happening). */
      in: boolean;
      startsAt: number;
      endsAt: number;
      /** Carrera: passes made by each racer, and who's crossed the line. */
      progress: Record<string, number>;
      finished: string[];
      /** Mancha zombi: who's a zombie. */
      zombies: string[];
      /** Batalla: points so far. */
      scores: Record<string, number>;
    }
  | { phase: "result"; id: string; mode: CompMode; podium: PodiumEntry[]; winners: CompPlayer[]; won: boolean; was: boolean; prestige: number; until: number };

/** For the engine (positions are the park's x, y). */
export interface CompCommands {
  teleport: { x: number; y: number; heading: number | null } | null;
  /** The bell: drop the line going on (it started before). */
  discard: boolean;
  /** Combo battle over: bank the line if it's clean. */
  finish: boolean;
  /** Carrera: fire the nitro now. */
  nitro: boolean;
}

/** How much a combo fills the nitro bar (0..1): a lone ollie a little, a good line all of it. */
export const nitroFill = (points: number): number => Math.min(1, Math.sqrt(Math.max(0, points)) / 50);

const RESULT_MS = 9000;
const NOTE_MS = 3500;
const LATE_MS = 1500;

class Comp {
  private view: CompView = { phase: "idle" };
  private listeners = new Set<() => void>();
  private sender: ((msg: Record<string, unknown>) => void) | null = null;
  private timers: ReturnType<typeof setTimeout>[] = [];
  private lastBank = 0;
  private selfId = () => "";
  /** Carrera: your passes, as you make them (the server confirms). */
  passes = 0;
  note: { text: string; until: number } | null = null;
  readonly commands: CompCommands = { teleport: null, discard: false, finish: false, nitro: false };
  /** Carrera: the nitro bar (0..1); full, the Nitro button fires it. */
  nitro = 0;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  get = (): CompView => this.view;
  private set(view: CompView): void {
    this.view = view;
    this.listeners.forEach((l) => l());
  }
  private say(text: string): void {
    this.note = { text, until: Date.now() + NOTE_MS };
    this.listeners.forEach((l) => l());
    this.later(NOTE_MS + 50, () => this.listeners.forEach((l) => l()));
  }
  private later(ms: number, fn: () => void): void {
    this.timers.push(setTimeout(fn, Math.max(0, ms)));
  }
  private clearTimers(): void {
    this.timers.forEach(clearTimeout);
    this.timers = [];
  }

  attach(send: (msg: Record<string, unknown>) => void, selfId: () => string): void {
    this.sender = send;
    this.selfId = selfId;
    this.lastBank = hud.getSnapshot().banked?.id ?? 0;
    // Batalla de combos: every combo banked while it's on goes to the server.
    hud.subscribe(() => {
      const banked = hud.getSnapshot().banked;
      if (!banked || banked.id === this.lastBank) return;
      this.lastBank = banked.id;
      const v = this.view;
      // Carrera: every combo fills the nitro bar (the better the combo, the more).
      if (this.racing && banked.points > 0) {
        this.nitro = Math.min(1, this.nitro + nitroFill(banked.points));
        this.listeners.forEach((l) => l());
      }
      if (v.phase === "live" && v.mode === "combo" && v.in && Date.now() <= v.endsAt + LATE_MS && banked.points > 0) {
        this.send({ op: "combo", id: v.id, names: banked.names, base: banked.base, multiplier: banked.multiplier });
      }
    });
  }

  private send(msg: Record<string, unknown>): void {
    this.sender?.({ t: "comp", ...msg });
  }

  /** In one (or its lobby): no duels, and the pause menu stays shut. */
  get busy(): boolean {
    const v = this.view;
    return (v.phase === "lobby" && v.joined) || ((v.phase === "countdown" || v.phase === "live") && v.in);
  }
  /** Frozen on the start line during the countdown. */
  get frozen(): boolean {
    const v = this.view;
    return v.phase === "countdown" && v.in;
  }
  /** Racing right now (in it, live, not over the line yet). */
  get racing(): boolean {
    const v = this.view;
    return v.phase === "live" && v.mode === "race" && v.in && !v.finished.includes(this.selfId());
  }
  /** Fires the nitro (only with the bar full, racing). */
  fireNitro(): void {
    if (!this.racing || this.nitro < 1) return;
    this.nitro = 0;
    this.commands.nitro = true;
    this.listeners.forEach((l) => l());
  }

  /** Carrera, racing: the pass you're going for (null otherwise). */
  get racePass(): number | null {
    const v = this.view;
    if (v.phase !== "live" || v.mode !== "race" || !v.in || v.finished.includes(this.selfId())) return null;
    return this.passes < RACE_PASSES ? this.passes : null;
  }
  /** Mancha zombi on: who's a zombie (their names go red). */
  get zombies(): readonly string[] {
    const v = this.view;
    return (v.phase === "countdown" || v.phase === "live") && v.mode === "zombie" ? v.zombies : [];
  }
  get amZombie(): boolean {
    return this.zombies.includes(this.selfId());
  }

  // --- What the player does ---------------------------------------------------

  /** Choose a mode for a competition with everyone, or (`to`) a 1 vs 1 challenge. */
  pick(to?: CompPlayer): void {
    const v = this.view;
    if (v.phase === "idle" || v.phase === "result" || v.phase === "pick" || v.phase === "ignored" || ((v.phase === "countdown" || v.phase === "live") && !v.in)) {
      this.set(to ? { phase: "pick", to } : { phase: "pick" });
    }
  }
  open(mode: CompMode): void {
    const v = this.view;
    const to = v.phase === "pick" ? v.to : undefined;
    this.send(to ? { op: "open", mode, to: to.id } : { op: "open", mode });
    this.set({ phase: "idle" });
  }
  join(): void {
    const v = this.view;
    if (v.phase === "lobby" && !v.joined) this.send({ op: "join", id: v.id });
  }
  go(): void {
    const v = this.view;
    if (v.phase === "lobby" && v.mine) this.send({ op: "go", id: v.id });
  }
  /** Out of it (or "no, thanks" to the invitation). */
  leave(): void {
    const v = this.view;
    if (v.phase === "pick") return this.set({ phase: "idle" });
    if (v.phase === "result") return this.set({ phase: "idle" });
    if (v.phase === "lobby" && !v.joined) {
      // (a challenge: who sent it hears the no)
      if (v.to) this.send({ op: "leave", id: v.id });
      return this.set({ phase: "ignored", id: v.id });
    }
    if ((v.phase === "lobby" || v.phase === "countdown" || v.phase === "live") && "id" in v) {
      this.send({ op: "leave", id: v.id });
      this.set({ phase: "ignored", id: v.id });
    }
  }
  /** Carrera: went through the ring of pass k (the engine checks it). */
  passed(k: number): void {
    const v = this.view;
    if (v.phase !== "live" || v.mode !== "race" || k !== this.passes) return;
    this.passes = k + 1;
    this.send({ op: "ring", id: v.id, k });
    this.listeners.forEach((l) => l());
  }

  // --- What the server says -----------------------------------------------------

  receive(msg: Record<string, unknown>): void {
    const id = String(msg.id ?? "");
    const v = this.view;
    const me = this.selfId();
    const players = Array.isArray(msg.players) ? (msg.players as CompPlayer[]).map((p) => ({ id: String(p.id), name: String(p.name ?? "Skater") })) : [];
    const mode = (["race", "zombie", "combo"] as const).find((m) => m === msg.mode) ?? "race";
    // In one: news of another (a competition for the rest of the park) can wait.
    if (this.busy && "id" in v && id && id !== v.id && msg.op !== "error") return;
    switch (msg.op) {
      case "lobby": {
        // On the start screen or watching: not for you.
        if (hud.getSnapshot().phase === "intro" || hud.getSnapshot().phase === "watching") return;
        if (v.phase === "ignored" && v.id === id) return;
        if ((v.phase === "countdown" || v.phase === "live") && v.in) return;
        const host = msg.host as CompPlayer | undefined;
        const joined = players.some((p) => p.id === me);
        this.set({
          phase: "lobby",
          id,
          mode,
          host: { id: String(host?.id ?? ""), name: String(host?.name ?? "Skater") },
          players,
          until: Date.now() + Number(msg.ms ?? 0),
          joined,
          mine: String(host?.id ?? "") === me,
          min: Number(msg.min ?? 2),
          max: Number(msg.max ?? 8),
          ...(msg.private === true && msg.to && typeof msg.to === "object"
            ? { to: { id: String((msg.to as CompPlayer).id), name: String((msg.to as CompPlayer).name ?? "Skater") } }
            : {}),
        });
        return;
      }
      case "closed":
        if ("id" in v && v.id === id) {
          this.set({ phase: "idle" });
          if (v.phase === "lobby" && v.joined) this.say(String(msg.text ?? "Se canceló."));
        }
        return;
      case "out":
        return;
      case "error":
        this.say(String(msg.text ?? "No se pudo."));
        return;
      case "start": {
        const inIt = msg.in === true;
        if (!inIt && v.phase === "ignored" && v.id === id && mode !== "zombie") return;
        this.clearTimers();
        this.passes = 0;
        this.nitro = 0;
        const startsAt = Date.now() + Number(msg.countdownMs ?? 4000);
        const endsAt = startsAt + Number(msg.durationMs ?? 30_000);
        const spot = msg.spot as { x?: number; y?: number; heading?: number | null } | undefined;
        if (inIt && spot && Number.isFinite(spot.x) && Number.isFinite(spot.y)) {
          this.commands.teleport = { x: Number(spot.x), y: Number(spot.y), heading: Number.isFinite(spot.heading) ? Number(spot.heading) : null };
        }
        if (inIt) this.commands.discard = true;
        this.set({
          phase: "countdown",
          id,
          mode,
          players,
          in: inIt,
          startsAt,
          endsAt,
          progress: {},
          finished: [],
          zombies: Array.isArray(msg.zombies) ? msg.zombies.map(String) : [],
          scores: {},
        });
        this.later(startsAt - Date.now(), () => {
          const now = this.view;
          if (now.phase !== "countdown" || now.id !== id) return;
          if (now.in) this.commands.discard = true;
          this.set({ ...now, phase: "live" });
        });
        if (mode === "combo" && inIt) {
          this.later(endsAt - Date.now(), () => {
            const now = this.view;
            if (now.phase === "live" && now.id === id) this.commands.finish = true;
          });
        }
        return;
      }
      case "progress":
        if ((v.phase === "live" || v.phase === "countdown") && v.id === id) {
          const progress = (msg.progress ?? {}) as Record<string, number>;
          // (the server's count is the truth: a refused pass goes back)
          if (Number.isFinite(progress[me])) this.passes = Math.max(this.passes, Number(progress[me]));
          this.set({ ...v, progress, finished: Array.isArray(msg.finished) ? msg.finished.map(String) : v.finished });
        }
        return;
      case "rejected":
        if (v.phase === "live" && v.id === id && v.mode === "race" && Number.isFinite(msg.k)) {
          this.passes = Number(msg.k);
          this.say(`Ese aro no contó: ${String(msg.text ?? "")}.`);
        }
        return;
      case "infected":
        if ((v.phase === "live" || v.phase === "countdown") && v.id === id) {
          const zombies = Array.isArray(msg.zombies) ? msg.zombies.map(String) : v.zombies;
          this.set({ ...v, zombies });
          if (msg.duo === true && msg.by === me) this.say("¡Pasaste la mancha! Escapate.");
          else if (msg.duo === true && msg.who === me) this.say("¡Te pasaron la mancha! Pasásela antes de que termine.");
          else if (msg.who === me) this.say("¡Te contagiaron! Ahora sos zombi: atrapá a los demás.");
        }
        return;
      case "scores":
        if ((v.phase === "live" || v.phase === "countdown") && v.id === id) this.set({ ...v, scores: (msg.scores ?? {}) as Record<string, number> });
        return;
      case "left":
        if ((v.phase === "live" || v.phase === "countdown") && v.id === id) this.set({ ...v, players });
        return;
      case "result": {
        this.clearTimers();
        const winners = Array.isArray(msg.winners) ? (msg.winners as CompPlayer[]).map((w) => ({ id: String(w.id), name: String(w.name ?? "Skater") })) : [];
        const was = Array.isArray(msg.players) ? (msg.players as unknown[]).map(String).includes(me) : false;
        // Only who was in it sees the result card (everyone gets it in the chat).
        if (!was) {
          if ("id" in v && v.id === id) this.set({ phase: "idle" });
          return;
        }
        const won = winners.some((w) => w.id === me);
        // Your own prestige (mancha zombi pays survivors and zombies each their share; an older server, the winners).
        const awards = (msg.awards ?? null) as Record<string, number> | null;
        const prestige = awards ? Number(awards[me]) || 0 : won ? Number(msg.prestige) || 0 : 0;
        this.set({ phase: "result", id, mode, podium: (msg.podium as PodiumEntry[]) ?? [], winners, won, was, prestige, until: Date.now() + RESULT_MS });
        if (prestige > 0) void legacy.claimPrestige(id);
        this.later(RESULT_MS, () => {
          if (this.view.phase === "result" && this.view.id === id) this.set({ phase: "idle" });
        });
        return;
      }
    }
  }

  /** The connection dropped: the server took us out of whatever it was. */
  reset(): void {
    this.clearTimers();
    if (this.view.phase !== "idle") this.set({ phase: "idle" });
    this.commands.teleport = null;
  }
}

export const comp = new Comp();
