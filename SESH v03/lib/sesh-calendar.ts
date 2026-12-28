import { SESH_LASTS_MS, nextSeshAt } from "./weekly";

/** The next meet-up in the player's own calendar, with a reminder: as a file (iPhone) or Google Calendar's page (the rest). */
const TITLE = "Sesh en el park";
const LINK = "https://seshplay.com/?src=agenda";
const DETAILS = `Nos juntamos a patinar todos a la misma hora. Entrá acá: ${LINK}`;
/** How long before the reminder rings (minutes). */
const REMIND_MIN = 15;

/** 20261230T220000Z */
const stamp = (at: number) => new Date(at).toISOString().replace(/[-:]|\.\d{3}/g, "");

export function seshIcs(now = Date.now()): string | null {
  const at = nextSeshAt(now);
  if (at === null) return null;
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//SESH//Sesh Play//ES",
    "BEGIN:VEVENT",
    `UID:sesh-${stamp(at)}@seshplay.com`,
    `DTSTAMP:${stamp(now)}`,
    `DTSTART:${stamp(at)}`,
    `DTEND:${stamp(at + SESH_LASTS_MS)}`,
    `SUMMARY:${TITLE}`,
    `DESCRIPTION:${DETAILS}`,
    `URL:${LINK}`,
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    `DESCRIPTION:${TITLE}`,
    `TRIGGER:-PT${REMIND_MIN}M`,
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");
}

export function seshGoogleUrl(now = Date.now()): string | null {
  const at = nextSeshAt(now);
  if (at === null) return null;
  const params = new URLSearchParams({ action: "TEMPLATE", text: TITLE, dates: `${stamp(at)}/${stamp(at + SESH_LASTS_MS)}`, details: DETAILS });
  return `https://calendar.google.com/calendar/render?${params}`;
}

/** Opens it for this device. (Instagram's own browser doesn't open files: Google's page there too.) */
export function addSeshToCalendar(): void {
  const ua = navigator.userAgent;
  const apple = /iPhone|iPad|iPod/i.test(ua) && !/Instagram|FBAN|FBAV/i.test(ua);
  const url = apple ? "/sesh.ics" : seshGoogleUrl();
  if (url) window.open(url, "_blank", "noopener");
}
