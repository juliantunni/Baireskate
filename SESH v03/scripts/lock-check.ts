/**
 * Locking onto an edge the way a skater would name it: the right stick loads an end and turns the
 * board (FS / BS, crooked vs overcrook, smith vs feeble, board vs lipslide, stalls, Disaster), fakie
 * grinds ride away fakie, and the new flips (varials, inward heelflip) from their swings.
 * `npx tsx scripts/lock-check.ts`
 */
import assert from "node:assert/strict";
import { controls } from "../lib/skate/input";
import { SkaterSim } from "../lib/skate/physics";
import { holdKind } from "../lib/skate/line";
import { FlickRecognizer, recognize, TRICKS, type Token } from "../lib/skate/tricks";
import { GRIND_LINE_BY_ID } from "../lib/skate/world";

let fails = 0;
const check = (label: string, got: unknown, want: unknown) => {
  const ok = got === want;
  if (!ok) fails++;
  console.log(`${ok ? "ok  " : "FAIL"} ${label}: ${String(got)}${ok ? "" : ` (want ${String(want)})`}`);
};

// --- Flips -------------------------------------------------------------------
const r = (s: string) => recognize(s.split(" ") as Token[]);
check("kickflip D UL", r("D UL"), "kickflip");
check("varial kickflip D DL L UL", r("D DL L UL"), "varial_kickflip");
check("360 flip D DL L UL U", r("D DL L UL U"), "tre_flip");
check("inward heel D DL L UL U UR", r("D DL L UL U UR"), "inward_heelflip");
check("varial heel D DR R UR", r("D DR R UR"), "varial_heelflip");
check("hardflip D DR R UR U", r("D DR R UR U"), "hardflip");
check("nollie varial kickflip U UL L DL", r("U UL L DL"), "nollie_varial_kickflip");
check("nollie inward heel U UL L DL D DR", r("U UL L DL D DR"), "nollie_inward_heelflip");
check("hardflip flips the kickflip's way", TRICKS.hardflip.roll, TRICKS.kickflip.roll);
// Mid-drag: a swing round the left waits at the top a moment (it may go on round), a straight flick pops at once.
{
  const f = new FlickRecognizer();
  f.begin();
  const pts: [number, number][] = [[0, 1], [-0.7, 0.7], [-1, 0], [-0.7, -0.7], [0, -1]];
  let fired = null;
  for (const [x, y] of pts) fired = f.move(x, y) ?? fired;
  check("360 flip swing waits at the top", fired, null);
  check("…and pops when it rests there", f.tick(0.1), "tre_flip");
  f.begin();
  f.move(0, 1);
  check("kickflip pops at once", f.move(-0.7, -0.7), "kickflip");
}

// --- Locking onto edges --------------------------------------------------------
const ledge = [...GRIND_LINE_BY_ID.values()].find((l) => l.kind === "ledge" && Math.abs(l.hb - l.h) < 0.5 && l.length > 40)!;
const coping = [...GRIND_LINE_BY_ID.values()].find((l) => l.kind === "coping" && Math.abs(l.hb - l.h) < 0.5 && l.length > 30 && l.out)!;
assert.ok(ledge && coping, "a flat ledge and a coping");

/** Right stick path (screen space, up = nose), then held there. */
function stick(path: [number, number][] | null) {
  controls.releaseAll();
  if (!path) return;
  controls.flickBegin();
  for (const [x, y] of path) controls.flickMove(x, y);
}

/** Rolls along the ledge with the edge on the toes (frontside) or heels, the board at `angle` off the line, fakie or not. */
function grind(path: [number, number][] | null, opts: { frontside?: boolean; angle?: number; fakie?: boolean } = {}) {
  const sim = new SkaterSim();
  const along = ledge.length / 2;
  const lineAngle = Math.atan2(ledge.dy, ledge.dx);
  const nx = -ledge.dy, ny = ledge.dx; // regular rider heading along the line: toes this way
  const side = opts.frontside === false ? 1 : -1; // stand on the far side of n to have the edge on the toes
  sim.s.x = ledge.ax + ledge.dx * along + nx * side * 2;
  sim.s.y = ledge.ay + ledge.dy * along + ny * side * 2;
  sim.s.z = ledge.h + 2;
  sim.s.mode = "air";
  sim.s.heading = lineAngle + (opts.angle ?? 0) + (opts.fakie ? Math.PI : 0);
  sim.s.vx = ledge.dx * 80 - nx * side * 10;
  sim.s.vy = ledge.dy * 80 - ny * side * 10;
  stick(path);
  (sim as any).lockGrind(ledge, along, 80, 80);
  return sim;
}
const name = (sim: SkaterSim) => sim.s.grind?.name ?? sim.s.mode;

