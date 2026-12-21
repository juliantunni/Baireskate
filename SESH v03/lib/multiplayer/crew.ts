import { account } from "../account";
import { legacy } from "../legacy/client";
import { dm } from "./dm";
import { prefs } from "../skate/prefs";
import type { CrewInvite, CrewOp, CrewState, CrewView } from "../crew/types";

/**
 * Your crew (lib/crew/types.ts): who's in it and the invitations, from the game's server; its chat
 * (text, and who to talk to by voice) through the live server, grouped by the crew's key. "Silenciar
 * el global": the park's chat and voice go quiet, only the crew's are left.
 */

export interface CrewLine {
  key: number;
  tag: string;
  name: string;
  text: string;
  self: boolean;
  at: number;
}

export interface CrewClientView {
  /** Loaded at least once (signed in). */
  ready: boolean;
  crew: CrewView | null;
  invites: readonly CrewInvite[];
  /** Tricks learned, as the server counts them. */
  tricks: number;
  busy: boolean;
  error: string | null;
  /** The park's chat and voice muted (only the crew's). */
  muteGlobal: boolean;
  log: readonly CrewLine[];
  /** Crew lines you haven't seen (the chat's Crew tab closed). */
  unread: number;
}

/** What the crew needs from the live connection (net.ts sets it). */
export interface CrewLink {
  /** Your crew's key changed (or you're out: ""). */
  key(key: string): void;
  say(text: string): void;
  /** Tell someone online they've been invited (they look it up on the game's server). */
  nudge(id: string): void;
  /** Tell the crew to look again (someone joined, left, was taken out). */
  changed(key: string): void;
}

const MUTE_KEY = "sesh-mute-global";
const LOG_LINES = 100;

class Crew {
  private view: CrewClientView = { ready: false, crew: null, invites: [], tricks: 0, busy: false, error: null, muteGlobal: false, log: [], unread: 0 };
  private listeners = new Set<() => void>();
  private loadedMute = false;
  private lineKey = 0;
  private started = false;
  link: CrewLink | null = null;
  /** The chat's crew tab is open (lines read as they come). */
  reading = false;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  get = (): CrewClientView => {
    if (!this.loadedMute && typeof window !== "undefined") {
      this.loadedMute = true;
      try {
        this.view = { ...this.view, muteGlobal: localStorage.getItem(MUTE_KEY) === "1" };
      } catch {
        // Not muted.
      }
    }
    return this.view;
  };
  private set(patch: Partial<CrewClientView>): void {
    const keyBefore = this.view.crew?.key ?? "";
    this.view = { ...this.view, ...patch };
    const key = this.view.crew?.key ?? "";
    if (key !== keyBefore) this.link?.key(key);
    this.listeners.forEach((l) => l());
  }

  /** Loads it once signed in (and again when the account changes). */
  start(): void {
    if (this.started || typeof window === "undefined") return;
    this.started = true;
    let was = "";
    const follow = () => {
      const now = this.can && account.get().status !== "loading" ? legacy.player : "";
      if (now === was) return;
      was = now;
      if (now) void this.refresh();
      else this.set({ ready: false, crew: null, invites: [], tricks: 0 });
    };
    account.subscribe(follow);
    follow();
    prefs.subscribe(() => this.syncName());
    // Invitations come up as private messages, and go when they're answered.
    const offer = () => {
      if (this.view.ready) dm.syncInvites(this.view.invites, this.view.crew);
    };
    this.subscribe(offer);
    dm.onInvite = (answered) => {
      if (answered || !this.view.busy) void this.refresh();
    };
  }

  /** Signed in with Google (crews are saved in your account). */
  get can(): boolean {
    // (without the login on the server, as on your own computer: everyone)
    return account.get().status === "in" || (account.get().status !== "loading" && !account.get().configured);
  }

  /** Is this public tag in your crew (not you)? */
  isMate(tag: string): boolean {
    return !!tag && !!this.view.crew?.members.some((m) => m.tag === tag && m.tag !== legacy.myTag);
  }
  get key(): string {
    return this.view.crew?.key ?? "";
  }

