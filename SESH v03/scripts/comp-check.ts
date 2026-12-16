/**
 * Competitions, headless: `npx tsx scripts/comp-check.ts`. The race course is
 * the same one the live server checks against, every ring and start is on
 * open floor, rings count only when you really go through them (high ones
 * only with an ollie, with the real physics), and prestige is paid once.
 */
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { RACE_LAPS, RACE_PASSES, RACE_RINGS, ringFacing, ringOfPass, throughRing } from "../lib/comp/course";
import { levelOf, levelProgress } from "../lib/comp/prestige";
import { comp } from "../lib/multiplayer/comp";
import { applyProfileOp } from "../lib/server/park-rules";
import { hud } from "../lib/skate/hud-store";
import { controls } from "../lib/skate/input";
import { SkaterSim } from "../lib/skate/physics";
import { heightAt, isBlocked, slopeAt } from "../lib/skate/world";

/** The live server's copy of the course: next to the game in the repo, or inside it in a local copy. */
type Live = typeof import("../../realtime/race-course.mjs");
async function loadLive(): Promise<Live> {
  const here = path.dirname(new URL(import.meta.url).pathname);
  const file = [path.join(here, "../../realtime/race-course.mjs"), path.join(here, "../realtime/race-course.mjs")].find((f) => existsSync(f));
  if (!file) throw new Error("no encuentro realtime/race-course.mjs");
  return (await import(pathToFileURL(file).href)) as Live;
}

