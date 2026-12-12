/**
 * The server's count of a line (lib/skate/line.ts) against the combo tracker,
 * and what it refuses: `npx tsx scripts/line-check.ts`.
 */
import assert from "node:assert/strict";
import { hud } from "../lib/skate/hud-store";
import { ComboTracker } from "../lib/skate/score";
import { scoreLine, type LineReport } from "../lib/skate/line";
import { TRICKS, airCombo, inNollieStance, spinCombo, type TrickDef } from "../lib/skate/tricks";
import { applyProfileOp } from "../lib/server/park-rules";
import type { SkateEvent } from "../lib/skate/physics";

const STEP = 1 / 120;
let failures = 0;
const check = (label: string, fn: () => void) => {
  try {
    fn();
    console.log(`  ok   ${label}`);
  } catch (error) {
    failures += 1;
    console.log(`  FAIL ${label}\n       ${(error as Error).message.split("\n").join("\n       ")}`);
  }
};
const trick = (def: TrickDef, prefix = "", points = def.points): SkateEvent => ({ type: "trick", trick: { ...def, name: `${prefix}${def.name}`, points } });
const land = (spin: { name: string; points: number } | null = null): SkateEvent => ({ type: "land", hard: false, spin });
const ride = (c: ComboTracker, seconds: number, mode: "ride" | "grind" | "air" = "ride") => {
  for (let t = 0; t < seconds - 1e-9; t += STEP) c.tick(STEP, mode);
};

/** A real line through the tracker: flips, a spin, a grind, a manual, a grab and repeats. */
function bankedLine() {
  const c = new ComboTracker();
  c.reset();
  c.handle(trick(TRICKS.kickflip));
  ride(c, 0.4, "air");
  c.handle(land({ name: "FS 360", points: 450 }));
  ride(c, 0.2);
  c.handle({ type: "grindStart", name: "Switch FS 50-50 Grind", style: "grind", kind: "rail" });
  ride(c, 1.7, "grind");
  c.handle({ type: "grindEnd" } as SkateEvent);
  c.handle(trick(TRICKS.tre_flip, "Fakie ", Math.round(650 * 1.15)));
  c.handle({ type: "grabStart", name: "Indy" });
  ride(c, 0.6, "air");
  c.handle({ type: "grabEnd" } as SkateEvent);
  c.handle(land());
  c.handle({ type: "manualStart", name: "Manual" });
  ride(c, 2.2);
  c.handle({ type: "manualEnd" } as SkateEvent);
  c.handle(trick(TRICKS.kickflip));
  ride(c, 0.4, "air");
  c.handle(land());
  ride(c, 1);
  return hud.getSnapshot().banked!;
}

console.log("The server counts what the game counted");
check("same points as the tracker", () => {
  const b = bankedLine();
  assert.ok(b.line, "the banked line carries its report");
  const server = scoreLine(JSON.parse(JSON.stringify(b.line)));
  assert.ok(Math.abs(server.points - b.points) <= server.multiplier, `server ${server.points} vs game ${b.points}`);
  assert.equal(server.multiplier, b.multiplier);
});

check("every trick the game can do, in every stance, is accepted at its real points", () => {
  const defs = Object.values(TRICKS).flatMap((d) => [d, inNollieStance(d)]);
  for (const d of defs) {
    for (const [prefix, x] of [["", 1], ["Fakie ", 1.15], ["Switch ", 1.25], ["Switch Fakie ", 1.25 * 1.15]] as const) {
      const p = Math.round(Math.round(d.points * (prefix.includes("Fakie") ? 1.15 : 1)) * (prefix.startsWith("Switch") ? 1.25 : 1)) || Math.round(d.points * x);
      assert.doesNotThrow(() => scoreLine({ pieces: [{ n: `${prefix}${d.name}`, p }], s: 0.5 }), `${prefix}${d.name} ${p}`);
    }
  }
  for (const n of ["Air", "FS 900", "BS 540", "Wallride", "Wallie", "Switch BS Feeble Grind", "Switch Invert", "Rock and Roll", "Switch Nose Manual", "Benihana"]) {
    assert.doesNotThrow(() => scoreLine({ pieces: [{ n, p: n === "FS 900" ? 2720 : 100 }], s: 0.5 }), n);
  }
});

