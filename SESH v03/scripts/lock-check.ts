/**
 * Locking onto an edge the way a skater would name it: the right stick loads an end and turns the
 * board (FS / BS, crooked vs overcrook, smith vs feeble, board vs lipslide, stalls, Disaster), fakie
 * grinds ride away fakie, and the new flips (varials, inward heelflip) from their swings.
 * `npx tsx scripts/lock-check.ts`
 */
import assert from "node:assert/strict";
import { controls } from "../lib/skate/input";
import { SkaterSim, boardPose } from "../lib/skate/physics";
import { holdKind, scoreLine } from "../lib/skate/line";
import { grindBoardTurn, grindFamily } from "../lib/skate/poses";
import { FlickRecognizer, recognize, TRICKS, type Token } from "../lib/skate/tricks";
import { GRIND_LINE_BY_ID, heightAt } from "../lib/skate/world";

let fails = 0;
const check = (label: string, got: unknown, want: unknown) => {
  const ok = got === want;
  if (!ok) fails++;
  console.log(`${ok ? "ok  " : "FAIL"} ${label}: ${String(got)}${ok ? "" : ` (want ${String(want)})`}`);
};

// --- Flips -------------------------------------------------------------------
const r = (s: string) => recognize(s.split(" ") as Token[]);
check("kickflip D UL", r("D UL"), "kickflip");
check("360 flip cut short D DL L UL", r("D DL L UL"), "tre_flip");
check("varial kickflip L UL U", r("L UL U"), "varial_kickflip");
check("varial heelflip R UR U", r("R UR U"), "varial_heelflip");
check("nollie varial kickflip L DL D", r("L DL D"), "nollie_varial_kickflip");
check("360 flip D DL L UL U", r("D DL L UL U"), "tre_flip");
check("inward heel D DL L UL U UR", r("D DL L UL U UR"), "inward_heelflip");
check("hardflip cut short D DR R UR", r("D DR R UR"), "hardflip");
check("hardflip D DR R UR U", r("D DR R UR U"), "hardflip");
check("nollie 360 U UL L DL", r("U UL L DL"), "nollie_tre_flip");
check("nollie inward heel U UL L DL D DR", r("U UL L DL D DR"), "nollie_inward_heelflip");
check("hardflip flips the kickflip's way", TRICKS.hardflip.roll, TRICKS.kickflip.roll);
// Mid-drag: a swing round the left waits at the top a moment (it may go on round), a straight flick pops at once.
{
  const f = new FlickRecognizer();
  f.begin();
  const pts: [number, number][] = [[0, 1], [-1, 0], [0, -1]];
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
check("across, nose over, edge on toes: FS boardslide", name(grind([[1, 0]], { angle: 1.4 })), "FS Boardslide");
check("across, tail over, edge on toes: BS lipslide", name(grind([[-1, 0]], { angle: 1.4 })), "BS Lipslide");
check("across, nose over, edge on heels: BS boardslide", name(grind([[-1, 0]], { angle: 1.4, frontside: false })), "BS Boardslide");
check("tailslide by the side it's on", name(grind([[0, 1]], { angle: 1.4 })), "FS Tailslide");
// The side is where you came in from, whichever way the board is swung across (Julián, 2026-12-20).
check("across the other way, edge on toes: still FS", name(grind([[0, 1]], { angle: -1.4 })), "FS Tailslide");
check("swung past square, edge on toes: still FS", name(grind([[0, -1]], { angle: 1.75 })), "FS Noseslide");
check("across the other way, edge on heels: BS", name(grind([[0, 1]], { angle: -1.4, frontside: false })), "BS Tailslide");
check("grind with the board a bit off, edge on heels: BS", name(grind(null, { angle: -0.3, frontside: false })), "BS 50-50 Grind");
{
  const sim = grind([[0, 1]], { angle: 1.4 });
  const pose = boardPose(sim.s);
  const ox = Math.cos(pose.yaw) * pose.along, oy = Math.sin(pose.yaw) * pose.along;
  // the board's middle out on the side you came from (the edge's normal points to the toes, frontside here)
  const out = ox * -ledge.dy + oy * ledge.dx;
  check("tailslide: the board's middle off the edge, back where you came from", pose.along > 0 && out < -3, true);
}
{
  const sim = grind(null, { fakie: true });
  check("rolling tail first: fakie grind", name(sim), "Fakie BS 50-50 Grind");
  const travel = Math.atan2(sim.s.vy, sim.s.vx);
  (sim as any).exitGrind(20);
  check("…ridden away fakie", Math.cos(sim.s.heading - travel) < 0, true);
}

// Every slide, whichever way you come at it: the posture the game picks (engine3d grindFS) is the name's side.
{
  let bad = 0, n = 0;
  for (const end of [[0, 1], [0, -1], [1, 0], [-1, 0]] as [number, number][])
    for (const frontside of [true, false])
      for (const angle of [1.2, 1.4, -1.2, -1.4, 1.9, -1.9])
        for (const rollingFakie of [false, true]) {
          const sim = grind([end], { frontside, angle });
          // (popped rolling backwards: the sim had it as fakie)
          if (rollingFakie) {
            const s2 = new SkaterSim();
            const along = ledge.length / 2;
            const nx = -ledge.dy, ny = ledge.dx, side = frontside ? -1 : 1;
            Object.assign(s2.s, { x: ledge.ax + ledge.dx * along + nx * side * 2, y: ledge.ay + ledge.dy * along + ny * side * 2, z: ledge.h + 2, mode: "air", fakie: true });
            s2.s.heading = Math.atan2(ledge.dy, ledge.dx) + angle;
            s2.s.vx = ledge.dx * 80 - nx * side * 10;
            s2.s.vy = ledge.dy * 80 - ny * side * 10;
            stick([end]);
            (s2 as any).lockGrind(ledge, along, 80, 80);
            Object.assign(sim, { s: s2.s });
          }
          const g = (sim as any).s.grind;
          if (!g || g.style !== "slide") continue;
          const f = grindFamily(g.name)!;
          const off = g.boardOffset - (g.fakie ? Math.PI : 0);
          const got = Math.sign(Math.sin(off));
          const fsPosture = got !== 0 && got === grindBoardTurn(f, true);
          const namedFS = /(^|\s)FS\s/.test(g.name);
          n++;
          if (fsPosture !== namedFS) {
            bad++;
            console.log(`   mismatch: ${g.name} (end ${end}, ${frontside ? "toes" : "heels"}, angle ${angle}, ${rollingFakie ? "rolling fakie" : ""})`);
          }
        }
  check(`slides: the posture matches the name's FS / BS (${n} cases)`, bad, 0);
}

// --- Stalls on a coping --------------------------------------------------------
function stall(path: [number, number][] | null, air = false, airSpin = 0, fakie = false) {
  const sim = new SkaterSim();
  const along = coping.length / 2;
  sim.s.fakie = fakie;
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
check("tail, straight: blunt", stall([[0, 1]]), "Blunt Stall");
check("held still: rock and roll", stall([[0, 0]]), "Rock and Roll");
check("held still from the air, no spin: rock and roll", stall([[0, 0]], true), "Rock and Roll");
check("…spun backside in the air: BS disaster", stall([[0, 0]], true, 2), "BS Disaster");
check("tail diagonal (rolling onto a ledge): feeble / smith", `${name(grind([[-0.7, 0.7]]))} / ${name(grind([[0.7, 0.7]]))}`, "FS Feeble Grind / FS Smith Grind");
check("to the right: BS axle stall", stall([[1, 0]]), "BS Axle Stall");
check("to the left: FS axle stall", stall([[-1, 0]]), "FS Axle Stall");
check("nose up: nose stall", stall([[0, -1]]), "Nose Stall");
check("nose up after a backside spin in the air: BS nose blunt", stall([[0, -1]], true, 2.6), "BS Nose Blunt");
check("…frontside spin: FS nose blunt", stall([[0, -1]], true, -2.6), "FS Nose Blunt");
check("rolling up fakie, nose up: nose blunt", stall([[0, -1]], false, 0, true), "Nose Blunt");
check("nose up swung round: invert", stall(arc(-D, -D + 1.4)), "BS Invert");
check("tap / key: axle stall", stall(null), "Axle Stall");

// --- No comply: left stick up + a shove-it flick, landing fakie ----------------
for (const [trick, want] of [["pop_shuvit", "BS No Comply 180"], ["fs_shuvit", "FS No Comply 180"], ["ollie", "Boneless"]] as const) {
  const sim = new SkaterSim();
  controls.releaseAll();
  const flat = { x: 640, y: 120 };
  Object.assign(sim.s, { x: flat.x, y: flat.y, heading: 0, vx: 90, vy: 0, mode: "ride" });
  sim.s.z = heightAt(flat.x, flat.y);
  controls.setStick(0, -1);
  controls.queueTrick(trick);
  const names: string[] = [];
  let landedFakie = false, bailed = false, landed = false;
  for (let i = 0; i < 240; i++) {
    sim.step(1 / 120, true);
    if (i === 2) controls.setStick(0, 0);
    for (const e of sim.drain()) {
      if (e.type === "trick") names.push(e.trick.name);
      if (e.type === "land" && !landed) {
        landed = true;
        landedFakie = sim.s.fakie;
      }
      if (process.env.DBG) console.log(i, e.type, sim.s.mode, sim.s.fakie, sim.s.heading.toFixed(2), sim.s.vx.toFixed(0), (e as any).reason ?? "");
      if (e.type === "bail") bailed = true;
    }
  }
  check(`left up + ${trick}: ${want}`, names[0], want);
  check(`…lands ${trick === "ollie" ? "forward" : "fakie"}, no bail`, landedFakie === (trick !== "ollie") && !bailed, true);
}

// --- Nollie: flicked down and let go at once (a press used to count as a manual's and ate it) ---
{
  const sim = new SkaterSim();
  controls.releaseAll();
  Object.assign(sim.s, { x: 640, y: 120, heading: 0, vx: 60, vy: 0, mode: "ride" });
  sim.s.z = heightAt(640, 120);
  controls.flickBegin();
  const names: string[] = [];
  for (let i = 0; i < 120; i++) {
    if (i < 8) controls.flickMove(0, Math.min(1, (i + 1) / 3));
    if (i === 8) controls.flickEnd();
    sim.step(1 / 120, true);
    for (const e of sim.drain()) if (e.type === "trick") names.push(e.trick.name);
  }
  check("down and let go at once: nollie", names[0], "Nollie");
}

// --- Doubles: the same flick again quickly, one motion ---------------------------------
function twice(trick: "kickflip" | "pop_shuvit", gap: number) {
  const sim = new SkaterSim();
  controls.releaseAll();
  Object.assign(sim.s, { x: 640, y: 120, heading: 0, vx: 60, vy: 0, mode: "ride" });
  sim.s.z = heightAt(640, 120);
  controls.queueTrick(trick);
  const names: string[] = [];
  let roll = 0, yaw = 0;
  for (let i = 0; i < 200; i++) {
    if (i === Math.round(gap * 120) + 1) controls.queueTrick(trick);
    sim.step(1 / 120, true);
    for (const e of sim.drain()) if (e.type === "trick") names.push(e.trick.name);
    if (sim.s.trick) {
      roll = sim.s.trick.def.roll;
      yaw = sim.s.trick.def.yaw;
    }
  }
  return { last: names.at(-1), roll, yaw };
}
{
  const quick = twice("kickflip", 0.15);
  check("kickflip twice quickly: Double Kickflip", quick.last, "Double Kickflip");
  check("…two flips in one motion", quick.roll, 2);
  check("shove-it twice quickly: 360 Shove-it, a full turn", `${twice("pop_shuvit", 0.12).last} ${twice("pop_shuvit", 0.12).yaw}`, "360 Shove-it 1");
  check("kickflip, then another once it's done: just a kickflip", twice("kickflip", 0.5).last, "Kickflip");
}

// --- Ollie height: how far up the flick goes ------------------------------------
function ollieHeight(path: [number, number][]) {
  const sim = new SkaterSim();
  controls.releaseAll();
  Object.assign(sim.s, { x: 640, y: 120, heading: 0, vx: 60, vy: 0, mode: "ride" });
  sim.s.z = heightAt(640, 120);
  const z0 = sim.s.z;
  controls.flickBegin();
  let top = 0;
  for (let i = 0; i < 200; i++) {
    const p = path[Math.min(i, path.length - 1)]!;
    controls.flickMove(p[0], p[1]);
    if (i === path.length + 3) controls.flickEnd();
    sim.step(1 / 120, true);
    sim.drain();
    top = Math.max(top, sim.s.z - z0);
  }
  return top / 15;
}
const low = ollieHeight([[0, 0.8], [0, 0.2], [0, -0.6]]);
const high = ollieHeight([[0, 0.8], [0, 0.2], [0, -0.6], [0, -0.8], [0, -1]]);
console.log(`       ollie: small flick ${low.toFixed(2)} m, all the way ${high.toFixed(2)} m`);
// (ollie 81 since 23-dic: a small flick 1.14 m against 1.51 m)
check("a small flick pops lower", low < high * 0.8, true);
check("all the way out: the full ollie", high > 1.1, true);

// --- The server knows them all ---------------------------------------------------
for (const n of ["BS No Comply 180", "Fakie FS No Comply 180", "Varial Kickflip", "Nollie Inward Heelflip"]) {
  let ok = true;
  try {
    scoreLine({ pieces: [{ n, p: 100 }], s: 2 });
  } catch {
    ok = false;
  }
  check(`server counts ${n}`, ok, true);
}
for (const n of ["FS Overcrook Grind", "BS Tail Stall", "FS Disaster", "Blunt Stall", "BS Nose Blunt", "BS Invert", "Fakie FS 5-0 Grind", "BS Boardslide", "FS Lipslide"]) check(`server counts ${n}`, holdKind(n) !== null, true);

console.log(fails ? `\n${fails} failed` : "\nall passed");
process.exit(fails ? 1 : 0);
