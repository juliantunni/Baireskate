import { and, asc, count, desc, eq, gt, gte, inArray, lte, sql } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { parkErased, parkMeta, parkProfiles, parkStrokes, parkWearMarks, parkWeekly } from "@/lib/db/schema";
import { CAN_INK } from "@/lib/legacy/paint";
import { PARK_SHIFT, shiftsPark } from "./park-shift";
import { simplifyStroke } from "@/lib/legacy/simplify";
import { MAX_STROKES, WEAR_MAX_MARKS, type BoardDesign, type PublicCard, type GraffitiStroke, type PlayerProfile, type ParkOp, type ParkReport, type ParkSync, type WearBase, type WeeklyTop, type MonthlyTop, type PodiumBoards, type Podiums } from "@/lib/legacy/types";
import type { ApplyResult, ParkStore, SeshPhoto, StoredReport } from "./park-db";
import { muteOn, type Mute, type Rename } from "./mutes";
import type { CrewOp, CrewState } from "@/lib/crew/types";
import { INVITE_CODE, INVITE_COINS, INVITE_MAX } from "@/lib/invite";
import { applyCrewOp, tricksIn, type StoredCrew } from "./crew-rules";
import { newPlayerId } from "./account";
import { ID, PROFILE_OPS, WEEKLY_TOP, MAX_REPORTS, applyProfileOp, publicBoardOf, publicCardOf, spendPaint, authorTag, cleanIds, cleanMarks, cleanStroke, comboPoints, publicStroke, rankedAs, weekBefore, weekOf, monthOf, monthPrize, payMonthPrize, movePending, weekPoints, weeksOfMonth, withInvite, rankMonth, MONTHLY_TOP, MONTHLY_PAID, FIRST_PODIUM, podiumOf, podiumWithout, publicPodium, type StoredPodium, type ProfileOp, type WeekRow } from "./park-rules";

/** The coins / best combo / weekly ranking reset that came with v04 (see resetOnce). */
const ECONOMY_RESET = "v04-economy";
/** Cans went from 408 to 816 (see resetOnce). */
const CANS_X2 = "v04-cans-x2";
/** The park grew a metre all round and everything in it moved PARK_SHIFT in (see resetOnce). */
const PARK_GROW = "v04-park-grow";
/** Scores counted by the server from now on (line.ts): the weekly ranking and everyone's best combo start over (see resetOnce). */
const SCORES_RESET = "v04-scores-server";

/** Strokes per answer at most, and roughly how many bytes of them (Vercel refuses answers over 4.5 MB). */
const STROKE_PAGE = 2000;
const PAGE_BYTES = 2_500_000;

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/**
 * The online park, in Neon. Every change takes the next park revision inside
 * its transaction; that locks the park's row, so changes land one after another
 * and a client asking "what's newer than revision N?" never misses one.
 */
/**
 * Neon bills what leaves the database, and a profile's board drawings (up to 12 boards, two PNGs
 * each) are most of it. Ops that never touch the boards read the profile with the drawings left
 * in the database (LIGHT_DATA) and write it back keeping the boards that are stored (KEEP_BOARDS).
 */
const LIGHT_OPS = new Set<string>(["combo", "guestCombo", "buy", "achievement", "learn", "seen", "outfit", "prestigeGrant"]);
const LIGHT_DATA = sql<PlayerProfile>`case when jsonb_typeof(${parkProfiles.data}->'boards') = 'array'
  then jsonb_set(${parkProfiles.data}, '{boards}', coalesce((select jsonb_agg(b || '{"top":null,"bottom":null}'::jsonb order by i)
    from jsonb_array_elements(${parkProfiles.data}->'boards') with ordinality as t(b, i)), '[]'::jsonb))
  else ${parkProfiles.data} end`;
/** What others may see of a profile, with only the board they ride (the rest of the collection stays in the database). */
const PUBLIC_DATA = sql<PlayerProfile>`(${parkProfiles.data} - 'boards') || jsonb_build_object('boards', coalesce((select jsonb_agg(b)
  from jsonb_array_elements(case when jsonb_typeof(${parkProfiles.data}->'boards') = 'array' then ${parkProfiles.data}->'boards' else '[]'::jsonb end) b
  where b->>'id' = coalesce(${parkProfiles.data}->>'activeBoard', ${parkProfiles.data}->'boards'->0->>'id')), '[]'::jsonb))`;
const keepBoards = (data: PlayerProfile) =>
  sql`(${JSON.stringify(data)}::jsonb - 'boards') || jsonb_build_object('boards', coalesce(${parkProfiles.data}->'boards', ${JSON.stringify(data.boards ?? [])}::jsonb))`;

export class NeonParkStore implements ParkStore {
  readonly shared = true;
  private ready: Promise<unknown> | null = null;

  constructor(private readonly db: Db) {}

  private ensure(): Promise<unknown> {
    this.ready ??= this.db
      .insert(parkMeta)
      .values({ id: 1 })
      .onConflictDoNothing()
      .then(() => this.resetOnce())
      .then(() => {
        void this.upgrade();
      })
      .catch((error: unknown) => {
        this.ready = null;
        throw error;
      });
    return this.ready;
  }

