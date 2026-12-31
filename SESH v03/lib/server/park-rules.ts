import { CROWN, OUTFIT_ITEMS } from "@/lib/outfit/catalog";
import { INVITE_CODE, INVITE_COINS, INVITE_TRICKS } from "@/lib/invite";
import { cleanName } from "@/lib/profanity.mjs";
import { isYours, onSale } from "@/lib/outfit/rotation";
import { OUTFIT_CATEGORIES, type Outfit } from "@/lib/outfit/types";
import { createHash } from "node:crypto";
import { PRESTIGE_MAX_WIN } from "@/lib/comp/prestige";
import { CAN_INK, CAN_PRICE, CUSTOM_COLOR, CUSTOM_DEFAULT_HEX, PAINT_BELOW, PAINT_HALF, PAINT_UP, colorIdOf, paintOf, strokeInk } from "@/lib/legacy/paint";
import { DAILY_COIN_CAP, NEW_TRICK_COINS, coinDayKey, coinsFor, priceOf } from "@/lib/legacy/unlocks";
import { PRO_BOARD, isOldProBoard } from "@/lib/quests/pro-board";
import { CURRENT_QUESTS, DIOGENES_BOARD, QUEST_REWARDS, SESH_BOARD, withShape, questDone } from "@/lib/quests/rewards";
import { DIOGENES_DAYS, STREAK_EVERY, dailyPay, dailyReward, dayNumber, parseDailyQuest } from "@/lib/quests/daily-picks";
import { ACHIEVEMENT_BY_ID, ACHIEVEMENT_COINS, CATEGORY_ACHIEVEMENTS } from "@/lib/achievements-rewards";
import { TRICK_BY_ID, pieceKey } from "@/lib/progress/catalog";
import { simplifyStroke } from "@/lib/legacy/simplify";
import { scoreLine, type LineReport } from "@/lib/skate/line";
import {
  BOARD_PRICE,
  DEFAULT_BOARD,
  MAX_BOARD_ART,
  MAX_BOARDS,
  MAX_STROKE_POINTS,
  type BoardDesign,
  type GraffitiStroke,
  type MonthPrize,
  type ParkOp,
  type ParkReport,
  type PlayerProfile,
  type Podium,
  type PodiumBoards,
  type PodiumEntry,
  type PublicCard,
  type WearMark,
} from "@/lib/legacy/types";

/**
 * The park's rules, the same whichever store keeps it (local files or the
 * online database): what a valid stroke or mark is, and what each profile
 * operation does to coins, purchases and boards.
 */

const HEX = /^#[0-9a-f]{6}$/i;
export const ID = /^[\w-]{4,64}$/;
/** Shop items no longer sold, with what they cost: whoever bought one gets the coins back. */
const RETIRED: Record<string, number> = { "brush:roller": 300 };

const finite = (values: unknown, max: number): number[] | null => {
  if (!Array.isArray(values) || values.length > max) return null;
  for (const v of values) if (typeof v !== "number" || !Number.isFinite(v)) return null;
  return values as number[];
};

/**
 * What other players see instead of a stroke's author: the player id is also the key to their coins
 * and boards, so it never leaves the server. The game works out its own tag the same way.
 */
export function authorTag(player: string): string {
  return player ? createHash("sha256").update(player).digest("hex").slice(0, 16) : "";
}

export function publicStroke(stroke: GraffitiStroke): GraffitiStroke {
  return { ...stroke, author: authorTag(stroke.author) };
}

/** A checked copy of a stroke (throws when it's not one). */
export function cleanStroke(k: GraffitiStroke | undefined, free = false): GraffitiStroke {
  const pts = finite(k?.pts, MAX_STROKE_POINTS * 6);
  const breaks = finite(k?.breaks ?? [], MAX_STROKE_POINTS);
  const reach = k?.reach === undefined ? undefined : finite(k.reach, MAX_STROKE_POINTS * 2);
  const caps = k?.caps === undefined ? undefined : finite(k.caps, 2);
  if (reach === null || caps === null || (reach && pts && reach.length !== (pts.length / 6) * 2) || (caps && caps.length !== 2)) throw new Error("trazo inválido");
  if (!k || !ID.test(k.id) || !HEX.test(k.color) || !pts || pts.length % 6 !== 0 || pts.length < 12 || !breaks) throw new Error("trazo inválido");
  if (k.tool !== "marker" && k.tool !== "spray") throw new Error("herramienta inválida");
  // Painted from where you stand: the whole line fits in the paint zone (see paint.ts).
  const span = (axis: number) => {
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = axis; i < pts.length; i += 6) {
      lo = Math.min(lo, pts[i]!);
      hi = Math.max(hi, pts[i]!);
    }
    return hi - lo;
  };
  const margin = Number(k.width) || 1;
  // (a moderator paints anywhere)
  if (!free && (span(0) > PAINT_HALF * 2 + margin || span(2) > PAINT_HALF * 2 + margin || span(1) > PAINT_UP + PAINT_BELOW + margin)) throw new Error("solo podés pintar cerca tuyo");
  // Always thinned here too (whatever the client says), so every stored stroke is light.
  return simplifyStroke({
    id: k.id,
    author: String(k.author ?? "").slice(0, 64),
    tool: k.tool,
    color: k.color.toLowerCase(),
    width: Math.min(30, Math.max(0.2, Number(k.width) || 1)),
    pts,
    breaks,
    ...(reach ? { reach } : {}),
    ...(caps ? { caps: [caps[0] ?? 0, caps[1] ?? 0] as [number, number] } : {}),
    at: Date.now(),
  });
}

