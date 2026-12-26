/** The entrepiso: up its stairs on foot, riding on top, under the stairs and the deck, and nothing you get stuck in. */
import { controls } from "../lib/skate/input";
import { SkaterSim } from "../lib/skate/physics";
import { ENTREPISOS, ceilingAt, deckAt, floorAt, heightAt } from "../lib/skate/world";

let failed = 0;
const check = (ok: boolean, what: string) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) failed += 1;
};
const DT = 1 / 120;
const e = ENTREPISOS[0]!;
const deck = e.floor;
const flight = e.stairs.find((d) => d.id === "flight")!;
const steps = e.stairs.find((d) => d.id === "steps")!;
const sim = new SkaterSim();
const s = sim.s;
const put = (x: number, y: number, z: number, heading: number, speed = 0) => {
  sim.reset();
  controls.releaseAll();
  Object.assign(s, { x, y, z, heading, vx: Math.cos(heading) * speed, vy: Math.sin(heading) * speed, vz: 0 });
};
const mode = (): string => s.mode;
const run = (seconds: number, each?: () => void) => {
  for (let t = 0; t < seconds; t += DT) {
    sim.step(DT, true);
    each?.();
  }
};
/** On foot toward (x, y), until there or out of time. */
const walkTo = (x: number, y: number, seconds = 6): boolean => {
  for (let t = 0; t < seconds; t += DT) {
    if (Math.hypot(x - s.x, y - s.y) < 2) return true;
    s.heading = Math.atan2(y - s.y, x - s.x);
    controls.setStick(0, -1);
    sim.step(DT, true);
  }
  return false;
};
const mid = (a: number, b: number) => (a + b) / 2;
const stepsY = mid(steps.y0, steps.y1);
const flightY = mid(flight.y0, flight.y1);

// On foot: up the steps, round on the block, up the flight and along the deck.
put(steps.x0 - 12, stepsY, 0, 0);
controls.toggleFoot();
run(0.1);
check(walkTo(steps.x1 + 12, stepsY) && Math.abs(s.z - steps.h1) < 0.1, `up the steps onto the block (z ${s.z.toFixed(1)})`);
check(walkTo(steps.x1 + 12, flightY) && walkTo(deck.x1 - 8, flightY) && Math.abs(s.z - deck.h0) < 0.1, `up the flight to the deck (z ${s.z.toFixed(1)})`);
check(walkTo(mid(deck.x0, deck.x1), mid(deck.y0, deck.y1)) && Math.abs(s.z - deck.h0) < 0.1, "along the deck");
for (const [x, y, what] of [[mid(deck.x0, deck.x1), deck.y0 - 20, "a truss"], [mid(deck.x0, deck.x1), deck.y1 + 20, "the other truss"], [deck.x0 - 20, mid(deck.y0, deck.y1), "the end railing"], [deck.x1 + 20, deck.y1 - 30, "the railing by the stairs"]] as const) {
  walkTo(mid(deck.x0, deck.x1), mid(deck.y0, deck.y1));
  check(!walkTo(x, y, 3) && s.z > deck.h0 - 0.1, `${what} holds you up there`);
}
walkTo(mid(deck.x0, deck.x1), mid(deck.y0, deck.y1));
check(walkTo(deck.x1 - 8, flightY) && walkTo(steps.x1 + 12, flightY) && walkTo(steps.x1 + 12, stepsY) && walkTo(steps.x0 - 12, stepsY) && s.z < 0.1, "and back down the same way");

