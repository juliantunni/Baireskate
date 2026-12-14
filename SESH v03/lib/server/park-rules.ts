import { OUTFIT_ITEMS } from "@/lib/outfit/catalog";
import { onSale } from "@/lib/outfit/rotation";
import { OUTFIT_CATEGORIES, type Outfit } from "@/lib/outfit/types";
import { createHash } from "node:crypto";
import { PRESTIGE_MAX_WIN } from "@/lib/comp/prestige";
import { CAN_INK, CAN_PRICE, CUSTOM_COLOR, CUSTOM_DEFAULT_HEX, PAINT_BELOW, PAINT_HALF, PAINT_UP, colorIdOf, paintOf, strokeInk } from "@/lib/legacy/paint";
import { SESSION_COIN_CAP, SESSION_MIN_MS, coinsFor, priceOf } from "@/lib/legacy/unlocks";
import { QUEST_REWARDS } from "@/lib/quests/rewards";
import { ACHIEVEMENT_BY_ID, ACHIEVEMENT_COINS } from "@/lib/achievements-rewards";
import { simplifyStroke } from "@/lib/legacy/simplify";
import { scoreLine } from "@/lib/skate/line";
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

const CHARACTERS = new Set(["ardilla", "rata", "gato", "cucaracha"]);
const AR_OFFSET_MS = 3 * 3600_000;
const WEEK_MS = 7 * 86_400_000;
export const WEEKLY_TOP = 5;

/** This week's key (its Monday, as YYYY-MM-DD) and when it ends: Monday 00:00 in Buenos Aires (UTC-3, no summer time). */
export function weekOf(now = Date.now()): { week: string; endsAt: number } {
  const local = new Date(now - AR_OFFSET_MS);
  const sinceMonday = (local.getUTCDay() + 6) % 7;
  const monday = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - sinceMonday);
  return { week: new Date(monday).toISOString().slice(0, 10), endsAt: monday + WEEK_MS + AR_OFFSET_MS };
}

/** Months: their key (YYYY-MM), in Buenos Aires time, and when they end (the 1st of the next, 00:00 there). */
export function monthOf(now = Date.now()): { month: string; endsAt: number; prev: string } {
  const local = new Date(now - AR_OFFSET_MS);
  const y = local.getUTCFullYear();
  const m = local.getUTCMonth();
  const key = (yy: number, mm: number) => {
    const d = new Date(Date.UTC(yy, mm, 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
  };
  return { month: key(y, m), endsAt: Date.UTC(y, m + 1, 1) + AR_OFFSET_MS, prev: key(y, m - 1) };
}
/** The monthly ranking lives in the weekly table, under this "week" key. */
export const monthKey = (month: string) => `M${month}`;
export const MONTHLY_TOP = 10;
/**
 * What each place pays when the month closes: the top 3 prestige (and the first the champion's plaque),
 * down to 10th some coins, so it isn't always the same one who gets something.
 */
export function monthPrize(place: number): MonthPrize | null {
  if (place === 1) return { coins: 120, prestige: 50, plaque: true };
  if (place === 2) return { coins: 80, prestige: 30 };
  if (place === 3) return { coins: 50, prestige: 20 };
  if (place >= 4 && place <= MONTHLY_TOP) return { coins: 25, prestige: 0 };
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
  return { name: name || "Skater", char: CHARACTERS.has(String(op.char)) ? String(op.char) : "ardilla" };
}

/** A combo's points as the server counts them (a combo can't be worth more than this, to keep typos out). */
export const comboPoints = (points: unknown): number => Math.min(2_000_000, Math.max(0, Math.round(Number(points) || 0)));

/** Seconds a line may run over the time since the previous one (requests take a moment to arrive). */
const LINE_CLOCK_SLACK_S = 4;

export type ProfileOp = Extract<ParkOp, { op: "combo" | "buy" | "boardSave" | "boardSelect" | "boardBuy" | "boardPublic" | "profile" | "quest" | "achievement" | "outfit" | "prestigeGrant" }>;
export const PROFILE_OPS = new Set<ParkOp["op"]>(["combo", "buy", "boardSave", "boardSelect", "boardBuy", "boardPublic", "profile", "quest", "achievement", "outfit", "prestigeGrant"]);

/** Someone's board as others may see it: the one they ride, if they show it. */
export function publicBoardOf(profile: Partial<PlayerProfile> | undefined): BoardDesign | null {
  // (every board is shown to the others now: the old "keep it to myself" setting no longer counts)
  if (!profile || !profile.boards?.length) return null;
  return profile.boards.find((b) => b.id === profile.activeBoard) ?? profile.boards[0] ?? null;
}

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
    plaques,
  };
}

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
  reply: { profile: PlayerProfile; coins?: number; prestige?: number };
  /** The profile changed and must be saved. */
  dirty: boolean;
}

