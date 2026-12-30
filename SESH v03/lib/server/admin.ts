import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { sql } from "drizzle-orm";
import { getDb, type Db } from "@/lib/db";

/**
 * The moderators' login (the admin page at /admin): one password, set as the
 * ADMIN_PASSWORD environment variable (in Vercel, and in .env.local to try it
 * locally). Without it the admin page stays locked.
 *
 * Logging in sets a signed cookie (httpOnly, 12 hours); changing the password
 * signs everyone out. After 5 wrong passwords an address waits 10 minutes (kept in the database).
 */
export const ADMIN_COOKIE = "sesh_admin";
const SESSION_S = 12 * 3600;
const TRIES = 5;
const LOCK_MS = 10 * 60_000;

const password = () => process.env.ADMIN_PASSWORD ?? "";
export const adminConfigured = () => password().length >= 8;

/** The key cookies are signed with: from the password, so a new password ends every session. */
const key = () => createHash("sha256").update(`sesh-admin:${password()}`).digest();
const sign = (exp: number) => createHmac("sha256", key()).update(String(exp)).digest("hex");

function same(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

/** A new session's cookie value. */
export function adminToken(): string {
  const exp = Math.floor(Date.now() / 1000) + SESSION_S;
  return `${exp}.${sign(exp)}`;
}

/** The Set-Cookie header for a session (or to end it). */
export function adminCookie(token: string | null): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return token
    ? `${ADMIN_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${SESSION_S}${secure}`
    : `${ADMIN_COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure}`;
}

/**
 * Read-only access to the metrics for reports (the daily one): `Authorization: Bearer <METRICS_TOKEN>`,
 * the METRICS_TOKEN environment variable (16 characters at least; without it, only the admin cookie).
 */
export function hasMetricsToken(request: Request): boolean {
  const token = process.env.METRICS_TOKEN ?? "";
  if (token.length < 16) return false;
  const auth = request.headers.get("authorization") ?? "";
  const m = /^Bearer\s+(\S+)$/i.exec(auth);
  return !!m && same(m[1]!, token);
}

/** Is this request from a logged-in moderator? */
export function isAdmin(request: Request): boolean {
  if (!adminConfigured()) return false;
  const cookie = request.headers.get("cookie") ?? "";
  const value = cookie
    .split(";")
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${ADMIN_COOKIE}=`))
    ?.slice(ADMIN_COOKIE.length + 1);
  if (!value) return false;
  const [exp, sig] = value.split(".");
  const when = Number(exp);
  if (!Number.isFinite(when) || when * 1000 < Date.now() || !sig) return false;
  return same(sig, sign(when));
}

/**
 * Wrong tries per address: kept in the database when there is one (Vercel runs many short-lived
 * instances, so a count in memory wouldn't stop anyone), in memory otherwise (your own computer).
 * Addresses are kept hashed, never as they are.
 */
export interface TriesStore {
  /** Is this address locked out now? */
  locked(at: string): Promise<boolean>;
  /** One more wrong try: how many in a row now (the count starts over LOCK_MS after the last one). */
  wrong(at: string): Promise<number>;
  clear(at: string): Promise<void>;
}

export function memoryTries(now = () => Date.now()): TriesStore {
  const tries = new Map<string, { n: number; until: number }>();
  return {
    locked: async (at) => {
      const t = tries.get(at);
      return !!t && t.n >= TRIES && t.until > now();
    },
    wrong: async (at) => {
      const t = tries.get(at);
      const n = t && t.until > now() ? t.n + 1 : 1;
      tries.set(at, { n, until: now() + LOCK_MS });
      if (tries.size > 10_000) tries.clear();
      return n;
    },
    clear: async (at) => {
      tries.delete(at);
    },
  };
}

function dbTries(db: Db): TriesStore {
  let ready: Promise<unknown> | null = null;
  const table = () =>
    (ready ??= db
      .execute(sql`create table if not exists admin_tries (at text primary key, n integer not null, until timestamptz not null)`)
      .catch((error: unknown) => {
        ready = null;
        throw error;
      }));
  const ms = sql.raw(`interval '${LOCK_MS} milliseconds'`);
  return {
    locked: async (at) => {
      await table();
      const r = await db.execute(sql`select 1 from admin_tries where at = ${at} and n >= ${TRIES} and until > now()`);
      return r.rows.length > 0;
    },
    wrong: async (at) => {
      await table();
      const r = await db.execute(sql`
        insert into admin_tries (at, n, until) values (${at}, 1, now() + ${ms})
        on conflict (at) do update set n = case when admin_tries.until > now() then admin_tries.n + 1 else 1 end, until = now() + ${ms}
        returning n`);
      // (old rows go now and then)
      if (Math.random() < 0.05) await db.execute(sql`delete from admin_tries where until < now() - interval '1 day'`);
      return Number(r.rows[0]?.n ?? 1);
    },
    clear: async (at) => {
      await table();
      await db.execute(sql`delete from admin_tries where at = ${at}`);
    },
  };
}

const holder = globalThis as unknown as { __seshAdminTries?: TriesStore };
const triesStore = (): TriesStore => {
  if (!holder.__seshAdminTries) {
    const db = getDb();
    holder.__seshAdminTries = db ? dbTries(db) : memoryTries();
  }
  return holder.__seshAdminTries;
};

const addressOf = (request: Request) => {
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "local";
  return createHash("sha256").update(`sesh-admin-ip:${ip}`).digest("hex").slice(0, 32);
};

/** Checks a login: "ok", "wrong", "locked" (too many tries) or "off" (no password set). */
export async function checkLogin(request: Request, attempt: string, store: TriesStore = triesStore()): Promise<"ok" | "wrong" | "locked" | "off"> {
  if (!adminConfigured()) return "off";
  const at = addressOf(request);
  if (await store.locked(at)) return "locked";
  if (same(attempt, password())) {
    await store.clear(at);
    return "ok";
  }
  return (await store.wrong(at)) >= TRIES ? "locked" : "wrong";
}

/**
 * A host's token for the SESH (the live server's event, realtime/sesh.mjs): a moderator's game asks for one here and hands it to the
 * live server, which asks back (GET /api/admin/host?token=) whether it's good. Signed apart from the cookie, so one can't stand for the
 * other; it lasts as the session does.
 */
const HOST_S = SESSION_S;
const signHost = (exp: number) => createHmac("sha256", key()).update(`host:${exp}`).digest("hex");
export function hostToken(): string {
  const exp = Math.floor(Date.now() / 1000) + HOST_S;
  return `h${exp}.${signHost(exp)}`;
}
export function hostTokenOk(token: string): boolean {
  if (!adminConfigured()) return false;
  const m = /^h(\d{8,12})\.([0-9a-f]{64})$/.exec(token);
  if (!m) return false;
  const exp = Number(m[1]);
  return exp * 1000 > Date.now() && same(m[2]!, signHost(exp));
}