// On the board up there: it rolls on, turns nothing of the pool under it into a slope, and down the stairs.
put(deck.x1 - 60, mid(deck.y0, deck.y1), deck.h0, Math.PI, 60);
run(0.8);
check(mode() === "ride" && Math.abs(s.z - deck.h0) < 0.1 && Math.abs(s.y - mid(deck.y0, deck.y1)) < 0.5, `rolls along the deck (${mode()} z ${s.z.toFixed(1)})`);
put(deck.x1 - 60, mid(deck.y0, deck.y1), deck.h0, Math.PI, 60);
s.mode = "air";
s.vz = 90;
run(1.5);
check(mode() === "ride" && Math.abs(s.z - deck.h0) < 0.1, `an air up there lands on the deck (${mode()} z ${s.z.toFixed(1)})`);
put(deck.x1 - 6, flightY, deck.h0, 0, 40);
let low = Infinity;
run(1.2, () => (low = Math.min(low, s.z)));
check(low >= flight.h1 - 0.1 && low < flight.h1 + 0.5, `rides down the flight onto the block (${low.toFixed(1)})`);

// Under the stairs, both ways, and under the deck.
const gap = mid(deck.x1, steps.x0);
for (const [y, heading] of [[flight.y0 - 30, Math.PI / 2], [steps.y1 + 25, -Math.PI / 2]] as const) {
  for (const speed of [40, 98, 148]) {
    put(gap, y, 0, heading, speed);
    let top = 0;
    run(3, () => {
      if (s.y > flight.y0 - 30 && s.y < steps.y1 + 30) top = Math.max(top, s.z);
    });
    const through = heading > 0 ? s.y > flight.y1 + 10 : s.y < flight.y0 - 10;
    check(through && top < 0.1, `under the stairs at ${speed} ${heading > 0 ? "down" : "up"} the map (y ${s.y.toFixed(0)}, z ${top.toFixed(1)})`);
  }
}
{
  // Jumping under them: your head stops against the steps, you don't come out on top.
  put(gap, flightY, 0, 0);
  Object.assign(s, { mode: "air", vz: 140 });
  let over = -Infinity;
  run(1, () => (over = Math.max(over, s.z - ceilingAt(s.x, s.y, s.z))));
  check(over > -1 && over < 0.1 && deckAt(s.x, s.y, s.z) === null, `an ollie under the stairs keeps under them (${over.toFixed(1)})`);
}
put(deck.x1 - 50, deck.y0 - 25, 0, Math.PI / 2, 98);
run(0.8);
check(s.z < 1 && s.y > deck.y0 + 20, `in under the deck from the side (y ${s.y.toFixed(0)}, z ${s.z.toFixed(1)})`);

// From everywhere round it, at speed, riding and in the air: never inside the steel, never through the floor, never stuck.
let bad = 0;
let stuck = 0;
let n = 0;
for (let x = deck.x1 - 30; x <= 1250; x += 8) {
  for (const y of [flight.y0 - 24, steps.y1 + 24, stepsY]) {
    for (let a = 0; a < 8; a++) {
      for (const vz of [0, 110]) {
        if (heightAt(x, y) > 0.1 || ceilingAt(x, y, 0) < 0) continue;
        n += 1;
        put(x, y, heightAt(x, y), (a * Math.PI) / 4, 110);
        if (vz) Object.assign(s, { mode: "air", vz });
        run(1.2, () => {
          if (!Number.isFinite(s.x + s.y + s.z) || s.z < floorAt(s.x, s.y, s.z) - 0.6 || (mode() !== "bail" && s.z > ceilingAt(s.x, s.y, s.z) + 0.6)) bad += 1;
        });
        // Whatever happened, on foot there's a way on from there.
        const from = { x: s.x, y: s.y };
        let moved = 0;
        for (let k = 0; k < 4 && moved < 5; k++) {
          run(0.6);
          s.mode = "ride";
          s.onFoot = true;
          Object.assign(s, { x: from.x, y: from.y, heading: (k * Math.PI) / 2, vx: 0, vy: 0 });
          controls.setStick(0, -1);
          run(0.3);
          moved = Math.max(moved, Math.hypot(s.x - from.x, s.y - from.y));
        }
        if (moved < 5) stuck += 1;
      }
    }
  }
}
check(bad === 0, `${n} runs at it from all round: never inside it (${bad})`);
check(stuck === 0, `nor stuck (${stuck})`);

console.log(failed ? `${failed} failed` : "entrepiso-check: all passed");
process.exit(failed ? 1 : 0);
