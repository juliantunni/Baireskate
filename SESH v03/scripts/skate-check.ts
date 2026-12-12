/**
 * S.K.A.T.E, the game's side: what counts as a trick on flat, and each go sent to the server (a landed
 * line, a fall, off a ramp). `npx tsx scripts/skate-check.ts`
 */
import assert from "node:assert/strict";
import { comp, flatTrick } from "../lib/multiplayer/comp";
import { hud } from "../lib/skate/hud-store";

let fails = 0;
const check = (label: string, fn: () => void) => {
  try {
    fn();
    console.log("ok  ", label);
  } catch (e) {
    fails++;
    console.log("FAIL", label, (e as Error).message);
  }
};

check("flat tricks: one flip, shove-it or spin; not grinds, manuals, grabs, airs or two tricks", () => {
  for (const n of ["Kickflip", "Fakie Heelflip", "Bigspin", "FS 180 Kickflip", "Half Cab", "Ollie", "Nollie Kickflip"]) assert.equal(flatTrick([n]).ok, true, n);
  for (const n of ["BS 50-50 Grind", "Manual", "Nose Manual", "Indy", "Air", "Wallride", "Axle Stall"]) assert.equal(flatTrick([n]).ok, false, n);
  assert.equal(flatTrick(["Kickflip", "Heelflip"]).ok, false);
});

const sent: Record<string, unknown>[] = [];
comp.attach((m) => sent.push(m), () => "me");
const players = [
  { id: "me", name: "Vos" },
  { id: "b", name: "Beto" },
];
let bank = 1000;
const land = (names: string[]) => hud.update({ banked: { points: 100, id: ++bank, names, base: 100, multiplier: 1 } });
let bail = 1000;
const fall = () => hud.update({ bail: { text: "¡Al piso!", id: ++bail } });
const go = (n: number, role: "set" | "match", trick: string | null = null, turn = "me") =>
  comp.receive({ op: "skate", id: "c1", turn, role, trick, go: n, letters: {}, out: [], setter: "me", ms: 30000 });

hud.update({ phase: "playing" });
comp.receive({ op: "start", id: "c1", mode: "skate", players, in: true, countdownMs: 0, durationMs: 900000 });

check("your go: a landed flat trick is sent with its name, once", () => {
  go(1, "set");
  assert.ok(comp.skateTurn);
  comp.ground("pop", true, 0);
  comp.ground("land", true, 0);
  land(["Kickflip"]);
  land(["Heelflip"]);
  const mine = sent.filter((m) => m.op === "skate");
  assert.equal(mine.length, 1);
  assert.deepEqual({ go: mine[0]!.go, landed: mine[0]!.landed, name: mine[0]!.name }, { go: 1, landed: true, name: "Kickflip" });
});
check("off a ramp it's a miss", () => {
  sent.length = 0;
  go(2, "match", "Kickflip");
  comp.ground("pop", false, 0);
  comp.ground("land", true, 0);
  land(["Kickflip"]);
  assert.equal(sent[0]!.landed, false);
  assert.equal(sent[0]!.why, "solo trucos en flat");
});
check("down a step it's a miss too; a grind is a miss; a fall is a miss", () => {
  sent.length = 0;
  go(3, "match", "Kickflip");
  comp.ground("pop", true, 10);
  comp.ground("land", true, 0);
  land(["Kickflip"]);
  go(4, "match", "Kickflip");
  land(["BS 50-50 Grind"]);
  go(5, "match", "Kickflip");
  fall();
  assert.deepEqual(
    sent.map((m) => [m.go, m.landed, m.why]),
    [
      [3, false, "solo trucos en flat"],
      [4, false, "solo trucos en flat"],
      [5, false, "se cayó"],
    ],
  );
});
check("someone else's go: nothing you do is sent", () => {
  sent.length = 0;
  go(6, "match", "Kickflip", "b");
  assert.equal(comp.skateTurn, null);
  land(["Kickflip"]);
  fall();
  assert.equal(sent.length, 0);
});

console.log(fails ? `${fails} failed` : "all passed");
process.exit(fails ? 1 : 0);
