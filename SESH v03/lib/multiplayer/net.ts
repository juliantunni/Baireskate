import { legacy } from "../legacy/client";
import type { GraffitiStroke } from "../legacy/types";
import { hud } from "../skate/hud-store";
import { levelOf } from "../comp/prestige";
import { comp } from "./comp";
import { duel } from "./duel";
import { CHARACTERS, prefs, type CharacterId } from "../skate/prefs";

/**
 * The live side of the park: other players riding right now (where they are,
 * ~12 times a second), the chat, and graffiti as it's painted. Talks to the
 * live server (realtime/server.mjs) over a WebSocket.
 *
 * In development it's reached at /mp on the game's own address; deployed, at
 * NEXT_PUBLIC_SESH_SERVER_URL (the Render service). Without one the game is
 * simply played solo (the park's graffiti and wear are still shared).
 */

export type NetStatus = "off" | "connecting" | "online" | "full";

export interface RemoteLook {
  name: string;
  char: CharacterId;
  board: { deck: string; grip: string; wheels: string };
  /** Level from prestige (for show). */
  lvl: number;
}

export interface RemotePlayer extends RemoteLook {
  id: string;
  /** Public, stable between visits (unlike `id`): what you mute them by. */
  tag: string;
  /** Their best combo this session. */
  best: number;
  /** They have voice chat on. */
  voice: boolean;
  /** Received states (see `encodeState` in the engine), oldest first, with when they arrived. */
  samples: { at: number; p: number[] }[];
  /** Their last chat line, shown over their head until `until`. */
  chat: { text: string; until: number } | null;
  /** Bumped when their look changes (the renderer rebuilds them). */
  lookRev: number;
}

export interface ChatLine {
  key: number;
  name: string;
  text: string;
  self: boolean;
  /** Said by the park itself (a new best skater…), not a player. */
  system: boolean;
  at: number;
}

/** Someone in the park, for the list of who's online. */
export interface RosterEntry {
  id: string;
  tag: string;
  name: string;
  best: number;
  voice: boolean;
  lvl: number;
}

/** What voice chat needs to hear from the live connection (see voice.ts). */
export interface VoiceHooks {
  /** (Re)connected: announce voice again and call whoever has it on. */
  welcome(): void;
  voice(id: string, on: boolean): void;
  signal(from: string, data: Record<string, unknown>): void;
  leave(id: string): void;
  /** The connection dropped: every call ends. */
  drop(): void;
}

export interface NetView {
  status: NetStatus;
  /** Players in the park, you included (0 when not connected). */
  count: number;
  /** The last few chat lines. */
  log: readonly ChatLine[];
  /** The other players online right now. */
  roster: readonly RosterEntry[];
}

/** How long a chat line stays over someone's head. */
export const CHAT_BUBBLE_MS = 8000;
const SEND_MS = 80;
const MAX_SAMPLES = 30;
const LOG_LINES = 6;

function serverUrl(): string | null {
  const configured = process.env.NEXT_PUBLIC_SESH_SERVER_URL;
  if (configured) return configured;
  if (process.env.NODE_ENV !== "development" || typeof window === "undefined") return null;
  return `${window.location.protocol === "https:" ? "wss" : "ws"}://${window.location.host}/mp`;
}

const isCharacter = (v: unknown): v is CharacterId => CHARACTERS.some((c) => c.id === v);

class Net {
  readonly players = new Map<string, RemotePlayer>();
  /** Your own last chat line (shown over your head). */
  ownChat: { text: string; until: number } | null = null;
  /** Where you are now (three.js x and z of the park), for voice chat's distances. */
  selfPos: { x: number; z: number; shown: boolean } | null = null;
  voiceHooks: VoiceHooks | null = null;
  private selfId = "";
  private ws: WebSocket | null = null;
  private view: NetView = { status: "off", count: 0, log: [], roster: [] };
  private listeners = new Set<() => void>();
  private started = false;
  private retry = 1000;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private lastSent = 0;
  private lastLook = "";
  private lineKey = 0;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  get = (): NetView => this.view;
  private set(patch: Partial<NetView>): void {
    this.view = { ...this.view, ...patch };
    this.listeners.forEach((l) => l());
  }

