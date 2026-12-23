/**
 * The park's day (Buenos Aires) and what it brings, the part the server knows too (no world here, so the
 * server can import it): Diógenes' daily coins and streak, and which three challenges ("retos del día")
 * he has today, with what each pays. What each challenge asks lives in daily.ts, on the game's side.
 */

const AR_OFFSET_MS = 3 * 3_600_000;
const DAY_MS = 86_400_000;

/** Days since 1970 in Buenos Aires (a new one at midnight there). */
export function dayNumber(now = Date.now()): number {
  return Math.floor((now - AR_OFFSET_MS) / DAY_MS);
}

/** When this Buenos Aires day ends (ms since 1970). */
export const dayEndsAt = (day: number): number => (day + 1) * DAY_MS + AR_OFFSET_MS;

/** A number from the day that jumps around. */
export function dayHash(n: number): number {
  let h = (n ^ 0x9e3779b9) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

// --- Diógenes: a few coins a day, more for a streak ------------------------------------

/** What talking to Diógenes pays, once a day. */
export const DAILY_COINS = 3;
/** Every this many days in a row, a bonus. */
export const STREAK_EVERY = 7;
export const STREAK_BONUS = 10;
/** Days in a row for "Discípulo" (the achievement). */
export const DIOGENES_DAYS = 30;

/** What a day's visit pays, by the streak it makes (`first7`: the first time a streak reaches 7, his board too). */
export function dailyPay(streak: number): { coins: number; bonus: boolean } {
  const bonus = streak > 0 && streak % STREAK_EVERY === 0;
  return { coins: DAILY_COINS + (bonus ? STREAK_BONUS : 0), bonus };
}

// --- The day's challenges ------------------------------------------------------------

/** Every challenge there is (daily.ts says what each asks), with what it pays and how hard it is. */
export const DAILY_POOL: readonly { id: string; coins: number; tier: 1 | 2 | 3 }[] = [
  // (the first of the day is for whoever's just started)
  { id: "tres-ollies", coins: 4, tier: 1 },
  { id: "manual-1", coins: 4, tier: 1 },
  { id: "dos-distintos", coins: 4, tier: 1 },
  { id: "cuadrada", coins: 6, tier: 2 },
  { id: "circular", coins: 6, tier: 2 },
  { id: "escalera", coins: 6, tier: 2 },
  { id: "cajon-flip", coins: 6, tier: 2 },
  { id: "volcan", coins: 6, tier: 2 },
  { id: "stalls-paloma", coins: 6, tier: 2 },
  { id: "gradas", coins: 6, tier: 2 },
  { id: "hubba", coins: 6, tier: 2 },
  { id: "aire-alto", coins: 6, tier: 2 },
  { id: "manual-10", coins: 6, tier: 2 },
  { id: "pro-3000", coins: 10, tier: 3 },
  { id: "combo-8000", coins: 10, tier: 3 },
  { id: "tunel-1", coins: 10, tier: 3 },
];
const BY_ID = new Map(DAILY_POOL.map((d) => [d.id, d]));

/** A day's challenge id ("d-20435-cuadrada"). */
export const dailyQuestId = (day: number, challenge: string) => `d-${day}-${challenge}`;
export function parseDailyQuest(id: string): { day: number; challenge: string } | null {
  const m = /^d-(\d+)-([a-z0-9-]+)$/.exec(id);
  return m ? { day: Number(m[1]), challenge: m[2]! } : null;
}

/** The day's three: one of each tier, the same for everyone. */
export function dailyPicks(day: number): string[] {
  return ([1, 2, 3] as const).map((tier, i) => {
    const pool = DAILY_POOL.filter((d) => d.tier === tier);
    return pool[dayHash(day * 7 + i) % pool.length]!.id;
  });
}

/**
 * What a daily challenge pays, if it's one of that day's and the day is today (or yesterday: one done just
 * before midnight may reach the server after). Null otherwise.
 */
export function dailyReward(id: string, today: number): number | null {
  const parsed = parseDailyQuest(id);
  if (!parsed || (parsed.day !== today && parsed.day !== today - 1)) return null;
  if (!dailyPicks(parsed.day).includes(parsed.challenge)) return null;
  return BY_ID.get(parsed.challenge)?.coins ?? null;
}
