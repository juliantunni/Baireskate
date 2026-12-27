/**
 * The week's news ("Novedad de la semana"): the card that comes up when you get into the park, and stays in the pause.
 * To publish a new one, change only this file: the texts, and a new `id` (whoever had closed the old one
 * sees the new one). Who won last week and when this one closes come on their own from the ranking.
 */
export interface WeeklyNews {
  /** A new one each time (the Monday it goes out, say). */
  id: string;
  /** Short: it goes on one or two lines. */
  title: string;
  /** What's new, a line each (three at most). Characters have no name in the game: don't name them. */
  text: readonly string[];
}

export const WEEKLY: WeeklyNews = {
  id: "2026-12-24",
  title: "Novedades",
  text: ["Gorrito navideño de regalo: ponételo hasta Reyes (en Tus cosas) y te queda.", "5 gatos nuevos para elegir.", "Caídas con física, y modo foto con filtro Reflex."],
};

/**
 * The park's fixed meet-ups, Buenos Aires time (weekday 0 = Sunday, 24 h clock): on the board by the
 * entrance, hanging from the stairs' railing (lib/sesh-board.ts) and in the list of who's online. Empty: there's no board.
 */
export const SESH_TIMES: readonly { weekday: number; hour: number; minute?: number }[] = [
  { weekday: 3, hour: 19 },
  { weekday: 6, hour: 12 },
];

const AR_OFFSET_MS = 3 * 3_600_000;
const DAY_MS = 86_400_000;
/** A meet-up counts as going on for this long. */
const LASTS_MS = 2 * 3_600_000;
const DAYS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

const hourOf = (t: { hour: number; minute?: number }) => `${t.hour}${t.minute ? `:${String(t.minute).padStart(2, "0")}` : ""} h`;
/** A meet-up in short, for the board: "mié 19 h". */
export const seshDay = (t: (typeof SESH_TIMES)[number]): string => `${DAYS[t.weekday]!.slice(0, 3)} ${hourOf(t)}`;
/** All of them, in words: "miércoles 19 h y sábado 12 h". */
export function seshDays(times = SESH_TIMES): string {
  const all = times.map((t) => `${DAYS[t.weekday]} ${hourOf(t)}`);
  return all.length > 1 ? `${all.slice(0, -1).join(", ")} y ${all.at(-1)}` : (all[0] ?? "");
}

/** The next meet-up, said for the player ("hoy 21:00", "el viernes 21:00", "ahora"), or null when there's none. */
export function nextSesh(now = Date.now(), times = SESH_TIMES): string | null {
  // (Buenos Aires' clock, read as if it were UTC)
  const local = now - AR_OFFSET_MS;
  const today = Math.floor(local / DAY_MS) * DAY_MS;
  const weekday = new Date(local).getUTCDay();
  let best: { at: number; days: number; weekday: number; hour: number; minute: number } | null = null;
  for (const t of times) {
    const minute = t.minute ?? 0;
    let days = (t.weekday - weekday + 7) % 7;
    let at = today + days * DAY_MS + t.hour * 3_600_000 + minute * 60_000;
    if (at + LASTS_MS <= local) {
      days += 7;
      at += 7 * DAY_MS;
    }
    if (!best || at < best.at) best = { at, days, weekday: t.weekday, hour: t.hour, minute };
  }
  if (!best) return null;
  if (best.at <= local) return "ahora";
  const time = `${best.hour}:${String(best.minute).padStart(2, "0")}`;
  return best.days === 0 ? `hoy ${time}` : best.days === 1 ? `mañana ${time}` : `el ${DAYS[best.weekday]} ${time}`;
}
