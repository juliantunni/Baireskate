/**
 * The week's news ("Novedad de la semana"): the card that comes up when you get into the park, and stays in the pause.
 * To publish a new one, change only this file: add it to WEEKLY with its day and a new `id` (whoever had
 * closed the old one sees the new one). Who won last week and when this one closes come on their own from the ranking.
 */
export interface WeeklyNews {
  /** A new one each time (the Monday it goes out, say). */
  id: string;
  /** Short: it goes on one or two lines. */
  title: string;
  /** What's new, a line each (three at most). Characters have no name in the game: don't name them. */
  text: readonly string[];
}
import { L, english } from "./i18n";

/** Each one from its day on (Buenos Aires time, 00:00) until the next one's: they can be written ahead. Oldest first. */
export const WEEKLY: readonly (WeeklyNews & { from: string })[] = [
  {
    id: "2026-12-28",
    from: "2026-12-28",
    title: L("Seshes: miércoles y sábados", "Seshes: Wednesdays and Saturdays"),
    text: english
      ? ["We all meet up in the park on Wednesdays at 7 pm and Saturdays at 3 pm (Buenos Aires time).", "We skate, we chat and there are competitions.", "January has started in the rank: this week's combos count for its podium."]
      : ["Nos juntamos todos en el park los miércoles a las 19 h y los sábados a las 15 h (hora de Buenos Aires).", "Se patina, se charla y salen Compes.", "Enero ya arrancó en el rank: los combos de esta semana suman para su podio."],
  },
  {
    id: "2027-01-01",
    from: "2027-01-01",
    title: L("Salió el podio de diciembre", "December's podium is out"),
    text: english
      ? ["The top 3's polaroid is hanging on the fence at the entrance, and 1st place wears the crown all January.", "Each week's 5 best combos count for January's podium.", "Next seshes: Saturday at 3 pm and Wednesday at 7 pm."]
      : ["La polaroid de los 3 primeros está colgada en la reja de la entrada, y el 1.º tiene la coronita todo enero.", "Los 5 mejores combos de cada semana suman para el podio de enero.", "Próximas seshes: sábado 15 h y miércoles 19 h."],
  },
];
/** The one to show now. */
export function weeklyNews(now = Date.now()): WeeklyNews {
  return WEEKLY.findLast((n) => Date.parse(`${n.from}T00:00:00-03:00`) <= now) ?? WEEKLY[0]!;
}

/**
 * The park's fixed meet-ups, Buenos Aires time (weekday 0 = Sunday, 24 h clock): on the board by the
 * entrance, hanging from the stairs' railing (lib/sesh-board.ts) and in the list of who's online. Empty: there's no board.
 */
export const SESH_TIMES: readonly { weekday: number; hour: number; minute?: number }[] = [
  { weekday: 3, hour: 19 },
  { weekday: 6, hour: 15 },
];

const AR_OFFSET_MS = 3 * 3_600_000;
const DAY_MS = 86_400_000;
/** A meet-up counts as going on for this long. */
export const SESH_LASTS_MS = 2 * 3_600_000;
const DAYS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const DAYS_EN = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const hourOf = (t: { hour: number; minute?: number }) => `${t.hour}${t.minute ? `:${String(t.minute).padStart(2, "0")}` : ""} h`;
/** A meet-up in short, for the board: "mié 19 h". */
export const seshDay = (t: (typeof SESH_TIMES)[number]): string => `${DAYS[t.weekday]!.slice(0, 3)} ${hourOf(t)}`;
/** All of them, in words: "miércoles 19 h y sábado 15 h". */
export function seshDays(times = SESH_TIMES): string {
  const all = times.map((t) => `${DAYS[t.weekday]} ${hourOf(t)}`);
  return all.length > 1 ? `${all.slice(0, -1).join(", ")} y ${all.at(-1)}` : (all[0] ?? "");
}

interface NextSesh {
  /** When it starts (Buenos Aires' clock, read as if it were UTC), and how many days from today. */
  at: number;
  days: number;
  weekday: number;
  hour: number;
  minute: number;
}
function upcoming(now: number, times: typeof SESH_TIMES): NextSesh | null {
  const local = now - AR_OFFSET_MS;
  const today = Math.floor(local / DAY_MS) * DAY_MS;
  const weekday = new Date(local).getUTCDay();
  let best: NextSesh | null = null;
  for (const t of times) {
    const minute = t.minute ?? 0;
    let days = (t.weekday - weekday + 7) % 7;
    let at = today + days * DAY_MS + t.hour * 3_600_000 + minute * 60_000;
    if (at + SESH_LASTS_MS <= local) {
      days += 7;
      at += 7 * DAY_MS;
    }
    if (!best || at < best.at) best = { at, days, weekday: t.weekday, hour: t.hour, minute };
  }
  return best;
}

/** When the next meet-up starts (or started, if it's going on), or null when there's none. */
export function nextSeshAt(now = Date.now(), times = SESH_TIMES): number | null {
  const next = upcoming(now, times);
  return next ? next.at + AR_OFFSET_MS : null;
}

/** The next meet-up, said for the player ("hoy 21:00", "el viernes 21:00", "ahora"), or null when there's none. */
export function nextSesh(now = Date.now(), times = SESH_TIMES): string | null {
  const next = upcoming(now, times);
  if (!next) return null;
  if (next.at <= now - AR_OFFSET_MS) return "ahora";
  const time = `${next.hour}:${String(next.minute).padStart(2, "0")}`;
  if (english) return next.days === 0 ? `today ${time}` : next.days === 1 ? `tomorrow ${time}` : `${DAYS_EN[next.weekday]} ${time}`;
  return next.days === 0 ? `hoy ${time}` : next.days === 1 ? `mañana ${time}` : `el ${DAYS[next.weekday]} ${time}`;
}

/** When the meet-ups of the last `days` days started, newest first (for the metrics). */
export function pastSeshes(days: number, now = Date.now(), times = SESH_TIMES): number[] {
  const today = Math.floor((now - AR_OFFSET_MS) / DAY_MS) * DAY_MS;
  const all: number[] = [];
  for (let d = 0; d < days; d++) {
    const day = today - d * DAY_MS;
    for (const t of times) if (new Date(day).getUTCDay() === t.weekday) all.push(day + t.hour * 3_600_000 + (t.minute ?? 0) * 60_000 + AR_OFFSET_MS);
  }
  return all.filter((at) => at <= now).sort((a, b) => b - a);
}

/** The SESH event itself (realtime/sesh.mjs) lasts this long from its start. */
export const SESH_EVENT_MS = 30 * 60_000;
/** The fire's dawn (the ring and the barrels the SESH lights burn until then: Julián 30-dic), Buenos Aires time. */
const DAWN_HOUR = 6;

/** Is the SESH's fire still burning? From a sesh's start until the next dawn (06:00 in Buenos Aires). */
export function seshFireOn(now = Date.now(), times = SESH_TIMES): boolean {
  const local = now - AR_OFFSET_MS;
  const today = Math.floor(local / DAY_MS) * DAY_MS;
  for (const back of [0, 1]) {
    const day = today - back * DAY_MS;
    const weekday = new Date(day).getUTCDay();
    for (const t of times) {
      if (t.weekday !== weekday) continue;
      const at = day + t.hour * 3_600_000 + (t.minute ?? 0) * 60_000;
      const dawn = day + (t.hour >= DAWN_HOUR ? DAY_MS : 0) + DAWN_HOUR * 3_600_000;
      if (local >= at && local < dawn) return true;
    }
  }
  return false;
}
