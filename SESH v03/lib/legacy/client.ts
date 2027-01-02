import "../diag-reset";
import { decodeOutfit, encodeOutfit, type Outfit } from "../outfit/types";
import { account } from "@/lib/account";
import type { LineReport } from "@/lib/skate/line";
import { hud } from "../skate/hud-store";
import { LEVEL, LEVEL_NO_COUNT } from "../skate/level";
import { prefs, toWire } from "../skate/prefs";
import { CAN_INK, colorIdOf, paintOf, strokeInk } from "./paint";
import { simplifyStroke } from "./simplify";
import { DAILY_COIN_CAP, coinDayKey, coinsFor } from "./unlocks";
import { dayNumber } from "../quests/daily-picks";
import { questAction } from "../quests/action-event";
import { DEFAULT_BOARD, WEAR_MAX_MARKS, type BoardDesign, type PublicCard, type GraffitiStroke, type ParkOp, type ParkReport, type ParkSync, type PlayerProfile, type WearBase, type WearMark } from "./types";
import { SESH_BOARD } from "../quests/rewards";

/**
 * The game's side of Legacy: keeps the park's graffiti and floor wear in step
 * with the park server (shared by every device that plays this park), and the
 * player's coins, purchases and best combo.
 *
 * The renderer listens here: `onStrokes` gets the whole list of graffiti when
 * it changes; `onWear` gets either a full redraw (a base picture plus marks) or
 * just new marks to draw on top.
 *
 * Every banked combo pays coins (see unlocks.coinsFor); coins buy colours and
 * tools for graffiti. The server keeps the count and decides.
 */

// (each ask runs a function on the server, and its CPU is what the hosting plan runs out of first)
/** Between asks for what's new: with the live connection up others' graffiti comes over it, so only now and then. */
const POLL_LIVE_MS = 90_000;
const POLL_MS = 30_000;
/** It didn't answer: again soon. */
const RETRY_MS = 10_000;
/** Between batches of floor marks (sooner when there are many; leaving sends what's left). */
const FLUSH_MS = 20_000;
const FLUSH_FULL = 300;
const API = "/api/park";

export type WearUpdate = { reset: true; base: string | null; marks: WearMark[] } | { reset: false; marks: WearMark[] };

export interface LegacyView {
  /** Coins to spend; null until the server answers. */
  coins: number | null;
  /** Shop items bought. */
  owned: readonly string[];
  /** Biggest combo ever banked (all sessions). */
  bestCombo: number;
  /** The board collection, and the one you ride. */
  boards: readonly BoardDesign[];
  activeBoard: string;
  /** Coins from the last banked combo; `id` changes so the HUD can pop it. */
  earned: { coins: number; id: number } | null;
  /** Talking to the park server right now. */
  online: boolean;
  /** The park is shared online: you erase only your own graffiti and nobody cleans the floor. */
  shared: boolean;
  /** Paint left in each colour's can (0..CAN_INK); empty until the server answers. */
  paint: Readonly<Record<string, number>>;
  /** Coins combos earned today (at most DAILY_COIN_CAP). */
  sessionCoins: number;
  /** Coins earned as a guest on this device, waiting for an account (they move to it when you sign in). */
  pending: number;
  /** Talking to Diógenes: the streak as the server has it (0: none yet). */
  streak: number;
  /** Diógenes as the account has it: the last day you talked to him and the streak then (null: never, or no account). */
  daily: { day: number; streak: number } | null;
  /** Quests the server has paid for (ids), see lib/quests. */
  quests: Readonly<Record<string, number>>;
  /** The last stroke was refused (an empty can, painted too far away…), and why. */
  outOfPaint: { id: number; text: string } | null;
  /** Prestige from competitions won (lib/comp/prestige.ts). */
  prestige: number;
  /** The colour of your own can (the rat's present), once you have it. */
  customColor: string | null;
  /** Logged in as a moderator (at /admin): the eraser takes anyone's graffiti. */
  admin: boolean;
  /** Others see your board's drawings (and can look at it closely). */
  boardPublic: boolean;
  /** Park achievements the server has paid for (ids), see lib/achievements-rewards.ts. */
  achievements: Readonly<Record<string, number>>;
  /** Tricks the server knows you've learned (lib/progress/catalog.ts ids). */
  learned: readonly string[];
  /** What the server knows you've been told already (lib/seen.ts). */
  seen: readonly string[];
  /** Months you won the monthly ranking (YYYY-MM). */
  champion: readonly string[];
  /** What you wear (lib/outfit). */
  outfit: Outfit;
  /** You came with an invitation still to pay: different tricks landed so far (lib/invite.ts). */
  inviteTricks: number | null;
  /** Invitations of yours that paid you. */
  invited: number;
  /** The invitation you came with just paid (0: not this visit). */
  invitePaid: number;
}

