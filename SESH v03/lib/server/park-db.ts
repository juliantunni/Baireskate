import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { PARK_SHIFT, shiftMark, shiftStroke } from "./park-shift";
import path from "node:path";
import { getDb } from "@/lib/db";
import { MAX_STROKES, WEAR_MAX_MARKS, type BoardDesign, type PublicCard, type GraffitiStroke, type ParkOp, type ParkReport, type ParkSync, type PlayerProfile, type WearBase, type WearMark, type WeeklyTop, type MonthlyTop, type PodiumBoards, type Podiums } from "@/lib/legacy/types";
import { NeonParkStore } from "./park-neon";
export type { Mute, Rename } from "./mutes";
import { muteOn, type Mute, type Rename } from "./mutes";
import type { CrewOp, CrewState } from "@/lib/crew/types";
import { INVITE_COINS, INVITE_MAX } from "@/lib/invite";
import { applyCrewOp, tricksIn, type StoredCrew } from "./crew-rules";
import { newPlayerId } from "./account";
import { ID, PROFILE_OPS, WEEKLY_TOP, MAX_REPORTS, applyProfileOp, authorTag, publicBoardOf, publicCardOf, spendPaint, cleanIds, cleanMarks, cleanStroke, comboPoints, publicStroke, rankedAs, weekBefore, weekOf, monthOf, monthPrize, payMonthPrize, movePending, weekPoints, weeksOfMonth, withInvite, rankMonth, rankWeek, MONTHLY_TOP, MONTHLY_PAID, FIRST_PODIUM, podiumOf, podiumWithout, publicPodium, type StoredPodium, type ProfileOp, type WeekRow } from "./park-rules";

/**
 * The park's memory on the server: graffiti, floor wear and player profiles.
 *
 * Online (DATABASE_URL set) it lives in the Neon database, shared by every
 * player. Without one (playing on your own computer) it lives in files next to
 * the game (.data/park/). Both follow the same rules (park-rules.ts).
 */
export type ApplyResult = { rev: number; profile?: PlayerProfile; seqs?: number[]; coins?: number; prestige?: number; paint?: { color: string; left: number }; newTricks?: number; invite?: number };

export interface ParkStore {
  /** Shared online: players erase only their own graffiti, and nobody cleans the floor for everyone. */
  readonly shared: boolean;
  /** What changed since revision `since` (0: everything), with the wear marks after `seq`. */
  sync(since: number, seq: number): Promise<ParkSync | { rev: number }>;
  wearBase(): Promise<WearBase>;
  apply(op: ParkOp): Promise<ApplyResult>;
  /** This week's best skaters. */
  weekly(): Promise<WeeklyTop>;
  /** This month's best (and its prizes), and last month's champion. Pays last month's prizes if nobody has yet. */
  monthly(): Promise<MonthlyTop>;
  /** The podium of every closed month, newest first. */
  podiums(): Promise<Podiums>;
  /** The boards in one of them, by place. */
  podiumBoards(month: string): Promise<PodiumBoards>;
  /**
   * The player id a Google account plays as (lib/server/account.ts). The first
   * time, it's the id this device had (`device`), so its progress carries over,
   * unless another account already has that one: then a new id. `fresh`: the account is new.
   */
  link(sub: string, device: string): Promise<{ player: string; fresh: boolean }>;
  /** An account just made came with this player's invitation (their public tag); whether it counts. */
  invite(player: string, by: string): Promise<boolean>;
  /** Signed in on this device: what it earned as a guest moves to the account (coins moved). */
  claimPending(device: string, player: string): Promise<number>;
  /** Moderation (the admin page, lib/server/admin.ts): erases these strokes whoever painted them. */
  moderate(ids: string[]): Promise<{ rev: number; erased: number }>;
  /** This player's strokes painted since then (ms), oldest first (the automatic graffiti check). */
  strokesBy(author: string, since: number): Promise<GraffitiStroke[]>;
  /** The board someone rides, by their public tag, if they show it. */
  publicBoard(tag: string): Promise<BoardDesign | null>;
  /** Someone's public card ("Chusmear"), by their public tag. */
  publicCard(tag: string): Promise<PublicCard | null>;
  /** A report for the moderators (`by`: who sent it, their private id). */
  report(by: string, report: ParkReport): Promise<void>;
  /** Reports waiting, newest first (moderators). */
  reports(): Promise<StoredReport[]>;
  /** Done with these reports (moderators). */
  dismissReports(ids: number[]): Promise<void>;
  /** Players kept out of the chat (by public tag), the expired ones left out. */
  mutes(): Promise<Mute[]>;
  /** Keeps this player out of the chat until then (null: for good); a newer one replaces it. */
  mute(mute: Mute): Promise<void>;
  /** Back in the chat. */
  unmute(tag: string): Promise<void>;
  /** Names moderators gave players (/admin), in place of their own. */
  renames(): Promise<Rename[]>;
  /** A moderator names this player (by tag); a null name gives them their own back. */
  rename(tag: string, rename: Rename | null): Promise<void>;
  /**
   * "Borrar mi cuenta": the player's profile (coins, purchases, boards, quests,
   * achievements), their place in every ranking, their graffiti and the link
   * to their Google account, all gone. Reports stay for the moderators.
   */
  deleteAccount(player: string): Promise<void>;
  /** The Polaroids of the SESHes' podiums (app/api/sesh/podium), newest first, without the picture. */
  seshPhotos(): Promise<Omit<SeshPhoto, "photo">[]>;
  /** One's picture (a JPEG's data URL). */
  seshPhoto(id: string): Promise<string | null>;
  /** Keeps a sesh's; the first one to arrive stays. */
  addSeshPhoto(photo: SeshPhoto): Promise<void>;
  dropSeshPhoto(id: string): Promise<void>;
  /** Crews (lib/server/crew-rules.ts): one request, as that player. */
  crew(op: CrewOp): Promise<CrewState>;
}