  /**
   * One-off resets, each run exactly once for the whole park (whichever server
   * gets there first records it in park_resets, in the same transaction).
   * v04: everyone's coins and best combo back to 0, and the weekly ranking
   * cleared. What players bought (colours, tools, boards) stays theirs.
   */
  private async resetOnce(): Promise<void> {
    await this.db.execute(sql`create table if not exists park_resets (id text primary key, at timestamptz not null default now())`);
    await this.db.transaction(async (tx) => {
      const claimed = await tx.execute(sql`insert into park_resets (id) values (${ECONOMY_RESET}) on conflict do nothing returning id`);
      if (claimed.rows.length === 0) return;
      await tx.execute(sql`delete from park_weekly`);
      await tx.execute(sql`update park_profiles set data = jsonb_set(jsonb_set(data, '{coins}', '0'), '{bestCombo}', '0'), updated_at = now()`);
      console.log(`[park] reset ${ECONOMY_RESET}: coins, best combos and the weekly ranking`);
    });
    // Scores are counted by the server now: the old ones (whatever the game said) go. Coins and purchases stay.
    await this.db.transaction(async (tx) => {
      const claimed = await tx.execute(sql`insert into park_resets (id) values (${SCORES_RESET}) on conflict do nothing returning id`);
      if (claimed.rows.length === 0) return;
      await tx.execute(sql`delete from park_weekly`);
      await tx.execute(sql`update park_profiles set data = jsonb_set(data, '{bestCombo}', '0'), updated_at = now()`);
      console.log(`[park] ${SCORES_RESET}: weekly ranking and best combos cleared`);
    });
    // Cans got twice as big: the paint already in them doubles too, so a full can stays full.
    await this.db.transaction(async (tx) => {
      const claimed = await tx.execute(sql`insert into park_resets (id) values (${CANS_X2}) on conflict do nothing returning id`);
      if (claimed.rows.length === 0) return;
      await tx.execute(sql`
        update park_profiles
        set data = jsonb_set(data, '{paint}', (select coalesce(jsonb_object_agg(key, least(${CAN_INK}, (value::text)::numeric * 2)), '{}'::jsonb) from jsonb_each(data->'paint'))),
            updated_at = now()
        where jsonb_typeof(data->'paint') = 'object'`);
      console.log(`[park] ${CANS_X2}: paint in every can doubled`);
    });
    // The park grew (a metre more between the obstacles and the fence) and the whole park moved PARK_SHIFT
    // in from the map's corner: the graffiti and the floor marks move with it. Only production does this
    // (previews share its database and still run against the old layout until they're merged).
    if (!shiftsPark()) return;
    await this.db.transaction(async (tx) => {
      const claimed = await tx.execute(sql`insert into park_resets (id) values (${PARK_GROW}) on conflict do nothing returning id`);
      if (claimed.rows.length === 0) return;
      // A stroke's points are x, height, y, nx, nh, ny...: x and y move.
      await tx.execute(sql`
        update park_strokes
        set data = jsonb_set(data, '{pts}', (
          select coalesce(jsonb_agg(case when (i - 1) % 6 in (0, 2) then to_jsonb(round((v #>> '{}')::numeric + ${PARK_SHIFT}, 2)) else v end order by i), '[]'::jsonb)
          from jsonb_array_elements(data->'pts') with ordinality as t(v, i)))
        where jsonb_typeof(data->'pts') = 'array'`);
      // A floor mark's points are x, y, x, y...
      await tx.execute(sql`
        update park_wear_marks
        set data = jsonb_set(data, '{pts}', (
          select coalesce(jsonb_agg(to_jsonb(round((v #>> '{}')::numeric + ${PARK_SHIFT}, 1)) order by i), '[]'::jsonb)
          from jsonb_array_elements(data->'pts') with ordinality as t(v, i)))
        where jsonb_typeof(data->'pts') = 'array'`);
      // Everyone fetches everything again: the graffiti as after a clear, the floor as a new epoch.
      await tx.execute(sql`update park_meta set rev = rev + 1, graffiti_cleared_rev = rev + 1, wear_epoch = wear_epoch + 1 where id = 1`);
      console.log(`[park] ${PARK_GROW}: graffiti and floor marks moved ${PARK_SHIFT} in`);
    });
  }

  private upgraded = false;

  /** Once per server: an index to page strokes by revision. Best effort. */
  private async upgrade(): Promise<void> {
    if (this.upgraded) return;
    this.upgraded = true;
    try {
      await this.db.execute(sql`create index if not exists park_strokes_rev_idx on park_strokes (rev)`);
      await this.db.execute(sql`create index if not exists park_profiles_tag_idx on park_profiles ((data->>'tag'))`);
    } catch (error) {
      console.error("[park] index", error);
    }
  }

  /** The next revision (and `marks` new wear sequence numbers), locking the park row until commit. */
  private async bump(tx: Tx, marks = 0) {
    const [m] = await tx
      .update(parkMeta)
      .set({ rev: sql`${parkMeta.rev} + 1`, wearNextSeq: sql`${parkMeta.wearNextSeq} + ${marks}` })
      .where(eq(parkMeta.id, 1))
      .returning({ rev: parkMeta.rev, nextSeq: parkMeta.wearNextSeq });
    if (!m) throw new Error("parque sin inicializar");
    return m;
  }

