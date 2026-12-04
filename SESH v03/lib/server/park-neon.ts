import { and, asc, count, desc, eq, gt, inArray, lte, sql } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { parkErased, parkMeta, parkProfiles, parkStrokes, parkWearMarks, parkWeekly } from "@/lib/db/schema";
import { MAX_STROKES, type ParkOp, type ParkSync, type WearBase, type WeeklyTop } from "@/lib/legacy/types";
import type { ApplyResult, ParkStore } from "./park-db";
import { ID, PROFILE_OPS, WEEKLY_TOP, applyProfileOp, authorTag, checkWearPng, cleanIds, cleanMarks, cleanStroke, comboPoints, publicStroke, rankedAs, weekOf, type ProfileOp } from "./park-rules";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/**
 * The online park, in Neon. Every change takes the next park revision inside
 * its transaction; that locks the park's row, so changes land one after another
 * and a client asking "what's newer than revision N?" never misses one.
 */
export class NeonParkStore implements ParkStore {
  readonly shared = true;
  private ready: Promise<unknown> | null = null;

  constructor(private readonly db: Db) {}

  private ensure(): Promise<unknown> {
    this.ready ??= this.db
      .insert(parkMeta)
      .values({ id: 1 })
      .onConflictDoNothing()
      .catch((error: unknown) => {
        this.ready = null;
        throw error;
      });
    return this.ready;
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
    const [strokes, erased, marks] = await Promise.all([
      this.db
        .select({ data: parkStrokes.data })
        .from(parkStrokes)
        .where(full ? undefined : gt(parkStrokes.rev, since))
        .orderBy(asc(parkStrokes.at)),
      full ? Promise.resolve([]) : this.db.select({ id: parkErased.id }).from(parkErased).where(gt(parkErased.rev, since)),
      this.db.select().from(parkWearMarks).where(gt(parkWearMarks.seq, after)).orderBy(asc(parkWearMarks.seq)).limit(20_000),
    ]);
    return {
      rev: m.rev,
      full,
      strokes: strokes.map((r) => publicStroke(r.data)),
      erased: erased.map((r) => r.id),
      wear: { epoch: m.epoch, upto: m.upto, marks: marks.map((r) => ({ ...r.data, seq: r.seq })) },
      shared: true,
    };
  }

  async wearBase(): Promise<WearBase> {
    await this.ensure();
    const [m] = await this.db.select({ epoch: parkMeta.wearEpoch, upto: parkMeta.wearUpto, base: parkMeta.wearBase }).from(parkMeta).where(eq(parkMeta.id, 1));
    if (!m) throw new Error("parque sin inicializar");
    const marks = await this.db.select().from(parkWearMarks).where(gt(parkWearMarks.seq, m.upto)).orderBy(asc(parkWearMarks.seq)).limit(20_000);
    return { epoch: m.epoch, upto: m.upto, base: m.base, marks: marks.map((r) => ({ ...r.data, seq: r.seq })) };
  }

  async weekly(): Promise<WeeklyTop> {
    const { week, endsAt } = weekOf();
    const rows = await this.db
      .select({ player: parkWeekly.player, name: parkWeekly.name, char: parkWeekly.char, best: parkWeekly.best })
      .from(parkWeekly)
      .where(and(eq(parkWeekly.week, week), gt(parkWeekly.best, 0)))
      .orderBy(desc(parkWeekly.best), asc(parkWeekly.reachedAt))
      .limit(WEEKLY_TOP);
    return { week, endsAt, top: rows.map(({ player, ...r }) => ({ tag: authorTag(player), ...r })) };
  }

  async apply(op: ParkOp): Promise<ApplyResult> {
    await this.ensure();
    if (PROFILE_OPS.has(op.op)) return this.profile(op as ProfileOp);
    switch (op.op) {
      case "stroke": {
        const stroke = cleanStroke(op.stroke);
        return this.db.transaction(async (tx) => {
          const { rev } = await this.bump(tx);
          const inserted = await tx
            .insert(parkStrokes)
            .values({ id: stroke.id, rev, author: stroke.author, at: stroke.at, data: stroke })
            .onConflictDoNothing()
            .returning({ id: parkStrokes.id });
          if (inserted.length === 0) return { rev };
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
          return { rev };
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
          return { rev, seqs };
        });
      }
      case "wearBase": {
        // A client folded the marks up to `upto` into a new picture of the floor.
        checkWearPng(op.png);
        return this.db.transaction(async (tx) => {
          const [m] = await tx
            .select({ rev: parkMeta.rev, epoch: parkMeta.wearEpoch, upto: parkMeta.wearUpto, nextSeq: parkMeta.wearNextSeq })
            .from(parkMeta)
            .where(eq(parkMeta.id, 1))
            .for("update");
          if (!m) throw new Error("parque sin inicializar");
          const upto = Math.round(Number(op.upto));
          if (op.epoch !== m.epoch || !(upto > m.upto) || upto >= m.nextSeq) return { rev: m.rev };
          const [next] = await tx
            .update(parkMeta)
            .set({ rev: sql`${parkMeta.rev} + 1`, wearBase: op.png, wearUpto: upto })
            .where(eq(parkMeta.id, 1))
            .returning({ rev: parkMeta.rev });
          await tx.delete(parkWearMarks).where(lte(parkWearMarks.seq, upto));
          return { rev: next?.rev ?? m.rev };
        });
      }
      case "clearWear":
        throw new Error("en el parque online el piso no se limpia");
      default:
        throw new Error("operación desconocida");
    }
  }

  private profile(op: ProfileOp): Promise<ApplyResult> {
    if (!ID.test(op.player)) throw new Error("jugador inválido");
    return this.db.transaction(async (tx) => {
      const [row] = await tx.select({ data: parkProfiles.data }).from(parkProfiles).where(eq(parkProfiles.id, op.player)).for("update");
      const result = applyProfileOp(row?.data, op);
      if (result.dirty) {
        await tx
          .insert(parkProfiles)
          .values({ id: op.player, data: result.profile })
          .onConflictDoUpdate({ target: parkProfiles.id, set: { data: result.profile, updatedAt: new Date() } });
      }
      const points = op.op === "combo" ? comboPoints(op.points) : 0;
      if (op.op === "combo" && points > 0) {
        // This week's best: only ever goes up (and keeps when it was first reached).
        const { name, char } = rankedAs(op);
        await tx
          .insert(parkWeekly)
          .values({ week: weekOf().week, player: op.player, name, char, best: points })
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
      return { rev: 0, ...result.reply };
    });
  }
}
