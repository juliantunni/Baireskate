/**
 * Chat moderation (Julián 28-dic, with unknown players coming from Instagram): someone reported can be kept out of the chat for a while or for
 * good, or out of the online park (`ban`), from /admin. By public tag: for a Google account that's the account (its player id is tied to it);
 * for a guest, their device's id, which a new browser changes, so the live server also keeps the IP it last saw them on out for a day
 * (realtime/server.mjs; the IP never leaves it). Several people reporting the same one's chat mutes them on its own for a while.
 */
export interface Mute {
  /** Their public tag. */
  tag: string;
  /** Their name as shown, for the moderators. */
  name?: string;
  at: number;
  /** Till when (ms); null: for good. */
  until: number | null;
  /** Done on its own, by reports from several people. */
  auto?: boolean;
  /** Out of the online park altogether, not just the chat. */
  ban?: boolean;
}

/** A name a moderator gave a player in place of their own (by public tag). */
export interface Rename {
  tag: string;
  /** The name everyone sees now. */
  name: string;
  /** Their name before, for the moderators. */
  was?: string;
  at: number;
}

/** Still on at this time. */
export const muteOn = (m: Mute, now = Date.now()): boolean => m.until === null || m.until > now;

/** Reports of someone's chat from this many different people, within AUTO_WINDOW_MS, mute them for AUTO_MUTE_MS. */
export const AUTO_REPORTERS = 3;
export const AUTO_WINDOW_MS = 24 * 60 * 60 * 1000;
export const AUTO_MUTE_MS = 24 * 60 * 60 * 1000;

/** The lengths offered in /admin (null: for good). */
export const MUTE_LENGTHS: { label: string; ms: number | null }[] = [
  { label: "1 h", ms: 60 * 60 * 1000 },
  { label: "24 h", ms: 24 * 60 * 60 * 1000 },
  { label: "7 días", ms: 7 * 24 * 60 * 60 * 1000 },
  { label: "Para siempre", ms: null },
];

interface Reported {
  kind: string;
  target: string;
  by: string;
  at: number;
  name?: string;
}

/**
 * After a chat report: the mute it brings on its own, if this one makes AUTO_REPORTERS different people within the window and they're not
 * muted already (a moderator's mute, longer or not, stays as it is).
 */
export function autoMute(target: string, reports: Reported[], mutes: Mute[], now = Date.now()): Mute | null {
  if (mutes.some((m) => m.tag === target && muteOn(m, now))) return null;
  const recent = reports.filter((r) => r.kind === "chat" && r.target === target && now - r.at < AUTO_WINDOW_MS && r.by !== target);
  const people = new Set(recent.map((r) => r.by));
  if (people.size < AUTO_REPORTERS) return null;
  return { tag: target, name: recent.find((r) => r.name)?.name, at: now, until: now + AUTO_MUTE_MS, auto: true };
}
