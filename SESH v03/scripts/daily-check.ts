import assert from "node:assert/strict";
import { applyProfileOp, movePending, payMonthPrize, podiumOf, GUEST_PENDING_MAX } from "../lib/server/park-rules";
import { DAILY_COINS, DAILY_POOL, STREAK_BONUS, dailyPicks, dailyQuestId, dailyReward, dayNumber } from "../lib/quests/daily-picks";
import { CHALLENGE_IDS, dailyQuest, dailyQuests } from "../lib/quests/daily";
import { DIOGENES_BOARD, PROFE_BOARD, SESH_BOARD } from "../lib/quests/rewards";
import { CROWN } from "../lib/outfit/catalog";
import { DEFAULT_BOARD, MAX_BOARDS, type BoardDesign, type PlayerProfile } from "../lib/legacy/types";

/** Diógenes' daily coins and streak, the day's challenges, and a guest's coins (npx tsx scripts/daily-check.ts). */
let failures = 0;
function check(name: string, fn: () => void): void {
  try {
    fn();
    console.log(`  ok   ${name}`);
  } catch (error) {
    failures += 1;
    console.log(`  FAIL ${name}\n       ${(error as Error).message.split("\n").join("\n       ")}`);
  }
}

const P = "p_dailycheck000001";
const fresh = () => applyProfileOp(undefined, { op: "profile", player: P }).profile;
const today = dayNumber();

console.log("Diógenes");
check(`$${DAILY_COINS} una vez por día`, () => {
  const first = applyProfileOp(fresh(), { op: "daily", player: P });
  assert.equal(first.reply.coins, DAILY_COINS);
  assert.deepEqual(first.profile.daily, { day: today, streak: 1, best: 1 });
  const again = applyProfileOp(first.profile, { op: "daily", player: P });
  assert.equal(again.reply.coins, 0);
  assert.equal(again.profile.coins, first.profile.coins);
});
check("la racha sigue si viniste ayer y se corta si faltaste", () => {
  const p: PlayerProfile = { ...fresh(), daily: { day: today - 1, streak: 3, best: 3 } };
  assert.equal(applyProfileOp(p, { op: "daily", player: P }).profile.daily?.streak, 4);
  const gone: PlayerProfile = { ...fresh(), daily: { day: today - 2, streak: 9, best: 9 } };
  const r = applyProfileOp(gone, { op: "daily", player: P }).profile.daily!;
  assert.equal(r.streak, 1);
  assert.equal(r.best, 9);
});
check(`día 7: $${STREAK_BONUS} más y la tabla del tonel (una vez)`, () => {
  const p: PlayerProfile = { ...fresh(), daily: { day: today - 1, streak: 6, best: 6 } };
  const r = applyProfileOp(p, { op: "daily", player: P });
  assert.equal(r.reply.coins, DAILY_COINS + STREAK_BONUS);
  assert.ok(r.profile.boards.some((b) => b.id === DIOGENES_BOARD.id));
  const day14: PlayerProfile = { ...r.profile, daily: { day: today - 1, streak: 13, best: 13 } };
  const r2 = applyProfileOp(day14, { op: "daily", player: P });
  assert.equal(r2.profile.boards.filter((b) => b.id === DIOGENES_BOARD.id).length, 1);
});

console.log("Tabla SESH");
check("se da una sola vez, aun con la colección llena, y no cambia la que usás", () => {
  const full: PlayerProfile = { ...fresh(), boards: Array.from({ length: MAX_BOARDS }, (_, i) => ({ ...DEFAULT_BOARD, id: `b-${i + 1}` })) };
  const won = applyProfileOp(full, { op: "seshBoard", player: P }).profile;
  assert.deepEqual(won.boards.at(-1), SESH_BOARD);
  assert.equal(won.activeBoard, full.activeBoard);
  assert.equal(applyProfileOp(won, { op: "seshBoard", player: P }).profile.boards.length, MAX_BOARDS + 1);
});
check("se le cambian los colores como a cualquiera; la forma queda, y no se le puede poner a otra", () => {
  const won = applyProfileOp(fresh(), { op: "seshBoard", player: P }).profile;
  const save = (board: BoardDesign) => applyProfileOp(won, { op: "boardSave", player: P, board }).profile.boards.find((b) => b.id === board.id)!;
  const pink = save({ ...SESH_BOARD, deck: "#ff2f9e", shape: undefined });
  assert.equal(pink.deck, "#ff2f9e");
  assert.equal(pink.shape, "vieja");
  assert.equal(save({ ...DEFAULT_BOARD, shape: "vieja" }).shape, undefined);
});

