/**
 * Paint cans, the paint zone and the coins-per-session cap, as the server
 * applies them: `npx tsx scripts/paint-check.ts`.
 */
import assert from "node:assert/strict";
import { CAN_INK, CAN_PRICE, PAINT_HALF, inPaintZone, strokeInk } from "../lib/legacy/paint";
import type { GraffitiStroke, PlayerProfile } from "../lib/legacy/types";
import { pieceKey } from "../lib/progress/catalog";
import { DAILY_COIN_CAP, coinDayKey } from "../lib/legacy/unlocks";
import { dayNumber } from "../lib/quests/daily-picks";
import { applyProfileOp, cleanStroke, spendPaint } from "../lib/server/park-rules";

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

const PLAYER = "p-paint-check-01";
/** A straight line `length` long on the floor at (x, z), `width` wide. */
const line = (length: number, width = 1, color = "#141418", x = 100, z = 100): GraffitiStroke => {
  const pts: number[] = [];
  const n = Math.max(2, Math.ceil(length / 0.5) + 1);
  for (let i = 0; i < n; i++) pts.push(x + (length * i) / (n - 1), 0, z, 0, 1, 0);
  return { id: `g-test-${Math.random().toString(36).slice(2, 8)}`, author: PLAYER, tool: "marker", color, width, pts, breaks: [], at: 1 };
};
const fresh = (): Partial<PlayerProfile> => applyProfileOp(undefined, { op: "profile", player: PLAYER }).profile;

console.log("Cans");
check("a new player starts with full black and white cans, the rest empty", () => {
  const p = fresh();
  assert.equal(p.paint?.["color:negro"], CAN_INK);
  assert.equal(p.paint?.["color:blanco"], CAN_INK);
  assert.equal(p.paint?.["color:rojo"] ?? 0, 0);
});
check("painting spends length × width", () => {
  const stroke = line(10, 1);
  assert.ok(Math.abs(strokeInk(stroke) - 10) < 1e-9);
  const { left } = spendPaint(fresh(), stroke);
  assert.equal(left, CAN_INK - 10);
});
check("a can runs out, then strokes are refused", () => {
  let p = fresh();
  let painted = 0;
  for (;;) {
    try {
      p = spendPaint(p, line(12, 1.4)).profile;
      painted += 1;
    } catch (error) {
      assert.equal((error as Error).message, "se acabó la pintura");
      break;
    }
    assert.ok(painted < 100, "never runs out");
  }
  console.log(`       (a can of black: ${painted} lines of 80 cm with the thick marker)`);
  assert.ok(painted >= 40 && painted <= 60, `${painted} lines`);
});
check("a colour you never bought can't paint", () => {
  assert.throws(() => spendPaint(fresh(), line(2, 1, "#e8322e")), /se acabó la pintura/);
});
check(`any colour costs ${CAN_PRICE} a can; refilling a used one too; a full one can't be bought`, () => {
  const rich = { ...fresh(), coins: 40 };
  const red = applyProfileOp(rich, { op: "buy", player: PLAYER, item: "color:rojo" }).profile;
  assert.equal(red.coins, 40 - CAN_PRICE);
  assert.equal(red.paint?.["color:rojo"], CAN_INK);
  assert.throws(() => applyProfileOp(red, { op: "buy", player: PLAYER, item: "color:rojo" }), /llena/);
  const used = spendPaint(red, line(20, 1, "#e8322e")).profile;
  const refilled = applyProfileOp(used, { op: "buy", player: PLAYER, item: "color:rojo" }).profile;
  assert.equal(refilled.paint?.["color:rojo"], CAN_INK);
  assert.equal(refilled.coins, 40 - 2 * CAN_PRICE);
  assert.throws(() => applyProfileOp({ ...refilled, coins: 3 }, { op: "buy", player: PLAYER, item: "color:dorado" }), /no alcanzan/);
});
check("players from before cans get a full can of every colour they had", () => {
  const old = { id: PLAYER, coins: 0, owned: ["color:rosa"], bestCombo: 0, boards: [], activeBoard: "b-1" };
  const p = applyProfileOp(old, { op: "profile", player: PLAYER }).profile;
  assert.equal(p.paint?.["color:rosa"], CAN_INK);
});

