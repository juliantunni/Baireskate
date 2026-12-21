import { RACE_PASSES } from "../comp/course";
import { legacy } from "../legacy/client";
import { hud } from "../skate/hud-store";
import { cheer } from "../skate/audio/cheers";
import { holdKind, trickFamily } from "../skate/line";
import { achievements } from "../quests/achievements";
import { questAction } from "../quests/action-event";

/**
 * Group competitions, the game's side (the live server, realtime/comp.mjs,
 * runs them): pick a mode and everyone in the park is invited; join from the
 * banner; a countdown (frozen in place, after being moved to the start), then
 * the race, the mancha zombi or the combo battle; the result for everyone.
 * Winners claim their prestige from the game's server, which checks with the
 * live server first.
 */

export type CompMode = "race" | "zombie" | "combo" | "skate";
export const COMP_MODES: readonly { id: CompMode; name: string; blurb: string }[] = [
  { id: "race", name: "Carrera", blurb: "Dos vueltas al park pasando por los aros (los altos, con ollie). Los trucos cargan el nitro. Termina cuando se completa el podio." },
  { id: "zombie", name: "Mancha zombi", blurb: "40 segundos. El zombi contagia pasando cerca. Los que sigan humanos ganan 5 por zombi; cada zombi, 5 por humano que contagió. De a 2, la mancha se pasa: el que la tiene al final no gana nada." },
  { id: "combo", name: "Batalla de combos", blurb: "Como el duelo, entre todos: 30 segundos, gana el que más puntos hace." },
  {
    id: "skate",
    name: "S.K.A.T.E",
    blurb: "Por turnos, un truco en flat por vez (nada de grinds, manuals, grabs ni rampas). El que pone, pone hasta que falla; si no lo copiás, letra. En la E tenés dos intentos. Con S.K.A.T.E quedás afuera.",
  },
];
/** Modes this live server runs (S.K.A.T.E is newer: an older server doesn't know it). */
export const compModes = (features: readonly string[]) => COMP_MODES.filter((m) => m.id !== "skate" || features.includes("skate"));
export const SKATE_WORD = "SKATE";

/** S.K.A.T.E, as the server tells it. */
export interface SkateState {
  letters: Record<string, number>;
  out: string[];
  /** Whose go, and to set a trick or to match `trick`. */
  turn: string | null;
  role: "set" | "match";
  trick: string | null;
  setter: string;
  /** On their last letter, their second try. */
  second: boolean;
  go: number;
  /** When this go runs out (local clock). */
  until: number;
  last?: { who: string; ok: boolean; name?: string; why?: string; letter?: string; again?: boolean; set?: boolean };
}

/** Not a trick on flat: anything held (grinds, stalls, manuals, grabs), off a wall, or an air out of a ramp. */
const NOT_FLAT = new Set(["Wallride", "Wallie", "Air"]);
export function flatTrick(names: readonly string[]): { ok: true; name: string } | { ok: false; why: string } {
  if (names.length !== 1) return { ok: false, why: names.length ? "un solo truco por turno" : "sin truco" };
  const name = names[0]!;
  if (holdKind(name) !== null || NOT_FLAT.has(trickFamily(name))) return { ok: false, why: "solo trucos en flat" };
  return { ok: true, name };
}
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
  /** S.K.A.T.E: their letters at the end ("SK"). */
  letters?: string;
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
      /** S.K.A.T.E: letters and turns. */
      skate: SkateState | null;
    }
  | { phase: "result"; id: string; mode: CompMode; podium: PodiumEntry[]; winners: CompPlayer[]; won: boolean; was: boolean; prestige: number; until: number };

/** For the engine (positions are the park's x, y). */
export interface CompCommands {
  teleport: { x: number; y: number; heading: number | null } | null;
  /** The bell: drop the line going on (it started before). */
  discard: boolean;
  /** Combo battle over: bank the line if it's clean. */
  finish: boolean;
  /** Carrera: the nitro fires now (the bar filled up). */
  nitro: boolean;
}

