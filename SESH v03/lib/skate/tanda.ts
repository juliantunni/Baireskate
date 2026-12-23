import { track } from "../metrics";
import { hud } from "./hud-store";

/**
 * "Tanda": two minutes against the clock, only if you ask for it (the pause menu, or Compes). Free skating
 * has no clock. At the bell a combo still going may be finished; then the results (phase "over"), and
 * from there another one or on skating, right where you are.
 */
export const TANDA_S = 120;
/** At most this long after the bell for the combo in progress. */
export const OVERTIME_S = 6;
const BEST = "sesh-tanda-best"; // (lib/account.ts too: another player on this device)

export interface TandaResult {
  points: number;
  /** Your record before this one (0: the first), and whether this beats it. */
  before: number;
  record: boolean;
  combos: number;
  bestCombo: { names: readonly string[]; points: number } | null;
}
export interface TandaView {
  /** Whole seconds left (null: no tanda on). 0: the bell rang, finishing the combo. */
  left: number | null;
  points: number;
  result: TandaResult | null;
}

const IDLE: TandaView = { left: null, points: 0, result: null };

class Tanda {
  private view: TandaView = IDLE;
  private time = 0;
  private bank = 0;
  private combos = 0;
  private best: TandaResult["bestCombo"] = null;
  /** The engine drops whatever line was going when it starts. */
  private fresh = false;
  private listeners = new Set<() => void>();

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  get = (): TandaView => this.view;
  get on(): boolean {
    return this.view.left !== null;
  }

  private set(patch: Partial<TandaView>): void {
    this.view = { ...this.view, ...patch };
    this.listeners.forEach((l) => l());
  }

  start(): void {
    this.time = 0;
    this.combos = 0;
    this.best = null;
    this.fresh = true;
    this.bank = hud.getSnapshot().banked?.id ?? 0;
    this.set({ left: TANDA_S, points: 0, result: null });
    hud.update({ phase: "playing" });
  }

  /** Called off (a restart, the menu, a competition, a ghost). */
  cancel(): void {
    if (this.view !== IDLE) {
      this.view = IDLE;
      this.listeners.forEach((l) => l());
    }
  }

  /** On skating after the results. */
  leave(): void {
    this.cancel();
    if (hud.getSnapshot().phase === "over") hud.update({ phase: "playing" });
  }

  takeFresh(): boolean {
    const value = this.fresh;
    this.fresh = false;
    return value;
  }

  /** Every frame you're skating (the pause and the photo stop the clock). */
  tick(dt: number): void {
    if (this.view.left === null) return;
    const { banked, combo } = hud.getSnapshot();
    if (banked && banked.id !== this.bank) {
      this.bank = banked.id;
      this.combos += 1;
      if (banked.points > (this.best?.points ?? 0)) this.best = { names: banked.names, points: banked.points };
      this.set({ points: this.view.points + banked.points });
    }
    this.time += dt;
    if (this.time >= TANDA_S && (!combo || this.time >= TANDA_S + OVERTIME_S)) return this.end();
    const left = Math.max(0, Math.ceil(TANDA_S - this.time));
    if (left !== this.view.left) this.set({ left });
  }

  private end(): void {
    const { points } = this.view;
    let before = 0;
    try {
      before = Math.max(0, Number(localStorage.getItem(BEST)) || 0);
      if (points > before) localStorage.setItem(BEST, String(points));
    } catch {
      // No storage: no record kept.
    }
    track("tanda", { points });
    this.set({ left: null, result: { points, before, record: points > before, combos: this.combos, bestCombo: this.best } });
    hud.update({ phase: "over" });
  }
}

export const tanda = new Tanda();