function playerId(): string {
  try {
    const saved = localStorage.getItem("sesh-player");
    if (saved && /^[\w-]{4,64}$/.test(saved)) return saved;
    const id = `p-${crypto.randomUUID?.() ?? Math.random().toString(36).slice(2)}`.slice(0, 40);
    localStorage.setItem("sesh-player", id);
    return id;
  } catch {
    return `p-${Math.random().toString(36).slice(2, 12)}`;
  }
}

/** The server said no (not enough coins…), as opposed to not answering. */
class Refused extends Error {}

/** A request the browser still delivers after the page is gone carries at most 64 KB. */
const KEEPALIVE_BYTES = 60_000;

/** All a level may ask of the server: who you are, what you wear and your boards (never coins, records nor Villa Luro's floor). */
const ON_A_LEVEL: readonly ParkOp["op"][] = ["profile", "outfit", "boardSave", "boardSelect", "boardPublic"];

async function post<T>(op: ParkOp, keepalive = false): Promise<T> {
  if (LEVEL && !ON_A_LEVEL.includes(op.op)) throw new Refused(LEVEL_NO_COUNT);
  const res = await fetch(API, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(op), keepalive });
  if (res.status === 400) throw new Refused(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "no");
  if (!res.ok) throw new Error(`park ${res.status}`);
  return (await res.json()) as T;
}

/** Why a guest can't (account.ts): playing without logging in earns and saves nothing. */
const OUTFIT_STORAGE = "sesh-outfit";
const GUEST = "Entrá con Google para ganar monedas y guardar tu progreso";

class LegacyClient {
  readonly player = typeof window === "undefined" ? "server" : playerId();
  private view: LegacyView = { coins: null, owned: [], bestCombo: 0, boards: [DEFAULT_BOARD], activeBoard: DEFAULT_BOARD.id, earned: null, online: false, shared: false, paint: {}, sessionCoins: 0, pending: 0, streak: 0, daily: null, outOfPaint: null, quests: {}, prestige: 0, admin: false, customColor: null, boardPublic: true, achievements: {}, learned: [], seen: [], champion: [], outfit: {}, inviteTricks: null, invited: 0, invitePaid: 0 };
  /** This session's id (a new one each time you go skate): coins are capped per session. */
  private session = "";
  private refusedId = 0;
  private listeners = new Set<() => void>();
  private strokeListeners = new Set<(strokes: GraffitiStroke[]) => void>();
  private wearListeners = new Set<(update: WearUpdate) => void>();
  private strokes = new Map<string, GraffitiStroke>();
  /** Strokes painted here that the server hasn't confirmed yet. */
  private unsentStrokes = new Map<string, GraffitiStroke>();
  private rev = 0;
  private epoch = 0;
  private upto = 0;
  private lastSeq = 0;
  /** How other players see you as an author (the server works it out: your id stays private). */
  private tag = "";
  private base: string | null = null;
  private serverMarks: WearMark[] = [];
  /** Marks drawn here and not yet sent; and the server numbers of ours already drawn. */
  private pending: Omit<WearMark, "seq">[] = [];
  private sending: Omit<WearMark, "seq">[] = [];
  private ownSeqs = new Set<number>();
  private started = false;
  private timers: ReturnType<typeof setInterval>[] = [];
  private lastBank = 0;
  /** Set by the renderer: ends the marks being laid down right now, so they can be sent. */
  closeMarks: (() => void) | null = null;
  /** Set by the live connection: passes your strokes and erasures on to the players in the park right now. */
  relay: {
    stroke?: (stroke: GraffitiStroke) => void;
    erase?: (ids: string[]) => void;
    /** Is it up? */
    live?: () => boolean;
    /** A line from the park in the chat (only you see it). */
    notice?: (text: string) => void;
  } = {};