/** A SESH's podium as /admin keeps it, for the game's own posts. */
export interface SeshPhoto {
  id: string;
  at: number;
  top: { place: number; tag: string; name: string; best: number }[];
  /** data:image/jpeg;base64,… */
  photo: string;
}

export interface StoredReport extends ParkReport {
  id: number;
  at: number;
  /** The reporter's public tag. */
  by: string;
}


interface Saved {
  rev: number;
  strokes: GraffitiStroke[];
  wear: { upto: number; marks: WearMark[]; epoch: number; nextSeq: number };
  profiles: Record<string, PlayerProfile>;
  weekly: { week: string; entries: Record<string, { name: string; char: string; best: number; at: number }> };
  /** Google accounts (their `sub`) and the player id each plays as. */
  accounts?: Record<string, { player: string; at: number }>;
  /** How far the park's contents have been moved in (v04's bigger park: PARK_SHIFT). */
  shifted?: number;
  reports?: StoredReport[];
  mutes?: Mute[];
  renames?: Rename[];
  /** Past weeks (their Monday: entries), the last ten kept: the monthly ranking is made of them. */
  weeks?: Record<string, Ranked>;
  /** (old monthly rankings by biggest combo; no longer used) */
  months?: Record<string, Ranked>;
  /** Months whose prizes are paid. */
  monthAwards?: string[];
  /** Each closed month's podium. */
  podiums?: Record<string, StoredPodium>;
  /** The SESHes' podium Polaroids. */
  seshPhotos?: SeshPhoto[];
  /** Crews by id. */
  crews?: Record<string, StoredCrew>;
}

type Ranked = Record<string, { name: string; char: string; best: number; at: number }>;
const rowsOf = (entries: Ranked | undefined): WeekRow[] => Object.entries(entries ?? {}).map(([player, e]) => ({ player, ...e }));

const EMPTY: Saved = { rev: 1, strokes: [], wear: { upto: 0, marks: [], epoch: 1, nextSeq: 1 }, profiles: {}, weekly: { week: "", entries: {} }, shifted: PARK_SHIFT };

class FileParkStore implements ParkStore {
  readonly shared = false;
  private readonly dir = path.join(process.cwd(), ".data", "park");
  private state: Saved | null = null;
  private base: string | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private saveTimer: ReturnType<typeof setTimeout> | null = null;

