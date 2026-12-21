import type { CrewInvite, CrewView } from "../crew/types";
import { blocked } from "./block";

/**
 * Private messages, the game's side (the live server only passes them on).
 * Your first line to someone is a request: they see it and accept or turn it
 * down, and only then can you talk. One window on screen: the conversation
 * you're looking at; it can be minimized (a chip with what's new) or closed
 * (which ends the conversation for both).
 * An invitation to a crew is one of these: who invites writes INVITE_TEXT, and it's answered
 * ¡Dale! / Nope. The invitation itself is on the game's server (crew.ts), so it comes up the
 * same if whoever sent it has left.
 */

export const INVITE_TEXT = "¿Te sumás a mi crew?";

export type DmState =
  /** You opened it and haven't written yet. */
  | "new"
  /** You wrote: waiting for them to accept. */
  | "asking"
  /** They wrote to you: accept or not. */
  | "asked"
  | "open"
  /** Over (they closed it, turned it down or left). */
  | "closed";

export interface DmLine {
  key: number;
  self: boolean;
  text: string;
  at: number;
}

export interface DmChat {
  /** Their id in the live room. */
  id: string;
  name: string;
  /** Their public tag (to block or report them). */
  tag: string;
  state: DmState;
  lines: readonly DmLine[];
  /** Lines you haven't seen (minimized, or another one on screen). */
  unread: number;
  /** A word from the game ("no aceptó", "se fue del park"…). */
  note: string | null;
  /** They're inviting you to their crew: waiting for your answer. */
  invite?: { id: string; name: string } | null;
  /** You invited them to yours. */
  invited?: boolean;
}

export interface DmView {
  chats: readonly DmChat[];
  /** The one on screen (null: none). */
  active: string | null;
  minimized: boolean;
}

const MAX_LINES = 100;
const MAX_CHATS = 8;

class Dm {
  private view: DmView = { chats: [], active: null, minimized: false };
  private listeners = new Set<() => void>();
  private sender: ((msg: Record<string, unknown>) => void) | null = null;
  private key = 0;
  /** Who's who (tags by id), from the live room. */
  tagOf: (id: string) => string = () => "";
  /** Their id in the live room, by tag ("" if they aren't here). */
  idOf: (tag: string) => string = () => "";
  /** An invitation came (look it up), or one of yours was answered. */
  onInvite: ((answered: boolean) => void) | null = null;
  /** Invitations already shown, while they last. */
  private offered = new Set<string>();

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  get = (): DmView => this.view;
  private set(patch: Partial<DmView>): void {
    this.view = { ...this.view, ...patch };
    this.listeners.forEach((l) => l());
  }
  private patch(id: string, change: (c: DmChat) => DmChat): void {
    this.set({ chats: this.view.chats.map((c) => (c.id === id ? change(c) : c)) });
  }
  private chat(id: string): DmChat | undefined {
    return this.view.chats.find((c) => c.id === id);
  }
  private line(self: boolean, text: string): DmLine {
    this.key += 1;
    return { key: this.key, self, text, at: Date.now() };
  }
  /** Seen now: on screen and not minimized. */
  private showing(id: string): boolean {
    return this.view.active === id && !this.view.minimized;
  }

  /** Your invitation was answered: the chip says so, if the window isn't up. */
  private news(c: DmChat): number {
    return c.invited && !this.showing(c.id) ? c.unread + 1 : c.unread;
  }

  attach(send: (msg: Record<string, unknown>) => void): void {
    this.sender = send;
  }

  // --- What the player does ---------------------------------------------------

  /** Opens a conversation with someone (or brings it back). */
  open(id: string, name: string, tag: string): void {
    if (!this.chat(id)) {
      const chat: DmChat = { id, name, tag, state: "new", lines: [], unread: 0, note: null };
      this.set({ chats: [...this.view.chats, chat].slice(-MAX_CHATS) });
    }
    this.show(id);
  }

  show(id: string): void {
    this.patch(id, (c) => ({ ...c, unread: 0 }));
    this.set({ active: id, minimized: false });
  }

  minimize(on = true): void {
    this.set({ minimized: on });
    if (!on && this.view.active) this.patch(this.view.active, (c) => ({ ...c, unread: 0 }));
  }

