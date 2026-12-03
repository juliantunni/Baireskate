import { legacy } from "../legacy/client";
import type { GraffitiStroke } from "../legacy/types";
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
}

export interface RemotePlayer extends RemoteLook {
  id: string;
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
  at: number;
}

export interface NetView {
  status: NetStatus;
  /** Players in the park, you included (0 when not connected). */
  count: number;
  /** The last few chat lines. */
  log: readonly ChatLine[];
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
  private selfId = "";
  private ws: WebSocket | null = null;
  private view: NetView = { status: "off", count: 0, log: [] };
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
    prefs.subscribe(() => this.sendLook());
    legacy.subscribe(() => this.sendLook());
    this.connect();
  }

  private look(): RemoteLook {
    const board = legacy.activeBoard();
    return { name: prefs.get().name, char: prefs.get().character, board: { deck: board.deck, grip: board.grip, wheels: board.wheels } };
  }

  private connect(): void {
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
      ws.send(JSON.stringify({ t: "hello", player: legacy.player, ...look }));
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
      this.players.clear();
      if (this.view.status !== "full") this.set({ status: "connecting", count: 0 });
      this.scheduleRetry();
    };
  }

  private scheduleRetry(): void {
    if (this.retryTimer) return;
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
    };
  }

  private line(name: string, text: string, self: boolean): void {
    this.lineKey += 1;
    this.set({ log: [...this.view.log, { key: this.lineKey, name, text, self, at: Date.now() }].slice(-LOG_LINES) });
  }

  private receive(msg: Record<string, unknown>): void {
    switch (msg.t) {
      case "welcome": {
        this.selfId = String(msg.id ?? "");
        this.retry = 1000;
        this.players.clear();
        for (const p of (msg.players as Record<string, unknown>[]) ?? []) this.addPlayer(p);
        this.set({ status: "online", count: this.players.size + 1 });
        return;
      }
      case "full":
        this.set({ status: "full", count: 0 });
        return;
      case "join":
      case "look":
        this.addPlayer(msg);
        this.set({ count: this.players.size + 1 });
        return;
      case "leave":
        this.players.delete(String(msg.id));
        this.set({ count: this.players.size + 1 });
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
    if (!force && now - this.lastSent < SEND_MS) return;
    this.lastSent = now;
    this.send({ t: "s", p });
  }

  /** Says something in the park's chat. */
  say(text: string): void {
    const clean = text.replace(/\s+/g, " ").trim().slice(0, 120);
    if (clean) this.send({ t: "chat", text: clean });
  }

  get canChat(): boolean {
    return this.view.status === "online";
  }
}

export const net = new Net();