  /** Joins the park (once; reconnects on its own). */
  start(): void {
    if (this.started || typeof window === "undefined") return;
    this.started = true;
    legacy.relay = {
      stroke: (stroke: GraffitiStroke) => this.send({ t: "stroke", stroke }),
      erase: (ids: string[]) => this.send({ t: "erase", ids }),
    };
    // What the others see as your best is this session's (it starts over each time you go skate);
    // the weekly ranking keeps the week's best on the server.
    let best = hud.getSnapshot().bestLine;
    hud.subscribe(() => {
      const now = hud.getSnapshot().bestLine;
      if (now === best) return;
      if (now > best) this.send({ t: "best", v: now, banked: true });
      else this.send({ t: "best", v: now, reset: true });
      best = now;
    });
    duel.attach((msg) => this.send(msg));
    comp.attach((msg) => this.send(msg), () => this.selfId);
    prefs.subscribe(() => this.sendLook());
    legacy.subscribe(() => this.sendLook());
    // In the park only once you leave the start screen: someone sitting on the menu isn't online
    // (not in the list, not in the count).
    const follow = () => this.setPresent(hud.getSnapshot().phase !== "intro");
    hud.subscribe(follow);
    follow();
  }

  private present = false;

  /** Into the park (connect) or back to the start screen (leave it). */
  private setPresent(on: boolean): void {
    if (on === this.present) return;
    this.present = on;
    if (on) {
      this.retry = 1000;
      if (!this.ws) this.connect();
      return;
    }
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    const ws = this.ws;
    this.ws = null;
    this.selfId = "";
    this.players.clear();
    this.voiceHooks?.drop();
    duel.reset();
    comp.reset();
    ws?.close();
    if (this.view.status !== "off") this.set({ status: "connecting", count: 0, roster: [] });
  }

  private look(): RemoteLook {
    const board = legacy.activeBoard();
    return { name: prefs.get().name, char: prefs.get().character, board: { deck: board.deck, grip: board.grip, wheels: board.wheels }, lvl: levelOf(legacy.get().prestige) };
  }

  private connect(): void {
    if (!this.present) return;
    const url = serverUrl();
    if (!url) {
      this.set({ status: "off" });
      return;
    }
    this.set({ status: "connecting" });
    let ws: WebSocket;
    try {
      ws = new WebSocket(url);
    } catch {
      this.scheduleRetry();
      return;
    }
    this.ws = ws;
    ws.onopen = () => {
      const look = this.look();
      this.lastLook = JSON.stringify(look);
      ws.send(JSON.stringify({ t: "hello", player: legacy.player, best: hud.getSnapshot().bestLine, ...look }));
    };
    ws.onmessage = (event) => {
      try {
        this.receive(JSON.parse(String(event.data)) as Record<string, unknown>);
      } catch {
        // Not for us.
      }
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.selfId = "";
      this.players.clear();
      this.voiceHooks?.drop();
      duel.reset();
      comp.reset();
      if (this.view.status !== "full") this.set({ status: "connecting", count: 0, roster: [] });
      this.scheduleRetry();
    };
  }

