import { randomBytes } from "node:crypto";
import { sql } from "drizzle-orm";
import { getDb, type Db } from "@/lib/db";

/**
 * Anonymous play metrics in the game's own database: which player (the
 * random id the browser keeps, never a name), what happened, and when. Enough
 * for daily players, new players and day-1 / day-7 retention. Nothing else
 * about the player (no IP, no device) is kept.
 */

export const METRIC_KINDS = ["visit", "skate", "quest", "clip_rec", "clip_share", "clip_download", "achievement", "shop_open", "buy", "chusmear", "session"] as const;
export type MetricKind = (typeof METRIC_KINDS)[number];

/** Days are counted in Buenos Aires time. */
const TZ = "America/Argentina/Buenos_Aires";

/** production / preview / development: the summary looks at production unless asked otherwise. */
const ENV = process.env.VERCEL_ENV ?? "development";

let ready: Promise<unknown> | null = null;
function ensure(db: Db): Promise<unknown> {
  ready ??= (async () => {
    await db.execute(sql`create table if not exists metrics_events (
      id bigserial primary key,
      player text not null,
      kind text not null,
      env text not null,
      day date not null,
      at timestamptz not null default now(),
      data jsonb
    )`);
    await db.execute(sql`create index if not exists metrics_events_day_idx on metrics_events (env, day)`);
    await db.execute(sql`create index if not exists metrics_events_player_idx on metrics_events (env, player, day)`);
  })().catch((e) => {
    ready = null;
    throw e;
  });
  return ready;
}

/** At most this many events per player per hour, per server instance (a loop in someone's browser can't flood the table). */
const HOURLY_CAP = 120;
const budget = new Map<string, { hour: number; used: number }>();
function allowed(player: string): boolean {
  const hour = Math.floor(Date.now() / 3_600_000);
  const b = budget.get(player);
  if (!b || b.hour !== hour) {
    if (budget.size > 20_000) budget.clear();
    budget.set(player, { hour, used: 1 });
    return true;
  }
  b.used += 1;
  return b.used <= HOURLY_CAP;
}

export function cleanEvent(body: unknown): { player: string; kind: MetricKind; data: Record<string, string> | null } | null {
  if (!body || typeof body !== "object") return null;
  const { player, kind, data } = body as { player?: unknown; kind?: unknown; data?: unknown };
  if (typeof player !== "string" || !/^[\w-]{4,64}$/.test(player)) return null;
  if (typeof kind !== "string" || !(METRIC_KINDS as readonly string[]).includes(kind)) return null;
  let clean: Record<string, string> | null = null;
  if (data && typeof data === "object") {
    clean = {};
    for (const [k, v] of Object.entries(data as Record<string, unknown>).slice(0, 4)) {
      if (/^\w{1,24}$/.test(k) && (typeof v === "string" || typeof v === "number")) clean[k] = String(v).slice(0, 40);
    }
  }
  return { player, kind: kind as MetricKind, data: clean };
}

/** Saves one event; false when there's no database or the player is over budget. */
export async function recordEvent(e: { player: string; kind: MetricKind; data: Record<string, string> | null }): Promise<boolean> {
  const db = getDb();
  if (!db || !allowed(e.player)) return false;
  await ensure(db);
  await db.execute(sql`insert into metrics_events (player, kind, env, day, data)
    values (${e.player}, ${e.kind}, ${ENV}, (now() at time zone ${TZ})::date, ${e.data ? JSON.stringify(e.data) : null}::jsonb)`);
  return true;
}

/** A device's id logged into an account with another id: its events become the account's. */
export async function mergeMetrics(from: string, to: string): Promise<void> {
  const db = getDb();
  if (!db || !from || !to || from === to || !/^[\w-]{4,64}$/.test(from)) return;
  await ensure(db);
  await db.execute(sql`update metrics_events set player = ${to} where player = ${from}`);
}

/**
 * "Borrar mi cuenta": the player's events stay counted (daily players,
 * retention) but under a fresh random id that leads back to nobody.
 */
export async function anonymizeMetrics(player: string): Promise<void> {
  const db = getDb();
  if (!db || !/^[\w-]{4,64}$/.test(player)) return;
  await ensure(db);
  await db.execute(sql`update metrics_events set player = ${`anon-${randomBytes(12).toString("hex")}`} where player = ${player}`);
}

export interface MetricsDay {
  day: string;
  /** Anyone who opened the game. */
  visitors: number;
  /** Went into the park (left the start screen). */
  skaters: number;
  /** First time ever seen that day. */
  newPlayers: number;
  quests: number;
  clips: number;
  shares: number;
  /** Median minutes skated per session (null: no sessions that day). */
  sessionMin: number | null;
  sessions: number;
}

