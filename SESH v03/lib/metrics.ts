import { legacy } from "./legacy/client";
import { SRC, sourceOf } from "./source";
import { hud } from "./skate/hud-store";
import { LEVEL } from "./skate/level";
import { METRICS_OFF_KEY } from "./metrics-off";
import { LOGIN_EVENT_KEY } from "./account";

/**
 * Anonymous play metrics (see lib/server/metrics.ts): the browser's random
 * player id and what happened, nothing else. Fire and forget: a lost event
 * never bothers the player.
 */
export type MetricKind =
  /** Opened the game (`src`: where they first came from, the link's ?src=). */
  | "visit"
  | "skate"
  | "quest"
  | "clip_rec"
  | "clip_share"
  | "clip_download"
  | "achievement"
  | "shop_open"
  | "buy"
  | "chusmear"
  | "session"
  /** Talked to Diógenes and got the day's coins (`streak`, `coins`). */
  | "daily"
  /** A challenge of the day done (`id`, `tier` 1-3). */
  | "reto"
  /** A word of the dictionary looked up from a text (`id`): what people don't understand. */
  | "glosario"
  /** Signed in with Google from the game (`moved`: coins earned as a guest that went to the account). */
  | "guest_login"
  /** The game ready to play, once per page (`ms` since the page opened, `ok` 1 or 0, `why` when not: webgl, other; `models` riders that didn't load). */
  | "load"
  /** Pressed the start screen's "Patinar ya!" or "Patinar" (`guest` 1 or 0). */
  | "play_tap"
  /** Two minutes against the clock, to the end (`points`). */
  | "tanda"
  /** A ghost: its link made (`id`, `points`), sent (`id`), opened (`id`), and skated against (`id`, `won`, `points`). */
  | "ghost_save"
  | "ghost_share"
  | "ghost_open"
  | "ghost_race"
  /** An invitation (lib/invite.ts): sent, its link opened by someone without an account, and paid (they landed their tricks). Signing in with one is guest_login's `invited`. */
  | "invite_share"
  | "invite_open"
  | "invite_paid"
  /**
   * A step of the tutorial, once per browser each (tutorialStep): `talk` (`npc`), `accept`
   * (`quest`) and `objective` (`quest`, `id`), for the park's quests only. Its end is `quest`.
   */
  | "tutorial"
  /** Put the next meet-up in their calendar (`from`: the sign on the stairs, or the week's news). */
  | "sesh_agenda";


/** Robots and automated browsers (tests, previews of the link) aren't players. */
function uncounted(): boolean {
  if (LEVEL) return true;
  try {
    if (navigator.webdriver) return true;
    if (/bot|crawl|spider|headless|lighthouse|preview/i.test(navigator.userAgent)) return true;
    return localStorage.getItem(METRICS_OFF_KEY) === "1";
  } catch {
    return false;
  }
}

export function track(kind: MetricKind, data?: Record<string, string | number>): void {
  if (typeof window === "undefined" || uncounted()) return;
  try {
    const body = JSON.stringify({ player: legacy.player, kind, data });
    if (navigator.sendBeacon?.("/api/metrics", new Blob([body], { type: "application/json" }))) return;
    void fetch("/api/metrics", { method: "POST", headers: { "content-type": "application/json" }, body, keepalive: true }).catch(() => undefined);
  } catch {
    // Never in the way of playing.
  }
}

/** The tutorial's steps already sent from this browser (so each counts people, and doesn't eat the hourly cap). */
const STEPS_KEY = "sesh-tutorial-steps";
export function tutorialStep(step: "talk" | "accept" | "objective", data: Record<string, string | number> = {}): void {
  if (typeof window === "undefined") return;
  // (Christian's offer: the first answer only)
  const key = [step, ...Object.values(data)].join(":");
  try {
    const sent: string[] = JSON.parse(localStorage.getItem(STEPS_KEY) ?? "[]");
    if (sent.includes(key)) return;
    localStorage.setItem(STEPS_KEY, JSON.stringify([...sent, key].slice(-200)));
  } catch {
    return;
  }
  track("tutorial", { step, ...data });
}

/**
 * Where they first came from (ig, tiktok, yt, sticker…), kept from their first visit with one: the link's `?src=`,
 * or else what Instagram and the others leave on arrival (utm_source, the referrer, their app's browser; source.ts).
 */
const SRC_KEY = "sesh-src";
function firstSource(): string | null {
  try {
    const kept = localStorage.getItem(SRC_KEY);
    if (kept && SRC.test(kept)) return kept;
    const src = sourceOf(location.href, document.referrer, navigator.userAgent);
    if (!src) return null;
    localStorage.setItem(SRC_KEY, src);
    return src;
  } catch {
    return null;
  }
}

let started = false;

/** Once per page: the visit, and the first time they go into the park. */
export function startMetrics(): void {
  if (started || typeof window === "undefined") return;
  started = true;
  const src = firstSource();
  track("visit", src ? { src } : undefined);
  // A sign-in just now (account.ts left it): counted as the account's player.
  try {
    const login = localStorage.getItem(LOGIN_EVENT_KEY);
    if (login) {
      localStorage.removeItem(LOGIN_EVENT_KEY);
      const { moved, invited } = JSON.parse(login) as { moved?: unknown; invited?: unknown };
      track("guest_login", { moved: Number(moved) || 0, invited: Number(invited) || 0 });
    }
  } catch {
    // Not counted.
  }
  let skated = false;
  const follow = () => {
    if (skated || hud.getSnapshot().phase !== "playing") return;
    skated = true;
    track("skate");
  };
  hud.subscribe(follow);
  follow();
  followSession();
}

/**
 * How long a session lasts: minutes skating in the park (phase "playing", tab in front), sent when
 * the page is hidden or closed. Coming back and hiding again sends the same session id with the new
 * total, so the summary keeps each session's largest one: nothing is counted twice.
 * With it, how it went: combos landed (`combos`), falls, the points they lost (`lost`) and the ones
 * landed (`won`), the best combo and the coins earned, whatever for.
 */
function followSession(): void {
  const sid = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  let total = 0;
  let since: number | null = null;
  let sent = 0;
  const run = { combos: 0, falls: 0, lost: 0, won: 0, best: 0, coins: 0 };
  let bank = hud.getSnapshot().banked?.id;
  let bail = hud.getSnapshot().bail?.id;
  let earned = legacy.get().earned?.id;
  const count = () => {
    const h = hud.getSnapshot();
    if (h.banked && h.banked.id !== bank) {
      bank = h.banked.id;
      run.combos += 1;
      run.won += h.banked.points;
      run.best = Math.max(run.best, h.banked.points);
    }
    if (h.bail && h.bail.id !== bail) {
      bail = h.bail.id;
      run.falls += 1;
      run.lost += h.bail.lost ?? 0;
    }
  };
  legacy.subscribe(() => {
    const e = legacy.get().earned;
    if (!e || e.id === earned) return;
    earned = e.id;
    run.coins += e.coins;
  });
  const tick = () => {
    const on = hud.getSnapshot().phase === "playing" && document.visibilityState === "visible";
    if (on && since === null) since = performance.now();
    if (!on && since !== null) {
      total += performance.now() - since;
      since = null;
    }
  };
  const flush = () => {
    tick();
    if (total < 5_000 || total === sent) return;
    sent = total;
    track("session", { sid, min: Math.round(total / 6_000) / 10, ...run });
  };
  hud.subscribe(tick);
  hud.subscribe(count);
  document.addEventListener("visibilitychange", () => (document.visibilityState === "hidden" ? flush() : tick()));
  window.addEventListener("pagehide", flush);
  tick();
}