check("centre: 50-50", name(grind(null)), "FS 50-50 Grind");
check("heels side: BS 50-50", name(grind(null, { frontside: false })), "BS 50-50 Grind");
check("nose loaded: nosegrind", name(grind([[0, -1]])), "FS Nosegrind");
check("tail loaded: 5-0", name(grind([[0, 1]])), "FS 5-0 Grind");
// FS (edge on the toes, toes = stick right): nose up-right = over the edge
check("nose up, over the edge: crooked", name(grind([[0, -1], [0.7, -0.7]])), "FS Crooked Grind");
check("nose up, away from it: overcrook", name(grind([[0, -1], [-0.7, -0.7]])), "FS Overcrook Grind");
check("BS: nose up-left over the edge: crooked", name(grind([[0, -1], [-0.7, -0.7]], { frontside: false })), "BS Crooked Grind");
check("tail down, swung so the nose goes over: feeble", name(grind([[0, 1], [-0.7, 0.7]])), "FS Feeble Grind");
check("tail down, nose stays this side: smith", name(grind([[0, 1], [0.7, 0.7]])), "FS Smith Grind");
// Slides: straight across. Nose over the edge on the toe side = turned backside.
check("across, nose over, edge on toes: BS boardslide", name(grind([[1, 0]], { angle: 1.4 })), "BS Boardslide");
check("across, tail over, edge on toes: FS lipslide", name(grind([[-1, 0]], { angle: 1.4 })), "FS Lipslide");
check("across, nose over, edge on heels: FS boardslide", name(grind([[-1, 0]], { angle: 1.4, frontside: false })), "FS Boardslide");
check("tailslide by the side it's on", name(grind([[0, 1]], { angle: 1.4 })), "FS Tailslide");
{
  const sim = grind(null, { fakie: true });
  check("rolling tail first: fakie grind", name(sim), "Fakie BS 50-50 Grind");
  const travel = Math.atan2(sim.s.vy, sim.s.vx);
  (sim as any).exitGrind(20);
  check("…ridden away fakie", Math.cos(sim.s.heading - travel) < 0, true);
}

// --- Stalls on a coping --------------------------------------------------------
function stall(path: [number, number][] | null, air = false, airSpin = 0) {
  const sim = new SkaterSim();
  const along = coping.length / 2;
  sim.s.mode = air ? "air" : "ride";
  sim.s.airSpin = airSpin;
  sim.s.heading = Math.atan2(coping.out!.y, coping.out!.x);
  stick(path);
  (sim as any).lockStall(coping, along, coping.out!);
  return name(sim);
}
const arc = (from: number, to: number): [number, number][] => {
  const out: [number, number][] = [];
  for (let i = 0; i <= 8; i++) {
    const a = from + ((to - from) * i) / 8;
    out.push([Math.cos(a), Math.sin(a)]);
  }
  return out;
};
const D = Math.PI / 2;
check("tail, swung clockwise: BS tail stall", stall(arc(D, D + 1.4)), "BS Tail Stall");
check("tail, swung anticlockwise: FS tail stall", stall(arc(D, D - 1.4)), "FS Tail Stall");
check("tail, straight: tail stall", stall([[0, 1]]), "Tail Stall");
check("held still: rock and roll", stall([[0, 0]]), "Rock and Roll");
check("held still from the air: disaster", stall([[0, 0]], true), "Disaster");
check("…spun backside in the air: BS disaster", stall([[0, 0]], true, 2), "BS Disaster");
check("to the right: BS axle stall", stall([[1, 0]]), "BS Axle Stall");
check("to the left: FS axle stall", stall([[-1, 0]]), "FS Axle Stall");
check("nose up: nose stall", stall([[0, -1]]), "Nose Stall");
check("nose up swung round: invert", stall(arc(-D, -D + 1.4)), "BS Invert");
check("tap / key: axle stall", stall(null), "Axle Stall");

// --- The server knows them all ---------------------------------------------------
for (const n of ["FS Overcrook Grind", "BS Tail Stall", "FS Disaster", "Disaster", "BS Invert", "Fakie FS 5-0 Grind", "BS Boardslide", "FS Lipslide"]) check(`server counts ${n}`, holdKind(n) !== null, true);

console.log(fails ? `\n${fails} failed` : "\nall passed");
process.exit(fails ? 1 : 0);