/** How much a combo fills the nitro bar (0..1): a lone ollie a little, a good line all of it. */
/** Carrera: a full bar left alone (no combos) empties in this many seconds. */
export const NITRO_DRAIN_S = 25;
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
  /** Carrera: the nitro bar (0..1); full, it fires by itself. */
  nitro = 0;
  /** S.K.A.T.E: your go in progress (which one), and whether the line so far was all on flat. */
  private skateGo = 0;
  private skateFlat = true;
  private skatePopZ: number | null = null;
  private lastBail = 0;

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
    this.lastBail = hud.getSnapshot().bail?.id ?? 0;
    // S.K.A.T.E: falling on your go is a miss.
    hud.subscribe(() => {
      const bail = hud.getSnapshot().bail;
      if (!bail || bail.id === this.lastBail) return;
      this.lastBail = bail.id;
      if (this.skateGo) this.skateTry(false, "se cayó");
    });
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
      if (this.skateGo) {
        const trick = flatTrick(banked.names);
        if (trick.ok && !this.skateFlat) this.skateTry(false, "solo trucos en flat", trick.name);
        else if (trick.ok) this.skateTry(true, "", trick.name);
        else this.skateTry(false, trick.why, banked.names.join(" + "));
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
  /** Carrera: the nitro going, 1 → 0 over its seconds (the bar empties as it burns). */
  burn = 0;
  private shown = "";
  /**
   * Carrera, every frame: full, the nitro fires by itself; while it burns the bar empties; otherwise
   * it drains slowly whenever you're not in the middle of a combo.
   */
  tickNitro(dt: number, comboOn: boolean, seconds: number): void {
    if (!this.racing) {
      this.burn = 0;
      return;
    }
    if (this.burn > 0) this.burn = Math.max(0, this.burn - dt / seconds);
    else if (this.nitro >= 1) {
      this.nitro = 0;
      this.burn = 1;
      this.commands.nitro = true;
    } else if (!comboOn && this.nitro > 0) this.nitro = Math.max(0, this.nitro - dt / NITRO_DRAIN_S);
    // (the bar redraws when it moves a visible step, not every frame)
    const shown = `${Math.round(this.nitro * 200)}:${Math.round(this.burn * 200)}`;
    if (shown !== this.shown) {
      this.shown = shown;
      this.listeners.forEach((l) => l());
    }
  }

  /** In a competition that's counting down or on (the rest of the HUD's guides step aside). */
  get playing(): boolean {
    const v = this.view;
    return (v.phase === "countdown" || v.phase === "live") && v.in;
  }

  /** S.K.A.T.E: it's your go right now (to set or to match). */
  get skateTurn(): SkateState | null {
    const v = this.view;
    return v.phase === "live" && v.mode === "skate" && v.in && v.skate && v.skate.turn === this.selfId() && this.skateGo === v.skate.go ? v.skate : null;
  }
  /** The engine: a pop or a landing on your go, and whether the ground there is flat (and its height). */
  ground(kind: "pop" | "land", flat: boolean, z: number): void {
    if (!this.skateGo) return;
    if (!flat) this.skateFlat = false;
    if (kind === "pop") this.skatePopZ ??= z;
    else if (this.skatePopZ !== null && Math.abs(z - this.skatePopZ) > 3) this.skateFlat = false;
  }
  private skateTry(landed: boolean, why: string, name = ""): void {
    const v = this.view;
    const go = this.skateGo;
    this.skateGo = 0;
    if (v.phase !== "live" || v.mode !== "skate") return;
    this.send({ op: "skate", id: v.id, go, landed, name, why });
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
    if (!to) questAction("comp");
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
    this.skateGo = 0;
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
    const mode = (["race", "zombie", "combo", "skate"] as const).find((m) => m === msg.mode) ?? "race";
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
        this.burn = 0;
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
          skate: msg.skate ? this.skateFrom(msg.skate as Record<string, unknown>) : null,
        });
        this.skateGo = 0;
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
      case "skate":
        if ((v.phase === "live" || v.phase === "countdown") && v.id === id) {
          const skate = this.skateFrom(msg);
          const prev = v.skate;
          this.set({ ...v, phase: "live", skate });
          const last = skate.last;
          if (last && v.in && (prev?.go ?? -1) !== skate.go) {
            const who = last.who === me ? "Vos" : (v.players.find((p) => p.id === last.who)?.name ?? "Skater");
            if (last.letter) this.say(`${who}: ${last.letter.split("").join(".")}${last.why ? ` (${last.why})` : ""}`);
            else if (last.again) this.say(`${who}: última letra, otro intento${last.why ? ` (${last.why})` : ""}`);
            else if (!last.ok && last.set) this.say(`${who === "Vos" ? "No pusiste" : `${who} no puso`} truco${last.why ? ` (${last.why})` : ""}: pone el siguiente.`);
          }
          // Your go: from now (whatever line you're on is dropped).
          if (v.in && skate.turn === me && skate.go !== this.skateGo) {
            this.skateGo = skate.go;
            this.skateFlat = true;
            this.skatePopZ = null;
            this.commands.discard = true;
          } else if (skate.turn !== me) this.skateGo = 0;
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
        this.skateGo = 0;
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
        if (won) cheer(true, "huge");
        if (prestige > 0) void legacy.claimPrestige(id);
        if (won) {
          achievements.unlock("compe");
          if (mode === "skate") achievements.unlock("skate");
        }
        this.later(RESULT_MS, () => {
          if (this.view.phase === "result" && this.view.id === id) this.set({ phase: "idle" });
        });
        return;
      }
    }
  }

  private skateFrom(m: Record<string, unknown>): SkateState {
    const strs = (x: unknown) => (Array.isArray(x) ? x.map(String) : []);
    const last = m.last && typeof m.last === "object" ? (m.last as SkateState["last"]) : undefined;
    return {
      letters: (m.letters ?? {}) as Record<string, number>,
      out: strs(m.out),
      turn: m.turn == null ? null : String(m.turn),
      role: m.role === "match" ? "match" : "set",
      trick: typeof m.trick === "string" ? m.trick : null,
      setter: String(m.setter ?? ""),
      second: m.second === true,
      go: Number(m.go) || 0,
      until: Date.now() + (Number(m.ms) || 0),
      ...(last ? { last } : {}),
    };
  }

  /** The connection dropped: the server took us out of whatever it was. */
  reset(): void {
    this.clearTimers();
    this.skateGo = 0;
    if (this.view.phase !== "idle") this.set({ phase: "idle" });
    this.commands.teleport = null;
  }
}

export const comp = new Comp();