  private async erased(tx: Tx, ids: string[], rev: number): Promise<void> {
    if (ids.length === 0) return;
    await tx
      .insert(parkErased)
      .values(ids.map((id) => ({ id, rev })))
      .onConflictDoUpdate({ target: parkErased.id, set: { rev } });
  }

  async sync(since: number, seq: number): Promise<ParkSync | { rev: number }> {
    await this.ensure();
    const [m] = await this.db
      .select({ rev: parkMeta.rev, cleared: parkMeta.graffitiClearedRev, epoch: parkMeta.wearEpoch, upto: parkMeta.wearUpto })
      .from(parkMeta)
      .where(eq(parkMeta.id, 1));
    if (!m) throw new Error("parque sin inicializar");
    if (since && since === m.rev) return { rev: m.rev };
    // A client from before a reset (or brand new) gets the whole list.
    const full = !since || since > m.rev || since <= m.cleared;
    const after = Math.max(seq, m.upto);
    const [rows, marks] = await Promise.all([
      // In revision order, one page at a time (a response can't be bigger than a few MB).
      this.db
        .select({ rev: parkStrokes.rev, data: parkStrokes.data })
        .from(parkStrokes)
        .where(full ? undefined : gt(parkStrokes.rev, since))
        .orderBy(asc(parkStrokes.rev))
        .limit(STROKE_PAGE + 1),
      this.db.select().from(parkWearMarks).where(gt(parkWearMarks.seq, after)).orderBy(asc(parkWearMarks.seq)).limit(WEAR_MAX_MARKS),
    ]);
    const strokes: GraffitiStroke[] = [];
    let bytes = 0;
    let more = false;
    for (const row of rows) {
      // (graffiti saved before strokes were thinned out is thinned on the way out: same look, a fraction of the size)
      const stroke = simplifyStroke(row.data);
      bytes += JSON.stringify(stroke).length;
      if (strokes.length === STROKE_PAGE || (strokes.length > 0 && bytes > PAGE_BYTES)) {
        more = true;
        break;
      }
      strokes.push(publicStroke(stroke));
    }
    // A partial answer stands for the revision of its last stroke: the next ask picks up from there.
    const rev = more ? Number(rows[strokes.length - 1]!.rev) : m.rev;
    const erased = full
      ? []
      : await this.db
          .select({ id: parkErased.id })
          .from(parkErased)
          .where(and(gt(parkErased.rev, since), lte(parkErased.rev, rev)));
    return {
      rev,
      full,
      strokes,
      erased: erased.map((r) => r.id),
      wear: { epoch: m.epoch, upto: m.upto, marks: marks.map((r) => ({ ...r.data, seq: r.seq })) },
      shared: true,
      ...(more ? { more } : {}),
    };
  }

  /** The floor: its newest marks (there's no picture any more: old marks wear off instead). */
  async wearBase(): Promise<WearBase> {
    await this.ensure();
    const [m] = await this.db.select({ epoch: parkMeta.wearEpoch, upto: parkMeta.wearUpto }).from(parkMeta).where(eq(parkMeta.id, 1));
    if (!m) throw new Error("parque sin inicializar");
    const marks = await this.db.select().from(parkWearMarks).where(gt(parkWearMarks.seq, m.upto)).orderBy(asc(parkWearMarks.seq)).limit(WEAR_MAX_MARKS);
    return { epoch: m.epoch, upto: m.upto, base: null, marks: marks.map((r) => ({ ...r.data, seq: r.seq })) };
  }

  async strokesBy(author: string, since: number): Promise<GraffitiStroke[]> {
    await this.ensure();
    const rows = await this.db
      .select({ data: parkStrokes.data })
      .from(parkStrokes)
      .where(and(eq(parkStrokes.author, author), gte(parkStrokes.at, since)))
      .orderBy(asc(parkStrokes.at))
      .limit(200);
    return rows.map((r) => r.data);
  }

  /** Moderation: these strokes go, whoever painted them (clients drop them at their next sync). */
  async moderate(ids: string[]): Promise<{ rev: number; erased: number }> {
    await this.ensure();
    const wanted = cleanIds(ids);
    if (wanted.length === 0) return { rev: 0, erased: 0 };
    return this.db.transaction(async (tx) => {
      const { rev } = await this.bump(tx);
      const gone = await tx.delete(parkStrokes).where(inArray(parkStrokes.id, wanted)).returning({ id: parkStrokes.id });
      await this.erased(
        tx,
        gone.map((g) => g.id),
        rev,
      );
      return { rev, erased: gone.length };
    });
  }

  async weekly(): Promise<WeeklyTop> {
    const { week, endsAt } = weekOf();
    const where = and(eq(parkWeekly.week, week), gt(parkWeekly.best, 0));
    const [rows, [all], [won]] = await Promise.all([
      this.db
        .select({ player: parkWeekly.player, name: parkWeekly.name, char: parkWeekly.char, best: parkWeekly.best })
        .from(parkWeekly)
        .where(where)
        .orderBy(desc(parkWeekly.best), asc(parkWeekly.reachedAt))
        .limit(WEEKLY_TOP),
      this.db.select({ n: count() }).from(parkWeekly).where(where),
      this.db
        .select({ player: parkWeekly.player, name: parkWeekly.name, best: parkWeekly.best })
        .from(parkWeekly)
        .where(and(eq(parkWeekly.week, weekBefore(week)), gt(parkWeekly.best, 0)))
        .orderBy(desc(parkWeekly.best), asc(parkWeekly.reachedAt))
        .limit(1),
    ]);
    return {
      week,
      endsAt,
      total: Number(all?.n ?? rows.length),
      last: won ? { tag: authorTag(won.player), name: won.name, best: won.best } : null,
      top: rows.map(({ player, ...r }, i) => ({ tag: authorTag(player), ...r, ...(weekPoints(i + 1) ? { points: weekPoints(i + 1) } : {}) })),
    };
  }