/** The valid marks of a batch (bad ones are skipped). */
export function cleanMarks(marks: unknown): Omit<WearMark, "seq">[] {
  if (!Array.isArray(marks) || marks.length > 500) throw new Error("marcas inválidas");
  const out: Omit<WearMark, "seq">[] = [];
  for (const m of marks as Partial<WearMark>[]) {
    const pts = finite(m?.pts, 4000);
    if (!pts || pts.length < 2 || pts.length % 2 !== 0) continue;
    if (!m.kind || !["dirt", "skid", "scuff", "clean"].includes(m.kind)) continue;
    out.push({ kind: m.kind, w: Math.min(40, Math.max(0.2, Number(m.w) || 1)), a: Math.min(1, Math.max(0.005, Number(m.a) || 0.1)), pts });
  }
  return out;
}

export function checkWearPng(png: unknown): asserts png is string {
  if (typeof png !== "string" || !png.startsWith("data:image/png;base64,") || png.length > 12_000_000) throw new Error("imagen inválida");
}

export function cleanIds(ids: unknown): string[] {
  return Array.isArray(ids) ? ids.slice(0, 500).map(String) : [];
}

const CHARACTERS = new Set(["ardilla", "rata", "gato", "cucaracha", "gato_bru", "gato_persia", "gato_brunito", "gato_garfield", "gato_vaca"]);
const AR_OFFSET_MS = 3 * 3600_000;
const DAY_MS = 86_400_000;
const WEEK_MS = 7 * DAY_MS;
/** How many rows of the weekly ranking are sent (the ranking itself has everyone). */
export const WEEKLY_TOP = 200;
/** The weekly places that score points for the month, and how many. */
export const WEEK_POINTS: readonly number[] = [10, 7, 5, 3, 1];
export const weekPoints = (place: number): number => WEEK_POINTS[place - 1] ?? 0;

/** This week's key (its Monday, as YYYY-MM-DD) and when it ends: Monday 00:00 in Buenos Aires (UTC-3, no summer time). */
export function weekOf(now = Date.now()): { week: string; endsAt: number } {
  const local = new Date(now - AR_OFFSET_MS);
  const sinceMonday = (local.getUTCDay() + 6) % 7;
  const monday = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - sinceMonday);
  return { week: new Date(monday).toISOString().slice(0, 10), endsAt: monday + WEEK_MS + AR_OFFSET_MS };
}

/** The week before one (its Monday, YYYY-MM-DD). */
export const weekBefore = (week: string): string => new Date(Date.parse(`${week}T00:00:00Z`) - WEEK_MS).toISOString().slice(0, 10);