console.log("Forged lines are refused");
const good = (): LineReport => JSON.parse(JSON.stringify(bankedLine().line));
const refused = (label: string, edit: (r: LineReport) => unknown) =>
  check(label, () => {
    const r = good();
    edit(r);
    assert.throws(() => scoreLine(r));
  });
refused("a trick that doesn't exist", (r) => r.pieces.push({ n: "Mega Flip 9000", p: 100 }));
refused("a kickflip worth 5000", (r) => (r.pieces[0]!.p = 5000));
refused("a grind held a minute", (r) => (r.pieces.find((p) => p.h)!.h = 60));
refused("holds longer than the line", (r) => (r.s = 0.5));
refused("a flip that says it was held", (r) => (r.pieces[0]!.h = 3));
refused("hundreds of pieces", (r) => {
  for (let i = 0; i < 100; i++) r.pieces.push({ n: "Ollie", p: 100 });
});
refused("not a line at all", (r) => ((r as unknown as { pieces: unknown }).pieces = "x"));
check("inventing names can't pump the multiplier (only real families count)", () => {
  const r = good();
  const before = scoreLine(r).multiplier;
  r.pieces.push({ n: "Switch Fakie Kickflip", p: 300 });
  assert.equal(scoreLine(r).multiplier, before);
});

console.log("On the profile");
const op = (line: unknown, points = 999_999) => ({ op: "combo" as const, player: "p-test1234", points, line: line as LineReport, session: "s1" });
check("the server's points win over what the game says", () => {
  const o = op(good());
  const { profile } = applyProfileOp(undefined, o);
  assert.ok(o.points < 999_999 && o.points > 0);
  assert.equal(profile.bestCombo, o.points);
});
check("a game without the line earns nothing", () => {
  const o = op(undefined);
  const { profile, reply } = applyProfileOp(undefined, o);
  assert.equal(o.points, 0);
  assert.equal(profile.bestCombo, 0);
  assert.equal(reply.coins, 0);
});
check("two long lines a second apart: the second is refused", () => {
  const first = applyProfileOp(undefined, op(good())).profile;
  const long = good();
  long.s = 60;
  assert.throws(() => applyProfileOp(first, op(long)));
});