  /** The weeks of a month (only those already started), each as its rows. */
  private async monthWeeks(month: string): Promise<WeekRow[][]> {
    const now = weekOf().week;
    const weeks = weeksOfMonth(month).filter((w) => w <= now);
    if (!weeks.length) return [];
    const rows = await this.db
      .select({ week: parkWeekly.week, player: parkWeekly.player, name: parkWeekly.name, char: parkWeekly.char, best: parkWeekly.best, reachedAt: parkWeekly.reachedAt })
      .from(parkWeekly)
      .where(and(inArray(parkWeekly.week, weeks), gt(parkWeekly.best, 0)));
    return weeks.map((w) => rows.filter((r) => r.week === w).map((r) => ({ player: r.player, name: r.name, char: r.char, best: r.best, at: new Date(r.reachedAt).getTime() })));
  }

  async monthly(): Promise<MonthlyTop> {
    await this.ensure();
    const { month, endsAt, prev } = monthOf();
    await this.awardMonth(prev);
    const [now, before] = await Promise.all([this.monthWeeks(month), this.monthWeeks(prev)]);
    const [first] = rankMonth(before);
    return {
      month,
      endsAt,
      top: rankMonth(now)
        .slice(0, MONTHLY_TOP)
        .map(({ player, ...r }, i) => ({ tag: authorTag(player), ...r, prize: monthPrize(i + 1) })),
      champion: first ? { tag: authorTag(first.player), name: first.name, char: first.char, best: first.best, month: prev } : null,
    };
  }

  /** Months already paid by this server (the database says for sure: park_resets). */
  private awarded = new Set<string>();

  /**
   * The month that just closed pays its prizes, once for the whole park: whoever gets there first
   * claims it in park_resets and pays the top 3 in the same transaction.
   */
  private async awardMonth(month: string): Promise<void> {
    if (this.awarded.has(month)) return;
    const ranked = rankMonth(await this.monthWeeks(month)).slice(0, MONTHLY_PAID);
    await this.db.transaction(async (tx) => {
      const claimed = await tx.execute(sql`insert into park_resets (id) values (${`month-award:${month}`}) on conflict do nothing returning id`);
      if (claimed.rows.length === 0) return;
      for (const [i, { player }] of ranked.entries()) {
        const [row] = await tx.select({ data: parkProfiles.data }).from(parkProfiles).where(eq(parkProfiles.id, player)).for("update");
        if (!row) continue;
        const profile = { ...row.data };
        if (payMonthPrize(profile, month, i + 1)) await tx.update(parkProfiles).set({ data: profile, updatedAt: new Date() }).where(eq(parkProfiles.id, player));
      }
      console.log(`[park] month ${month}: prizes paid to ${ranked.length}`);
    });
    this.awarded.add(month);
  }

  private podiumsReady: Promise<unknown> | null = null;

  private podiumsTable(): Promise<unknown> {
    // (the boards apart: their drawings weigh, and the list doesn't need them)
    this.podiumsReady ??= this.db
      .execute(sql`create table if not exists park_podiums (month text primary key, top jsonb not null, boards jsonb not null default '{}'::jsonb)`)
      .catch((error: unknown) => {
        this.podiumsReady = null;
        throw error;
      });
    return this.podiumsReady;
  }

  /** Closed months looked at by this server: their podium is kept, or nobody skated. */
  private snapped = new Set<string>();

  /**
   * The Polaroid of every month already paid, taken once. Apart from the prizes, so a month another
   * version of the game paid (or one that failed halfway) still gets its picture.
   */
  private async snapPodiums(): Promise<void> {
    const { prev } = monthOf();
    if (this.snapped.has(prev)) return;
    await this.awardMonth(prev);
    const paid = await this.db.execute(sql`select substr(id, 13) as month from park_resets where id like 'month-award:%' and substr(id, 13) >= ${FIRST_PODIUM} and substr(id, 13) not in (select month from park_podiums)`);
    for (const month of paid.rows.map((r) => String(r.month))) {
      const ranked = rankMonth(await this.monthWeeks(month)).slice(0, MONTHLY_PAID);
      if (!ranked.length) continue;
      const players = ranked.map((r) => r.player);
      const rows = await this.db.select({ id: parkProfiles.id, data: PUBLIC_DATA }).from(parkProfiles).where(inArray(parkProfiles.id, players));
      const podium = podiumOf(month, ranked, (id) => rows.find((r) => r.id === id)?.data);
      await this.db.execute(sql`insert into park_podiums (month, top, boards) values (${month}, ${JSON.stringify(podium.top)}::jsonb, ${JSON.stringify(podium.boards)}::jsonb) on conflict do nothing`);
    }
    this.snapped.add(prev);
  }

