import { legacy } from "./legacy/client";
import { hud } from "./skate/hud-store";
import { METRICS_OFF_KEY } from "./metrics-off";

/**
 * Anonymous play metrics (see lib/server/metrics.ts): the browser's random
 * player id and what happened, nothing else. Fire and forget: a lost event
 * never bothers the player.
 */
export type MetricKind = "visit" | "skate" | "quest" | "clip_rec" | "clip_share" | "clip_download" | "achievement" | "shop_open" | "buy" | "chusmear";


/** Robots and automated browsers (tests, previews of the link) aren't players. */
function uncounted(): boolean {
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

let started = false;

/** Once per page: the visit, and the first time they go into the park. */
export function startMetrics(): void {
  if (started || typeof window === "undefined") return;
  started = true;
  track("visit");
  let skated = false;
  const follow = () => {
    if (skated || hud.getSnapshot().phase !== "playing") return;
    skated = true;
    track("skate");
  };
  hud.subscribe(follow);
  follow();
}