console.log("Tabla de Christian y coronita del mes");
check("la de Christian toma su forma; la madera, solo si seguía como vino", () => {
  const old: BoardDesign = { id: "b-profe", name: "Tabla de Christian", deck: "#2b2420", grip: "#141418", wheels: "#ffd23f", top: null, bottom: null };
  const now = (b: BoardDesign) => applyProfileOp({ ...fresh(), boards: [DEFAULT_BOARD, b] }, { op: "profile", player: P }).profile.boards[1]!;
  assert.deepEqual(now(old), PROFE_BOARD);
  assert.equal(now({ ...old, deck: "#ff0000" }).deck, "#ff0000");
  assert.equal(now({ ...old, deck: "#ff0000" }).shape, "setentera");
  assert.equal(now({ ...PROFE_BOARD, deck: "#2b2420" }).deck, "#2b2420");
});
check("la coronita: del 1º hasta que cierra el mes siguiente; no se compra ni se pone sin ganarla, y al perderla se saca sola", () => {
  const realNow = Date.now;
  const at = (iso: string) => (Date.now = () => Date.parse(iso));
  const has = (p: PlayerProfile) => p.owned.includes(CROWN);
  const load = (p: PlayerProfile) => applyProfileOp(p, { op: "profile", player: P }).profile;
  const wear = (p: PlayerProfile) => applyProfileOp(p, { op: "outfit", player: P, outfit: { gorra: CROWN, zapas: "fit:zapas-negras" } }).profile;
  try {
    at("2027-01-01T00:00:01-03:00");
    const first = fresh();
    assert.ok(payMonthPrize(first, "2026-12", 1));
    const won = wear(load(first));
    assert.equal(won.outfit?.gorra, CROWN);
    assert.equal(load(won).owned.filter((o) => o === CROWN).length, 1);
    const second = fresh();
    payMonthPrize(second, "2026-12", 2);
    assert.equal(has(load(second)), false);
    assert.equal(wear(second).outfit?.gorra, undefined);
    assert.throws(() => applyProfileOp({ ...fresh(), coins: 9999 }, { op: "buy", player: P, item: CROWN }), /no existe/);
    at("2027-01-31T23:59:59-03:00");
    assert.ok(has(load(won)));
    // January closes: off it comes, and only it; the plaque stays.
    at("2027-02-01T00:00:01-03:00");
    const lost = load(won);
    assert.equal(has(lost), false);
    assert.equal(lost.outfit?.gorra, undefined);
    assert.equal(lost.outfit?.zapas, won.outfit?.zapas);
    assert.deepEqual(lost.champion, ["2026-12"]);
    // (a game that hasn't heard yet can still change the rest)
    assert.equal(wear(won).outfit?.zapas, won.outfit?.zapas);
    // The Polaroid: only January's first may have it on.
    const photo = podiumOf("2027-01", ["x", "y"].map((player) => ({ player, name: player, char: "gato_negro" })), () => won);
    assert.deepEqual(photo.top.map((e) => e.outfit.gorra), [CROWN, undefined]);
    // Won again: back, and it stays.
    payMonthPrize(lost, "2027-01", 1);
    assert.ok(has(load(lost)));
    // November's, before there were podiums: no crown.
    at("2026-12-31T20:00:00-03:00");
    assert.equal(has(load({ ...fresh(), champion: ["2026-11"] })), false);
  } finally {
    Date.now = realNow;
  }
});