console.log("Combined tricks");
const fakie = (d: TrickDef): TrickDef => ({ ...d, name: `Fakie ${d.name}`, points: Math.round(d.points * 1.15) });
check("spin + flip, spin + ollie, half and full cabs", () => {
  assert.equal(spinCombo(TRICKS.kickflip, { name: "FS 180", points: 200 })?.name, "FS 180 Kickflip");
  assert.equal(spinCombo(TRICKS.ollie, { name: "BS 360", points: 450 })?.name, "BS 360");
  assert.equal(spinCombo(fakie(TRICKS.ollie), { name: "BS 180", points: 200 })?.name, "Half Cab");
  assert.equal(spinCombo(fakie(TRICKS.kickflip), { name: "BS 180", points: 200 })?.name, "Half Cab Kickflip");
  assert.equal(spinCombo(fakie(TRICKS.heelflip), { name: "BS 360", points: 450 })?.name, "Full Cab Heelflip");
  assert.equal(spinCombo(fakie(TRICKS.kickflip), { name: "FS 180", points: 200 })?.name, "Fakie FS 180 Kickflip");
  assert.equal(spinCombo(TRICKS.nollie_kickflip, { name: "FS 180", points: 200 })?.name, "Nollie FS 180 Kickflip");
  assert.equal(spinCombo(TRICKS.kickflip, { name: "Air", points: 220 }), null);
  {
    const shove = airCombo(TRICKS.pop_shuvit, TRICKS.pop_shuvit)!.def;
    assert.equal(spinCombo(shove, { name: "BS 180", points: 200 })?.name, "Bigspin");
    const fsShove = airCombo(TRICKS.fs_shuvit, TRICKS.fs_shuvit)!.def;
    assert.equal(spinCombo(fsShove, { name: "FS 180", points: 200 })?.name, "FS Bigspin");
    assert.equal(spinCombo(fakie(shove), { name: "BS 180", points: 200 })?.name, "Fakie Bigspin");
    assert.equal(spinCombo(shove, { name: "FS 180", points: 200 }), null);
  }
});
check("late flicks and doubles", () => {
  assert.equal(airCombo(TRICKS.ollie, TRICKS.pop_shuvit)?.def.name, "Late Shove-it");
  assert.equal(airCombo(TRICKS.ollie, TRICKS.kickflip)?.def.name, "Late Kickflip");
  assert.equal(airCombo(TRICKS.nollie, TRICKS.fs_shuvit)?.def.name, "Late FS Shove-it");
  const shove = airCombo(TRICKS.pop_shuvit, TRICKS.pop_shuvit);
  assert.equal(shove?.def.name, "360 Shove-it");
  assert.equal(shove?.replaces, true);
  assert.equal(airCombo(TRICKS.kickflip, TRICKS.kickflip)?.def.name, "Double Kickflip");
  assert.equal(airCombo(TRICKS.kickflip, TRICKS.heelflip), null);
});
check("the tracker merges them and the server takes them", () => {
  const c = new ComboTracker();
  c.reset();
  // Kickflip landed FS 180: one piece.
  c.handle(trick(TRICKS.kickflip));
  ride(c, 0.4, "air");
  const fs = spinCombo(TRICKS.kickflip, { name: "FS 180", points: 200 })!;
  c.handle(land({ ...fs, replaces: true } as never));
  ride(c, 0.3);
  // Two shuvits in one air: one 360 Shove-it. Then a Half Cab Kickflip.
  c.handle(trick(TRICKS.pop_shuvit));
  ride(c, 0.4, "air");
  const s360 = airCombo(TRICKS.pop_shuvit, TRICKS.pop_shuvit)!;
  c.handle({ type: "trick", trick: s360.def, replaces: true });
  ride(c, 0.3, "air");
  c.handle(land());
  ride(c, 0.3);
  const hc = fakie(TRICKS.kickflip);
  c.handle(trick(hc, "", hc.points));
  ride(c, 0.4, "air");
  c.handle(land({ ...spinCombo(hc, { name: "BS 180", points: 200 })!, replaces: true } as never));
  ride(c, 1.5);
  const b = hud.getSnapshot().banked!;
  assert.deepEqual(b.line!.pieces.map((p) => p.n), ["FS 180 Kickflip", "360 Shove-it", "Half Cab Kickflip"]);
  const server = scoreLine(JSON.parse(JSON.stringify(b.line)));
  assert.ok(Math.abs(server.points - b.points) <= server.multiplier, `server ${server.points} vs game ${b.points}`);
  assert.equal(server.multiplier, 3);
});

check("every combination at its real points (all stances, the biggest spins) is accepted", () => {
  const bases = Object.values(TRICKS).flatMap((d) => [d, inNollieStance(d), fakie(d), fakie(inNollieStance(d))]);
  for (const d of bases) {
    for (const [deg, pts] of [["180", 200], ["360", 570], ["900", 2720]] as const) {
      for (const side of ["FS", "BS"]) {
        const c = spinCombo(d, { name: `${side} ${deg}`, points: pts });
        if (c) assert.doesNotThrow(() => scoreLine({ pieces: [{ n: c.name, p: c.points }], s: 1 }), `${c.name} ${c.points}`);
      }
    }
    for (const e of Object.values(TRICKS)) {
      const a = airCombo(d, { ...e, name: d.name.replace(/[^ ]+$/, "") + e.name });
      const b = airCombo(d, e);
      for (const c of [a, b]) if (c) assert.doesNotThrow(() => scoreLine({ pieces: [{ n: c.def.name, p: c.def.points }], s: 1 }), `${c.def.name} ${c.def.points}`);
    }
  }
});

if (failures) {
  console.log(`\n${failures} failed`);
  process.exit(1);
}
console.log("\nall ok");
