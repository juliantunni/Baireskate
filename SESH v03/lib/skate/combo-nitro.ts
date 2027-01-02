import { chill } from "./chill";
import { PHYS } from "./constants";
import type { SkaterSim } from "./physics";

/** From this many tricks within NITRO_WINDOW_S, and only rolling at NITRO_MIN_SPEED or more. */
const NITRO_TRICKS = 3;
const NITRO_WINDOW_S = 5;
const NITRO_MIN_SPEED = 20;

/**
 * The combo's nitro, the game's core (Julián, 23-dic; races too, no nitro bar): every trick added to a combo
 * speeds you up a little more, up to the top speed; landing the combo gives the last boost.
 * It gets going only from the 3rd trick within 5 s, already rolling (an ollie standing still doesn't
 * move you), and never in a S.K.A.T.E (Julián, 23-dic) or in "modo chill".
 */
export class ComboNitro {
  /** The last landed combo's kick: when (elapsed s) and how strong, for the shake and the speed lines. */
  boost = { at: -10, k: 0 };
  private tricks = 0;
  /** When the recent tricks were landed in the combo (elapsed s). */
  private times: number[] = [];
  /** This combo's nitro got going (so landing it gives the last boost). */
  private on = false;

  constructor(
    private readonly sim: SkaterSim,
    private readonly now: () => number,
    /** No nitro now (a S.K.A.T.E). */
    private readonly off: () => boolean = () => false,
  ) {}

  private rolling(): boolean {
    return Math.hypot(this.sim.s.vx, this.sim.s.vy) >= NITRO_MIN_SPEED;
  }

  /** The combo has this many tricks now (0: none going). */
  combo(n: number): void {
    if (n === 0 && this.tricks > 0) {
      this.times = [];
      this.on = false;
    }
    if (n > this.tricks && this.sim.s.mode !== "bail") {
      const now = this.now();
      this.times = [...this.times.filter((t) => now - t <= NITRO_WINDOW_S), now];
      if (this.times.length >= NITRO_TRICKS && this.rolling() && !this.off() && !chill.on()) {
        this.on = true;
        this.sim.comboBoost(1.2, PHYS.comboTrickBoost, 90);
      }
    }
    this.tricks = n;
  }

  /** A combo banked: its last boost, and how strong it was (0 to 1); null if it had no nitro going. */
  landed(points: number): number | null {
    if (this.sim.s.mode === "bail" || points <= 0 || !this.on || chill.on()) return null;
    this.on = false;
    if (this.off() || !this.rolling()) return null;
    // (barely anything for a small one; only a combo of 180.000 or more takes you all the way to 200)
    const k = Math.min(1, Math.max(0, Math.log10(points / 300) / Math.log10(PHYS.comboFull / 300)));
    this.sim.comboBoost(0.9, (PHYS.comboTopSpeed - PHYS.pushTopSpeed) * k * k, 60 + 120 * k, PHYS.comboTopSpeed);
    this.boost = { at: this.now(), k };
    return k;
  }
}
