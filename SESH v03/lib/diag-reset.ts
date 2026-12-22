import { diagFlag } from "./skate/diag";

/**
 * ?diag&reset (local and preview only): start over as a brand-new guest. Quests, who you've met,
 * tricks learned and achievements are forgotten on this device, and the guest gets a new player id
 * so the server's copy of the old one (its quests too) doesn't come back. Settings and the joystick
 * stay. Logged in with Google, the account's id comes back on the next load: its progress stays.
 *
 * Imported first by lib/legacy/client.ts, so it runs before anything reads these keys.
 */
const RESET_KEYS = ["sesh-player", "sesh-quests", "sesh-npc-met", "sesh-profe-met", "sesh-learned", "sesh-achievements", "sesh-achievement-counts", "sesh-diogenes-streak", "sesh-news", "sesh-news-read", "sesh-seen"];
if (typeof window !== "undefined" && diagFlag("reset")) {
  for (const key of RESET_KEYS) localStorage.removeItem(key);
  const url = new URL(window.location.href);
  url.searchParams.delete("reset");
  window.history.replaceState(null, "", url);
}