  async podiums(): Promise<Podiums> {
    await this.ensure();
    await this.podiumsTable();
    await this.snapPodiums();
    const { month, endsAt } = monthOf();
    const { rows } = await this.db.execute(sql`select month, top from park_podiums order by month desc`);
    return { podiums: rows.map((r) => publicPodium({ month: String(r.month), top: r.top as StoredPodium["top"] })), next: { month, endsAt } };
  }

  async podiumBoards(month: string): Promise<PodiumBoards> {
    await this.podiumsTable();
    const { rows } = await this.db.execute(sql`select boards from park_podiums where month = ${month}`);
    return (rows[0]?.boards as PodiumBoards | undefined) ?? {};
  }

  private seshReady: Promise<unknown> | null = null;
  private seshTable(): Promise<unknown> {
    this.seshReady ??= this.db
      .execute(sql`create table if not exists park_sesh_photos (id text primary key, at bigint not null, top jsonb not null, photo text not null)`)
      .catch((error: unknown) => {
        this.seshReady = null;
        throw error;
      });
    return this.seshReady;
  }

  async seshPhotos(): Promise<Omit<SeshPhoto, "photo">[]> {
    await this.seshTable();
    const { rows } = await this.db.execute(sql`select id, at, top from park_sesh_photos order by at desc limit 200`);
    return rows.map((r) => ({ id: String(r.id), at: Number(r.at), top: r.top as SeshPhoto["top"] }));
  }

  async seshPhoto(id: string): Promise<string | null> {
    await this.seshTable();
    const { rows } = await this.db.execute(sql`select photo from park_sesh_photos where id = ${id}`);
    return (rows[0]?.photo as string | undefined) ?? null;
  }

  async addSeshPhoto({ id, at, top, photo }: SeshPhoto): Promise<void> {
    await this.seshTable();
    await this.db.execute(sql`insert into park_sesh_photos (id, at, top, photo) values (${id}, ${at}, ${JSON.stringify(top)}::jsonb, ${photo}) on conflict do nothing`);
  }

  async dropSeshPhoto(id: string): Promise<void> {
    await this.seshTable();
    await this.db.execute(sql`delete from park_sesh_photos where id = ${id}`);
  }

  async apply(op: ParkOp): Promise<ApplyResult> {
    await this.ensure();
    if (PROFILE_OPS.has(op.op)) {
      // Last month's prizes land before anyone reads their profile this month.
      await this.awardMonth(monthOf().prev);
      return this.profile(op as ProfileOp);
    }
    switch (op.op) {
      case "stroke": {
        const stroke = cleanStroke(op.stroke, op.free === true);
        return this.db.transaction(async (tx) => {
          const { rev } = await this.bump(tx);
          const inserted = await tx
            .insert(parkStrokes)
            .values({ id: stroke.id, rev, author: stroke.author, at: stroke.at, data: stroke })
            .onConflictDoNothing()
            .returning({ id: parkStrokes.id });
          if (inserted.length === 0) return { rev };
          // Its paint comes out of the painter's can (refused, and nothing saved, if it's empty).
          if (!ID.test(stroke.author)) throw new Error("jugador inválido");
          const [row] = await tx.select({ data: LIGHT_DATA }).from(parkProfiles).where(eq(parkProfiles.id, stroke.author)).for("update");
          const spent = spendPaint(row?.data, stroke);
          const data = spent.profile as PlayerProfile;
          await tx
            .insert(parkProfiles)
            .values({ id: stroke.author, data })
            .onConflictDoUpdate({ target: parkProfiles.id, set: { data: keepBoards(data), updatedAt: new Date() } });
          await tx.delete(parkErased).where(eq(parkErased.id, stroke.id));
          // The oldest pieces go first if the park ever fills up.
          const [total] = await tx.select({ n: count() }).from(parkStrokes);
          const extra = (total?.n ?? 0) - MAX_STROKES;
          if (extra > 0) {
            const oldest = tx.select({ id: parkStrokes.id }).from(parkStrokes).orderBy(asc(parkStrokes.at)).limit(extra);
            const gone = await tx.delete(parkStrokes).where(inArray(parkStrokes.id, oldest)).returning({ id: parkStrokes.id });
            await this.erased(
              tx,
              gone.map((g) => g.id),
              rev,
            );
          }
          return { rev, paint: { color: spent.color, left: spent.left } };
        });
      }
      case "erase":
      case "clearGraffiti": {
        // Online, each player erases only what they painted.
        if (!ID.test(op.player)) throw new Error("jugador inválido");
        const ids = op.op === "erase" ? cleanIds(op.ids) : null;
        if (ids && ids.length === 0) return { rev: 0 };
        return this.db.transaction(async (tx) => {
          const { rev } = await this.bump(tx);
          const mine = eq(parkStrokes.author, op.player);
          const gone = await tx
            .delete(parkStrokes)
            .where(ids ? and(mine, inArray(parkStrokes.id, ids)) : mine)
            .returning({ id: parkStrokes.id });
          await this.erased(
            tx,
            gone.map((g) => g.id),
            rev,
          );
          return { rev };
        });
      }
      case "marks": {
        const marks = cleanMarks(op.marks);
        if (marks.length === 0) return { rev: 0, seqs: [] };
        return this.db.transaction(async (tx) => {
          const { rev, nextSeq } = await this.bump(tx, marks.length);
          const first = nextSeq - marks.length;
          const seqs = marks.map((_, i) => first + i);
          await tx.insert(parkWearMarks).values(marks.map((data, i) => ({ seq: first + i, data })));
          // The floor keeps the newest marks only: these rub out as many of the oldest.
          await tx.delete(parkWearMarks).where(lte(parkWearMarks.seq, nextSeq - 1 - WEAR_MAX_MARKS));
          return { rev, seqs };
        });
      }
      case "wearBase":
        // (older games still send a picture of the floor; the floor now keeps its newest marks instead)
        return { rev: 0 };
      case "clearWear":
        throw new Error("en el parque online el piso no se limpia");
      default:
        throw new Error("operación desconocida");
    }
  }

