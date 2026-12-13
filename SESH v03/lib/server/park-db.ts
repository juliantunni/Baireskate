import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { PARK_SHIFT, shiftMark, shiftStroke } from "./park-shift";
import path from "node:path";
import { getDb } from "@/lib/db";
import { MAX_STROKES, WEAR_MAX_MARKS, type BoardDesign, type PublicCard, type GraffitiStroke, type ParkOp, type ParkReport, type ParkSync, type PlayerProfile, type WearBase, type WearMark, type WeeklyTop, type MonthlyTop } from "@/lib/legacy/types";
import { NeonParkStore } from "./park-neon";
import { newPlayerId } from "./account";
import { ID, PROFILE_OPS, WEEKLY_TOP, MAX_REPORTS, applyProfileOp, authorTag, publicBoardOf, publicCardOf, spendPaint, cleanIds, cleanMarks, cleanStroke, comboPoints, publicStroke, rankedAs, weekOf, monthOf, monthPrize, payMonthPrize, MONTHLY_TOP, type ProfileOp } from "./park-rules";

/**
 * The park's memory on the server: graffiti, floor wear and player profiles.
 *
 * Online (DATABASE_URL set) it lives in the Neon database, shared by every
 * player. Without one (playing on your own computer) it lives in files next to
 * the game (.data/park/). Both follow the same rules (park-rules.ts).
 */
export type ApplyResult = { rev: number; profile?: PlayerProfile; seqs?: number[]; coins?: number; prestige?: number; paint?: { color: string; left: number } };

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
  /**
   * The player id a Google account plays as (lib/server/account.ts). The first
   * time, it's the id this device had (`device`), so its progress carries over,
   * unless another account already has that one: then a new id.
   */
  link(sub: string, device: string): Promise<string>;
  /** Moderation (the admin page, lib/server/admin.ts): erases these strokes whoever painted them. */
  moderate(ids: string[]): Promise<{ rev: number; erased: number }>;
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
  /** The monthly rankings (YYYY-MM: entries), the last two kept. */
  months?: Record<string, Record<string, { name: string; char: string; best: number; at: number }>>;
  /** Months whose prizes are paid. */
  monthAwards?: string[];
}

type Ranked = Record<string, { name: string; char: string; best: number; at: number }>;
const rankedList = (entries: Ranked | undefined, limit: number) =>
  Object.entries(entries ?? {})
    .filter(([, e]) => e.best > 0)
    .sort(([, a], [, b]) => b.best - a.best || a.at - b.at)
    .slice(0, limit);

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

  async weekly(): Promise<WeeklyTop> {
    const s = await this.load();
    const { week, endsAt } = weekOf();
    const entries = s.weekly.week === week ? Object.entries(s.weekly.entries) : [];
    const top = entries
      .sort(([, a], [, b]) => b.best - a.best || a.at - b.at)
      .slice(0, WEEKLY_TOP)
      .map(([player, e]) => ({ tag: authorTag(player), name: e.name, char: e.char, best: e.best }));
    return { week, endsAt, top };
  }

  async monthly(): Promise<MonthlyTop> {
    const { month, endsAt, prev } = monthOf();
    await this.serial(async () => this.awardMonth(await this.load(), prev));
    const s = await this.load();
    const top = rankedList(s.months?.[month], MONTHLY_TOP).map(([player, e], i) => ({ tag: authorTag(player), name: e.name, char: e.char, best: e.best, prize: monthPrize(i + 1) }));
    const [first] = rankedList(s.months?.[prev], 1);
    return { month, endsAt, top, champion: first ? { tag: authorTag(first[0]), name: first[1].name, char: first[1].char, best: first[1].best, month: prev } : null };
  }

  /** Last month's prizes, once (inside serial). */
  private awardMonth(s: Saved, month: string): void {
    if (s.monthAwards?.includes(month)) return;
    s.monthAwards = [...(s.monthAwards ?? []), month].slice(-24);
    for (const [i, [player]] of rankedList(s.months?.[month], MONTHLY_TOP).entries()) {
      const profile = s.profiles[player];
      if (profile) payMonthPrize(profile, month, i + 1);
    }
    this.scheduleSave();
  }

  async publicBoard(tag: string): Promise<BoardDesign | null> {
    const s = await this.load();
    return publicBoardOf(Object.entries(s.profiles).find(([id]) => authorTag(id) === tag)?.[1]);
  }

  async publicCard(tag: string): Promise<PublicCard | null> {
    const s = await this.load();
    return publicCardOf(Object.entries(s.profiles).find(([id]) => authorTag(id) === tag)?.[1]);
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

  link(sub: string, device: string): Promise<string> {
    return this.serial(async () => {
      const s = await this.load();
      const accounts = (s.accounts ??= {});
      const known = accounts[sub];
      if (known) return known.player;
      const taken = Object.values(accounts).some((a) => a.player === device);
      const player = ID.test(device) && !taken ? device : newPlayerId();
      accounts[sub] = { player, at: Date.now() };
      this.scheduleSave();
      return player;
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
        if (p.op === "combo" && comboPoints(p.points) > 0) {
          const { week } = weekOf();
          if (s.weekly.week !== week) s.weekly = { week, entries: {} };
          const points = comboPoints(p.points);
          const prev = s.weekly.entries[p.player];
          s.weekly.entries[p.player] = {
            ...rankedAs(p),
            best: Math.max(prev?.best ?? 0, points),
            at: prev && prev.best >= points ? prev.at : Date.now(),
          };
          const { month } = monthOf();
          const months = (s.months ??= {});
          const inMonth = (months[month] ??= {});
          const had = inMonth[p.player];
          inMonth[p.player] = { ...rankedAs(p), best: Math.max(had?.best ?? 0, points), at: had && had.best >= points ? had.at : Date.now() };
          for (const key of Object.keys(months).sort().slice(0, -2)) delete months[key];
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
const STORE_VERSION = 10;
const holder = globalThis as unknown as { __seshParkStore?: { version: number; store: ParkStore } };
if (holder.__seshParkStore?.version !== STORE_VERSION) {
  const db = getDb();
  holder.__seshParkStore = { version: STORE_VERSION, store: db ? new NeonParkStore(db) : new FileParkStore() };
}
export const parkStore: ParkStore = holder.__seshParkStore.store;
