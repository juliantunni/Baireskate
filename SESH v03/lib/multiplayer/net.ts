import { sesh } from "./sesh";
import { heardGhost } from "../ghost";
import { decodeOutfit, encodeOutfit } from "../outfit/types";
import { account } from "../account";
import { questAction } from "../quests/action-event";
import { legacy } from "../legacy/client";
import { DEFAULT_BOARD, type BoardShape, type GraffitiStroke } from "../legacy/types";
import { hud } from "../skate/hud-store";
import { levelOf } from "../comp/prestige";
import { blocked } from "./block";
import { comp } from "./comp";
import { dm } from "./dm";
import { duel } from "./duel";
import { presence } from "./presence";
import { fromWire, prefs, toWire, type CharacterId } from "../skate/prefs";
import { cheer } from "../skate/audio/cheers";
import { crew } from "./crew";
import { unpackStates } from "./state-codec.mjs";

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
  board: { deck: string; grip: string; wheels: string; trucks?: string; shape?: BoardShape };
  /** Level from prestige (for show). */
  lvl: number;
  /** They show their board (its drawings, and a close look). Unknown with an older live server. */
  pub?: boolean;
  /** Changes whenever the drawings on their board do. */
  art?: string;
  /** What they wear (lib/outfit/types: encodeOutfit). Unknown with an older live server. */
  fit?: string;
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
  /** The drawings on their board, once loaded (only if they show it). */
  drawings: { top: string | null; bottom: string | null } | null;
}

export interface ChatLine {
  key: number;
  /** Who said it (their public tag; empty for you and the park). */
  tag: string;
  name: string;
  text: string;
  self: boolean;
  /** A ghost to skate against (lib/ghost.ts), said with the line. */
  ghost?: string;
  /** Said by the park itself (a new best skater…), not a player. */
  system: boolean;
  /** The SESH's broadcast: its automatic lines ("sesh", in its own colour), or its host's ("host", their name in theirs). */
  kind?: "sesh" | "host";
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
/** How long a photo's flash (📸) stays over someone's head. */
const PHOTO_BUBBLE_MS = 2500;
const SEND_MS = 80;
const MAX_SAMPLES = 30;
/** Wait before fetching someone's board drawings (see loadDrawings). */
const DRAWINGS_WAIT_MS = 2500;
/** Lines kept for the chat's history. */
const LOG_LINES = 150;

function serverUrl(): string | null {
  const configured = process.env.NEXT_PUBLIC_SESH_SERVER_URL;
  if (configured) return configured;
  if (process.env.NODE_ENV !== "development" || typeof window === "undefined") return null;
  return `${window.location.protocol === "https:" ? "wss" : "ws"}://${window.location.host}/mp`;
}


class Net {
  readonly players = new Map<string, RemotePlayer>();
  /** Your own last chat line (shown over your head). */
  ownChat: { text: string; until: number } | null = null;
  /** Where you are now (three.js x and z of the park), for voice chat's distances. */
  selfPos: { x: number; z: number; shown: boolean } | null = null;
  voiceHooks: VoiceHooks | null = null;
  /** What the live server can do (an older one: private messages and 1 vs 1 challenges aren't there). */
  features: readonly string[] = [];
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
      live: () => this.view.status === "online",
      notice: (text: string) => this.line("", text, false, true),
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
    dm.attach((msg) => this.send({ t: "dm", ...msg }));
    dm.tagOf = (id) => this.players.get(id)?.tag ?? "";
    dm.idOf = (tag) => (tag ? ([...this.players.entries()].find(([, p]) => p.tag === tag)?.[0] ?? "") : "");
    comp.attach((msg) => this.send(msg), () => this.selfId);
    sesh.attach((msg) => this.send(msg), () => this.selfId);
    crew.link = {
      key: (key) => {
        this.send({ t: "crew", key });
        this.voiceHooks?.welcome();
      },
      say: (text) => this.send({ t: "cchat", text }),
      nudge: (id) => this.send({ t: "cinvite", to: id }),
      changed: (key) => this.send({ t: "cup", key }),
    };
    crew.start();
    // Muting the park: its lines go from the chat (they come back when you unmute).
    let muted = crew.get().muteGlobal;
    crew.subscribe(() => {
      if (crew.get().muteGlobal === muted) return;
      muted = crew.get().muteGlobal;
      this.voiceHooks?.welcome();
      this.set({});
    });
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
    sesh.reset();
    dm.reset();
    ws?.close();
    if (this.view.status !== "off") this.set({ status: "connecting", count: 0, roster: [] });
  }