const monthKeyOf = (yy: number, mm: number) => {
  const d = new Date(Date.UTC(yy, mm, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};

/** The month a week counts for: the one it ends in (its Sunday). Each week counts whole, and once. */
export function monthOfWeek(week: string): string {
  const sunday = new Date(Date.parse(`${week}T00:00:00Z`) + 6 * DAY_MS);
  return monthKeyOf(sunday.getUTCFullYear(), sunday.getUTCMonth());
}

/** The weeks (their Mondays) that count for a month (YYYY-MM), in order. */
export function weeksOfMonth(month: string): string[] {
  const [y, m] = month.split("-").map(Number) as [number, number];
  // Its first Sunday, then every 7 days while still in the month.
  const toSunday = (7 - new Date(Date.UTC(y, m - 1, 1)).getUTCDay()) % 7;
  const weeks: string[] = [];
  for (let t = Date.UTC(y, m - 1, 1 + toSunday); new Date(t).getUTCMonth() === m - 1; t += WEEK_MS) weeks.push(new Date(t - 6 * DAY_MS).toISOString().slice(0, 10));
  return weeks;
}

/**
 * The monthly ranking goes from the 1st to the last day of the month (YYYY-MM), Buenos Aires time:
 * the month we're in, when it ends (the next 1st, 00:00) and the one before.
 */
export function monthOf(now = Date.now()): { month: string; endsAt: number; prev: string } {
  const local = new Date(now - AR_OFFSET_MS);
  const [y, m] = [local.getUTCFullYear(), local.getUTCMonth()];
  return { month: monthKeyOf(y, m), endsAt: Date.UTC(y, m + 1, 1) + AR_OFFSET_MS, prev: monthKeyOf(y, m - 1) };
}
/** (Old monthly rankings by biggest combo lived in the weekly table under this key.) */
export const monthKey = (month: string) => `M${month}`;

/** One skater's row in a week, as the stores keep it. */
export interface WeekRow {
  player: string;
  name: string;
  char: string;
  best: number;
  /** When they reached it (the earlier one wins a tie). */
  at: number;
}
export const rankWeek = <T extends WeekRow>(rows: readonly T[]): T[] => rows.filter((r) => r.best > 0).sort((a, b) => b.best - a.best || a.at - b.at);

export interface MonthRow {
  player: string;
  name: string;
  char: string;
  /** The month's points (from the weekly top 5s). */
  points: number;
  /** Weeks won. */
  wins: number;
  /** Biggest combo of those weeks. */
  best: number;
}
/** How many make the monthly ranking, and how many of those win something. */
export const MONTHLY_TOP = 5;
export const MONTHLY_PAID = 3;

/**
 * The month's ranking from its weeks: each week's top 5 score WEEK_POINTS (the week still going counts
 * as it stands). Ties: more weeks won, then the biggest combo.
 */
export function rankMonth(weeks: readonly (readonly WeekRow[])[]): MonthRow[] {
  const by = new Map<string, MonthRow>();
  for (const week of weeks) {
    for (const [i, r] of rankWeek(week).slice(0, WEEK_POINTS.length).entries()) {
      const row = by.get(r.player) ?? { player: r.player, name: r.name, char: r.char, points: 0, wins: 0, best: 0 };
      row.points += weekPoints(i + 1);
      if (i === 0) row.wins += 1;
      row.best = Math.max(row.best, r.best);
      // (the name and character they used last)
      row.name = r.name;
      row.char = r.char;
      by.set(r.player, row);
    }
  }
  return [...by.values()].sort((a, b) => b.points - a.points || b.wins - a.wins || b.best - a.best);
}

/**
 * What each place pays when the month closes: the top 3 coins and prestige, the first the champion's plaque.
 */
export function monthPrize(place: number): MonthPrize | null {
  if (place === 1) return { coins: 120, prestige: 50, plaque: true };
  if (place === 2) return { coins: 80, prestige: 30 };
  if (place === 3) return { coins: 50, prestige: 20 };
  return null;
}
/** Pays a month's prize into a profile, once (false: already paid). */
export function payMonthPrize(profile: Partial<PlayerProfile>, month: string, place: number): boolean {
  const prize = monthPrize(place);
  if (!prize || profile.monthPrizes?.includes(month)) return false;
  profile.coins = (profile.coins ?? 0) + prize.coins;
  if (prize.prestige) profile.prestige = (profile.prestige ?? 0) + prize.prestige;
  if (prize.plaque) profile.champion = [...(profile.champion ?? []), month].slice(-24);
  const ranks = Object.entries({ ...profile.ranks, [month]: place }).sort(([a], [b]) => a.localeCompare(b)).slice(-24);
  profile.ranks = Object.fromEntries(ranks);
  profile.monthPrizes = [...(profile.monthPrizes ?? []), month].slice(-24);
  return true;
}

/** The name and character a combo is ranked under. */
export function rankedAs(op: { name?: unknown; char?: unknown }): { name: string; char: string } {
  const name = String(op.name ?? "")
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 16);
  // A name with an insult isn't ranked as such (lib/profanity.mjs).
  return { name: cleanName(name) || "Skater", char: CHARACTERS.has(String(op.char)) ? String(op.char) : "ardilla" };
}

/** A combo's points as the server counts them (a combo can't be worth more than this, to keep typos out). */
export const comboPoints = (points: unknown): number => Math.min(2_000_000, Math.max(0, Math.round(Number(points) || 0)));

/** Seconds a line may run over the time since the previous one (requests take a moment to arrive). */
const LINE_CLOCK_SLACK_S = 4;

export type ProfileOp = Extract<ParkOp, { op: "combo" | "guestCombo" | "daily" | "buy" | "boardSave" | "boardSelect" | "boardBuy" | "boardPublic" | "profile" | "quest" | "achievement" | "learn" | "seen" | "outfit" | "prestigeGrant" | "seshBoard" }>;
export const PROFILE_OPS = new Set<ParkOp["op"]>(["combo", "guestCombo", "daily", "buy", "boardSave", "boardSelect", "boardBuy", "boardPublic", "profile", "quest", "achievement", "learn", "seen", "outfit", "prestigeGrant", "seshBoard"]);

/** The most a guest can have waiting for their account (playing without signing in). */
export const GUEST_PENDING_MAX = 150;

/**
 * Achievements the server can check against what it knows itself, before paying. The rest (where you
 * grinded, how long you flew) only the game sees: those need at least one line the server counted, so
 * a fresh profile can't just ask for them all.
 */
const ACHIEVEMENT_PROOF: Readonly<Record<string, (p: PlayerProfile) => boolean>> = {
  compe: (p) => (p.compWins ?? 0) > 0,
  skate: (p) => p.wonModes?.includes("skate") ?? false,
  "pro-combo": (p) => p.bestCombo >= 2000,
  misiones: (p) => CURRENT_QUESTS.every((q) => questDone(q, (id) => p.quests?.[id] !== undefined)),
  "diogenes-30": (p) => (p.daily?.best ?? 0) >= DIOGENES_DAYS,
  ...Object.fromEntries(CATEGORY_ACHIEVEMENTS.map((a) => [a.id, (p: PlayerProfile) => (p.learned?.length ?? 0) >= a.tricks!])),
};
export function achievementProven(id: string, p: PlayerProfile): boolean {
  const proof = ACHIEVEMENT_PROOF[id];
  return proof ? proof(p) : p.lineAt !== undefined;
}

/** The coins a counted line pays today (at most DAILY_COIN_CAP a day, Buenos Aires), and the day's count after it. */
function payLine(profile: PlayerProfile, points: number, now: number): number {
  const id = coinDayKey(dayNumber(now));
  const today = profile.session?.id === id ? profile.session : { id, earned: 0, since: now };
  const coins = Math.max(0, Math.min(coinsFor(points), DAILY_COIN_CAP - today.earned));
  profile.session = { ...today, earned: today.earned + coins };
  return coins;
}

/** The tricks of a counted line never paid before, at most `room` coins' worth: marks them paid and returns the coins. */
function payNewTricks(profile: PlayerProfile, line: LineReport | undefined, room = Infinity): number {
  const paid = new Set(profile.trickPaid ?? []);
  const had = paid.size;
  for (const piece of line?.pieces ?? []) {
    const id = pieceKey(piece.n);
    if (id && !paid.has(id) && (paid.size - had + 1) * NEW_TRICK_COINS <= room) paid.add(id);
  }
  if (paid.size > had) profile.trickPaid = [...paid];
  return (paid.size - had) * NEW_TRICK_COINS;
}

/**
 * A new account that came with an invitation: who invited it, once and never themselves (the callback
 * only asks for accounts just made). Null: it stays as it was.
 */
export function withInvite(profile: PlayerProfile, by: string): PlayerProfile | null {
  if (!INVITE_CODE.test(by) || profile.invite || by === authorTag(profile.id)) return null;
  return { ...profile, invite: { by } };
}

/** The invitation pays once enough different tricks have landed: the new one's coins, and who else is owed theirs. */
function payInvite(profile: PlayerProfile, now: number): string | null {
  const { invite } = profile;
  if (!invite || invite.paidAt || (profile.trickPaid?.length ?? 0) < INVITE_TRICKS) return null;
  profile.invite = { ...invite, paidAt: now };
  profile.coins += INVITE_COINS;
  return invite.by;
}

/** A line's points as the server counts them (and the clock check); 0 for a game from before lines. */
function countLine(profile: PlayerProfile, line: LineReport | undefined, now: number): number {
  if (line === undefined) return 0;
  const points = comboPoints(scoreLine(line).points);
  // A line can't have lasted longer than the time since the last one the server counted (a little slack for the network).
  if (profile.lineAt && line.s > (now - profile.lineAt) / 1000 + LINE_CLOCK_SLACK_S) throw new Error("combo inválido");
  profile.lineAt = now;
  return points;
}

/** Signed in: what this device earned as a guest (its profile's `pending`) moves to the account. */
export function movePending(device: Partial<PlayerProfile> | undefined, account: Partial<PlayerProfile> | undefined): { device: Partial<PlayerProfile>; account: Partial<PlayerProfile>; moved: number } | null {
  const pending = Math.min(GUEST_PENDING_MAX, Math.max(0, Math.round(device?.pending ?? 0)));
  if (!device || !pending) return null;
  if (device === account) {
    const p = { ...device, coins: (device.coins ?? 0) + pending, pending: 0 };
    return { device: p, account: p, moved: pending };
  }
  // Each new trick is paid once: the ones the account had been paid for already don't pay again as a guest.
  const mine = account?.trickPaid ?? [];
  const theirs = device.trickPaid ?? [];
  const again = theirs.filter((id) => mine.includes(id)).length;
  const moved = Math.max(0, pending - again * NEW_TRICK_COINS);
  const trickPaid = [...new Set([...mine, ...theirs])];
  return {
    device: { ...device, pending: 0, trickPaid: [] },
    account: { ...account, coins: (account?.coins ?? 0) + moved, ...(trickPaid.length ? { trickPaid } : {}) },
    moved,
  };
}

/** Someone's board as others may see it: the one they ride, if they show it. */
export function publicBoardOf(profile: Partial<PlayerProfile> | undefined): BoardDesign | null {
  // (every board is shown to the others now: the old "keep it to myself" setting no longer counts)
  if (!profile || !profile.boards?.length) return null;
  return profile.boards.find((b) => b.id === profile.activeBoard) ?? profile.boards[0] ?? null;
}

/** The first month with a podium: the ranking's first full one. Nothing about them shows until it closes. */
export const FIRST_PODIUM = "2026-12";

/** A podium as it's kept: with who each one is, so a deleted account can leave it, and the boards apart. */
export interface StoredPodium {
  month: string;
  top: (PodiumEntry & { player: string })[];
  boards: PodiumBoards;
}

/** The month's Polaroid: its first three with what they wear and ride right now. */
export function podiumOf(month: string, ranked: readonly { player: string; name: string; char: string }[], profileOf: (player: string) => Partial<PlayerProfile> | undefined): StoredPodium {
  const boards: PodiumBoards = {};
  const top = ranked.slice(0, MONTHLY_PAID).map(({ player, name, char }, i) => {
    const profile = profileOf(player);
    const board = publicBoardOf(profile);
    // (the grip's drawing isn't seen: the board hangs from their hand)
    if (board) boards[i + 1] = { ...board, top: null };
    // (last month's champion may still have the crown on in what was saved)
    const outfit = profile?.outfit ?? {};
    return { place: i + 1, player, name, char, outfit: i === 0 ? outfit : withoutCrown(outfit) };
  });
  return { month, top, boards };
}

/** Without someone who deleted their account (null: nobody left in it). */
export function podiumWithout(podium: StoredPodium, player: string): StoredPodium | null {
  const gone = podium.top.filter((e) => e.player === player).map((e) => String(e.place));
  const top = podium.top.filter((e) => e.player !== player);
  if (!top.length) return null;
  return { ...podium, top, boards: Object.fromEntries(Object.entries(podium.boards).filter(([place]) => !gone.includes(place))) };
}

/** As everyone sees it: no player ids. */
export const publicPodium = ({ month, top }: Pick<StoredPodium, "month" | "top">): Podium => ({ month, top: top.map(({ place, name, char, outfit }) => ({ place, name, char, outfit })) });
export const MONTH_ID = /^\d{4}-\d{2}$/;

/** Podium places that make a ranking plaque. */
export const PLAQUE_PLACES = 3;

/** Someone's card as others may see it ("Chusmear"): no coins, no ids, nothing private. */
export function publicCardOf(profile: Partial<PlayerProfile> | undefined): PublicCard | null {
  if (!profile) return null;
  const ranks: Record<string, number> = { ...profile.ranks };
  // (champions from before places were kept)
  for (const month of profile.champion ?? []) ranks[month] ??= 1;
  const plaques = Object.entries(ranks)
    .filter(([, place]) => place >= 1 && place <= PLAQUE_PLACES)
    .map(([month, place]) => ({ month, place }))
    .sort((a, b) => b.month.localeCompare(a.month));
  return {
    board: publicBoardOf(profile),
    prestige: Math.max(0, profile.prestige ?? 0),
    achievements: Object.keys(profile.achievements ?? {}).filter((id) => ACHIEVEMENT_BY_ID.has(id)).length,
    compWins: profile.compWins ?? profile.prestigeComps?.length ?? 0,
    tricks: (profile.learned ?? []).filter((id) => TRICK_BY_ID.has(id)).length,
    plaques,
  };
}

/** Things already told (lib/seen.ts) kept per player, and what an id looks like. */
const MAX_SEEN = 200;
const SEEN_ID = /^(npc|news|invite):[a-z0-9:-]{1,40}$/;

const REPORT_TEXT = 200;
/** Reports kept at most (the oldest go). */
export const MAX_REPORTS = 500;
/** A report, cleaned (throws when it makes no sense). */
export function cleanReport(r: Partial<ParkReport> | undefined): ParkReport {
  const kind = r?.kind === "chat" || r?.kind === "graffiti" ? r.kind : null;
  const target = String(r?.target ?? "");
  if (!kind || !/^[0-9a-f]{16}$/.test(target)) throw new Error("reporte inválido");
  const ids = Array.isArray(r?.ids) ? r.ids.map(String).filter((id) => ID.test(id)).slice(0, 50) : undefined;
  const spot = r?.spot && Number.isFinite(r.spot.x) && Number.isFinite(r.spot.y) ? { x: Math.round(r.spot.x), y: Math.round(r.spot.y) } : undefined;
  if (kind === "graffiti" && !ids?.length) throw new Error("reporte inválido");
  return {
    kind,
    target,
    ...(r?.name ? { name: String(r.name).slice(0, 24) } : {}),
    ...(r?.text ? { text: String(r.text).replace(/\s+/g, " ").slice(0, REPORT_TEXT) } : {}),
    ...(ids?.length ? { ids } : {}),
    ...(spot ? { spot } : {}),
  };
}

export interface ProfileResult {
  profile: PlayerProfile;
  /** What goes back to the game. */
  reply: { profile: PlayerProfile; coins?: number; prestige?: number; newTricks?: number; invite?: number };
  /** Their invitation just paid: the public tag of who sent it, owed the same (the stores pay it). */
  inviter?: string;
  /** The profile changed and must be saved. */
  dirty: boolean;
}

/** The name on the Tabla Pro after a save: a new one is a print; the same with another drawing is the player's own work (no name then). */
function proNameAfter(was: BoardDesign, now: BoardDesign, bottom: string | null): { model?: string } {
  if (was.model === undefined || typeof now.model !== "string") return {};
  const model = cleanName(now.model.slice(0, 16));
  return model !== was.model ? (model ? { model } : {}) : bottom === was.bottom ? { model } : {};
}

/** Applies a profile operation to the saved profile (or a new one); throws a reason when refused. */
/** What a moderator's purse shows: they spend nothing (Julián, 26-dic: "dinero infinito en admin"). */
export const ADMIN_COINS = 999_999;

/**
 * One change to a player's profile. `rich` (set only by the route, for a moderator signed in at /admin):
 * everything is free. They're shown ADMIN_COINS and can buy anything, but what's kept is their real coins
 * plus whatever they earned (nothing is taken away, nothing made up is saved).
 */
export function applyProfileOp(saved: Partial<PlayerProfile> | undefined, op: ProfileOp & { rich?: boolean }): ProfileResult {
  if (op.rich !== true) return applyProfileOpAs(saved, op);
  const real = saved?.coins ?? 0;
  const result = applyProfileOpAs({ ...saved, coins: ADMIN_COINS }, op);
  result.profile.coins = real + Math.max(0, result.profile.coins - ADMIN_COINS);
  return { ...result, reply: { ...result.reply, profile: { ...result.reply.profile, coins: ADMIN_COINS } } };
}

/**
 * The reigning champion: first in the last month closed. The crown is theirs till the next one closes
 * (Julián, 31-dic: "es temporal"); the plaque stays. From the first podium on.
 */
export const isChampion = (saved: Partial<PlayerProfile> | undefined, prev = monthOf().prev): boolean => prev >= FIRST_PODIUM && !!saved?.champion?.includes(prev);
const withoutCrown = (outfit: Outfit): Outfit => {
  if (outfit.gorra !== CROWN) return outfit;
  const { gorra: _crown, ...rest } = outfit;
  return rest;
};

function applyProfileOpAs(saved: Partial<PlayerProfile> | undefined, op: ProfileOp): ProfileResult {
  if (!ID.test(op.player)) throw new Error("jugador inválido");
  const boards = saved?.boards?.length ? saved.boards.map((b) => (isOldProBoard(b) ? { ...PRO_BOARD } : withShape(b))) : [{ ...DEFAULT_BOARD }];
  // The crown comes and goes with the reigning champion's place, whatever was saved.
  const reigns = isChampion(saved);
  const others = (saved?.owned ?? []).filter((id) => id !== CROWN);
  const owned = reigns ? [...others, CROWN] : others;
  const profile: PlayerProfile = {
    id: op.player,
    coins: saved?.coins ?? 0,
    owned,
    bestCombo: saved?.bestCombo ?? 0,
    boards,
    activeBoard: boards.some((b) => b.id === saved?.activeBoard) ? saved!.activeBoard! : boards[0]!.id,
    paint: paintOf({ owned: saved?.owned ?? [], paint: saved?.paint }),
    ...(saved?.session ? { session: saved.session } : {}),
    ...(saved?.quests ? { quests: saved.quests } : {}),
    ...(saved?.prestige ? { prestige: saved.prestige } : {}),
    ...(saved?.prestigeComps ? { prestigeComps: saved.prestigeComps } : {}),
    ...(saved?.customColor ? { customColor: saved.customColor } : {}),
    ...(saved?.lineAt ? { lineAt: saved.lineAt } : {}),
    ...(saved?.boardPublic === false ? { boardPublic: false } : {}),
    ...(saved?.champion?.length ? { champion: saved.champion } : {}),
    ...(saved?.monthPrizes?.length ? { monthPrizes: saved.monthPrizes } : {}),
    ...(saved?.ranks ? { ranks: saved.ranks } : {}),
    ...(saved?.compWins ? { compWins: saved.compWins } : {}),
    ...(saved?.achievements ? { achievements: saved.achievements } : {}),
    ...(saved?.learned?.length ? { learned: saved.learned } : {}),
    ...(saved?.trickPaid?.length ? { trickPaid: saved.trickPaid } : {}),
    ...(saved?.seen?.length ? { seen: saved.seen } : {}),
    ...(saved?.invite ? { invite: saved.invite } : {}),
    ...(saved?.invited ? { invited: saved.invited } : {}),
    ...(saved?.outfit ? { outfit: reigns ? saved.outfit : withoutCrown(saved.outfit) } : {}),
    ...(saved?.pending ? { pending: saved.pending } : {}),
    ...(saved?.daily ? { daily: saved.daily } : {}),
    ...(saved?.wonModes?.length ? { wonModes: saved.wonModes } : {}),
    tag: authorTag(op.player),
  };
  // (profiles from before tags get theirs the first time they're loaded)
  let dirty = !saved || !saved.paint || saved.tag !== profile.tag;
  // Items taken out of the shop are refunded.
  for (const [item, price] of Object.entries(RETIRED)) {
    if (!profile.owned.includes(item)) continue;
    profile.owned = profile.owned.filter((o) => o !== item);
    profile.coins += price;
    dirty = true;
  }
  switch (op.op) {
    case "combo": {
      // The server counts the line itself (lib/skate/line.ts): the points the game says are only a hint.
      // A game from before this (no line) earns nothing until it reloads.
      const now = Date.now();
      const points = countLine(profile, op.line, now);
      // What the weekly ranking records (park-db / park-neon read it after this).
      op.points = points;
      const newTricks = payNewTricks(profile, op.line);
      const coins = payLine(profile, points, now) + newTricks;
      profile.coins += coins;
      profile.bestCombo = Math.max(profile.bestCombo, points);
      const inviter = payInvite(profile, now);
      // (without the boards: their drawings are heavy and haven't changed)
      return { profile, reply: { profile: { ...profile, boards: [] }, coins, newTricks, ...(inviter ? { invite: INVITE_COINS } : {}) }, ...(inviter ? { inviter } : {}), dirty: true };
    }
    case "guestCombo": {
      // Same count and the same day's cap, but the coins wait for an account (and aren't ranked).
      const now = Date.now();
      const points = countLine(profile, op.line, now);
      op.points = 0;
      const room = Math.max(0, GUEST_PENDING_MAX - (profile.pending ?? 0));
      const line = Math.min(room, payLine(profile, points, now));
      const coins = line + payNewTricks(profile, op.line, room - line);
      profile.pending = (profile.pending ?? 0) + coins;
      return { profile, reply: { profile: { ...profile, boards: [] }, coins }, dirty: true };
    }
    case "daily": {
      // Diógenes, once a (server's) day: a few coins, and the streak (a bonus every 7 days, his board the first time).
      const today = dayNumber();
      const was = profile.daily;
      if (was?.day === today) return { profile, reply: { profile, coins: 0 }, dirty };
      const streak = was && was.day === today - 1 ? was.streak + 1 : 1;
      const { coins } = dailyPay(streak);
      profile.daily = { day: today, streak, best: Math.max(was?.best ?? 0, streak) };
      profile.coins += coins;
      if (streak >= STREAK_EVERY && !profile.boards.some((b) => b.id === DIOGENES_BOARD.id) && profile.boards.length < MAX_BOARDS) profile.boards = [...profile.boards, { ...DIOGENES_BOARD }];
      return { profile, reply: { profile, coins }, dirty: true };
    }
    case "quest": {
      // A quest done: its reward, once, and only after the ones it needs (quests.ts says what's done).
      const quest = String(op.quest);
      const done = profile.quests ?? {};
      // A challenge of the day (Diógenes): one of today's, paid once; older days' are let go.
      if (parseDailyQuest(quest)) {
        if (done[quest]) return { profile, reply: { profile }, dirty };
        const today = dayNumber();
        const coins = dailyReward(quest, today);
        if (coins === null) throw new Error("ese reto ya no está");
        const kept = Object.fromEntries(Object.entries(done).filter(([id]) => (parseDailyQuest(id)?.day ?? today) >= today - 1));
        profile.quests = { ...kept, [quest]: Date.now() };
        profile.coins += coins;
        return { profile, reply: { profile, coins }, dirty: true };
      }
      const reward = QUEST_REWARDS[quest];
      if (!reward) throw new Error("no existe esa misión");
      if (done[quest]) return { profile, reply: { profile }, dirty };
      if (reward.requires.some((r) => !questDone(r, (id) => !!done[id]))) throw new Error("todavía no");
      profile.quests = { ...done, [quest]: Date.now() };
      if (reward.coins) profile.coins += reward.coins;
      if (reward.board && !profile.boards.some((b) => b.id === reward.board!.id)) profile.boards = [...profile.boards, { ...reward.board }];
      // A can of your own colour, full.
      if (reward.customCan) {
        profile.customColor ??= CUSTOM_DEFAULT_HEX;
        profile.paint = { ...profile.paint, [CUSTOM_COLOR]: CAN_INK };
      }
      return { profile, reply: { profile, coins: reward.coins ?? 0 }, dirty: true };
    }
    case "achievement": {
      // A park achievement (the game watches for it, like quests): its coins, once.
      const id = String(op.id);
      const coins = ACHIEVEMENT_COINS[id];
      if (coins === undefined) throw new Error("no existe ese logro");
      const done = profile.achievements ?? {};
      if (done[id]) return { profile, reply: { profile, coins: 0 }, dirty };
      // (what the server can check, it checks; the game asks again later if it was too soon)
      if (!achievementProven(id, profile)) throw new Error("todavía no");
      profile.achievements = { ...done, [id]: Date.now() };
      profile.coins += coins;
      // (its board goes in even with the collection full, like the quests')
      const board = ACHIEVEMENT_BY_ID.get(id)?.board;
      if (board && !profile.boards.some((b) => b.id === board.id)) profile.boards = [...profile.boards, { ...board }];
      return { profile, reply: { profile, coins }, dirty: true };
    }
    case "learn": {
      // Tricks learned ("Progreso"): the ones in the catalog, added once each.
      const ids = Array.isArray(op.ids) ? op.ids.map(String).filter((id) => TRICK_BY_ID.has(id)) : [];
      const had = new Set(profile.learned ?? []);
      const fresh = ids.filter((id) => !had.has(id));
      if (!fresh.length) return { profile, reply: { profile: { ...profile, boards: [] } }, dirty };
      profile.learned = [...had, ...new Set(fresh)];
      return { profile, reply: { profile: { ...profile, boards: [] } }, dirty: true };
    }
    case "seen": {
      // What they've been told already (lib/seen.ts), added once each; the oldest go past the limit.
      const had = profile.seen ?? [];
      const fresh = [...new Set(Array.isArray(op.ids) ? op.ids.slice(0, MAX_SEEN).map(String) : [])].filter((id) => SEEN_ID.test(id) && !had.includes(id));
      if (fresh.length) profile.seen = [...had, ...fresh].slice(-MAX_SEEN);
      return { profile, reply: { profile: { ...profile, boards: [] } }, dirty: dirty || fresh.length > 0 };
    }
    case "outfit": {
      // What they wear: each piece must exist, be in its own category, and be theirs (or free).
      const want = (op.outfit ?? {}) as Record<string, unknown>;
      const outfit: Outfit = {};
      for (const category of OUTFIT_CATEGORIES) {
        const id = want[category];
        if (id === undefined || id === null || id === "") continue;
        const item = OUTFIT_ITEMS.find((o) => o.id === id);
        if (!item || item.category !== category) throw new Error("esa prenda no existe");
        // (a prize that isn't theirs, or no longer: the rest goes on without it, their game may not know yet)
        if (item.prize && !profile.owned.includes(item.id)) continue;
        if (!isYours(item, profile.owned)) throw new Error(item.price > 0 ? "todavía no tenés esa prenda" : "esa prenda ya no está");
        // (a holiday's present: kept for good once worn)
        if (item.season && !profile.owned.includes(item.id)) profile.owned = [...profile.owned, item.id];
        outfit[category] = item.id;
      }
      profile.outfit = outfit;
      return { profile, reply: { profile: { ...profile, boards: [] } }, dirty: true };
    }
    case "seshBoard": {
      // The SESH's winner's board: once (winning again leaves the one they have), even with the collection full.
      if (profile.boards.some((b) => b.id === SESH_BOARD.id)) return { profile, reply: { profile }, dirty };
      profile.boards = [...profile.boards, { ...SESH_BOARD }];
      return { profile, reply: { profile }, dirty: true };
    }
    case "prestigeGrant": {
      // (checked against the live server's result by the route; paid once per competition)
      const comp = String(op.comp).slice(0, 40);
      const paid = profile.prestigeComps ?? [];
      if (paid.includes(comp)) return { profile, reply: { profile, prestige: 0 }, dirty };
      const points = Math.max(0, Math.min(PRESTIGE_MAX_WIN, Math.round(Number(op.points) || 0)));
      profile.prestige = (profile.prestige ?? 0) + points;
      profile.prestigeComps = [...paid, comp].slice(-30);
      if (points > 0) profile.compWins = (profile.compWins ?? paid.length) + 1;
      const mode = op.mode ? String(op.mode).slice(0, 16) : "";
      if (points > 0 && mode && !profile.wonModes?.includes(mode)) profile.wonModes = [...(profile.wonModes ?? []), mode];
      return { profile, reply: { profile, prestige: points }, dirty: true };
    }
    case "boardBuy": {
      if (profile.boards.length >= MAX_BOARDS) throw new Error("la colección está llena");
      if (profile.coins < BOARD_PRICE) throw new Error("no alcanzan las monedas");
      profile.coins -= BOARD_PRICE;
      let n = profile.boards.length + 1;
      while (profile.boards.some((b) => b.id === `b-${n}`)) n += 1;
      profile.boards = [...profile.boards, { ...DEFAULT_BOARD, id: `b-${n}`, name: `Tabla ${n}` }];
      profile.activeBoard = `b-${n}`;
      return { profile, reply: { profile }, dirty: true };
    }
    case "boardPublic": {
      if (op.on) delete profile.boardPublic;
      else profile.boardPublic = false;
      return { profile, reply: { profile }, dirty: true };
    }
    case "boardSelect": {
      if (!profile.boards.some((b) => b.id === op.id)) throw new Error("no tenés esa tabla");
      profile.activeBoard = op.id;
      return { profile, reply: { profile }, dirty: true };
    }
    case "boardSave": {
      const b = op.board;
      const i = profile.boards.findIndex((o) => o.id === b?.id);
      if (i < 0) throw new Error("no tenés esa tabla");
      const art = (v: unknown) => (typeof v === "string" && v.startsWith("data:image/png;base64,") && v.length <= MAX_BOARD_ART ? v : null);
      if (!HEX.test(b.deck) || !HEX.test(b.grip) || !HEX.test(b.wheels) || (b.trucks != null && !HEX.test(b.trucks))) throw new Error("color inválido");
      profile.boards = profile.boards.map((o, j) =>
        j === i
          ? {
              id: b.id,
              name: cleanName(String(b.name ?? "").slice(0, 24)) || o.name,
              deck: b.deck.toLowerCase(),
              grip: b.grip.toLowerCase(),
              wheels: b.wheels.toLowerCase(),
              ...(b.trucks ? { trucks: b.trucks.toLowerCase() } : {}),
              top: art(b.top),
              bottom: art(b.bottom),
              // (a board's shape comes with it: it isn't something to change)
              ...(o.shape ? { shape: o.shape } : {}),
              ...proNameAfter(o, b, art(b.bottom)),
            }
          : o,
      );
      return { profile, reply: { profile }, dirty: true };
    }
    case "buy": {
      if (op.item === CUSTOM_COLOR) {
        // Your own colour: only once you have the can. Full: changing its colour is free. Otherwise a
        // refill, in the same colour or a new one.
        if (!profile.customColor) throw new Error("todavía no tenés esa lata");
        const hex = op.hex === undefined ? profile.customColor : String(op.hex).toLowerCase();
        if (!HEX.test(hex)) throw new Error("color inválido");
        if ((profile.paint![CUSTOM_COLOR] ?? 0) >= CAN_INK) {
          profile.customColor = hex;
          return { profile, reply: { profile }, dirty: true };
        }
        if (profile.coins < CAN_PRICE) throw new Error("no alcanzan las monedas");
        profile.coins -= CAN_PRICE;
        profile.customColor = hex;
        profile.paint = { ...profile.paint, [CUSTOM_COLOR]: CAN_INK };
        return { profile, reply: { profile }, dirty: true };
      }
      const price = priceOf(String(op.item));
      if (price === null) throw new Error("no existe");
      if (String(op.item).startsWith("color:")) {
        // A can of paint: full again, whatever was left in the old one.
        if ((profile.paint![op.item] ?? 0) >= CAN_INK) throw new Error("esa lata está llena");
        if (profile.coins < CAN_PRICE) throw new Error("no alcanzan las monedas");
        profile.coins -= CAN_PRICE;
        profile.paint = { ...profile.paint, [op.item]: CAN_INK };
        return { profile, reply: { profile }, dirty: true };
      }
      if (String(op.item).startsWith("filter:")) {
        // A filter for one clip or photo: paid each time, nothing kept.
        if (profile.coins < price) throw new Error("no alcanzan las monedas");
        profile.coins -= price;
        return { profile, reply: { profile }, dirty: true };
      }
      if (price > 0 && !profile.owned.includes(op.item)) {
        // The week's pieces only while they're on sale (rotation.ts: the same date maths as the shop).
        if (String(op.item).startsWith("fit:") && !onSale(String(op.item))) throw new Error("esa prenda ya no está esta semana");
        if (profile.coins < price) throw new Error("no alcanzan las monedas");
        profile.coins -= price;
        profile.owned = [...profile.owned, op.item];
        dirty = true;
      }
      return { profile, reply: { profile }, dirty };
    }
    default:
      return { profile, reply: { profile }, dirty };
  }
}

/**
 * A stroke spends paint from its painter's can of that colour. Returns the
 * profile with less paint (and what's left), or throws when the can is empty.
 * A little over what's left is let through (the game stops the line as the can
 * runs dry; thinning it out can make it read a touch longer).
 */
export function spendPaint(saved: Partial<PlayerProfile> | undefined, stroke: GraffitiStroke): { profile: Partial<PlayerProfile>; left: number; color: string } {
  const color = colorIdOf(stroke.color, saved?.customColor);
  if (!color) throw new Error("color inválido");
  const paint = paintOf({ owned: saved?.owned ?? [], paint: saved?.paint });
  const have = paint[color] ?? 0;
  const ink = strokeInk(stroke);
  if (have <= 0 || ink > have * 1.15 + 2) throw new Error("se acabó la pintura");
  const left = Math.max(0, Math.round((have - ink) * 100) / 100);
  return { profile: { ...saved, paint: { ...paint, [color]: left } }, left, color };
}
