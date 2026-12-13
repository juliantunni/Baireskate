import type { MonthlyTop } from "./types";

/**
 * The monthly ranking, as the server has it (/api/park?top=month): this month's top 10 with their
 * prizes, and last month's champion, whose crown shows by their name (over their head, in the online
 * list). Fetched once when asked and again every few minutes.
 */
const EVERY_MS = 5 * 60_000;

class Champion {
  private data: MonthlyTop | null = null;
  private failed = false;
  private listeners = new Set<() => void>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private loading = false;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    this.start();
    return () => this.listeners.delete(listener);
  };
  get = (): MonthlyTop | null => this.data;
  error = (): boolean => this.failed;

  /** The reigning champion's public tag (empty: nobody yet). */
  tag(): string {
    this.start();
    return this.data?.champion?.tag ?? "";
  }

  start(): void {
    if (this.timer || typeof window === "undefined") return;
    void this.load();
    this.timer = setInterval(() => void this.load(), EVERY_MS);
  }

  async load(): Promise<void> {
    if (this.loading) return;
    this.loading = true;
    try {
      const res = await fetch("/api/park?top=month", { cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      this.data = (await res.json()) as MonthlyTop;
      this.failed = false;
    } catch {
      this.failed = true;
    } finally {
      this.loading = false;
      this.listeners.forEach((l) => l());
    }
  }
}

export const champion = new Champion();

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
/** "2026-11" → "noviembre 2026". */
export function monthName(month: string): string {
  const [y, m] = month.split("-");
  return `${MONTHS[Number(m) - 1] ?? month} ${y ?? ""}`.trim();
}
