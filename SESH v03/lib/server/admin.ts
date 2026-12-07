import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/**
 * The moderators' login (the admin page at /admin): one password, set as the
 * ADMIN_PASSWORD environment variable (in Vercel, and in .env.local to try it
 * locally). Without it the admin page stays locked.
 *
 * Logging in sets a signed cookie (httpOnly, 12 hours); changing the password
 * signs everyone out. Wrong passwords are slowed down per address.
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

/** Wrong tries per address (this server instance; enough to make guessing slow). */
const tries = new Map<string, { n: number; until: number }>();
const addressOf = (request: Request) => request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "local";

/** Checks a login: "ok", "wrong", "locked" (too many tries) or "off" (no password set). */
export function checkLogin(request: Request, attempt: string): "ok" | "wrong" | "locked" | "off" {
  if (!adminConfigured()) return "off";
  const at = addressOf(request);
  const t = tries.get(at);
  if (t && t.n >= TRIES && t.until > Date.now()) return "locked";
  if (same(attempt, password())) {
    tries.delete(at);
    return "ok";
  }
  const n = t && t.until > Date.now() ? t.n + 1 : 1;
  tries.set(at, { n, until: Date.now() + LOCK_MS });
  return n >= TRIES ? "locked" : "wrong";
}
