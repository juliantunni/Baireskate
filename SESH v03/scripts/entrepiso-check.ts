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

// The mini ramp at the far end.
const [ma, mb] = e.ramps!;
const mx = mid(ma!.x0, ma!.x1);
const my = mid(ma!.y1, mb!.y0);
const lip = ma!.h;
{
  // Dropped in from one coping: over to the other side and back again, up on the wood all along.
  put(mx, mb!.y1 - mb!.deck - 3, lip, -Math.PI / 2, 60);
  s.z = floorAt(s.x, s.y, lip + 2);
  let sides = 0;
  let last = 1;
  let lowest = Infinity;
  let highest = 0;
  run(6, () => {
    lowest = Math.min(lowest, s.z);
    highest = Math.max(highest, s.z);
    const side = s.y < ma!.y1 - 4 ? -1 : s.y > mb!.y0 + 4 ? 1 : last;
    if (side !== last) sides += 1;
    last = side;
  });
  check(sides >= 2 && lowest > deck.h0 - 0.1 && mode() !== "bail", `goes back and forth (${sides} sides, z ${lowest.toFixed(1)} to ${highest.toFixed(1)}, ${mode()})`);
}
for (const speed of [80, 115, 154, 162]) {
  // Straight at it: an air off the coping, back into the ramp, under the highway's beams.
  put(mx, my, deck.h0, Math.PI / 2, speed);
  let top = 0;
  let aired = false;
  run(2.5, () => {
    top = Math.max(top, s.z);
    aired ||= mode() === "air";
  });
  check(s.z > deck.h0 - 0.1 && top < 107 - 15 && (speed < 100 || aired), `at ${speed}: up to ${(top - lip).toFixed(1)} over the coping, back in (${mode()})`);
}
{
  // Its coping: square to it with the grind held, a stall; at an angle, a grind along it.
  for (const [heading, what] of [[Math.PI / 2, "stall"], [Math.PI / 2 - 0.45, "grind"]] as const) {
    put(ma!.x0 + 8, my + 10, deck.h0, heading, 115);
    controls.keyDown("PadGrind");
    let got = "";
    let z = 0;
    run(1.2, () => {
      if (!got && s.grind) {
        got = `${s.grind.line.id} ${s.grind.style}`;
        z = s.z;
      }
    });
    controls.keyUp("PadGrind");
    check(got.startsWith("mini-ramp-b-coping") && got.endsWith("stall") === (what === "stall") && Math.abs(z - lip) < 1, `a ${what} on its coping (${got || "nothing"})`);
  }
  // Stick forward at the lip: out onto the platform.
  put(mx, my, deck.h0, Math.PI / 2, 90);
  controls.setStick(0, -1);
  let platform = false;
  run(1.5, () => (platform ||= mode() === "ride" && Math.abs(s.z - lip) < 0.1 && s.y > mb!.y1 - mb!.deck));
  check(platform, "flies out onto its platform");
}
{
  // On foot or on the board, its side is a wall from the deck; its flat is a way in.
  put(ma!.x1 + 15, ma!.y0 + 10, deck.h0, Math.PI, 60);
  run(1);
  check(s.x > ma!.x1 && s.z < deck.h0 + 0.1, "its side holds you out");
  put(ma!.x1 + 15, my, deck.h0, Math.PI, 60);
  run(0.6);
  check(s.x < ma!.x1 && Math.abs(s.z - deck.h0) < 0.1, "you roll in along its flat");
}
{
  // Under it the ground is as it was.
  let same = true;
  for (let x = ma!.x0; x < ma!.x1; x += 4) for (let y = ma!.y0; y < mb!.y1; y += 4) if (floorAt(x, y, heightAt(x, y)) !== heightAt(x, y) || (heightAt(x, y) > 1 && heightAt(x, y) < 30)) same = false;
  check(same, "nothing of it on the ground underneath");
  put(mx, deck.y0 - 15, heightAt(mx, deck.y0 - 15), Math.PI / 2, 98);
  let top = -Infinity;
  run(1, () => (top = Math.max(top, s.z)));
  check(top < 5 && s.y > deck.y0 + 15, `riding by under it (y ${s.y.toFixed(0)}, z ${top.toFixed(1)})`);
}
{
  let off = 0;
  let through = 0;
  let n2 = 0;
  let where = "";
  for (let x = deck.x0 + 6; x < deck.x1 - 6; x += 12) {
    for (const y of [my, my - 18, my + 18]) {
      for (let a = 0; a < 12; a++) {
        n2 += 1;
        put(x, y, deck.h0, (a * Math.PI) / 6 + 0.1, 115);
        let under = false;
        run(2, () => {
          if (s.z < floorAt(s.x, s.y, s.z) - 0.6) through += 1;
          const on = s.x > deck.x0 && s.x < deck.x1 && s.y > deck.y0 && s.y < deck.y1;
          if (on && s.z < deck.h0 - 1) under = true;
          if (!on && !(s.x >= deck.x1 && s.y < steps.y1 + 1)) under = true;
        });
        if (under) {
          off += 1;
          where = `x${x} y${y.toFixed(0)} a${a} -> ${s.x.toFixed(0)},${s.y.toFixed(0)},${s.z.toFixed(0)}`;
        }
      }
    }
  }
  check(off === 0 && through === 0, `${n2} runs all over the deck: nobody falls off or through it (${off}, ${through}) ${where}`);
}

console.log(failed ? `${failed} failed` : "entrepiso-check: all passed");
process.exit(failed ? 1 : 0);
