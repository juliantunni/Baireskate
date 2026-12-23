import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { INVITE_COOKIE } from "@/lib/invite";

/**
 * Logging in with Google (it keeps your progress). Plain OAuth (authorization
 * code), no library: /api/auth/google sends you to Google, /api/auth/callback
 * comes back with a code, the server swaps it for your Google id and links it
 * to a player id (the one this device already had, the first time, so nothing
 * is lost). Then a signed cookie says who you are.
 *
 * Needs GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and AUTH_SECRET (Vercel, and
 * .env.local to try it locally). Without them the login is off and the park
 * works as before: whoever has the device's player id earns coins.
 *
 * With it on, the operations that earn or spend (combos, quests, prestige,
 * the shop, boards) only count from a logged-in player, for their own id:
 * playing as a guest ("Patinar ya!") earns nothing and saves nothing.
 */
export const AUTH_COOKIE = "sesh_auth";
export const STATE_COOKIE = "sesh_oauth";
/** Set by the game just before going to Google: the player id this device had (linked on the first login). */
export const DEVICE_COOKIE = "sesh_device";
/**
 * This browser has had an account: another one made here isn't someone new (an invitation doesn't pay).
 * It says nothing about whose.
 */
export const KNOWN_COOKIE = "sesh_known";
export const knownCookie = () => `${KNOWN_COOKIE}=1; Path=/; HttpOnly; SameSite=Lax; Max-Age=${365 * 24 * 3600}${secure()}`;
const SESSION_S = 180 * 24 * 3600;

const env = () => ({
  id: process.env.GOOGLE_CLIENT_ID ?? "",
  secret: process.env.GOOGLE_CLIENT_SECRET ?? "",
  key: process.env.AUTH_SECRET ?? "",
});
export const authConfigured = () => {
  const e = env();
  return e.id.length > 0 && e.secret.length > 0 && e.key.length >= 16;
};

const hmac = (data: string) => createHmac("sha256", createHash("sha256").update(`sesh-auth:${env().key}`).digest()).update(data).digest("base64url");
const same = (a: string, b: string) => timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());

export interface Account {
  /** Google's id for the person. */
  sub: string;
  /** Their player id (the key to their coins and boards). */
  player: string;
  /** First name, to greet them. */
  name: string;
  exp: number;
}

export function cookieOf(request: Request, name: string): string | null {
  const cookie = request.headers.get("cookie") ?? "";
  const found = cookie
    .split(";")
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${name}=`));
  return found ? decodeURIComponent(found.slice(name.length + 1)) : null;
}

const secure = () => (process.env.NODE_ENV === "production" ? "; Secure" : "");

/** The Set-Cookie for a logged-in session (or, with null, to end it). */
export function sessionCookie(account: Omit<Account, "exp"> | null): string {
  if (!account) return `${AUTH_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure()}`;
  const body = Buffer.from(JSON.stringify({ ...account, exp: Math.floor(Date.now() / 1000) + SESSION_S })).toString("base64url");
  return `${AUTH_COOKIE}=${body}.${hmac(body)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_S}${secure()}`;
}

/** Who's logged in on this request, if anyone (and the login is on). */
export function accountOf(request: Request): Account | null {
  if (!authConfigured()) return null;
  const value = cookieOf(request, AUTH_COOKIE);
  if (!value) return null;
  const [body, sig] = value.split(".");
  if (!body || !sig || !same(sig, hmac(body))) return null;
  try {
    const a = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Account;
    if (!a.sub || !a.player || !Number.isFinite(a.exp) || a.exp * 1000 < Date.now()) return null;
    return a;
  } catch {
    return null;
  }
}

/** The address Google sends you back to (it must be listed in the Google Cloud console). */
export function callbackUrl(request: Request): string {
  return `${new URL(request.url).origin}/api/auth/callback`;
}

/** Where to send the browser to log in, and the state cookie that proves the answer is for this browser. */
export function googleRedirect(request: Request): { url: string; cookie: string } {
  const state = randomBytes(18).toString("base64url");
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.searchParams.set("client_id", env().id);
  url.searchParams.set("redirect_uri", callbackUrl(request));
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", "openid profile");
  url.searchParams.set("state", state);
  url.searchParams.set("prompt", "select_account");
  return { url: url.toString(), cookie: `${STATE_COOKIE}=${state}; Path=/api/auth; HttpOnly; SameSite=Lax; Max-Age=600${secure()}` };
}

export const clearState = () => `${STATE_COOKIE}=; Path=/api/auth; HttpOnly; SameSite=Lax; Max-Age=0${secure()}`;
export const clearInvite = () => `${INVITE_COOKIE}=; Path=/; SameSite=Lax; Max-Age=0${secure()}`;
export const clearDevice = () => `${DEVICE_COOKIE}=; Path=/; SameSite=Lax; Max-Age=0${secure()}`;

/**
 * Swaps Google's code for the person's id and first name. The id token comes
 * straight from Google over TLS, so (as OpenID allows) it's read without
 * checking its signature; its audience and issuer are still checked.
 */
export async function googleIdentity(request: Request, code: string): Promise<{ sub: string; name: string }> {
  const e = env();
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, client_id: e.id, client_secret: e.secret, redirect_uri: callbackUrl(request), grant_type: "authorization_code" }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`google ${res.status}`);
  const { id_token: token } = (await res.json()) as { id_token?: string };
  const payload = token?.split(".")[1];
  if (!payload) throw new Error("google: sin id_token");
  const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { sub?: string; aud?: string; iss?: string; exp?: number; given_name?: string; name?: string };
  if (claims.aud !== e.id || !["https://accounts.google.com", "accounts.google.com"].includes(claims.iss ?? "") || !claims.sub || (claims.exp ?? 0) * 1000 < Date.now()) {
    throw new Error("google: token inválido");
  }
  return { sub: claims.sub, name: String(claims.given_name ?? claims.name ?? "").slice(0, 32) };
}

/** A fresh player id, for an account whose device id already belongs to someone else. */
export const newPlayerId = () => `p-${randomBytes(16).toString("hex")}`;
