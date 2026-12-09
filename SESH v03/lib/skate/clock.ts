import { prefs, type TimeOfDay } from "./prefs";

/**
 * The park's light follows the time where you are: morning, sunset or night,
 * asked of the server (/api/clock: your country's time zone from your
 * connection, its clock), again every few minutes. A moderator can set it by
 * hand (until the page reloads).
 */
const EVERY_MS = 5 * 60_000;

/** 06:00–17:59 morning, 18:00–20:29 sunset, 20:30–05:59 night. */
export function timeOfDay(hour: number, minute: number): TimeOfDay {
  const m = hour * 60 + minute;
  if (m >= 6 * 60 && m < 18 * 60) return "manana";
  if (m >= 18 * 60 && m < 20 * 60 + 30) return "atardecer";
  return "noche";
}

class ParkClock {
  private manual: TimeOfDay | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private listeners = new Set<() => void>();

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  /** Set by hand (a moderator), or null: following the clock. */
  getManual = (): TimeOfDay | null => this.manual;

  start(): void {
    if (this.timer || typeof window === "undefined") return;
    void this.ask();
    this.timer = setInterval(() => void this.ask(), EVERY_MS);
  }

  private async ask(): Promise<void> {
    if (this.manual) return;
    try {
      const res = await fetch("/api/clock", { cache: "no-store" });
      if (!res.ok) return;
      const { hour, minute } = (await res.json()) as { hour: number; minute: number };
      if (!this.manual && Number.isFinite(hour)) this.apply(timeOfDay(hour, minute || 0));
    } catch {
      // Offline: the light stays as it is.
    }
  }

  private apply(time: TimeOfDay): void {
    if (prefs.get().time !== time) prefs.set({ time });
  }

  /** A moderator's pick (null: back to the clock). */
  setManual(time: TimeOfDay | null): void {
    this.manual = time;
    if (time) this.apply(time);
    else void this.ask();
    for (const l of this.listeners) l();
  }
}

export const parkClock = new ParkClock();