export interface MetricsCohort {
  day: string;
  players: number;
  /** Came back the next day / a week later (null: too soon to tell). */
  d1: number | null;
  d7: number | null;
}

export interface MetricsSummary {
  env: string;
  days: MetricsDay[];
  cohorts: MetricsCohort[];
  totals: { players: number; skaters: number; quests: number; clips: number; shares: number };
}

const rows = <T,>(r: unknown): T[] => ((r as { rows?: T[] }).rows ?? (r as T[]));

export async function metricsSummary(env: string = "production", days = 14): Promise<MetricsSummary | null> {
  const db = getDb();
  if (!db) return null;
  await ensure(db);
  const today = sql`(now() at time zone ${TZ})::date`;
  const daily = rows<Record<string, unknown>>(
    await db.execute(sql`
      with firsts as (
        select player, min(day) as first_day from metrics_events where env = ${env} group by player
      )
      select to_char(d.day, 'YYYY-MM-DD') as day,
        count(distinct e.player) as visitors,
        count(distinct e.player) filter (where e.kind = 'skate') as skaters,
        (select count(*) from firsts f where f.first_day = d.day) as new_players,
        count(*) filter (where e.kind = 'quest') as quests,
        count(*) filter (where e.kind = 'clip_rec') as clips,
        count(*) filter (where e.kind in ('clip_share', 'clip_download')) as shares
      from generate_series(${today} - ${days - 1}::int, ${today}, interval '1 day') as d(day)
      left join metrics_events e on e.env = ${env} and e.day = d.day::date
      group by d.day order by d.day desc`),
  );
  // A session is sent again with a bigger total when the tab comes back: keep each one's largest.
  const sessions = rows<Record<string, unknown>>(
    await db.execute(sql`
      with s as (
        select day, player, data->>'sid' as sid, max((data->>'min')::numeric) as min
        from metrics_events
        where env = ${env} and kind = 'session' and day > ${today} - ${days}::int and data->>'min' ~ '^[0-9.]+$'
        group by day, player, data->>'sid'
      )
      select to_char(day, 'YYYY-MM-DD') as day, count(*) as sessions,
        percentile_cont(0.5) within group (order by min) as median
      from s group by day`),
  );
  const byDay = new Map(sessions.map((r) => [String(r.day), r]));
  const cohorts = rows<Record<string, unknown>>(
    await db.execute(sql`
      with firsts as (
        select player, min(day) as first_day from metrics_events where env = ${env} group by player
      )
      select to_char(f.first_day, 'YYYY-MM-DD') as day, count(*) as players,
        case when f.first_day + 1 <= ${today} then count(*) filter (where exists (
          select 1 from metrics_events e where e.env = ${env} and e.player = f.player and e.day = f.first_day + 1)) end as d1,
        case when f.first_day + 7 <= ${today} then count(*) filter (where exists (
          select 1 from metrics_events e where e.env = ${env} and e.player = f.player and e.day = f.first_day + 7)) end as d7
      from firsts f where f.first_day > ${today} - 30
      group by f.first_day order by f.first_day desc`),
  );
  const tot = rows<Record<string, unknown>>(
    await db.execute(sql`
      select count(distinct player) as players,
        count(distinct player) filter (where kind = 'skate') as skaters,
        count(*) filter (where kind = 'quest') as quests,
        count(*) filter (where kind = 'clip_rec') as clips,
        count(*) filter (where kind in ('clip_share', 'clip_download')) as shares
      from metrics_events where env = ${env}`),
  )[0] ?? {};
  const n = (v: unknown) => Number(v ?? 0);
  const maybe = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  return {
    env,
    days: daily.map((r) => ({
      day: String(r.day),
      visitors: n(r.visitors),
      skaters: n(r.skaters),
      newPlayers: n(r.new_players),
      quests: n(r.quests),
      clips: n(r.clips),
      shares: n(r.shares),
      sessionMin: byDay.has(String(r.day)) ? Math.round(n(byDay.get(String(r.day))?.median) * 10) / 10 : null,
      sessions: n(byDay.get(String(r.day))?.sessions),
    })),
    cohorts: cohorts.map((r) => ({ day: String(r.day), players: n(r.players), d1: maybe(r.d1), d7: maybe(r.d7) })),
    totals: { players: n(tot.players), skaters: n(tot.skaters), quests: n(tot.quests), clips: n(tot.clips), shares: n(tot.shares) },
  };
}