  send(id: string, text: string): void {
    const c = this.chat(id);
    const clean = text.replace(/\s+/g, " ").trim().slice(0, 120);
    if (!c || !clean || c.state === "asking" || c.state === "asked") return;
    this.sender?.({ op: "text", to: id, text: clean });
    this.patch(id, (x) => ({ ...x, state: x.state === "open" ? "open" : "asking", note: x.state === "open" ? null : "Esperando que acepte…", lines: [...x.lines, this.line(true, clean)].slice(-MAX_LINES) }));
  }

  accept(id: string): void {
    const c = this.chat(id);
    if (!c || c.state !== "asked") return;
    this.sender?.({ op: "accept", from: id });
    this.patch(id, (x) => ({ ...x, state: "open", note: null }));
  }

  /** Closes the window: the conversation ends for both (a request is turned down). */
  close(id: string): void {
    const c = this.chat(id);
    if (!c) return;
    if (c.state === "asked") this.sender?.({ op: "decline", from: id });
    else if (c.state === "asking" || c.state === "open") this.sender?.({ op: "close", to: id });
    const chats = this.view.chats.filter((x) => x.id !== id);
    const active = this.view.active === id ? (chats.at(-1)?.id ?? null) : this.view.active;
    this.set({ chats, active, minimized: active ? this.view.minimized : false });
  }

  // --- Crew invitations -------------------------------------------------------

  /** You invited them to your crew: they get it as a message from you. */
  sendInvite(id: string, name: string, tag: string): void {
    if (!this.chat(id)) {
      const chat: DmChat = { id, name, tag, state: "new", lines: [], unread: 0, note: null };
      this.set({ chats: [...this.view.chats, chat].slice(-MAX_CHATS) });
      // (a chip: you're in the middle of something else)
      if (!this.view.active) this.set({ active: id, minimized: true });
    }
    this.send(id, INVITE_TEXT);
    this.patch(id, (c) => ({ ...c, invited: true, note: "Invitación mandada. Esperando que conteste…" }));
  }

  /** The invitations you have now: a conversation for each new one, and the answered ones settled. */
  syncInvites(invites: readonly CrewInvite[], crew: CrewView | null): void {
    for (const id of this.offered) if (!invites.some((i) => i.id === id)) this.offered.delete(id);
    for (const c of this.view.chats) {
      if (c.invited && crew?.members.some((m) => m.tag === c.tag)) this.patch(c.id, (x) => ({ ...x, unread: this.news(x), invited: false, note: `¡${x.name} se sumó a la crew!` }));
      if (!c.invite || invites.some((i) => i.id === c.invite!.id)) continue;
      const joined = crew?.id === c.invite.id;
      if (joined && c.state === "asked") this.sender?.({ op: "accept", from: c.id });
      if (joined && c.state === "open") this.sender?.({ op: "text", to: c.id, text: "¡Dale!" });
      if (!joined && c.state === "asked") this.sender?.({ op: "decline", from: c.id });
      this.patch(c.id, (x) => ({
        ...x,
        invite: null,
        state: x.state === "asked" ? (joined ? "open" : "closed") : x.state,
        lines: joined ? [...x.lines, this.line(true, "¡Dale!")].slice(-MAX_LINES) : x.lines,
        note: joined ? `Ya estás en ${c.invite!.name}.` : "La invitación ya no está.",
      }));
    }
    for (const inv of invites) {
      if (this.offered.has(inv.id) || blocked.has(inv.byTag)) continue;
      this.offered.add(inv.id);
      const invite = { id: inv.id, name: inv.name };
      const here = this.view.chats.find((c) => c.tag === inv.byTag && inv.byTag);
      const id = here?.id || this.idOf(inv.byTag) || `crew:${inv.id}`;
      // (their message may have come before the invitation was looked up)
      const said = here?.lines.at(-1);
      const lines = said && !said.self && said.text === INVITE_TEXT ? here!.lines : [...(here?.lines ?? []), this.line(false, INVITE_TEXT)];
      const chat: DmChat = { id, name: here?.name || inv.by || "Skater", tag: inv.byTag, state: here?.state ?? "closed", lines, unread: 1, note: `Te invita a ${inv.name}.`, invite };
      this.set({ chats: [...this.view.chats.filter((c) => c.id !== id), chat].slice(-MAX_CHATS) });
      // It asks for an answer: on screen, unless you're in another conversation.
      if (!this.view.active || this.view.active === id || this.view.minimized) this.show(id);
    }
  }