  private async send(op: CrewOp): Promise<boolean> {
    this.set({ busy: true, error: null });
    try {
      const res = await fetch("/api/crew", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(op) });
      const body = (await res.json().catch(() => ({}))) as Partial<CrewState> & { error?: string };
      if (!res.ok) {
        this.set({ busy: false, error: body.error ?? "No se pudo" });
        return false;
      }
      const before = this.view.crew;
      this.set({ ready: true, busy: false, crew: body.crew ?? null, invites: body.invites ?? [], tricks: body.tricks ?? 0 });
      // (the others look again: someone came or went)
      if (op.op !== "get" && before && before.key) this.link?.changed(before.key);
      if (op.op !== "get" && body.crew?.key && body.crew.key !== before?.key) this.link?.changed(body.crew.key);
      return true;
    } catch {
      this.set({ busy: false, error: "Sin conexión" });
      return false;
    }
  }

  async refresh(): Promise<boolean> {
    if (!this.can) return false;
    const ok = await this.send({ op: "get", player: legacy.player });
    if (ok) this.syncName();
    return ok;
  }

  /** The name you joined with goes out of date when you change yours: the crew gets the new one. */
  private renamed = "";
  private syncName(): void {
    const me = this.view.crew?.members.find((m) => m.tag === legacy.myTag);
    const name = prefs.get().name.trim();
    if (!me || !name || me.name === name || this.view.busy || this.renamed === name) return;
    this.renamed = name;
    void this.send({ op: "rename", player: legacy.player, me: name });
  }
  create(name: string): Promise<boolean> {
    return this.send({ op: "create", player: legacy.player, name, me: prefs.get().name });
  }
  async invite(target: { id: string; tag: string; name: string }): Promise<boolean> {
    const ok = await this.send({ op: "invite", player: legacy.player, tag: target.tag, name: target.name });
    if (ok) {
      this.link?.nudge(target.id);
      // It reaches them as a private message from you (dm.ts).
      dm.sendInvite(target.id, target.name, target.tag);
    }
    return ok;
  }
  uninvite(tag: string): Promise<boolean> {
    return this.send({ op: "uninvite", player: legacy.player, tag });
  }
  accept(id: string): Promise<boolean> {
    return this.send({ op: "accept", player: legacy.player, crew: id, me: prefs.get().name });
  }
  decline(id: string): Promise<boolean> {
    return this.send({ op: "decline", player: legacy.player, crew: id });
  }
  /** The crew's name, changed by whoever made it. */
  title(name: string): Promise<boolean> {
    return this.send({ op: "title", player: legacy.player, name });
  }
  leave(): Promise<boolean> {
    return this.send({ op: "leave", player: legacy.player });
  }
  kick(tag: string): Promise<boolean> {
    return this.send({ op: "kick", player: legacy.player, tag });
  }
  clearError(): void {
    if (this.view.error) this.set({ error: null });
  }

  setMuteGlobal(on: boolean): void {
    try {
      localStorage.setItem(MUTE_KEY, on ? "1" : "0");
    } catch {
      // For this visit.
    }
    this.set({ muteGlobal: on });
  }

  /** Says something to the crew. */
  say(text: string): void {
    const clean = text.replace(/\s+/g, " ").trim().slice(0, 120);
    if (clean && this.key) this.link?.say(clean);
  }

  /** A crew line from the live server. */
  receive(line: Omit<CrewLine, "key" | "at">): void {
    this.lineKey += 1;
    this.set({
      log: [...this.view.log, { ...line, key: this.lineKey, at: Date.now() }].slice(-LOG_LINES),
      unread: this.reading || line.self ? this.view.unread : this.view.unread + 1,
    });
  }
  read(): void {
    if (this.view.unread) this.set({ unread: 0 });
  }
}

export const crew = new Crew();

/** The crew panel open or not (the crew button in the menu round the skater). */
const panelListeners = new Set<() => void>();
let panelOpen = false;
export const crewPanel = {
  get: (): boolean => panelOpen,
  subscribe(listener: () => void): () => void {
    panelListeners.add(listener);
    return () => panelListeners.delete(listener);
  },
  set(open: boolean): void {
    if (open === panelOpen) return;
    panelOpen = open;
    if (open) void crew.refresh();
    panelListeners.forEach((l) => l());
  },
};
