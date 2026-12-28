/**
 * Who's kept out of the chat or the park (the game's /admin, lib/server/mutes.ts), asked to the game every minute (GAME_URL/api/mutes).
 * By public tag; for a banned guest, whose tag a new browser changes, also the IP last seen with that tag, for IP_MS from the mute (phones share
 * IPs a lot, so not longer), and only for tags first seen after the mute: whoever was already around on that IP (a wifi, a phone company
 * sharing one) stays in. Not for chat mutes: an IP is shared too often to keep a stranger quiet for someone else. IPs stay here: they're never sent anywhere.
 */
export const IP_MS = 24 * 60 * 60 * 1000;
const MAX_IPS = 5000;

export function createMutes() {
  /** @type {{ tag: string, at: number, until: number | null, ban: boolean }[]} */
  let list = [];
  /** tag -> last IP seen with it */
  const ips = new Map();
  /** tag -> when it was first seen */
  const first = new Map();
  const on = (m, now) => m.until === null || m.until > now;
  /** The mute that holds for this tag or IP, if any (`ban`: only bans). */
  const find = (tag, ip, now, ban) =>
    list.find(
      (m) => on(m, now) && (!ban || m.ban) && (m.tag === tag || (m.ban && ip && now - m.at < IP_MS && ips.get(m.tag) === ip && m.tag !== tag && (first.get(tag) ?? now) > m.at)),
    ) ?? null;
  return {
    /** The game's list (bad entries left out). */
    set(entries) {
      if (!Array.isArray(entries)) return;
      list = entries
        .filter((m) => m && typeof m.tag === "string" && Number.isFinite(Number(m.at)))
        .map((m) => ({ tag: m.tag, at: Number(m.at), until: m.until === null ? null : Number(m.until), ban: m.ban === true }));
    },
    /** Someone joined with this tag from this IP. */
    seen(tag, ip) {
      if (!tag || !ip) return;
      ips.delete(tag);
      ips.set(tag, ip);
      if (ips.size > MAX_IPS) ips.delete(ips.keys().next().value);
      if (!first.has(tag)) first.set(tag, Date.now());
      if (first.size > MAX_IPS) first.delete(first.keys().next().value);
    },
    /** Out of the chat (a ban too). */
    muted: (tag, ip, now = Date.now()) => find(tag, ip, now, false) !== null,
    /** Out of the online park. */
    banned: (tag, ip, now = Date.now()) => find(tag, ip, now, true) !== null,
    get size() {
      return list.length;
    },
  };
}

/**
 * What the game's moderators set (null if it didn't answer): `mutes`, and `names`, the names they gave
 * players in place of their own (public tag -> name).
 */
export async function loadModeration(gameUrl) {
  try {
    const res = await fetch(`${gameUrl}/api/mutes`, { signal: AbortSignal.timeout(10_000), headers: { "user-agent": "sesh-realtime" } });
    if (!res.ok) return null;
    const body = await res.json();
    if (!Array.isArray(body?.mutes)) return null;
    const names = new Map();
    for (const n of Array.isArray(body.names) ? body.names : []) {
      if (n && typeof n.tag === "string" && typeof n.name === "string" && n.name.trim()) names.set(n.tag, n.name.trim().slice(0, 16));
    }
    return { mutes: body.mutes, names };
  } catch {
    return null;
  }
}

/** The mutes alone (null if the game didn't answer). */
export async function loadMutes(gameUrl) {
  return (await loadModeration(gameUrl))?.mutes ?? null;
}