  async publicBoard(tag: string): Promise<BoardDesign | null> {
    if (!/^[0-9a-f]{16}$/.test(tag)) return null;
    await this.ensure();
    const rows = await this.db.select({ data: PUBLIC_DATA }).from(parkProfiles).where(sql`${parkProfiles.data}->>'tag' = ${tag}`).limit(1);
    return publicBoardOf(rows[0]?.data);
  }

  async publicCard(tag: string): Promise<PublicCard | null> {
    if (!/^[0-9a-f]{16}$/.test(tag)) return null;
    await this.ensure();
    const rows = await this.db.select({ data: PUBLIC_DATA }).from(parkProfiles).where(sql`${parkProfiles.data}->>'tag' = ${tag}`).limit(1);
    const card = publicCardOf(rows[0]?.data);
    if (!card) return null;
    // The crew they're in, by name (best effort: a card without it still shows).
    try {
      await this.crewsTable();
      const crew = await this.db.execute(sql`select c.data->>'name' as name from park_crews c, jsonb_each(c.data->'members') m where m.value->>'tag' = ${tag} limit 1`);
      const name = crew.rows[0]?.name;
      return typeof name === "string" && name ? { ...card, crew: name } : card;
    } catch {
      return card;
    }
  }

  private reportsReady: Promise<unknown> | null = null;
  private reportsTable(): Promise<unknown> {
    this.reportsReady ??= this.db
      .execute(
        sql`create table if not exists park_reports (id serial primary key, at timestamptz not null default now(), by_tag text not null, data jsonb not null)`,
      )
      .catch((error: unknown) => {
        this.reportsReady = null;
        throw error;
      });
    return this.reportsReady;
  }

  async report(by: string, report: ParkReport): Promise<void> {
    await this.reportsTable();
    await this.db.execute(sql`insert into park_reports (by_tag, data) values (${authorTag(by)}, ${JSON.stringify(report)}::jsonb)`);
    // Only the newest are kept.
    await this.db.execute(sql`delete from park_reports where id <= (select max(id) from park_reports) - ${MAX_REPORTS}`);
  }

  async reports(): Promise<StoredReport[]> {
    await this.reportsTable();
    const res = await this.db.execute(sql`select id, at, by_tag, data from park_reports order by id desc limit 200`);
    return res.rows.map((r) => ({ ...(r.data as ParkReport), id: Number(r.id), at: new Date(String(r.at)).getTime(), by: String(r.by_tag) }));
  }

  async dismissReports(ids: number[]): Promise<void> {
    const clean = ids.filter((n) => Number.isInteger(n) && n > 0).slice(0, 500);
    if (!clean.length) return;
    await this.reportsTable();
    await this.db.execute(sql`delete from park_reports where id in (${sql.join(clean.map((n) => sql`${n}`), sql`, `)})`);
  }

  private mutesReady: Promise<unknown> | null = null;
  private mutesTable(): Promise<unknown> {
    this.mutesReady ??= this.db
      .execute(sql`create table if not exists park_mutes (tag text primary key, data jsonb not null, until timestamptz)`)
      .catch((error: unknown) => {
        this.mutesReady = null;
        throw error;
      });
    return this.mutesReady;
  }

  async mutes(): Promise<Mute[]> {
    await this.mutesTable();
    const res = await this.db.execute(sql`select data from park_mutes where until is null or until > now()`);
    return res.rows.map((r) => r.data as Mute).filter((m) => muteOn(m));
  }

  async mute(mute: Mute): Promise<void> {
    await this.mutesTable();
    const until = mute.until === null ? null : new Date(mute.until).toISOString();
    await this.db.execute(
      sql`insert into park_mutes (tag, data, until) values (${mute.tag}, ${JSON.stringify(mute)}::jsonb, ${until}) on conflict (tag) do update set data = excluded.data, until = excluded.until`,
    );
    await this.db.execute(sql`delete from park_mutes where until is not null and until < now()`);
  }

  async unmute(tag: string): Promise<void> {
    await this.mutesTable();
    await this.db.execute(sql`delete from park_mutes where tag = ${tag}`);
  }

  private renamesReady: Promise<unknown> | null = null;
  private renamesTable(): Promise<unknown> {
    this.renamesReady ??= this.db
      .execute(sql`create table if not exists park_renames (tag text primary key, data jsonb not null)`)
      .catch((error: unknown) => {
        this.renamesReady = null;
        throw error;
      });
    return this.renamesReady;
  }