  /** "Nope": the message goes, and they're told. */
  refuseInvite(id: string): void {
    const c = this.chat(id);
    if (!c) return;
    this.patch(id, (x) => ({ ...x, invite: null }));
    if (c.state === "open") this.send(id, "Nope");
    else this.close(id);
  }

  // --- What the server says -----------------------------------------------------

  receive(msg: Record<string, unknown>): void {
    const from = String(msg.from ?? msg.to ?? "");
    const name = String(msg.name ?? "Skater").slice(0, 16);
    switch (msg.op) {
      case "ask": {
        const tag = this.tagOf(from);
        // Blocked: turned down without asking you.
        if (blocked.has(tag)) {
          this.sender?.({ op: "decline", from });
          return;
        }
        const text = String(msg.text ?? "");
        const existing = this.chat(from);
        const inviting = text === INVITE_TEXT;
        if (inviting) this.onInvite?.(false);
        // (the invitation was here already: this is the same message)
        if (inviting && existing?.invite) {
          this.patch(from, (c) => ({ ...c, state: "asked" }));
          return;
        }
        const chat: DmChat = {
          id: from,
          name,
          tag,
          state: "asked",
          lines: [...(existing?.lines ?? []), this.line(false, text)].slice(-MAX_LINES),
          unread: (existing?.unread ?? 0) + 1,
          note: `${name} quiere hablar con vos.`,
        };
        this.set({ chats: [...this.view.chats.filter((c) => c.id !== from), chat].slice(-MAX_CHATS) });
        // Nothing on screen: this one comes up (minimized, so it doesn't cover the game).
        if (!this.view.active) this.set({ active: from, minimized: true });
        return;
      }
      case "accepted":
        this.patch(from, (c) => ({ ...c, state: "open", note: c.invited ? `¡${c.name} se sumó a la crew!` : `${c.name} aceptó. Ya pueden hablar.`, unread: this.news(c), invited: false }));
        if (this.chat(from)) this.onInvite?.(true);
        return;
      case "declined":
        this.patch(from, (c) => ({ ...c, state: "closed", note: c.invited ? `${c.name} dijo que no por ahora.` : `${c.name} no aceptó el mensaje.`, unread: this.news(c), invited: false }));
        this.onInvite?.(true);
        return;
      case "closed":
        this.patch(from, (c) => ({ ...c, state: "closed", note: `${c.name} cerró la conversación.` }));
        return;
      case "pending":
        this.patch(from, (c) => ({ ...c, note: "Todavía no aceptó tu mensaje." }));
        return;
      case "text": {
        const text = String(msg.text ?? "");
        if (!this.chat(from) || blocked.has(this.chat(from)!.tag)) return;
        if (text === INVITE_TEXT) this.onInvite?.(false);
        if (text === INVITE_TEXT && this.chat(from)!.invite) return;
        const seen = this.showing(from);
        const answered = !!this.chat(from)!.invited;
        this.patch(from, (c) => ({
          ...c,
          state: "open",
          invited: false,
          note: answered ? null : c.note,
          lines: [...c.lines, this.line(false, text)].slice(-MAX_LINES),
          unread: seen ? 0 : c.unread + 1,
        }));
        if (answered) this.onInvite?.(true);
        return;
      }
    }
  }

  /** They left the park. */
  gone(id: string): void {
    const c = this.chat(id);
    if (c && c.state !== "closed") this.patch(id, (x) => ({ ...x, state: "closed", note: `${x.name} se fue del park.` }));
  }

  /** The connection dropped: every conversation is over. */
  reset(): void {
    if (this.view.chats.length) this.set({ chats: this.view.chats.map((c) => ({ ...c, state: "closed", note: c.state === "closed" ? c.note : "Se cortó la conexión." })) });
  }

  /** Lines not seen yet, in every conversation. */
  get unread(): number {
    return this.view.chats.reduce((n, c) => n + c.unread, 0);
  }
}

export const dm = new Dm();