  private scheduleRetry(): void {
    if (this.retryTimer || !this.present) return;
    // Full park: try again in a while; otherwise back off up to 15 s.
    const wait = this.view.status === "full" ? 30_000 : this.retry;
    this.retry = Math.min(this.retry * 2, 15_000);
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.connect();
    }, wait);
  }

  private send(msg: object): void {
    if (this.ws?.readyState === WebSocket.OPEN && this.selfId) this.ws.send(JSON.stringify(msg));
  }

  private sendLook(): void {
    const look = JSON.stringify(this.look());
    if (look === this.lastLook) return;
    this.lastLook = look;
    this.send({ t: "look", ...JSON.parse(look) });
  }

  private addPlayer(data: Record<string, unknown>): void {
    const id = String(data.id ?? "");
    if (!id || id === this.selfId) return;
    const prev = this.players.get(id);
    const p = Array.isArray(data.p) ? (data.p as number[]) : null;
    this.players.set(id, {
      id,
      tag: typeof data.tag === "string" ? data.tag.slice(0, 32) : (prev?.tag ?? ""),
      best: Number.isFinite(data.best) ? Number(data.best) : (prev?.best ?? 0),
      voice: typeof data.voice === "boolean" ? data.voice : (prev?.voice ?? false),
      ...this.readLook(data),
      samples: prev?.samples ?? (p ? [{ at: performance.now(), p }] : []),
      chat: prev?.chat ?? null,
      lookRev: (prev?.lookRev ?? 0) + 1,
    });
  }

  private readLook(data: Record<string, unknown>): RemoteLook {
    const board = (data.board ?? {}) as Partial<RemoteLook["board"]>;
    return {
      name: String(data.name ?? "Skater").slice(0, 16),
      char: isCharacter(data.char) ? data.char : "ardilla",
      board: { deck: board.deck ?? "#f0662a", grip: board.grip ?? "#34303e", wheels: board.wheels ?? "#f8f0d0" },
      lvl: Math.max(1, Math.floor(Number(data.lvl) || 1)),
    };
  }

  private line(name: string, text: string, self: boolean, system = false): void {
    this.lineKey += 1;
    this.set({ log: [...this.view.log, { key: this.lineKey, name, text, self, system, at: Date.now() }].slice(-LOG_LINES) });
  }

  /** Who's online, for the list (and the count). */
  private refreshRoster(): void {
    const roster = [...this.players.values()].map(({ id, tag, name, best, voice, lvl }) => ({ id, tag, name, best, voice, lvl }));
    this.set({ roster, count: this.players.size + 1 });
  }

  private receive(msg: Record<string, unknown>): void {
    switch (msg.t) {
      case "welcome": {
        this.selfId = String(msg.id ?? "");
        this.retry = 1000;
        this.players.clear();
        for (const p of (msg.players as Record<string, unknown>[]) ?? []) this.addPlayer(p);
        this.set({ status: "online" });
        this.refreshRoster();
        // (a best combo banked while offline)
        const best = hud.getSnapshot().bestLine;
        if (best > 0) this.send({ t: "best", v: best, banked: false });
        this.voiceHooks?.welcome();
        return;
      }
      case "full":
        this.set({ status: "full", count: 0, roster: [] });
        return;
      case "join":
      case "look":
        this.addPlayer(msg);
        this.refreshRoster();
        return;
      case "leave":
        this.players.delete(String(msg.id));
        this.voiceHooks?.leave(String(msg.id));
        this.refreshRoster();
        return;
      case "best": {
        const player = this.players.get(String(msg.id));
        if (!player || !Number.isFinite(msg.best)) return;
        player.best = Number(msg.best);
        this.refreshRoster();
        return;
      }
      case "voice": {
        const player = this.players.get(String(msg.id));
        if (!player) return;
        player.voice = msg.on === true;
        this.refreshRoster();
        this.voiceHooks?.voice(player.id, player.voice);
        return;
      }
      case "rtc":
        if (msg.data && typeof msg.data === "object") this.voiceHooks?.signal(String(msg.from ?? ""), msg.data as Record<string, unknown>);
        return;
      case "s": {
        const player = this.players.get(String(msg.id));
        if (!player || !Array.isArray(msg.p)) return;
        player.samples.push({ at: performance.now(), p: msg.p as number[] });
        if (player.samples.length > MAX_SAMPLES) player.samples.shift();
        return;
      }
      case "chat": {
        const text = String(msg.text ?? "");
        if (msg.system === true) {
          this.line("", text, false, true);
          return;
        }
        const until = Date.now() + CHAT_BUBBLE_MS;
        if (msg.id === this.selfId) {
          this.ownChat = { text, until };
          this.line(prefs.get().name || "Vos", text, true);
          return;
        }
        const player = this.players.get(String(msg.id));
        if (!player) return;
        player.chat = { text, until };
        this.line(player.name, text, false);
        return;
      }
      case "duel":
        duel.receive(msg);
        return;
      case "comp":
        comp.receive(msg);
        return;
      case "stroke":
        if (msg.stroke && typeof msg.stroke === "object") legacy.receiveStroke(msg.stroke as GraffitiStroke);
        return;
      case "erase":
        if (Array.isArray(msg.ids)) legacy.receiveErase(msg.ids.map(String), String(msg.by ?? ""));
        return;
    }
  }

  /** Your state for the others (the engine calls it every frame; it goes out ~12 times a second). */
  sendState(now: number, p: number[], force = false): void {
    this.selfPos = { x: p[0] ?? 0, z: p[2] ?? 0, shown: ((p[17] ?? 0) & 32) !== 0 };
    if (!force && now - this.lastSent < SEND_MS) return;
    this.lastSent = now;
    this.send({ t: "s", p });
  }

  /** Says something in the park's chat. */
  say(text: string): void {
    const clean = text.replace(/\s+/g, " ").trim().slice(0, 120);
    if (clean) this.send({ t: "chat", text: clean });
  }

  /** Voice chat on or off, for the others. */
  sendVoice(on: boolean): void {
    this.send({ t: "voice", on });
  }

  /** A voice handshake message for one player (passed on by the live server). */
  sendRtc(to: string, data: object): void {
    this.send({ t: "rtc", to, data });
  }

  get id(): string {
    return this.selfId;
  }

  get canChat(): boolean {
    return this.view.status === "online";
  }
}

export const net = new Net();