async function main() {
const live = await loadLive();
let failures = 0;
const check = (label: string, fn: () => void) => {
  try {
    fn();
    console.log(`  ok   ${label}`);
  } catch (error) {
    failures += 1;
    console.log(`  FAIL ${label}\n       ${(error as Error).message}`);
  }
};

const open = (x: number, y: number) => Math.abs(heightAt(x, y)) < 0.5 && !isBlocked(x - 1, y, x, y, 0) && !isBlocked(x + 1, y, x, y, 0);
/** A ring may hang over a bowl's floor too (the course runs through the piletones), but never on a wall. */
const level = (x: number, y: number) => {
  const g = slopeAt(x, y);
  const z = heightAt(x, y);
  return Math.hypot(g.x, g.y) < 0.05 && !isBlocked(x - 1, y, x, y, z) && !isBlocked(x + 1, y, x, y, z);
};

console.log("Course");
check("the same rings, laps and starts as the live server", () => {
  assert.deepEqual(RACE_RINGS, live.RACE_RINGS);
  assert.equal(RACE_LAPS, live.RACE_LAPS);
});
check("racers start facing the first ring", () => {
  for (const p of live.RACE_GRID) {
    const ring = RACE_RINGS[1]!;
    const toward = Math.atan2(ring.y - p.y, ring.x - p.x);
    assert.ok(Math.abs(Math.atan2(Math.sin(p.heading - toward), Math.cos(p.heading - toward))) < 0.01);
  }
});
check("every ring and every start stands on open floor", () => {
  for (const r of RACE_RINGS) assert.ok(level(r.x, r.y), `ring at ${r.x},${r.y}`);
  for (const p of [...live.RACE_GRID, live.ZOMBIE_START, ...live.HUMAN_STARTS]) assert.ok(open(p.x, p.y), `start at ${p.x},${p.y}`);
});
check("two laps: every ring then the line, twice", () => {
  assert.equal(RACE_PASSES, RACE_RINGS.length * 2);
  assert.equal(ringOfPass(0), RACE_RINGS[1]);
  assert.equal(ringOfPass(RACE_RINGS.length - 1), RACE_RINGS[0]);
  assert.equal(ringOfPass(RACE_PASSES - 1), RACE_RINGS[0]);
});

console.log("Rings");
const before = (i: number, d: number, side = 0) => {
  const r = RACE_RINGS[i]!;
  const f = ringFacing(i);
  return { x: r.x - f.x * d - f.y * side, y: r.y - f.y * d + f.x * side };
};
check("rolling through a ground ring counts; beside it or backwards doesn't", () => {
  const i = 1;
  assert.ok(throughRing(i, before(i, 2), before(i, -2), 0));
  assert.ok(!throughRing(i, before(i, 2, 30), before(i, -2, 30), 0), "30 to the side");
  assert.ok(!throughRing(i, before(i, -2), before(i, 2), 0), "backwards");
  assert.ok(!throughRing(i, before(i, 6), before(i, 3), 0), "not there yet");
});
check("a high ring doesn't count rolling under it, only in the air", () => {
  const i = RACE_RINGS.findIndex((r) => r.high);
  assert.ok(!throughRing(i, before(i, 2), before(i, -2), 0));
  assert.ok(throughRing(i, before(i, 2), before(i, -2), 14));
});
check("an ollie at speed clears a high ring (real physics)", () => {
  for (const i of RACE_RINGS.map((r, k) => (r.high ? k : -1)).filter((k) => k >= 0)) {
    const sim = new SkaterSim();
    let cleared = false;
    // Pop from a few distances before it: some timing has to work.
    for (const lead of [40, 55, 70, 85]) {
      sim.reset();
      controls.releaseAll();
      const f = ringFacing(i);
      const start = before(i, lead + 12);
      const speed = 120;
      Object.assign(sim.s, { x: start.x, y: start.y, heading: Math.atan2(f.y, f.x), vx: f.x * speed, vy: f.y * speed });
      sim.s.z = heightAt(start.x, start.y);
      for (let t = 0; t < 0.1; t += 1 / 120) sim.step(1 / 120, true);
      controls.queueTrick("ollie");
      controls.keyUp("Space");
      let prev = { x: sim.s.x, y: sim.s.y };
      for (let t = 0; t < 1.4 && !cleared; t += 1 / 120) {
        sim.step(1 / 120, true);
        if (throughRing(i, prev, sim.s, sim.s.z - heightAt(sim.s.x, sim.s.y))) cleared = true;
        prev = { x: sim.s.x, y: sim.s.y };
      }
      if (cleared) break;
    }
    assert.ok(cleared, `ring ${i} at ${RACE_RINGS[i]!.x},${RACE_RINGS[i]!.y}`);
  }
});

console.log("Prestige");
check("a win pays once per competition, capped", () => {
  const player = "p-test-prestige";
  let saved = applyProfileOp(undefined, { op: "profile", player }).profile;
  let r = applyProfileOp(saved, { op: "prestigeGrant", player, comp: "c1", points: 10 });
  assert.equal(r.profile.prestige, 10);
  saved = r.profile;
  r = applyProfileOp(saved, { op: "prestigeGrant", player, comp: "c1", points: 10 });
  assert.equal(r.profile.prestige, 10, "paid twice");
  r = applyProfileOp(saved, { op: "prestigeGrant", player, comp: "c2", points: 5000 });
  assert.equal(r.profile.prestige, 60, "not capped");
  // Kept through other changes.
  r = applyProfileOp(r.profile, { op: "combo", player, points: 500, session: "s1" });
  assert.equal(r.profile.prestige, 60);
});
check("levels every 50", () => {
  assert.equal(levelOf(0), 1);
  assert.equal(levelOf(49), 1);
  assert.equal(levelOf(50), 2);
  assert.equal(levelOf(130), 3);
  assert.equal(levelProgress(130), 30);
});

console.log("The game's side");
check("invited, joined, moved to the grid and frozen, racing, the result", () => {
  const sent: Record<string, unknown>[] = [];
  comp.attach((m) => sent.push(m), () => "s2");
  hud.reset("playing");
  comp.receive({ op: "lobby", id: "c1", mode: "race", host: { id: "s1", name: "Ana" }, players: [{ id: "s1", name: "Ana" }], ms: 15000, min: 2, max: 8 });
  let v = comp.get();
  assert.equal(v.phase, "lobby");
  assert.ok(v.phase === "lobby" && !v.joined && !v.mine);
  comp.join();
  assert.deepEqual(sent.pop(), { t: "comp", op: "join", id: "c1" });
  comp.receive({ op: "lobby", id: "c1", mode: "race", host: { id: "s1", name: "Ana" }, players: [{ id: "s1", name: "Ana" }, { id: "s2", name: "Beto" }], ms: 14000, min: 2, max: 8 });
  assert.ok(comp.busy, "in the lobby counts as busy");
  comp.receive({ op: "start", id: "c1", mode: "race", players: [{ id: "s1", name: "Ana" }, { id: "s2", name: "Beto" }], countdownMs: 4000, durationMs: 180000, in: true, spot: { x: 1293, y: 250, heading: Math.PI } });
  assert.deepEqual(comp.commands.teleport, { x: 1293, y: 250, heading: Math.PI });
  assert.ok(comp.frozen);
  assert.equal(comp.racePass, null, "no rings during the countdown");
  // (skip the countdown)
  v = comp.get();
  if (v.phase === "countdown") comp.receive({ op: "progress", id: "c1", progress: {}, finished: [] });
  (comp as unknown as { set(v: unknown): void }).set({ ...comp.get(), phase: "live" });
  assert.ok(!comp.frozen);
  assert.equal(comp.racePass, 0);
  comp.passed(0);
  assert.deepEqual(sent.pop(), { t: "comp", op: "ring", id: "c1", k: 0 });
  assert.equal(comp.racePass, 1);
  comp.passed(0);
  assert.equal(sent.length, 0, "the same ring twice");
  comp.receive({ op: "rejected", id: "c1", k: 1, text: "no pasaste por el aro" });
  assert.equal(comp.racePass, 1);
  comp.receive({ op: "result", id: "c1", mode: "race", podium: [{ id: "s2", name: "Beto", place: 1, ms: 61000, done: true }], winners: [{ id: "s2", name: "Beto" }], prestige: 10, players: ["s1", "s2"] });
  v = comp.get();
  assert.ok(v.phase === "result" && v.won && v.prestige === 10);
  comp.leave();
  assert.equal(comp.get().phase, "idle");
});
check("mancha zombi: everyone sees who the zombies are; saying no to an invitation hides it", () => {
  comp.receive({ op: "lobby", id: "c2", mode: "zombie", host: { id: "s1", name: "Ana" }, players: [{ id: "s1", name: "Ana" }], ms: 15000, min: 2, max: 8 });
  comp.leave();
  assert.equal(comp.get().phase, "ignored");
  comp.receive({ op: "lobby", id: "c2", mode: "zombie", host: { id: "s1", name: "Ana" }, players: [{ id: "s1", name: "Ana" }, { id: "s3", name: "Caro" }], ms: 15000, min: 2, max: 8 });
  assert.equal(comp.get().phase, "ignored", "came back");
  comp.receive({ op: "start", id: "c2", mode: "zombie", players: [{ id: "s1", name: "Ana" }, { id: "s3", name: "Caro" }], countdownMs: 0, durationMs: 40000, in: false, zombies: ["s1"] });
  assert.deepEqual(comp.zombies, ["s1"]);
  assert.ok(!comp.busy && !comp.frozen);
  comp.receive({ op: "infected", id: "c2", who: "s3", by: "s1", zombies: ["s1", "s3"] });
  assert.deepEqual(comp.zombies, ["s1", "s3"]);
  comp.receive({ op: "result", id: "c2", mode: "zombie", podium: [], winners: [{ id: "s1", name: "Ana" }], prestige: 10, awards: { s1: 5 }, players: ["s1", "s3"] });
  assert.equal(comp.get().phase, "idle", "not in it: no result card");
  // In it as a zombie that turned someone: its own share, though it didn't "win".
  comp.receive({ op: "result", id: "c3", mode: "zombie", podium: [], winners: [{ id: "s1", name: "Ana" }], prestige: 10, awards: { s1: 10, s2: 5 }, players: ["s1", "s2"] });
  const v = comp.get();
  assert.ok(v.phase === "result" && !v.won && v.prestige === 5);
});

console.log(failures ? `\n${failures} failed` : "\nall passed");
process.exit(failures ? 1 : 0);
}
void main();
