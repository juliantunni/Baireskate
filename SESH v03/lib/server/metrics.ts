import { SESH_LASTS_MS, pastSeshes } from "@/lib/weekly";
import { randomBytes } from "node:crypto";
import { sql } from "drizzle-orm";
import { getDb, type Db } from "@/lib/db";

/**
 * Anonymous play metrics in the game's own database: which player (the
 * random id the browser keeps, never a name), what happened, and when. Enough
 * for daily players, new players and day-1 / day-7 retention. Nothing else
 * about the player (no IP, no device) is kept.
 */

export const METRIC_KINDS = ["visit", "skate", "quest", "clip_rec", "clip_share", "clip_download", "achievement", "shop_open", "buy", "chusmear", "session", "daily", "reto", "glosario", "guest_login", "load", "play_tap", "tanda", "ghost_save", "ghost_share", "ghost_open", "ghost_race", "invite_share", "invite_open", "invite_paid", "sesh_agenda", "tutorial"] as const;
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
    for (const [k, v] of Object.entries(data as Record<string, unknown>).slice(0, 8)) {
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

/**
 * The raw events of one kind (the latest first, at most 200) of the last `days` days, for a closer look
 * (the PM's report: why a load failed, how long it took). Players only as the first 6 characters.
 */
export async function recentEvents(env: string, kind: MetricKind, days = 2): Promise<{ day: string; player: string; data: unknown }[] | null> {
  const db = getDb();
  if (!db) return null;
  await ensure(db);
  const result = await db.execute(sql`select day::text as day, left(player, 6) as player, data from metrics_events
    where env = ${env} and kind = ${kind} and day >= (now() at time zone ${TZ})::date - ${Math.max(0, days - 1)}::int
    order by day desc, id desc limit 200`);
  return rows<{ day: string; player: string; data: unknown }>(result);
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
  /** Clips shared or downloaded (each clip and action once; older games without an id: each time). */
  shares: number;
  /** The same for photos. */
  photoShares: number;
  /** Pressed "Patinar" on the start screen (players). */
  tapped: number;
  /** The game got ready (players), didn't (players), and the median seconds it took. */
  loaded: number;
  loadFailed: number;
  loadSec: number | null;
  /** Median minutes skated per session (null: no sessions that day). */
  sessionMin: number | null;
  sessions: number;
}

/** How sessions went, per day (from the game's session totals; medians are per session). */
export interface MetricsPlayDay {
  day: string;
  /** Sessions that sent it. */
  sessions: number;
  combos: number;
  falls: number;
  /** Share of the points made that falls threw away (0..1; null: no points). */
  lostShare: number | null;
  /** The median session's best combo and the coins it earned. */
  best: number;
  coins: number;
}

/** The daily hooks, per day: Diógenes, the challenges, sign-ins and the weekly shop. */
export interface MetricsEngagementDay {
  day: string;
  /** Talked to Diógenes and got the day's coins, and the longest streak among them. */
  daily: number;
  topStreak: number;
  /** Challenges of the day done, by tier (easy, medium, hard). */
  retos: [number, number, number];
  /** Signed in with Google from the game, and how many of them brought coins earned as a guest. */
  logins: number;
  loginsWithCoins: number;
  /** Invitations: links sent, opened by someone without an account (players), new accounts that came with one, and paid. */
  invites: [number, number, number, number];
  /** Buys in the weekly shop, and the coins spent there. */
  weeklyBuys: number;
  weeklyCoins: number;
}

export interface MetricsCohort {
  day: string;
  players: number;
  /** Came back the next day / a week later (null: too soon to tell). */
  d1: number | null;
  d7: number | null;
  /** Of them, the ones who skated that first day, and how many of those came back. */
  skaters: number;
  skD1: number | null;
  skD7: number | null;
  /** Came back at some point, 6 h or more after they first got in (a night that goes past midnight isn't coming back). */
  back: number;
}

/** A fixed meet-up (lib/weekly.ts) that has started. */
export interface MetricsSesh {
  /** YYYY-MM-DD HH:MM, Buenos Aires time. */
  start: string;
  /** Who was around while it lasted, how many of them had been before (6 h or more), and who skated. */
  players: number;
  back: number;
  skaters: number;
}

/** Where new players came from (the link's ?src=, from their first visit with one; "directo" without). */
export interface MetricsOrigin {
  src: string;
  /** New players in those days, the ones who went into the park, and who came back the next day. */
  players: number;
  skaters: number;
  /** Of the ones it's already been a day for: how many, and how many came back. */
  d1Of: number;
  d1: number;
}

/** The tutorial's funnel in those days, by different players: each step (lib/metrics.ts tutorialStep) and each park quest done. */
export interface MetricsTutorial {
  skaters: number;
  steps: { step: string; npc: string | null; quest: string | null; id: string | null; yes: string | null; players: number }[];
  done: { quest: string; players: number }[];
}

export interface MetricsSummary {
  env: string;
  days: MetricsDay[];
  cohorts: MetricsCohort[];
  /** The meet-ups of those days, newest first. */
  seshes: MetricsSesh[];
  engagement: MetricsEngagementDay[];
  play: MetricsPlayDay[];
  /** The weekly shop's pieces bought in those days (most first). */
  weeklyItems: { id: string; buys: number; coins: number }[];
  origins: MetricsOrigin[];
  tutorial: MetricsTutorial;
  totals: { players: number; skaters: number; quests: number; clips: number; shares: number; photoShares: number };
}

/** Shares and downloads, once per clip (or photo) and action: an id from the game, or each event from older ones. */
const shareCount = (what: "clip" | "photo") =>
  sql.raw(`count(distinct (kind, player, coalesce(data->>'id', id::text))) filter (where kind in ('clip_share', 'clip_download') and coalesce(data->>'kind', 'clip') = '${what}')`);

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
        ${shareCount("clip")} as shares,
        ${shareCount("photo")} as photo_shares,
        count(distinct e.player) filter (where e.kind = 'play_tap') as tapped,
        count(distinct e.player) filter (where e.kind = 'load' and e.data->>'ok' = '1') as loaded,
        count(distinct e.player) filter (where e.kind = 'load' and e.data->>'ok' = '0') as load_failed,
        percentile_cont(0.5) within group (order by (e.data->>'ms')::numeric) filter (where e.kind = 'load' and e.data->>'ok' = '1' and e.data->>'ms' ~ '^[0-9]+$') as load_ms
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
  const total = (key: string) => sql.raw(`max(case when data->>'${key}' ~ '^[0-9]{1,12}$' then (data->>'${key}')::bigint end) as ${key}`);
  const plays = rows<Record<string, unknown>>(
    await db.execute(sql`
      with s as (
        select day, player, data->>'sid' as sid, ${total("combos")}, ${total("falls")}, ${total("lost")}, ${total("won")}, ${total("best")}, ${total("coins")}
        from metrics_events
        where env = ${env} and kind = 'session' and day > ${today} - ${days}::int and data ? 'combos'
        group by day, player, data->>'sid'
      )
      select to_char(day, 'YYYY-MM-DD') as day, count(*) as sessions, sum(combos) as combos, sum(falls) as falls,
        sum(lost) as lost, sum(won) as won,
        percentile_cont(0.5) within group (order by best) as best,
        percentile_cont(0.5) within group (order by coins) as coins
      from s group by day`),
  );
  const playDay = new Map(plays.map((r) => [String(r.day), r]));
  const byDay = new Map(sessions.map((r) => [String(r.day), r]));
  const cohorts = rows<Record<string, unknown>>(
    await db.execute(sql`
      with firsts as (
        select player, min(day) as first_day, min(at) as first_at, max(at) as last_at from metrics_events where env = ${env} group by player
      ), skated as (
        select distinct player, day from metrics_events where env = ${env} and kind = 'skate'
      )
      select to_char(f.first_day, 'YYYY-MM-DD') as day, count(*) as players,
        count(*) filter (where f.last_at >= f.first_at + interval '6 hours') as back,
        case when f.first_day + 1 <= ${today} then count(*) filter (where exists (
          select 1 from metrics_events e where e.env = ${env} and e.player = f.player and e.day = f.first_day + 1)) end as d1,
        case when f.first_day + 7 <= ${today} then count(*) filter (where exists (
          select 1 from metrics_events e where e.env = ${env} and e.player = f.player and e.day = f.first_day + 7)) end as d7,
        count(k.player) as skaters,
        case when f.first_day + 1 <= ${today} then count(k.player) filter (where exists (
          select 1 from metrics_events e where e.env = ${env} and e.player = f.player and e.day = f.first_day + 1)) end as sk_d1,
        case when f.first_day + 7 <= ${today} then count(k.player) filter (where exists (
          select 1 from metrics_events e where e.env = ${env} and e.player = f.player and e.day = f.first_day + 7)) end as sk_d7
      from firsts f left join skated k on k.player = f.player and k.day = f.first_day where f.first_day > ${today} - 30
      group by f.first_day order by f.first_day desc`),
  );
  const num = (key: string) => sql.raw(`case when data->>'${key}' ~ '^[0-9]+$' then (data->>'${key}')::int end`);
  const hooks = rows<Record<string, unknown>>(
    await db.execute(sql`
      select to_char(day, 'YYYY-MM-DD') as day,
        count(*) filter (where kind = 'daily') as daily,
        coalesce(max(${num("streak")}) filter (where kind = 'daily'), 0) as top_streak,
        count(*) filter (where kind = 'reto' and data->>'tier' = '1') as r1,
        count(*) filter (where kind = 'reto' and data->>'tier' = '2') as r2,
        count(*) filter (where kind = 'reto' and data->>'tier' = '3') as r3,
        count(*) filter (where kind = 'guest_login') as logins,
        count(*) filter (where kind = 'guest_login' and coalesce(${num("moved")}, 0) > 0) as logins_coins,
        count(*) filter (where kind = 'invite_share') as i_sent,
        count(distinct player) filter (where kind = 'invite_open') as i_open,
        count(*) filter (where kind = 'guest_login' and data->>'invited' = '1') as i_in,
        count(*) filter (where kind = 'invite_paid') as i_paid,
        count(*) filter (where kind = 'buy' and data->>'weekly' = '1') as weekly_buys,
        coalesce(sum(${num("price")}) filter (where kind = 'buy' and data->>'weekly' = '1'), 0) as weekly_coins
      from metrics_events
      where env = ${env} and day > ${today} - ${days}::int and kind in ('daily', 'reto', 'guest_login', 'buy', 'invite_share', 'invite_open', 'invite_paid')
      group by day`),
  );
  const hookDay = new Map(hooks.map((r) => [String(r.day), r]));
  const items = rows<Record<string, unknown>>(
    await db.execute(sql`
      select data->>'id' as id, count(*) as buys, coalesce(sum(${num("price")}), 0) as coins
      from metrics_events
      where env = ${env} and day > ${today} - ${days}::int and kind = 'buy' and data->>'weekly' = '1'
      group by data->>'id' order by count(*) desc limit 20`),
  );
  const origins = rows<Record<string, unknown>>(
    await db.execute(sql`
      with firsts as (
        select player, min(day) as first_day,
          (array_agg(data->>'src' order by id) filter (where kind = 'visit' and data->>'src' ~ '^[a-z0-9_]{1,20}$'))[1] as src
        from metrics_events where env = ${env} group by player
      )
      select coalesce(f.src, 'directo') as src, count(*) as players,
        count(*) filter (where exists (select 1 from metrics_events e where e.env = ${env} and e.player = f.player and e.kind = 'skate')) as skaters,
        count(*) filter (where f.first_day + 1 <= ${today}) as d1_of,
        count(*) filter (where f.first_day + 1 <= ${today} and exists (
          select 1 from metrics_events e where e.env = ${env} and e.player = f.player and e.day = f.first_day + 1)) as d1
      from firsts f where f.first_day > ${today} - ${days}::int
      group by 1 order by count(*) desc limit 20`),
  );
  const steps = rows<Record<string, unknown>>(
    await db.execute(sql`
      select data->>'step' as step, data->>'npc' as npc, data->>'quest' as quest, data->>'id' as id, data->>'yes' as yes, count(distinct player) as players
      from metrics_events
      where env = ${env} and day > ${today} - ${days}::int and kind = 'tutorial'
      group by 1, 2, 3, 4, 5`),
  );
  const questsDone = rows<Record<string, unknown>>(
    await db.execute(sql`
      select data->>'id' as quest, count(distinct player) as players
      from metrics_events
      where env = ${env} and day > ${today} - ${days}::int and kind = 'quest'
      group by 1`),
  );
  const skatedIn = rows<Record<string, unknown>>(
    await db.execute(sql`select count(distinct player) as n from metrics_events where env = ${env} and day > ${today} - ${days}::int and kind = 'skate'`),
  )[0] ?? {};
  const seshes: MetricsSesh[] = await Promise.all(
    pastSeshes(days).map(async (at) => {
      const start = new Date(at).toISOString();
      const end = new Date(at + SESH_LASTS_MS).toISOString();
      const [r] = rows<Record<string, unknown>>(
        await db.execute(sql`
          with here as (
            select player, bool_or(kind = 'skate') as skated from metrics_events
            where env = ${env} and at >= ${start}::timestamptz and at < ${end}::timestamptz group by player
          )
          select count(*) as players, count(*) filter (where skated) as skaters,
            count(*) filter (where exists (
              select 1 from metrics_events e where e.env = ${env} and e.player = here.player and e.at < ${start}::timestamptz - interval '6 hours')) as back
          from here`),
      );
      return { start: new Date(at - 3 * 3_600_000).toISOString().slice(0, 16).replace("T", " "), players: Number(r?.players ?? 0), back: Number(r?.back ?? 0), skaters: Number(r?.skaters ?? 0) };
    }),
  );
  const tot = rows<Record<string, unknown>>(
    await db.execute(sql`
      select count(distinct player) as players,
        count(distinct player) filter (where kind = 'skate') as skaters,
        count(*) filter (where kind = 'quest') as quests,
        count(*) filter (where kind = 'clip_rec') as clips,
        ${shareCount("clip")} as shares,
        ${shareCount("photo")} as photo_shares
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
      photoShares: n(r.photo_shares),
      tapped: n(r.tapped),
      loaded: n(r.loaded),
      loadFailed: n(r.load_failed),
      loadSec: r.load_ms === null || r.load_ms === undefined ? null : Math.round(n(r.load_ms) / 100) / 10,
      sessionMin: byDay.has(String(r.day)) ? Math.round(n(byDay.get(String(r.day))?.median) * 10) / 10 : null,
      sessions: n(byDay.get(String(r.day))?.sessions),
    })),
    cohorts: cohorts.map((r) => ({ day: String(r.day), players: n(r.players), d1: maybe(r.d1), d7: maybe(r.d7), skaters: n(r.skaters), skD1: maybe(r.sk_d1), skD7: maybe(r.sk_d7), back: n(r.back) })),
    seshes,
    play: daily.map((d) => {
      const r = playDay.get(String(d.day)) ?? {};
      const made = n(r.lost) + n(r.won);
      return {
        day: String(d.day),
        sessions: n(r.sessions),
        combos: n(r.combos),
        falls: n(r.falls),
        lostShare: made > 0 ? n(r.lost) / made : null,
        best: Math.round(n(r.best)),
        coins: Math.round(n(r.coins)),
      };
    }),
    engagement: daily.map((d) => {
      const r = hookDay.get(String(d.day)) ?? {};
      return {
        day: String(d.day),
        daily: n(r.daily),
        topStreak: n(r.top_streak),
        retos: [n(r.r1), n(r.r2), n(r.r3)] as [number, number, number],
        logins: n(r.logins),
        loginsWithCoins: n(r.logins_coins),
        invites: [n(r.i_sent), n(r.i_open), n(r.i_in), n(r.i_paid)] as [number, number, number, number],
        weeklyBuys: n(r.weekly_buys),
        weeklyCoins: n(r.weekly_coins),
      };
    }),
    weeklyItems: items.map((r) => ({ id: String(r.id ?? "?"), buys: n(r.buys), coins: n(r.coins) })),
    origins: origins.map((r) => ({ src: String(r.src ?? "directo"), players: n(r.players), skaters: n(r.skaters), d1Of: n(r.d1_of), d1: n(r.d1) })),
    tutorial: {
      skaters: n(skatedIn.n),
      steps: steps.map((r) => ({ step: String(r.step ?? ""), npc: (r.npc as string | null) ?? null, quest: (r.quest as string | null) ?? null, id: (r.id as string | null) ?? null, yes: (r.yes as string | null) ?? null, players: n(r.players) })),
      done: questsDone.map((r) => ({ quest: String(r.quest ?? ""), players: n(r.players) })),
    },
    totals: { players: n(tot.players), skaters: n(tot.skaters), quests: n(tot.quests), clips: n(tot.clips), shares: n(tot.shares), photoShares: n(tot.photo_shares) },
  };
}