  /** How you look to the others. */
  look(): RemoteLook {
    const board = legacy.activeBoard();
    // (a guest's boards aren't saved on the server: nothing to show)
    // (every board is public now)
    const pub = account.earns();
    return {
      name: prefs.get().name,
      char: toWire(prefs.get().character) as CharacterId,
      board: { deck: board.deck, grip: board.grip, wheels: board.wheels, trucks: board.trucks ?? DEFAULT_BOARD.trucks, ...(board.shape ? { shape: board.shape } : {}) },
      lvl: levelOf(legacy.get().prestige),
      pub,
      art: pub ? legacy.artVersion() : "",
      fit: encodeOutfit(legacy.get().outfit),
    };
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
    // (where everyone rides comes packed, once per tick: state-codec.mjs)
    ws.binaryType = "arraybuffer";
    ws.onopen = () => {
      const look = this.look();
      this.lastLook = JSON.stringify(look);
      ws.send(JSON.stringify({ t: "hello", player: legacy.player, best: hud.getSnapshot().bestLine, caps: ["bin"], ...look, ...(crew.key ? { crew: crew.key } : {}) }));
    };
    ws.onmessage = (event) => {
      if (event.data instanceof ArrayBuffer) {
        this.receiveStates(event.data);
        return;
      }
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
      sesh.reset();
      dm.reset();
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

  /** Took a photo: the others see its flash over your head. */
  photo(): void {
    this.send({ t: "photo" });
  }

  /** Says hi to someone: they're told, and see it over your head. */
  wave(id: string): void {
    this.ownChat = { text: "¡Ey!", until: Date.now() + CHAT_BUBBLE_MS };
    this.send({ t: "wave", to: id });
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
    const look = this.readLook(data);
    this.players.set(id, {
      id,
      tag: typeof data.tag === "string" ? data.tag.slice(0, 32) : (prev?.tag ?? ""),
      best: Number.isFinite(data.best) ? Number(data.best) : (prev?.best ?? 0),
      voice: typeof data.voice === "boolean" ? data.voice : (prev?.voice ?? false),
      ...look,
      samples: prev?.samples ?? (p ? [{ at: performance.now(), p }] : []),
      chat: prev?.chat ?? null,
      lookRev: (prev?.lookRev ?? 0) + 1,
      // (same drawings as before: kept, no need to load them again)
      drawings: prev?.drawings && look.pub !== false && prev.art === look.art ? prev.drawings : null,
    });
    if (!this.players.get(id)!.drawings) this.loadDrawings(id);
  }

  /** Their board's drawings, by version (several players never share one, but a rejoin does). */
  private drawingCache = new Map<string, { top: string | null; bottom: string | null }>();
  private loadDrawings(id: string): void {
    const player = this.players.get(id);
    // (an older live server doesn't say: ask anyway, the game's server only answers if they show it)
    if (!player || !player.tag || player.pub === false || (player.pub === true && !player.art)) return;
    const key = `${player.tag}:${player.art ?? "?"}`;
    const cached = this.drawingCache.get(key);
    if (cached) {
      player.drawings = cached;
      return;
    }
    // (a little later, and once while they keep drawing: their board reaches the game's server
    // after the look that announces it)
    clearTimeout(this.drawingTimers.get(id));
    this.drawingTimers.set(
      id,
      setTimeout(() => {
        this.drawingTimers.delete(id);
        this.fetchDrawings(id, key);
      }, DRAWINGS_WAIT_MS),
    );
  }
  private drawingTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private fetchDrawings(id: string, key: string): void {
    const player = this.players.get(id);
    if (!player) return;
    void legacy.publicBoard(player.tag).then((board) => {
      const now = this.players.get(id);
      if (!board || !now || `${now.tag}:${now.art ?? "?"}` !== key || (!board.top && !board.bottom)) return;
      const drawings = { top: board.top, bottom: board.bottom };
      if (this.drawingCache.size > 40) this.drawingCache.clear();
      this.drawingCache.set(key, drawings);
      now.drawings = drawings;
      now.lookRev += 1;
    });
  }

  private readLook(data: Record<string, unknown>): RemoteLook {
    const board = (data.board ?? {}) as Partial<RemoteLook["board"]>;
    return {
      name: String(data.name ?? "Skater").slice(0, 16),
      char: fromWire(data.char),
      board: { deck: board.deck ?? "#f0662a", grip: board.grip ?? "#34303e", wheels: board.wheels ?? "#f8f0d0", ...(typeof board.trucks === "string" && /^#[0-9a-f]{6}$/i.test(board.trucks) ? { trucks: board.trucks } : {}), ...(board.shape === "vieja" ? { shape: board.shape } : {}) },
      lvl: Math.max(1, Math.floor(Number(data.lvl) || 1)),
      ...(typeof data.pub === "boolean" ? { pub: data.pub } : {}),
      ...(typeof data.art === "string" ? { art: data.art.slice(0, 32) } : {}),
      ...(typeof data.fit === "string" ? { fit: encodeOutfit(decodeOutfit(data.fit)) } : {}),
    };
  }

  private line(name: string, text: string, self: boolean, system = false, tag = "", ghost?: string): void {
    this.lineKey += 1;
    this.set({ log: [...this.view.log, { key: this.lineKey, tag, name, text, self, system, at: Date.now(), ...(ghost ? { ghost } : {}) }].slice(-LOG_LINES) });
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
        this.features = Array.isArray(msg.features) ? msg.features.map(String) : [];
        this.retry = 1000;
        this.players.clear();
        for (const p of (msg.players as Record<string, unknown>[]) ?? []) this.addPlayer(p);
        for (const p of this.players.values()) presence.here(p.tag);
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
      // A moderator gave you another name (/admin): it's yours from now on, here too.
      case "rename": {
        const name = String(msg.name ?? "").slice(0, 16);
        if (name && name !== prefs.get().name) prefs.set({ name });
        return;
      }
      case "join":
      case "look":
        this.addPlayer(msg);
        if (msg.t === "join") {
          const p = this.players.get(String(msg.id));
          if (p && !blocked.has(p.tag)) presence.joined(p);
        }
        this.refreshRoster();
        return;
      case "leave":
        this.players.delete(String(msg.id));
        presence.gone(String(msg.id));
        dm.gone(String(msg.id));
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
      case "s":
        // (one state as JSON: an older live server)
        if (Array.isArray(msg.p)) this.addSample(String(msg.id), msg.p as number[]);
        return;
      case "chat": {
        const { text, ghost } = msg.system === true ? { text: String(msg.text ?? ""), ghost: undefined } : heardGhost(String(msg.text ?? ""));
        if (msg.system === true) {
          this.line("", text, false, true);
          // The park's new best: the crew cheers (loud if it's you).
          if (text.includes("es ahora el mejor del park")) cheer(text.includes(` ${prefs.get().name} es ahora`));
          return;
        }
        const until = Date.now() + CHAT_BUBBLE_MS;
        if (msg.id === this.selfId) {
          this.ownChat = { text, until };
          this.line(prefs.get().name || "Vos", text, true, false, "", ghost);
          return;
        }
        const player = this.players.get(String(msg.id));
        if (!player || blocked.has(player.tag)) return;
        // (the park muted: only your crew's lines)
        if (this.parkMuted && !crew.isMate(player.tag)) return;
        player.chat = { text, until };
        this.line(player.name, text, false, false, player.tag, ghost);
        return;
      }
      case "cchat": {
        const text = String(msg.text ?? "");
        const self = msg.id === this.selfId;
        const player = self ? null : this.players.get(String(msg.id));
        if (!self && (!player || blocked.has(player.tag))) return;
        const until = Date.now() + CHAT_BUBBLE_MS;
        if (self) this.ownChat = { text, until };
        else if (player) player.chat = { text, until };
        crew.receive({ tag: self ? "" : player!.tag, name: self ? prefs.get().name || "Vos" : player!.name, text, self });
        return;
      }
      case "wave": {
        // Someone's saying hi to you.
        const player = this.players.get(String(msg.from ?? ""));
        if (!player || blocked.has(player.tag)) return;
        player.chat = { text: "¡Ey!", until: Date.now() + CHAT_BUBBLE_MS };
        presence.waved(player);
        return;
      }
      case "photo": {
        // Someone took a photo (a bot too): its flash over their head.
        const player = this.players.get(String(msg.id ?? ""));
        if (!player || blocked.has(player.tag)) return;
        player.chat = { text: "📸", until: Date.now() + PHOTO_BUBBLE_MS };
        return;
      }
      case "cinvite":
        // Invited to a crew: it's on the game's server (the crew panel shows it).
        if (!blocked.has(this.players.get(String(msg.from ?? ""))?.tag)) void crew.refresh().then(() => this.onCrewInvite?.(String(msg.name ?? "")));
        return;
      case "cup":
        void crew.refresh();
        return;
      case "dm":
        dm.receive(msg);
        return;
      case "duel":
        duel.receive(msg);
        return;
      case "comp": {
        // A challenge from someone you blocked: turned down without asking you.
        const to = msg.to as { id?: string } | undefined;
        const host = msg.host as { id?: string } | undefined;
        if (msg.op === "lobby" && msg.private === true && to?.id === this.selfId && blocked.has(this.players.get(String(host?.id ?? ""))?.tag)) {
          this.send({ t: "comp", op: "leave", id: msg.id });
          return;
        }
        comp.receive(msg);
        return;
      }
      case "sesh": {
        const line = sesh.receive(msg);
        if (line) {
          this.lineKey += 1;
          const chat: ChatLine = { key: this.lineKey, tag: "", name: line.name ?? "SESH", text: line.text, self: false, system: line.kind === "auto", kind: line.kind === "host" ? "host" : "sesh", at: Date.now() };
          this.set({ log: [...this.view.log, chat].slice(-LOG_LINES) });
        }
        return;
      }
      case "stroke":
        if (msg.stroke && typeof msg.stroke === "object") legacy.receiveStroke(msg.stroke as GraffitiStroke);
        return;
      case "erase":
        if (Array.isArray(msg.ids)) legacy.receiveErase(msg.ids.map(String), String(msg.by ?? ""));
        return;
    }
  }

  private addSample(id: string, p: number[]): void {
    const player = this.players.get(id);
    if (!player) return;
    player.samples.push({ at: performance.now(), p });
    if (player.samples.length > MAX_SAMPLES) player.samples.shift();
  }

  /** Everyone's new states, packed (one message per tick from the live server). */
  private receiveStates(data: ArrayBuffer): void {
    for (const s of unpackStates(data) ?? []) this.addSample(`s${s.n}`, s.p);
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
    if (!clean) return;
    this.send({ t: "chat", text: clean });
    questAction("chat");
  }

  /** Voice chat on or off, for the others (`crewOnly`: only your crew hears you, and you them). */
  sendVoice(on: boolean, crewOnly = false): void {
    this.send({ t: "voice", on, ...(crewOnly ? { crew: true } : {}) });
  }

  /** The park's chat and voice muted (you have a crew and chose only its). */
  get parkMuted(): boolean {
    return crew.get().muteGlobal && crew.key !== "";
  }

  /** Someone invited you to their crew (the HUD shows a notice). */
  onCrewInvite: ((by: string) => void) | null = null;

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