console.log("Retos del día");
check("tres por día, uno de cada dificultad, todos existen en el juego", () => {
  for (let d = today; d < today + 60; d++) {
    const picks = dailyPicks(d);
    assert.equal(new Set(picks).size, 3);
    assert.deepEqual(
      picks.map((id) => DAILY_POOL.find((p) => p.id === id)!.tier),
      [1, 2, 3],
    );
  }
  assert.deepEqual([...CHALLENGE_IDS].sort(), DAILY_POOL.map((p) => p.id).sort());
  assert.equal(dailyQuests().length, 3);
  for (const q of dailyQuests()) assert.ok(q.daily && q.objectives.length === 1, q.id);
});
check("el server paga los de hoy (y ayer) una vez; no los de otro día ni inventados", () => {
  const id = dailyQuestId(today, dailyPicks(today)[2]!);
  const r = applyProfileOp(fresh(), { op: "quest", player: P, quest: id });
  assert.equal(r.reply.coins, dailyReward(id, today));
  assert.ok((r.reply.coins ?? 0) >= 10);
  assert.equal(applyProfileOp(r.profile, { op: "quest", player: P, quest: id }).profile.coins, r.profile.coins);
  assert.throws(() => applyProfileOp(fresh(), { op: "quest", player: P, quest: dailyQuestId(today - 3, dailyPicks(today - 3)[0]!) }), /ya no está/);
  const notToday = DAILY_POOL.find((p) => !dailyPicks(today).includes(p.id))!.id;
  assert.throws(() => applyProfileOp(fresh(), { op: "quest", player: P, quest: dailyQuestId(today, notToday) }), /ya no está/);
  assert.equal(dailyQuest(dailyQuestId(today, notToday)), null);
});
check("los retos viejos se borran del perfil", () => {
  const old = dailyQuestId(today - 5, dailyPicks(today - 5)[0]!);
  const p: PlayerProfile = { ...fresh(), quests: { [old]: 1, "c1-ollie": 1 } };
  const r = applyProfileOp(p, { op: "quest", player: P, quest: dailyQuestId(today, dailyPicks(today)[0]!) });
  assert.ok(!(old in r.profile.quests!));
  assert.ok("c1-ollie" in r.profile.quests!);
});

console.log("Invitados");
const BIG_LINE = {
  s: 3,
  pieces: ["Kickflip", "Heelflip", "360 Flip", "Hardflip", "Pop Shuvit", "FS Pop Shuvit", "Nollie 360 Flip", "Nollie Hardflip"].map((n) => ({ n, p: n.includes("Shuvit") ? 250 : 500 })),
};
check("el combo de un invitado no suma monedas: quedan pendientes (y no entra al ranking)", () => {
  const op = { op: "guestCombo" as const, player: P, points: 25000, line: BIG_LINE, session: "s" };
  const r = applyProfileOp(fresh(), op);
  // (3 for its 21,000 points, 16 for eight new tricks)
  assert.equal(r.reply.coins, 19);
  assert.equal(r.profile.pending, 19);
  assert.equal(r.profile.coins, 0);
  assert.equal(op.points, 0);
});
check(`al entrar pasan a la cuenta (hasta $${GUEST_PENDING_MAX}), una vez`, () => {
  const device: PlayerProfile = { ...fresh(), pending: 40 };
  const same = movePending(device, device)!;
  assert.equal(same.account.coins, 40);
  assert.equal(same.account.pending, 0);
  const account: PlayerProfile = { ...fresh(), id: "p_otra", coins: 100 };
  const other = movePending({ ...device, pending: 999 }, account)!;
  assert.equal(other.moved, GUEST_PENDING_MAX);
  assert.equal(other.account.coins, 100 + GUEST_PENDING_MAX);
  assert.equal(other.device.pending, 0);
  assert.equal(movePending(other.device, account), null);
});
check("un truco nuevo se paga una sola vez: lo que la cuenta ya cobró no se cobra otra vez como invitado", () => {
  const guest = applyProfileOp(fresh(), { op: "guestCombo" as const, player: P, points: 1, line: BIG_LINE, session: "s" }).profile;
  const account: PlayerProfile = { ...fresh(), id: "p_otra", coins: 0, trickPaid: ["Kickflip", "Heelflip", "Indy"] };
  const r = movePending(guest, account)!;
  assert.equal(r.moved, 19 - 4);
  assert.equal(r.account.trickPaid!.length, 9);
  assert.deepEqual(r.device.trickPaid, []);
  // Sin lugar para más pendientes, el truco no queda como pagado.
  const full = applyProfileOp({ ...fresh(), pending: GUEST_PENDING_MAX - 5 }, { op: "guestCombo" as const, player: P, points: 1, line: BIG_LINE, session: "s" });
  assert.equal(full.profile.pending, GUEST_PENDING_MAX);
  assert.equal(full.profile.trickPaid!.length, 1);
});

if (failures) {
  console.log(`\n${failures} fallaron`);
  process.exit(1);
}
console.log("\ntodo ok");