  private async load(): Promise<Saved> {
    if (this.state) return this.state;
    await mkdir(this.dir, { recursive: true });
    try {
      this.state = { ...EMPTY, ...(JSON.parse(await readFile(path.join(this.dir, "park.json"), "utf8")) as Saved) };
    } catch {
      this.state = structuredClone(EMPTY);
    }
    try {
      this.base = await readFile(path.join(this.dir, "wear.png.txt"), "utf8");
    } catch {
      this.base = null;
    }
    if (this.base === "") this.base = null;
    // A park saved before v04's bigger park: its graffiti and floor marks move in with everything else (the floor picture is dropped).
    const state = this.state;
    if ((state.shifted ?? 0) < PARK_SHIFT) {
      const d = PARK_SHIFT - (state.shifted ?? 0);
      state.strokes = state.strokes.map((s) => shiftStroke(s, d));
      state.wear = { ...state.wear, marks: state.wear.marks.map((m) => shiftMark(m, d)), epoch: state.wear.epoch + 1 };
      state.rev += 1;
      state.shifted = PARK_SHIFT;
      this.base = null;
      this.scheduleSave();
    }
    return state;
  }

  /** Writes a file whole or not at all (a temp file renamed over the old one). */
  private async writeAtomic(name: string, data: string): Promise<void> {
    const file = path.join(this.dir, name);
    await writeFile(`${file}.tmp`, data, "utf8");
    await rename(`${file}.tmp`, file);
  }

