/**
 * The server's count of a line (lib/skate/line.ts) against the combo tracker,
 * and what it refuses: `npx tsx scripts/line-check.ts`.
 */
import assert from "node:assert/strict";
import { hud } from "../lib/skate/hud-store";
import { ComboTracker } from "../lib/skate/score";
import { scoreLine, type LineReport } from "../lib/skate/line";
import { TRICKS, inNollieStance, type TrickDef } from "../lib/skate/tricks";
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

if (failures) {
  console.log(`\n${failures} failed`);
  process.exit(1);
}
console.log("\nall ok");