/** Applies a profile operation to the saved profile (or a new one); throws a reason when refused. */
export function applyProfileOp(saved: Partial<PlayerProfile> | undefined, op: ProfileOp): ProfileResult {
  if (!ID.test(op.player)) throw new Error("jugador inválido");
  const boards = saved?.boards?.length ? saved.boards : [{ ...DEFAULT_BOARD }];
  const profile: PlayerProfile = {
    id: op.player,
    coins: saved?.coins ?? 0,
    owned: saved?.owned ?? [],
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
    ...(saved?.outfit ? { outfit: saved.outfit } : {}),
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
      let points = 0;
      if (op.line !== undefined) {
        points = comboPoints(scoreLine(op.line).points);
        // A line can't have lasted longer than the time since the last one the server counted (a little slack for the network).
        if (profile.lineAt && op.line.s > (now - profile.lineAt) / 1000 + LINE_CLOCK_SLACK_S) throw new Error("combo inválido");
        profile.lineAt = now;
      }
      // What the weekly ranking records (park-db / park-neon read it after this).
      op.points = points;
      // At most SESSION_COIN_CAP a session. A new session only starts from zero if the last one
      // began a while ago (reloading the page doesn't reset it).
      const id = String(op.session ?? "").slice(0, 64) || "sin-sesion";
      let session = profile.session ?? { id, earned: 0, since: now };
      if (session.id !== id) session = now - session.since >= SESSION_MIN_MS ? { id, earned: 0, since: now } : { ...session, id };
      const coins = Math.max(0, Math.min(coinsFor(points), SESSION_COIN_CAP - session.earned));
      profile.session = { ...session, earned: session.earned + coins };
      profile.coins += coins;
      profile.bestCombo = Math.max(profile.bestCombo, points);
      // (without the boards: their drawings are heavy and haven't changed)
      return { profile, reply: { profile: { ...profile, boards: [] }, coins }, dirty: true };
    }
    case "quest": {
      // A quest done: its reward, once, and only after the ones it needs (quests.ts says what's done).
      const quest = String(op.quest);
      const reward = QUEST_REWARDS[quest];
      if (!reward) throw new Error("no existe esa misión");
      const done = profile.quests ?? {};
      if (done[quest]) return { profile, reply: { profile }, dirty };
      if (reward.requires.some((r) => !done[r])) throw new Error("todavía no");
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
      profile.achievements = { ...done, [id]: Date.now() };
      profile.coins += coins;
      return { profile, reply: { profile, coins }, dirty: true };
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
        if (item.price > 0 && !profile.owned.includes(item.id)) throw new Error("todavía no tenés esa prenda");
        outfit[category] = item.id;
      }
      profile.outfit = outfit;
      return { profile, reply: { profile: { ...profile, boards: [] } }, dirty: true };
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
              name: String(b.name ?? "").slice(0, 24) || o.name,
              deck: b.deck.toLowerCase(),
              grip: b.grip.toLowerCase(),
              wheels: b.wheels.toLowerCase(),
              ...(b.trucks ? { trucks: b.trucks.toLowerCase() } : {}),
              top: art(b.top),
              bottom: art(b.bottom),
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