  private scheduleSave(): void {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      const state = this.state;
      if (state) void this.serial(() => this.writeAtomic("park.json", JSON.stringify(state)));
    }, 400);
  }

  /** One change at a time. */
  private serial<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task, task);
    this.queue = run.catch(() => undefined);
    return run;
  }

  async sync(since: number, seq: number): Promise<ParkSync | { rev: number }> {
    const s = await this.load();
    if (since && since === s.rev) return { rev: s.rev };
    const after = Math.max(seq, s.wear.upto);
    return {
      rev: s.rev,
      full: true,
      strokes: s.strokes.map(publicStroke),
      erased: [],
      wear: { epoch: s.wear.epoch, upto: s.wear.upto, marks: s.wear.marks.filter((m) => m.seq > after) },
      shared: false,
    };
  }

  async wearBase(): Promise<WearBase> {
    const s = await this.load();
    return { epoch: s.wear.epoch, upto: s.wear.upto, base: null, marks: s.wear.marks };
  }

  /** A week's entries (this one or a past one). */
  private weekEntries(s: Saved, week: string): Ranked | undefined {
    return s.weekly.week === week ? s.weekly.entries : s.weeks?.[week];
  }

  async weekly(): Promise<WeeklyTop> {
    const s = await this.load();
    const { week, endsAt } = weekOf();
    const ranked = rankWeek(rowsOf(this.weekEntries(s, week)));
    const [won] = rankWeek(rowsOf(this.weekEntries(s, weekBefore(week))));
    const top = ranked.slice(0, WEEKLY_TOP).map((r, i) => ({ tag: authorTag(r.player), name: r.name, char: r.char, best: r.best, ...(weekPoints(i + 1) ? { points: weekPoints(i + 1) } : {}) }));
    return { week, endsAt, top, total: ranked.length, last: won ? { tag: authorTag(won.player), name: won.name, best: won.best } : null };
  }

  private monthRanking(s: Saved, month: string) {
    const now = weekOf().week;
    return rankMonth(
      weeksOfMonth(month)
        .filter((w) => w <= now)
        .map((w) => rowsOf(this.weekEntries(s, w))),
    );
  }

  async monthly(): Promise<MonthlyTop> {
    const { month, endsAt, prev } = monthOf();
    await this.serial(async () => this.awardMonth(await this.load(), prev));
    const s = await this.load();
    const top = this.monthRanking(s, month)
      .slice(0, MONTHLY_TOP)
      .map(({ player, ...r }, i) => ({ tag: authorTag(player), ...r, prize: monthPrize(i + 1) }));
    const [first] = this.monthRanking(s, prev);
    return { month, endsAt, top, champion: first ? { tag: authorTag(first.player), name: first.name, char: first.char, best: first.best, month: prev } : null };
  }

  /** Last month's prizes, once (inside serial). */
  private awardMonth(s: Saved, month: string): void {
    if (s.monthAwards?.includes(month)) return;
    s.monthAwards = [...(s.monthAwards ?? []), month].slice(-24);
    for (const [i, { player }] of this.monthRanking(s, month).slice(0, MONTHLY_PAID).entries()) {
      const profile = s.profiles[player];
      if (profile) payMonthPrize(profile, month, i + 1);
    }
    this.scheduleSave();
  }

  async podiums(): Promise<Podiums> {
    const { month, endsAt, prev } = monthOf();
    const s = await this.serial(async () => {
      const state = await this.load();
      this.awardMonth(state, prev);
      const ranked = this.monthRanking(state, prev);
      if (prev >= FIRST_PODIUM && ranked.length && !state.podiums?.[prev]) {
        state.podiums = { ...state.podiums, [prev]: podiumOf(prev, ranked, (id) => state.profiles[id]) };
        this.scheduleSave();
      }
      return state;
    });
    const podiums = Object.values(s.podiums ?? {}).sort((a, b) => b.month.localeCompare(a.month));
    return { podiums: podiums.map(publicPodium), next: { month, endsAt } };
  }

  async podiumBoards(month: string): Promise<PodiumBoards> {
    return (await this.load()).podiums?.[month]?.boards ?? {};
  }

  async seshPhotos(): Promise<Omit<SeshPhoto, "photo">[]> {
    return ((await this.load()).seshPhotos ?? []).map(({ id, at, top }) => ({ id, at, top })).sort((a, b) => b.at - a.at);
  }

  async seshPhoto(id: string): Promise<string | null> {
    return (await this.load()).seshPhotos?.find((p) => p.id === id)?.photo ?? null;
  }

  addSeshPhoto(photo: SeshPhoto): Promise<void> {
    return this.serial(async () => {
      const s = await this.load();
      if (s.seshPhotos?.some((p) => p.id === photo.id)) return;
      s.seshPhotos = [...(s.seshPhotos ?? []), photo].slice(-20);
      this.scheduleSave();
    });
  }

  dropSeshPhoto(id: string): Promise<void> {
    return this.serial(async () => {
      const s = await this.load();
      s.seshPhotos = s.seshPhotos?.filter((p) => p.id !== id);
      this.scheduleSave();
    });
  }

  async publicBoard(tag: string): Promise<BoardDesign | null> {
    const s = await this.load();
    return publicBoardOf(Object.entries(s.profiles).find(([id]) => authorTag(id) === tag)?.[1]);
  }

  async publicCard(tag: string): Promise<PublicCard | null> {
    const s = await this.load();
    const card = publicCardOf(Object.entries(s.profiles).find(([id]) => authorTag(id) === tag)?.[1]);
    const crew = Object.values(s.crews ?? {}).find((c) => Object.values(c.members).some((m) => m.tag === tag));
    return card && crew ? { ...card, crew: crew.name } : card;
  }

  report(by: string, report: ParkReport): Promise<void> {
    return this.serial(async () => {
      const s = await this.load();
      const list = s.reports ?? [];
      const id = (list.at(-1)?.id ?? 0) + 1;
      s.reports = [...list, { ...report, id, at: Date.now(), by: authorTag(by) }].slice(-MAX_REPORTS);
      this.scheduleSave();
    });
  }

  async reports(): Promise<StoredReport[]> {
    const s = await this.load();
    return [...(s.reports ?? [])].reverse();
  }

  dismissReports(ids: number[]): Promise<void> {
    return this.serial(async () => {
      const s = await this.load();
      const gone = new Set(ids);
      s.reports = (s.reports ?? []).filter((r) => !gone.has(r.id));
      this.scheduleSave();
    });
  }

  async mutes(): Promise<Mute[]> {
    const s = await this.load();
    return (s.mutes ?? []).filter((m) => muteOn(m));
  }

  mute(mute: Mute): Promise<void> {
    return this.serial(async () => {
      const s = await this.load();
      s.mutes = [...(s.mutes ?? []).filter((m) => m.tag !== mute.tag && muteOn(m)), mute];
      this.scheduleSave();
    });
  }

  async renames(): Promise<Rename[]> {
    const s = await this.load();
    return [...(s.renames ?? [])];
  }

  rename(tag: string, rename: Rename | null): Promise<void> {
    return this.serial(async () => {
      const s = await this.load();
      s.renames = [...(s.renames ?? []).filter((r) => r.tag !== tag), ...(rename ? [rename] : [])];
      this.scheduleSave();
    });
  }

  unmute(tag: string): Promise<void> {
    return this.serial(async () => {
      const s = await this.load();
      s.mutes = (s.mutes ?? []).filter((m) => m.tag !== tag && muteOn(m));
      this.scheduleSave();
    });
  }

  async strokesBy(author: string, since: number): Promise<GraffitiStroke[]> {
    const s = await this.load();
    return s.strokes.filter((k) => k.author === author && k.at >= since).sort((a, b) => a.at - b.at);
  }

  moderate(ids: string[]): Promise<{ rev: number; erased: number }> {
    return this.serial(async () => {
      const s = await this.load();
      const wanted = new Set(cleanIds(ids));
      const before = s.strokes.length;
      s.strokes = s.strokes.filter((k) => !wanted.has(k.id));
      const erased = before - s.strokes.length;
      if (erased) {
        s.rev += 1;
        this.scheduleSave();
      }
      return { rev: s.rev, erased };
    });
  }

  crew(op: CrewOp): Promise<CrewState> {
    return this.serial(async () => {
      if (!ID.test(String(op.player ?? ""))) throw new Error("jugador inválido");
      const s = await this.load();
      const crews = (s.crews ??= {});
      const byTag = (tag: string) => Object.entries(s.profiles).find(([id]) => authorTag(id) === tag)?.[1];
      const result = await applyCrewOp(
        {
          crewOf: async (player) => structuredClone(Object.values(crews).find((c) => c.members[player]) ?? null),
          crew: async (id) => structuredClone(crews[id] ?? null),
          invitesOf: async (tag) => structuredClone(Object.values(crews).filter((c) => c.invites[tag])),
          tricksOf: async (player) => (s.profiles[player] ? tricksIn(s.profiles[player]) : null),
          tricksOfTag: async (tag) => {
            const p = byTag(tag);
            return p ? tricksIn(p) : null;
          },
          tagInCrew: async (tag) => Object.values(crews).some((c) => Object.values(c.members).some((m) => m.tag === tag)),
          save: async (crew) => {
            crews[crew.id] = structuredClone(crew);
          },
          remove: async (id) => {
            delete crews[id];
          },
        },
        op,
      );
      if (op.op !== "get") this.scheduleSave();
      return result;
    });
  }

  async deleteAccount(player: string): Promise<void> {
    if (!ID.test(player)) throw new Error("jugador inválido");
    // Out of their crew (the crew goes on, or goes if they were alone) and its pending invites.
    // (a name a moderator gave them goes too)
    await this.rename(authorTag(player), null);
    const left = await this.crew({ op: "leave", player });
    for (const invite of left.invites) await this.crew({ op: "decline", player, crew: invite.id });
    return this.serial(async () => {
      const s = await this.load();
      delete s.profiles[player];
      delete s.weekly.entries[player];
      for (const ranked of [...Object.values(s.weeks ?? {}), ...Object.values(s.months ?? {})]) delete ranked[player];
      for (const podium of Object.values(s.podiums ?? {})) {
        const left = podiumWithout(podium, player);
        if (left) s.podiums![podium.month] = left;
        else delete s.podiums![podium.month];
      }
      s.seshPhotos = s.seshPhotos?.filter((p) => !p.top.some((r) => r.tag === authorTag(player)));
      for (const [sub, a] of Object.entries(s.accounts ?? {})) if (a.player === player) delete s.accounts![sub];
      s.strokes = s.strokes.filter((k) => k.author !== player);
      s.rev += 1;
      this.scheduleSave();
    });
  }

  claimPending(device: string, player: string): Promise<number> {
    return this.serial(async () => {
      const s = await this.load();
      if (!ID.test(device) || !ID.test(player)) return 0;
      const account = s.profiles[player] ?? applyProfileOp(undefined, { op: "profile", player }).profile;
      const done = movePending(s.profiles[device], device === player ? s.profiles[device] : account);
      if (!done) return 0;
      s.profiles[device] = done.device as PlayerProfile;
      s.profiles[player] = done.account as PlayerProfile;
      this.scheduleSave();
      return done.moved;
    });
  }

  invite(player: string, by: string): Promise<boolean> {
    return this.serial(async () => {
      const s = await this.load();
      if (!ID.test(player) || !Object.keys(s.profiles).some((id) => authorTag(id) === by)) return false;
      const profile = withInvite(applyProfileOp(s.profiles[player], { op: "profile", player }).profile, by);
      if (!profile) return false;
      s.profiles[player] = profile;
      this.scheduleSave();
      return true;
    });
  }

  link(sub: string, device: string): Promise<{ player: string; fresh: boolean }> {
    return this.serial(async () => {
      const s = await this.load();
      const accounts = (s.accounts ??= {});
      const known = accounts[sub];
      if (known) return { player: known.player, fresh: false };
      const taken = Object.values(accounts).some((a) => a.player === device);
      const player = ID.test(device) && !taken ? device : newPlayerId();
      accounts[sub] = { player, at: Date.now() };
      this.scheduleSave();
      return { player, fresh: true };
    });
  }

  apply(op: ParkOp): Promise<ApplyResult> {
    return this.serial(async () => {
      const s = await this.load();
      const bump = () => {
        s.rev += 1;
        this.scheduleSave();
      };
      if (PROFILE_OPS.has(op.op)) {
        const p = op as ProfileOp;
        this.awardMonth(s, monthOf().prev);
        const result = applyProfileOp(s.profiles[p.player], p);
        s.profiles[p.player] = result.profile;
        const host = result.inviter ? Object.entries(s.profiles).find(([id]) => authorTag(id) === result.inviter)?.[1] : undefined;
        if (host && (host.invited ?? 0) < INVITE_MAX) {
          host.coins += INVITE_COINS;
          host.invited = (host.invited ?? 0) + 1;
        }
        if (p.op === "combo" && comboPoints(p.points) > 0) {
          const { week } = weekOf();
          if (s.weekly.week !== week) {
            // The week that ended goes into the past ones (the month counts them).
            if (s.weekly.week) {
              const weeks = (s.weeks ??= {});
              weeks[s.weekly.week] = s.weekly.entries;
              for (const key of Object.keys(weeks).sort().slice(0, -10)) delete weeks[key];
            }
            s.weekly = { week, entries: {} };
          }
          const points = comboPoints(p.points);
          const prev = s.weekly.entries[p.player];
          s.weekly.entries[p.player] = {
            ...rankedAs(p),
            best: Math.max(prev?.best ?? 0, points),
            at: prev && prev.best >= points ? prev.at : Date.now(),
          };
          delete s.months;
        }
        if (result.dirty) this.scheduleSave();
        return { rev: s.rev, ...result.reply };
      }
      switch (op.op) {
        case "stroke": {
          const k = cleanStroke(op.stroke, op.free === true);
          if (s.strokes.some((o) => o.id === k.id)) return { rev: s.rev };
          // Its paint comes out of the painter's can.
          const spent = spendPaint(s.profiles[k.author], k);
          s.profiles[k.author] = spent.profile as PlayerProfile;
          s.strokes.push(k);
          // The oldest pieces go first if the park ever fills up.
          if (s.strokes.length > MAX_STROKES) s.strokes.splice(0, s.strokes.length - MAX_STROKES);
          bump();
          return { rev: s.rev, paint: { color: spent.color, left: spent.left } };
        }
        case "erase": {
          const ids = new Set(cleanIds(op.ids));
          const before = s.strokes.length;
          s.strokes = s.strokes.filter((k) => !ids.has(k.id));
          if (s.strokes.length !== before) bump();
          return { rev: s.rev };
        }
        case "clearGraffiti":
          s.strokes = [];
          bump();
          return { rev: s.rev };
        case "marks": {
          const seqs: number[] = [];
          for (const m of cleanMarks(op.marks)) {
            const seq = s.wear.nextSeq++;
            s.wear.marks.push({ seq, ...m });
            seqs.push(seq);
          }
          // The floor keeps the newest marks only.
          if (s.wear.marks.length > WEAR_MAX_MARKS) s.wear.marks.splice(0, s.wear.marks.length - WEAR_MAX_MARKS);
          if (seqs.length) bump();
          return { rev: s.rev, seqs };
        }
        case "wearBase":
          // (older games still send a picture of the floor; the floor now keeps its newest marks instead)
          return { rev: s.rev };
        case "clearWear":
          this.base = null;
          s.wear = { upto: s.wear.nextSeq - 1, marks: [], epoch: s.wear.epoch + 1, nextSeq: s.wear.nextSeq };
          await this.writeAtomic("wear.png.txt", "");
          bump();
          return { rev: s.rev };
        default:
          throw new Error("operación desconocida");
      }
    });
  }
}

// One store per server process, kept across hot reloads in development (bump the version when
// the store's code changes, so a reload swaps in the new one).
const STORE_VERSION = 13;
const holder = globalThis as unknown as { __seshParkStore?: { version: number; store: ParkStore } };
if (holder.__seshParkStore?.version !== STORE_VERSION) {
  const db = getDb();
  holder.__seshParkStore = { version: STORE_VERSION, store: db ? new NeonParkStore(db) : new FileParkStore() };
}
export const parkStore: ParkStore = holder.__seshParkStore.store;