  async renames(): Promise<Rename[]> {
    await this.renamesTable();
    const res = await this.db.execute(sql`select data from park_renames`);
    return res.rows.map((r) => r.data as Rename);
  }

  async rename(tag: string, rename: Rename | null): Promise<void> {
    await this.renamesTable();
    if (!rename) await this.db.execute(sql`delete from park_renames where tag = ${tag}`);
    else await this.db.execute(sql`insert into park_renames (tag, data) values (${tag}, ${JSON.stringify(rename)}::jsonb) on conflict (tag) do update set data = excluded.data`);
  }

  private crewsReady: Promise<unknown> | null = null;
  private crewsTable(): Promise<unknown> {
    this.crewsReady ??= this.db
      .execute(sql`create table if not exists park_crews (id text primary key, data jsonb not null, updated_at timestamptz not null default now())`)
      .catch((error: unknown) => {
        this.crewsReady = null;
        throw error;
      });
    return this.crewsReady;
  }

  /**
   * Crews, one request at a time for the whole park (a transaction-wide lock: crews change rarely,
   * and an invite and an accept touch two players).
   */
  async crew(op: CrewOp): Promise<CrewState> {
    if (!ID.test(String(op.player ?? ""))) throw new Error("jugador inválido");
    await this.ensure();
    await this.crewsTable();
    const read = op.op === "get";
    return this.db.transaction(async (tx) => {
      if (!read) await tx.execute(sql`select pg_advisory_xact_lock(7311)`);
      const rows = async (q: ReturnType<typeof sql>) => (await tx.execute(q)).rows.map((r) => r.data as StoredCrew);
      const tricks = async (where: ReturnType<typeof sql>) => {
        const found = await tx.execute(sql`select coalesce(data->'learned', '[]'::jsonb) as learned from park_profiles where ${where} limit 1`);
        const row = found.rows[0];
        return row ? tricksIn({ learned: row.learned as string[] }) : null;
      };
      return applyCrewOp(
        {
          crewOf: async (player) => (await rows(sql`select data from park_crews where data->'members' ? ${player} limit 1`))[0] ?? null,
          crew: async (id) => (await rows(sql`select data from park_crews where id = ${id}`))[0] ?? null,
          invitesOf: (tag) => rows(sql`select data from park_crews where data->'invites' ? ${tag}`),
          tricksOf: (player) => tricks(sql`id = ${player}`),
          tricksOfTag: (tag) => tricks(sql`data->>'tag' = ${tag}`),
          tagInCrew: async (tag) => (await tx.execute(sql`select 1 from park_crews, jsonb_each(data->'members') m where m.value->>'tag' = ${tag} limit 1`)).rows.length > 0,
          save: async (crew) => {
            await tx.execute(sql`insert into park_crews (id, data) values (${crew.id}, ${JSON.stringify(crew)}::jsonb) on conflict (id) do update set data = excluded.data, updated_at = now()`);
          },
          remove: async (id) => {
            await tx.execute(sql`delete from park_crews where id = ${id}`);
          },
        },
        op,
      );
    });
  }

  async deleteAccount(player: string): Promise<void> {
    if (!ID.test(player)) throw new Error("jugador inválido");
    await this.ensure();
    // Out of their crew (the crew goes on, or goes if they were alone) and its pending invites.
    // (a name a moderator gave them goes too)
    await this.rename(authorTag(player), null);
    const left = await this.crew({ op: "leave", player });
    for (const invite of left.invites) await this.crew({ op: "decline", player, crew: invite.id });
    // Their graffiti, as when they erase it themselves (everyone's game drops it).
    await this.apply({ op: "clearGraffiti", player });
    await this.accountsTable();
    await this.podiumsTable();
    await this.seshTable();
    await this.db.transaction(async (tx) => {
      await tx.execute(sql`delete from park_sesh_photos where top @> ${JSON.stringify([{ tag: authorTag(player) }])}::jsonb`);
      // Off the podium Polaroids they're in.
      const { rows } = await tx.execute(sql`select month, top, boards from park_podiums where top @> ${JSON.stringify([{ player }])}::jsonb for update`);
      for (const row of rows as unknown as StoredPodium[]) {
        const left = podiumWithout(row, player);
        if (left) await tx.execute(sql`update park_podiums set top = ${JSON.stringify(left.top)}::jsonb, boards = ${JSON.stringify(left.boards)}::jsonb where month = ${row.month}`);
        else await tx.execute(sql`delete from park_podiums where month = ${row.month}`);
      }
      await tx.delete(parkProfiles).where(eq(parkProfiles.id, player));
      // Every week's ranking (the monthly one is made of them).
      await tx.delete(parkWeekly).where(eq(parkWeekly.player, player));
      await tx.execute(sql`delete from park_accounts where player = ${player}`);
    });
  }

  private accountsReady: Promise<unknown> | null = null;

  private accountsTable(): Promise<unknown> {
    this.accountsReady ??= this.db
      .execute(sql`create table if not exists park_accounts (sub text primary key, player text not null unique, created_at timestamptz not null default now())`)
      .catch((error: unknown) => {
        this.accountsReady = null;
        throw error;
      });
    return this.accountsReady;
  }