console.log("Paint zone (2 m to each side of the skater, 2 m up from their feet)");
check("inside and outside the box", () => {
  const feet = { x: 0, y: 0, z: 0 };
  assert.ok(inPaintZone({ x: 29, y: 29, z: -29 }, feet));
  assert.ok(!inPaintZone({ x: 31, y: 5, z: 0 }, feet));
  assert.ok(!inPaintZone({ x: 0, y: 31, z: 0 }, feet));
  assert.ok(!inPaintZone({ x: 0, y: -3, z: 0 }, feet));
});
check("the server refuses a line bigger than the box", () => {
  assert.doesNotThrow(() => cleanStroke(line(PAINT_HALF * 2, 1)));
  assert.throws(() => cleanStroke(line(PAINT_HALF * 2 + 5, 1)), /cerca tuyo/);
});

console.log(`Coins: at most ${DAILY_COIN_CAP} a day`);
/** A big line (the server counts it: line.ts): eight different tricks, x8. */
const BIG_LINE = {
  s: 3,
  pieces: ["Kickflip", "Heelflip", "360 Flip", "Hardflip", "Pop Shuvit", "FS Pop Shuvit", "Nollie 360 Flip", "Nollie Hardflip"].map((n) => ({ n, p: n.includes("Shuvit") ? 250 : 500 })),
};
// (each line as if the last one was a minute ago, so the clock check lets it through)
/** (its eight tricks already paid: only the combo's own coins) */
const KNOWN = BIG_LINE.pieces.map((x) => x.n);
const combo = (p: Partial<PlayerProfile>, session: string, points = 25000) => applyProfileOp({ trickPaid: KNOWN, ...p, lineAt: p.lineAt ? Date.now() - 60_000 : undefined }, { op: "combo", player: PLAYER, points, session, line: BIG_LINE });
check(`3 coins a 21,000 combo, until the day's ${DAILY_COIN_CAP}`, () => {
  let p = fresh();
  const got: number[] = [];
  for (let i = 0; i < 41; i++) {
    const r = combo(p, "s-a");
    got.push(r.reply.coins ?? 0);
    p = r.profile;
  }
  assert.deepEqual(got, [...Array(40).fill(3), 0]);
  assert.equal(p.coins, 120);
});
check("a new session (reloading) doesn't reset it", () => {
  let p = fresh();
  for (let i = 0; i < 40; i++) p = combo(p, `s-${i}`).profile;
  assert.equal(combo(p, "s-otra").reply.coins, 0);
});
check("a new day pays again; coins add up", () => {
  let p = fresh();
  for (let i = 0; i < 40; i++) p = combo(p, "s-a").profile;
  p = { ...p, session: { ...p.session!, id: coinDayKey(dayNumber() - 1) } };
  const next = combo(p, "s-b");
  assert.equal(next.reply.coins, 3);
  assert.equal(next.profile.coins, 123);
});

console.log("New tricks: $2 the first time each is landed, apart from the day's cap");
check("eight new ones in a combo pay 16 once, even with the day's cap reached", () => {
  const line = { op: "combo" as const, player: PLAYER, points: 1, session: "s", line: BIG_LINE };
  const full = { ...fresh(), session: { id: coinDayKey(dayNumber()), earned: DAILY_COIN_CAP, since: 0 } };
  const first = applyProfileOp(full, line);
  assert.equal(first.reply.newTricks, 16);
  assert.equal(first.reply.coins, 16);
  assert.equal(first.profile.coins, 16);
  const again = applyProfileOp({ ...first.profile, lineAt: Date.now() - 60_000 }, line);
  assert.equal(again.reply.coins, 0);
});
check("stances, spins and stalls' sides are the same trick; what isn't in the notebook doesn't pay", () => {
  assert.equal(pieceKey("Switch Kickflip"), "Kickflip");
  assert.equal(pieceKey("FS 180 Kickflip"), "Kickflip");
  assert.equal(pieceKey("Half Cab Heelflip"), "Heelflip");
  assert.equal(pieceKey("Nollie FS 180 Kickflip"), "Kickflip");
  assert.equal(pieceKey("Late Shove-it"), "Pop Shuvit");
  assert.equal(pieceKey("Switch FS 50-50 Grind"), "FS 50-50 Grind");
  assert.equal(pieceKey("BS Invert"), "Invert");
  for (const n of ["Manual", "Air", "FS 180", "Wallride", "Mega Flip"]) assert.equal(pieceKey(n), null, n);
});

console.log(failures ? `\n${failures} failed` : "\nall passed");
process.exit(failures ? 1 : 0);