  /** How the others (and the weekly ranking) see you; empty until the server answers. */
  get myTag(): string {
    return this.tag;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  get = (): LegacyView => this.view;
  private set(patch: Partial<LegacyView>): void {
    this.view = { ...this.view, ...patch };
    this.listeners.forEach((l) => l());
  }

  onStrokes(listener: (strokes: GraffitiStroke[]) => void): () => void {
    this.strokeListeners.add(listener);
    listener(this.strokeList());
    return () => this.strokeListeners.delete(listener);
  }

  onWear(listener: (update: WearUpdate) => void): () => void {
    this.wearListeners.add(listener);
    listener({ reset: true, base: this.base, marks: this.allMarks() });
    return () => this.wearListeners.delete(listener);
  }

  start(): void {
    if (this.started || typeof window === "undefined") return;
    this.started = true;
    this.loadCachedBoards();
    this.loadCachedOutfit();
    void this.loadProfile();
    void this.checkAdmin();
    // (the rest is Villa Luro's: its graffiti and floor, and the coins)
    if (LEVEL) return this.set({ online: true });
    void this.poll(true);
    // (not while the tab is hidden: a phone with the game left open shouldn't keep asking the database)
    this.timers.push(
      setInterval(() => {
        const wait = !this.view.online ? RETRY_MS : this.relay.live?.() ? POLL_LIVE_MS : POLL_MS;
        if (document.visibilityState === "visible" && Date.now() - this.polledAt >= wait) void this.poll(false);
      }, 5000),
    );
    this.timers.push(setInterval(() => void this.flush(), FLUSH_MS));
    // Banked combos pay coins.
    hud.subscribe(() => {
      const banked = hud.getSnapshot().banked;
      if (!banked || banked.id === this.lastBank) return;
      this.lastBank = banked.id;
      if (banked.points > 0 && account.earns()) void this.bankCombo(banked.points, banked.line);
      // A guest's coins wait on the server for an account (the same count and cap).
      else if (banked.points > 0 && account.guestEarns()) void this.bankGuestCombo(banked.points, banked.line);
    });
    // Closing the tab or switching apps on the phone: what's still here goes up before the page sleeps.
    window.addEventListener("pagehide", this.leave);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") this.leave();
      // (back to the tab: not again if it's just asked)
      else if (Date.now() - this.polledAt >= POLL_MS) void this.poll(false);
    });
  }

  private leave = (): void => {
    this.closeMarks?.();
    void this.flush(true);
    for (const stroke of this.unsentStrokes.values()) void this.sendStroke(stroke, true);
  };

  // --- Graffiti ---------------------------------------------------------------

  strokeList(): GraffitiStroke[] {
    return [...this.strokes.values()].sort((a, b) => a.at - b.at);
  }

  private emitStrokes(): void {
    const list = this.strokeList();
    this.strokeListeners.forEach((l) => l(list));
  }

  /** Painted by you (whether in this park or another session). */
  isMine(stroke: GraffitiStroke): boolean {
    return stroke.author === this.player || (this.tag !== "" && stroke.author === this.tag);
  }

  /** Strokes you may erase: online only your own (a moderator, any). */
  erasable(stroke: GraffitiStroke): boolean {
    return !this.view.shared || this.view.admin || this.isMine(stroke);
  }

  /** Logged in as a moderator in this browser? */
  private async checkAdmin(): Promise<void> {
    try {
      const res = await fetch("/api/admin", { cache: "no-store" });
      const { admin } = (await res.json()) as { admin?: boolean };
      this.set({ admin: admin === true });
    } catch {
      // Not a moderator, then.
    }
  }

  addStroke(painted: GraffitiStroke): void {
    // Thinned out right away, so it looks here exactly as it will for everyone.
    const stroke = simplifyStroke(painted);
    // Out of the can now (the server keeps the real count and answers with it).
    const color = colorIdOf(stroke.color, this.view.customColor);
    if (color && !LEVEL) this.set({ paint: { ...this.view.paint, [color]: Math.max(0, (this.view.paint[color] ?? 0) - strokeInk(stroke)) } });
    this.strokes.set(stroke.id, stroke);
    // (on a level it's just here, while it's open)
    if (LEVEL) return this.emitStrokes();
    this.unsentStrokes.set(stroke.id, stroke);
    this.emitStrokes();
    this.relay.stroke?.(stroke);
    void this.sendStroke(stroke);
  }

  /** A stroke another player just painted (live, before the server's next answer). */
  receiveStroke(stroke: GraffitiStroke): void {
    if (this.strokes.has(stroke.id)) return;
    this.strokes.set(stroke.id, stroke);
    this.emitStrokes();
  }

  /** Strokes another player just erased (only theirs: `by` is their author tag). */
  receiveErase(ids: string[], by: string): void {
    let changed = false;
    for (const id of ids) {
      const k = this.strokes.get(id);
      if (k && (!this.view.shared || k.author === by)) changed = this.strokes.delete(id) || changed;
    }
    if (changed) this.emitStrokes();
  }

  private async sendStroke(stroke: GraffitiStroke, leaving = false): Promise<void> {
    try {
      const { paint } = await post<{ paint?: { color: string; left: number } }>({ op: "stroke", stroke }, leaving && JSON.stringify(stroke).length < KEEPALIVE_BYTES);
      this.unsentStrokes.delete(stroke.id);
      this.set({ online: true, ...(paint ? { paint: { ...this.view.paint, [paint.color]: paint.left } } : {}) });
    } catch (error) {
      if (error instanceof Refused) {
        // The server said no (the can was empty…): the stroke goes.
        this.unsentStrokes.delete(stroke.id);
        if (this.strokes.delete(stroke.id)) this.emitStrokes();
        this.refusedId += 1;
        this.set({ outOfPaint: { id: this.refusedId, text: error.message } });
        return;
      }
      this.set({ online: false });
    }
  }

  /** Paint left in the can of this colour (CSS hex), in world units². */
  paintLeft(hex: string): number {
    if (LEVEL) return CAN_INK;
    const id = colorIdOf(hex, this.view.customColor);
    return id ? (this.view.paint[id] ?? 0) : 0;
  }

  /** Going skating: a new session (the coins' cap is the day's, so the count carries on). */
  newSession(): void {
    this.session = `s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  }

  erase(wanted: string[]): void {
    const ids = wanted.filter((id) => {
      const k = this.strokes.get(id);
      return k !== undefined && this.erasable(k);
    });
    if (ids.length === 0) return;
    // (others hear live only about your own: their games drop anyone else's at the next sync)
    const mine = ids.filter((id) => this.isMine(this.strokes.get(id)!));
    for (const id of ids) {
      this.strokes.delete(id);
      this.unsentStrokes.delete(id);
    }
    this.emitStrokes();
    if (LEVEL) return;
    // A moderator's erase goes through the admin route (anyone's graffiti); everyone else's, their own only.
    if (this.view.admin) {
      void fetch("/api/admin/erase", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ids }) }).catch(() => this.set({ online: false }));
    } else {
      void post({ op: "erase", player: this.player, ids }).catch(() => this.set({ online: false }));
    }
    if (mine.length) this.relay.erase?.(mine);
  }

  /** Erases the park's graffiti: online only yours. */
  clearGraffiti(): void {
    const ids = [...this.strokes.values()].filter((k) => this.erasable(k)).map((k) => k.id);
    for (const id of ids) {
      this.strokes.delete(id);
      this.unsentStrokes.delete(id);
    }
    this.emitStrokes();
    if (ids.length) this.relay.erase?.(ids);
    void post({ op: "clearGraffiti", player: this.player }).catch(() => this.set({ online: false }));
  }

  // --- Wear -------------------------------------------------------------------

  private allMarks(): WearMark[] {
    const local = [...this.sending, ...this.pending].map((m) => ({ ...m, seq: 0 }));
    return [...this.serverMarks, ...local];
  }

  /** A mark the renderer has already drawn here; it goes to the server with the next batch. */
  addMark(mark: Omit<WearMark, "seq">): void {
    if (LEVEL) return;
    this.pending.push(mark);
    if (this.pending.length === FLUSH_FULL) void this.flush();
  }

  clearWear(): void {
    // Online the floor is everyone's.
    if (this.view.shared) return;
    this.base = null;
    this.serverMarks = [];
    this.pending = [];
    this.sending = [];
    this.ownSeqs.clear();
    this.wearListeners.forEach((l) => l({ reset: true, base: null, marks: [] }));
    void post({ op: "clearWear" })
      .then(() => this.poll(false))
      .catch(() => this.set({ online: false }));
  }

  private async flush(leaving = false): Promise<void> {
    if (this.sending.length || this.pending.length === 0) return;
    let n = Math.min(400, this.pending.length);
    if (leaving) {
      // (as many as fit in a request that outlives the page; the rest go next time)
      let bytes = 0;
      n = 0;
      while (n < Math.min(400, this.pending.length) && (bytes += JSON.stringify(this.pending[n]).length + 1) < KEEPALIVE_BYTES) n += 1;
    }
    this.sending = this.pending.splice(0, n);
    try {
      const { seqs } = await post<{ seqs?: number[] }>({ op: "marks", marks: this.sending }, leaving);
      for (const seq of seqs ?? []) this.ownSeqs.add(seq);
      this.sending = [];
      this.set({ online: true });
    } catch {
      // Keep them for the next try.
      this.pending.unshift(...this.sending);
      this.sending = [];
      this.set({ online: false });
    }
  }

  // --- Sync -------------------------------------------------------------------

  private polling = false;
  private polledAt = 0;

  private async poll(first: boolean): Promise<void> {
    if (this.polling) return;
    this.polling = true;
    this.polledAt = Date.now();
    let more = false;
    try {
      more = await this.pollOnce(first);
    } finally {
      this.polling = false;
    }
    // A big park arrives in parts: the next one right away.
    if (more) void this.poll(false);
  }

  /** One ask to the server; true when it has more to send. */
  private async pollOnce(first: boolean): Promise<boolean> {
    let sync: ParkSync | { rev: number };
    try {
      // (first: the whole park, and a full redraw of the floor)
      const res = await fetch(`${API}?since=${first ? 0 : this.rev}&seq=${first ? 0 : this.lastSeq}`, { cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      sync = (await res.json()) as ParkSync | { rev: number };
      this.set({ online: true });
    } catch {
      this.set({ online: false });
      return false;
    }
    // Strokes painted while offline go up now.
    for (const stroke of this.unsentStrokes.values()) void this.sendStroke(stroke);
    if (!("strokes" in sync)) return false;
    this.rev = sync.rev;
    if (sync.shared !== this.view.shared) this.set({ shared: sync.shared });

    let changed = false;
    if (sync.full) {
      const next = new Map(sync.strokes.map((k) => [k.id, k]));
      for (const [id, k] of this.unsentStrokes) next.set(id, k);
      changed = next.size !== this.strokes.size || [...next.keys()].some((id) => !this.strokes.has(id));
      this.strokes = next;
    } else {
      for (const k of sync.strokes) {
        if (!this.strokes.has(k.id)) changed = true;
        this.strokes.set(k.id, k);
      }
      let moderated = false;
      for (const id of sync.erased) {
        if (this.unsentStrokes.has(id)) continue;
        // (yours, fresh, and gone without you erasing it: a moderator or the automatic check took it)
        const k = this.strokes.get(id);
        if (k && this.isMine(k) && Date.now() - k.at < 30 * 60 * 1000) moderated = true;
        changed = this.strokes.delete(id) || changed;
      }
      if (moderated) {
        this.refusedId += 1;
        const text = "Borramos tu graffiti: no va con las normas del park (en el park hay chicos).";
        this.set({ outOfPaint: { id: this.refusedId, text } });
        this.relay.notice?.(text);
      }
    }
    if (changed) this.emitStrokes();

    const w = sync.wear;
    if (first || w.epoch !== this.epoch || w.upto > this.lastSeq) {
      // Cleaned, first load, or marks we never saw were folded into a new base: redraw the floor.
      await this.loadFloor();
    } else {
      const fresh = w.marks.filter((m) => m.seq > this.lastSeq);
      if (fresh.length) {
        this.lastSeq = fresh.at(-1)?.seq ?? this.lastSeq;
        this.serverMarks.push(...fresh);
        // (the floor keeps the newest marks only; older ones are gone from the server too)
        if (this.serverMarks.length > WEAR_MAX_MARKS) this.serverMarks.splice(0, this.serverMarks.length - WEAR_MAX_MARKS);
        const others = fresh.filter((m) => !this.ownSeqs.has(m.seq));
        if (others.length) this.wearListeners.forEach((l) => l({ reset: false, marks: others }));
      }
      if (w.upto !== this.upto) {
        // Another player folded marks we already drew into a new picture: keep it for later redraws.
        this.upto = w.upto;
        this.serverMarks = this.serverMarks.filter((m) => m.seq > w.upto);
        void this.loadFloor(true);
      }
    }
    return sync.more === true;
  }

  /** The floor's picture and the marks after it; `quiet` keeps what's drawn (only the base is updated). */
  private async loadFloor(quiet = false): Promise<void> {
    let floor: WearBase;
    try {
      const res = await fetch(`${API}?wear=1`, { cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      floor = (await res.json()) as WearBase;
    } catch {
      return;
    }
    if (quiet) {
      if (floor.epoch === this.epoch && floor.upto === this.upto) this.base = floor.base;
      return;
    }
    this.epoch = floor.epoch;
    this.upto = floor.upto;
    this.base = floor.base;
    this.serverMarks = floor.marks;
    this.lastSeq = Math.max(floor.marks.at(-1)?.seq ?? 0, floor.upto);
    const marks = this.allMarks();
    this.wearListeners.forEach((l) => l({ reset: true, base: this.base, marks }));
  }

  // --- Coins and shop ---------------------------------------------------------

  private takeProfile(profile: PlayerProfile | undefined): void {
    if (!profile) return;
    const session = profile.session;
    const { invite } = profile;
    this.set({
      inviteTricks: invite && !invite.paidAt ? (profile.trickPaid?.length ?? 0) : null,
      invited: profile.invited ?? 0,
      coins: profile.coins,
      owned: profile.owned,
      // (a profile without cans comes from a server older than them: keep what we know rather than
      // showing every can full)
      paint: profile.paint || Object.keys(this.view.paint).length === 0 ? paintOf(profile) : this.view.paint,
      sessionCoins: session && session.id === coinDayKey(dayNumber()) ? session.earned : 0,
      pending: Math.max(0, profile.pending ?? 0),
      ...(profile.daily ? { streak: profile.daily.day >= dayNumber() - 1 ? profile.daily.streak : 0, daily: { day: profile.daily.day, streak: profile.daily.streak } } : {}),
      bestCombo: Math.max(this.view.bestCombo, profile.bestCombo),
      ...(profile.quests ? { quests: profile.quests } : {}),
      ...(profile.achievements ? { achievements: profile.achievements } : {}),
      ...(profile.learned ? { learned: profile.learned } : {}),
      ...(profile.seen ? { seen: profile.seen } : {}),
      ...(profile.champion ? { champion: profile.champion } : {}),
      ...(profile.outfit ? { outfit: profile.outfit } : {}),
      ...(profile.customColor ? { customColor: profile.customColor } : {}),
      ...(Number.isFinite(profile.prestige) ? { prestige: Math.max(this.view.prestige, Number(profile.prestige)) } : {}),
      // (answers to combos leave the boards out)
      ...(profile.boards?.length ? { boards: profile.boards, activeBoard: profile.activeBoard, boardPublic: profile.boardPublic !== false } : {}),
    });
    if (profile.boards?.length) this.cacheBoards();
    // (what you wear can change on its own: the crown goes to the next champion)
    if (profile.outfit) this.cacheOutfit(profile.outfit);
  }

  // --- Boards -------------------------------------------------------------------

  /** The board you ride. */
  activeBoard(): BoardDesign {
    return this.trying ?? this.view.boards.find((b) => b.id === this.view.activeBoard) ?? this.view.boards[0] ?? DEFAULT_BOARD;
  }

  /** Kept on the device too, so the board shows right away next time (before the server answers). */
  private cacheBoards(): void {
    try {
      localStorage.setItem("sesh-boards", JSON.stringify({ boards: this.view.boards, activeBoard: this.view.activeBoard }));
    } catch {
      // Too big or no storage: the server has them.
    }
  }

  loadCachedBoards(): void {
    try {
      const saved = JSON.parse(localStorage.getItem("sesh-boards") ?? "null") as { boards: BoardDesign[]; activeBoard: string } | null;
      if (saved?.boards?.length) this.set({ boards: saved.boards, activeBoard: saved.activeBoard });
    } catch {
      // Nothing cached.
    }
  }

  /** Saves a board's colours and drawings (shown at once; resolves to why not, or null). */
  async saveBoard(board: BoardDesign): Promise<string | null> {
    this.set({ boards: this.view.boards.map((b) => (b.id === board.id ? board : b)) });
    this.cacheBoards();
    questAction("boardSave");
    return this.boardOp({ op: "boardSave", player: this.player, board });
  }

  /** The Tabla Pro with the player's name on it (pro-print.ts): saved like any other, without counting as having edited one. */
  async printBoard(board: BoardDesign): Promise<string | null> {
    return this.boardOp({ op: "boardSave", player: this.player, board });
  }

  async selectBoard(id: string): Promise<string | null> {
    this.trying = null;
    this.set({ activeBoard: id });
    this.cacheBoards();
    return this.boardOp({ op: "boardSelect", player: this.player, id });
  }

  /** Rides this board on this device alone, till the page loads again (trying a prize out: ?diag&tabla). */
  tryBoard(board: BoardDesign): void {
    this.trying = board;
    this.set({});
  }
  private trying: BoardDesign | null = null;

  /** Show your board to the others, or not. */
  async setBoardPublic(on: boolean): Promise<string | null> {
    this.set({ boardPublic: on });
    return this.boardOp({ op: "boardPublic", player: this.player, on });
  }

  /** Changes whenever the drawings on the board you ride do (the others fetch them again). */
  artVersion(): string {
    const b = this.activeBoard();
    if (!b.top && !b.bottom) return "";
    if (this.artMemo?.top !== b.top || this.artMemo?.bottom !== b.bottom) {
      // FNV-1a over both drawings.
      let h = 0x811c9dc5;
      for (const s of [b.top ?? "", "|", b.bottom ?? ""]) for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
      this.artMemo = { top: b.top, bottom: b.bottom, v: `${b.id}-${(h >>> 0).toString(36)}` };
    }
    return this.artMemo.v;
  }
  private artMemo: { top: string | null; bottom: string | null; v: string } | null = null;

  /** Someone's board by their public tag (null: they don't show it, or it couldn't be loaded). */
  async publicBoard(tag: string): Promise<BoardDesign | null> {
    try {
      const res = await fetch(`${API}?board=${encodeURIComponent(tag)}`, { cache: "no-store" });
      if (!res.ok) return null;
      return ((await res.json()) as { board?: BoardDesign | null }).board ?? null;
    } catch {
      return null;
    }
  }

  /** Someone's public card by their tag ("Chusmear"); null if it couldn't be loaded. */
  async publicCard(tag: string): Promise<PublicCard | null> {
    try {
      const res = await fetch(`${API}?card=${encodeURIComponent(tag)}`, { cache: "no-store" });
      if (!res.ok) return null;
      return ((await res.json()) as { card?: PublicCard | null }).card ?? null;
    } catch {
      return null;
    }
  }

  /** Reports a chat line or a graffiti to the moderators; the reason it was refused, or null. */
  async report(report: ParkReport): Promise<string | null> {
    try {
      await post({ op: "report", player: this.player, report });
      return null;
    } catch (error) {
      return error instanceof Refused ? error.message : "No se pudo enviar. Probá de nuevo.";
    }
  }

  async buyBoard(): Promise<string | null> {
    return this.boardOp({ op: "boardBuy", player: this.player });
  }

  private async boardOp(op: ParkOp): Promise<string | null> {
    if (!account.earns()) return GUEST;
    try {
      const { profile } = await post<{ profile?: PlayerProfile }>(op);
      this.takeProfile(profile);
      this.set({ online: true });
      return null;
    } catch (error) {
      if (error instanceof Refused) return error.message;
      this.set({ online: false });
      return "Sin conexión con el parque";
    }
  }

  private async loadProfile(): Promise<void> {
    try {
      const { profile, tag } = await post<{ profile?: PlayerProfile; tag?: string }>({ op: "profile", player: this.player });
      if (tag) this.tag = tag;
      this.takeProfile(profile);
    } catch {
      this.set({ online: false });
    }
  }

  private earnedId = 0;

  private async bankCombo(points: number, line: LineReport | undefined): Promise<void> {
    // Shown at once; the server's count wins when it answers.
    const coins = Math.max(0, Math.min(coinsFor(points), DAILY_COIN_CAP - this.view.sessionCoins));
    this.earnedId += 1;
    this.set({
      coins: (this.view.coins ?? 0) + coins,
      sessionCoins: this.view.sessionCoins + coins,
      bestCombo: Math.max(this.view.bestCombo, points),
      earned: coins > 0 ? { coins, id: this.earnedId } : this.view.earned,
    });
    try {
      const { profile, newTricks, invite } = await post<{ profile?: PlayerProfile; newTricks?: number; invite?: number }>({
        op: "combo",
        player: this.player,
        points,
        // (the server counts the points from the line itself)
        line,
        // (for the weekly ranking)
        name: prefs.get().name,
        char: toWire(prefs.get().character),
        session: this.session,
      });
      this.takeProfile(profile);
      // Tricks landed for the first time pay apart: shown with what the combo paid.
      if (newTricks || invite) {
        this.earnedId += 1;
        this.set({ earned: { coins: coins + (newTricks ?? 0) + (invite ?? 0), id: this.earnedId } });
      }
      if (invite) {
        this.set({ invitePaid: this.view.invitePaid + 1 });
      }
    } catch (error) {
      // Refused (a line the server doesn't believe): the coins shown go back at the next profile load.
      if (error instanceof Refused) void this.loadProfile();
      else this.set({ online: false });
    }
  }

  private async bankGuestCombo(points: number, line: LineReport | undefined): Promise<void> {
    try {
      const { profile, coins } = await post<{ profile?: PlayerProfile; coins?: number }>({ op: "guestCombo", player: this.player, points, line, session: this.session });
      if (profile) this.set({ pending: Math.max(0, profile.pending ?? 0), sessionCoins: profile.session?.id === coinDayKey(dayNumber()) ? profile.session.earned : this.view.sessionCoins });
      if (coins) {
        this.earnedId += 1;
        this.set({ earned: { coins, id: this.earnedId } });
      }
    } catch (error) {
      if (!(error instanceof Refused)) this.set({ online: false });
    }
  }

  /** Talked to Diógenes: the day's coins and the streak (the server pays once a day). Resolves to the streak and what it paid, or null. */
  async claimDaily(): Promise<{ streak: number; coins: number } | null> {
    if (!account.earns()) return null;
    try {
      const { profile, coins } = await post<{ profile?: PlayerProfile; coins?: number }>({ op: "daily", player: this.player });
      this.takeProfile(profile);
      if (coins) {
        this.earnedId += 1;
        this.set({ earned: { coins, id: this.earnedId } });
      }
      return profile?.daily ? { streak: profile.daily.streak, coins: coins ?? 0 } : null;
    } catch (error) {
      if (!(error instanceof Refused)) this.set({ online: false });
      return null;
    }
  }

  /** Buys a colour or tool; resolves to null when bought, or why not. */
  /** A quest done: the server pays its reward (once; resolves to why not, or null). */
  /** A park achievement unlocked: the server pays its coins (once). */
  async claimAchievement(id: string): Promise<string | null> {
    if (!account.earns()) return GUEST;
    try {
      const { profile, coins } = await post<{ profile?: PlayerProfile; coins?: number }>({ op: "achievement", player: this.player, id });
      this.takeProfile(profile);
      if (coins) {
        this.earnedId += 1;
        this.set({ earned: { coins, id: this.earnedId } });
      }
      this.set({ online: true });
      return null;
    } catch (error) {
      if (error instanceof Refused) return error.message;
      this.set({ online: false });
      return "Sin conexión con el parque";
    }
  }

  /** Tricks learned here the server hasn't heard of yet ("Progreso", and the count others see). */
  async learn(ids: readonly string[]): Promise<string | null> {
    if (!account.earns() || !ids.length) return GUEST;
    try {
      const { profile } = await post<{ profile?: PlayerProfile }>({ op: "learn", player: this.player, ids: [...ids] });
      this.takeProfile(profile);
      return null;
    } catch (error) {
      if (error instanceof Refused) return error.message;
      return "Sin conexión con el parque";
    }
  }

  /** Told already, for any device (lib/seen.ts). */
  async markSeen(ids: readonly string[]): Promise<void> {
    if (!account.earns() || !ids.length) return;
    try {
      const { profile } = await post<{ profile?: PlayerProfile }>({ op: "seen", player: this.player, ids: [...ids] });
      this.takeProfile(profile);
    } catch {
      // Kept on this device; it goes the next time.
    }
  }

  async claimQuest(quest: string): Promise<string | null> {
    if (!account.earns()) return GUEST;
    try {
      const { profile, coins } = await post<{ profile?: PlayerProfile; coins?: number }>({ op: "quest", player: this.player, quest });
      this.takeProfile(profile);
      if (coins) {
        this.earnedId += 1;
        this.set({ earned: { coins, id: this.earnedId } });
      }
      this.set({ online: true });
      return null;
    } catch (error) {
      if (error instanceof Refused) return error.message;
      this.set({ online: false });
      return "Sin conexión con el parque";
    }
  }

  /** A competition won: the server checks with the live server, then pays its prestige (once). */
  async claimPrestige(comp: string): Promise<void> {
    if (!account.earns()) return;
    // (the live server may need a moment to file the result)
    for (const wait of [300, 1500, 4000]) {
      await new Promise((r) => setTimeout(r, wait));
      try {
        const { profile } = await post<{ profile?: PlayerProfile; prestige?: number }>({ op: "prestige", player: this.player, comp });
        this.takeProfile(profile);
        return;
      } catch (error) {
        if (!(error instanceof Refused)) return;
      }
    }
  }

  /** A SESH won: its board, once the server has checked. Whether it's new (winning again leaves the one you have). */
  async claimSeshBoard(sesh: string): Promise<boolean> {
    if (!account.earns() || this.view.boards.some((b) => b.id === SESH_BOARD.id)) return false;
    for (const wait of [300, 2000, 5000]) {
      await new Promise((r) => setTimeout(r, wait));
      try {
        const { profile } = await post<{ profile?: PlayerProfile }>({ op: "seshWin", player: this.player, sesh });
        this.takeProfile(profile);
        return true;
      } catch {
        // Once more in a moment.
      }
    }
    return false;
  }

  /** `hex`: your own colour's can (legacy/paint.ts: CUSTOM_COLOR) in this colour. */
  /**
   * Puts these clothes on: right away here (and kept on this device), then the server checks they're
   * yours and keeps them. A guest wears only the free ones, on this device.
   */
  async wearOutfit(outfit: Outfit): Promise<string | null> {
    const before = this.view.outfit;
    this.set({ outfit });
    this.cacheOutfit(outfit);
    if (!account.earns()) return null;
    try {
      const { profile } = await post<{ profile?: PlayerProfile }>({ op: "outfit", player: this.player, outfit });
      this.takeProfile(profile);
      this.set({ online: true });
      return null;
    } catch (error) {
      this.set({ outfit: before });
      if (error instanceof Refused) return error.message;
      this.set({ online: false });
      return "Sin conexión con el parque";
    }
  }

  private cacheOutfit(outfit: Outfit): void {
    try {
      localStorage.setItem(OUTFIT_STORAGE, encodeOutfit(outfit));
    } catch {
      // No storage: the server has it.
    }
  }

  /** What you wore last time on this device (before the server answers, or as a guest). */
  loadCachedOutfit(): void {
    try {
      const saved = localStorage.getItem(OUTFIT_STORAGE);
      if (saved) this.set({ outfit: decodeOutfit(saved) });
    } catch {
      // Nothing saved.
    }
  }

  async buy(item: string, hex?: string): Promise<string | null> {
    // (a clip's or a photo's filter, free there; nothing else is for sale)
    if (LEVEL) return item.startsWith("filter:") ? null : LEVEL_NO_COUNT;
    if (!account.earns()) return GUEST;
    try {
      const { profile } = await post<{ profile?: PlayerProfile }>({ op: "buy", player: this.player, item, ...(hex ? { hex } : {}) });
      this.takeProfile(profile);
      this.set({ online: true });
      return null;
    } catch (error) {
      if (error instanceof Refused) return error.message;
      this.set({ online: false });
      return "Sin conexión con el parque";
    }
  }
}

export const legacy = new LegacyClient();