  async invite(player: string, by: string): Promise<boolean> {
    await this.ensure();
    if (!ID.test(player) || !INVITE_CODE.test(by)) return false;
    return this.db.transaction(async (tx) => {
      const host = await tx.select({ id: parkProfiles.id }).from(parkProfiles).where(sql`${parkProfiles.data}->>'tag' = ${by}`).limit(1);
      if (!host[0]) return false;
      const [row] = await tx.select({ data: parkProfiles.data }).from(parkProfiles).where(eq(parkProfiles.id, player)).for("update");
      const data = withInvite(applyProfileOp(row?.data, { op: "profile", player }).profile, by);
      if (!data) return false;
      await tx.insert(parkProfiles).values({ id: player, data }).onConflictDoUpdate({ target: parkProfiles.id, set: { data, updatedAt: new Date() } });
      return true;
    });
  }

  async link(sub: string, device: string): Promise<{ player: string; fresh: boolean }> {
    await this.accountsTable();
    const known = await this.db.execute(sql`select player from park_accounts where sub = ${sub}`);
    if (known.rows[0]) return { player: String(known.rows[0].player), fresh: false };
    // This device's id, unless another account already plays as it (then a new one). A race with
    // another login of the same account keeps whichever got there first.
    const taken = ID.test(device) ? await this.db.execute(sql`select 1 from park_accounts where player = ${device}`) : null;
    const player = taken && taken.rows.length === 0 ? device : newPlayerId();
    const made = await this.db.execute(sql`insert into park_accounts (sub, player) values (${sub}, ${player}) on conflict do nothing returning player`);
    const linked = await this.db.execute(sql`select player from park_accounts where sub = ${sub}`);
    return { player: String(linked.rows[0]?.player ?? player), fresh: made.rows.length > 0 };
  }

  async claimPending(device: string, player: string): Promise<number> {
    await this.ensure();
    if (!ID.test(device) || !ID.test(player)) return 0;
    return this.db.transaction(async (tx) => {
      const ids = [...new Set([device, player])];
      const rows = await tx.select({ id: parkProfiles.id, data: parkProfiles.data }).from(parkProfiles).where(inArray(parkProfiles.id, ids)).for("update");
      const of = (id: string) => rows.find((r) => r.id === id)?.data;
      const deviceProfile = of(device);
      const account = device === player ? deviceProfile : (of(player) ?? applyProfileOp(undefined, { op: "profile", player }).profile);
      const done = movePending(deviceProfile, account);
      if (!done) return 0;
      const save = (id: string, data: Partial<PlayerProfile>) =>
        tx
          .insert(parkProfiles)
          .values({ id, data: data as PlayerProfile })
          .onConflictDoUpdate({ target: parkProfiles.id, set: { data: data as PlayerProfile, updatedAt: new Date() } });
      await save(device, done.device);
      if (device !== player) await save(player, done.account);
      return done.moved;
    });
  }

  private profile(op: ProfileOp): Promise<ApplyResult> {
    if (!ID.test(op.player)) throw new Error("jugador inválido");
    return this.db.transaction(async (tx) => {
      const light = LIGHT_OPS.has(op.op);
      const [row] = await tx
        .select({ data: light ? LIGHT_DATA : parkProfiles.data })
        .from(parkProfiles)
        .where(eq(parkProfiles.id, op.player))
        .for("update");
      const result = applyProfileOp(row?.data, op);
      if (result.dirty) {
        await tx
          .insert(parkProfiles)
          .values({ id: op.player, data: result.profile })
          .onConflictDoUpdate({ target: parkProfiles.id, set: { data: light ? keepBoards(result.profile) : result.profile, updatedAt: new Date() } });
      }
      // Their invitation paid: whoever sent it gets the same, up to INVITE_MAX of them.
      if (result.inviter) {
        const paid = sql`coalesce((${parkProfiles.data}->>'invited')::int, 0)`;
        await tx
          .update(parkProfiles)
          .set({
            data: sql`${parkProfiles.data} || jsonb_build_object('coins', coalesce((${parkProfiles.data}->>'coins')::numeric, 0) + ${INVITE_COINS}::int, 'invited', ${paid} + 1)`,
            updatedAt: new Date(),
          })
          .where(and(sql`${parkProfiles.data}->>'tag' = ${result.inviter}`, sql`${paid} < ${INVITE_MAX}::int`));
      }
      // (a light read has no drawings to send back: the game keeps the boards it has)
      if (light && result.reply.profile) result.reply = { ...result.reply, profile: { ...result.reply.profile, boards: [] } };
      const points = op.op === "combo" ? comboPoints(op.points) : 0;
      if (op.op === "combo" && points > 0) {
        // This week's best: only ever goes up (and keeps when it was first reached).
        const { name, char } = rankedAs(op);
        for (const week of [weekOf().week]) {
          await tx
            .insert(parkWeekly)
            .values({ week, player: op.player, name, char, best: points })
            .onConflictDoUpdate({
              target: [parkWeekly.week, parkWeekly.player],
              set: {
                name,
                char,
                best: sql`greatest(${parkWeekly.best}, excluded.best)`,
                reachedAt: sql`case when excluded.best > ${parkWeekly.best} then now() else ${parkWeekly.reachedAt} end`,
              },
            });
        }
      }
      return { rev: 0, ...result.reply };
    });
  }
}
