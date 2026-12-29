/**
 * Park achievements and the monthly top, headless: `npx tsx scripts/achievement-check.ts`.
 * What unlocks each achievement (fed as the engine feeds the quest tracker), the server paying each
 * once, and the month's prizes paid once with the champion's plaque.
 */
import assert from "node:assert/strict";
import { ACHIEVEMENTS, ACHIEVEMENT_COINS, CATEGORY_ACHIEVEMENTS } from "../lib/achievements-rewards";
import { LEVELS, TRICK_CATALOG, trickLevel } from "../lib/progress/catalog";
import { ALTO_AIR, AchievementWatch, MANUAL_DIST, TUBE_LOOPS, DIOGENES_DAYS, FALLS, FALLS_IN_ROW, GRINDS, PRO_COMBO, nextStreak, streakNow, type Streak } from "../lib/quests/achievements-watch";
import { dayNumber } from "../lib/quests/diogenes";
import { inPolygon } from "../lib/quests/quests";
import type { QuestInput, QuestSample } from "../lib/quests/types";
import { applyProfileOp, monthOf, monthOfWeek, monthPrize, payMonthPrize, publicCardOf, rankMonth, weekPoints, weeksOfMonth, MONTHLY_TOP } from "../lib/server/park-rules";
import { CURRENT_QUESTS } from "../lib/quests/rewards";
import { QUESTS } from "../lib/quests/quests";
import { PILETON_ALTO, PRO, PRINCIPIANTE } from "../lib/skate/maps/villa-luro";
import { controls } from "../lib/skate/input";
import { SkaterSim, type SkateEvent } from "../lib/skate/physics";
import { GRIND_LINES, GRIND_LINE_BY_ID } from "../lib/skate/world";

/** A clock at noon in Buenos Aires (15:00 UTC), so "Trasnoche" stays out of the other checks. */
const NOON = () => Date.UTC(2026, 11, 13, 15);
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

type Pt = { x: number; y: number };
/** A point well inside a polygon (its vertices' average, checked). */
const inside = (poly: readonly Pt[]): Pt => {
  const c = { x: poly.reduce((a, p) => a + p.x, 0) / poly.length, y: poly.reduce((a, p) => a + p.y, 0) / poly.length };
  assert.ok(inPolygon(poly, c.x, c.y), "the centre of the polygon should be inside it");
  return c;
};
const sample = (over: Partial<QuestSample> = {}): QuestSample => ({ x: 0, y: 0, z: 0, speed: 0, heading: 0, mode: "ride", braking: false, manual: null, grind: null, time: 0, ...over });
const STEP = 1 / 60;
/** Feeds a run of steps; returns everything unlocked. */
function run(watch: AchievementWatch, steps: number, at: (i: number, t: number) => Partial<QuestSample>, t0 = 0): Set<string> {
  const got = new Set<string>();
  for (let i = 0; i < steps; i++) {
    const t = t0 + i * STEP;
    for (const id of watch.feed({ kind: "step", s: sample({ ...at(i, t), time: t }), dt: STEP })) got.add(id);
  }
  return got;
}
const grindOn = (line: string, secs: number, style = "grind") => run(new AchievementWatch(NOON), Math.round(secs / STEP) + 1, (_i, t) => ({ mode: "grind", grind: { style, time: t, line } }));
const event = (e: SkateEvent, s: Partial<QuestSample>): QuestInput => ({ kind: "event", e, s: sample(s) });

console.log("Logros: la lista");
check("entre 10 y 25 logros, ids únicos, todos dan algo (monedas o una tabla)", () => {
  assert.ok(ACHIEVEMENTS.length >= 10 && ACHIEVEMENTS.length <= 25, `${ACHIEVEMENTS.length}`);
  assert.equal(new Set(ACHIEVEMENTS.map((a) => a.id)).size, ACHIEVEMENTS.length);
  for (const a of ACHIEVEMENTS) assert.ok((a.coins > 0 || a.board) && a.coins <= 20 && a.name && a.text, a.id);
});
check("cada logro de grind existe en la lista y su línea existe en el park", () => {
  const ids = GRIND_LINES.map((l) => l.id);
  for (const g of GRINDS) {
    assert.ok(ACHIEVEMENT_COINS[g.id] !== undefined, g.id);
    assert.ok(ids.some(g.on), `ninguna línea del park para ${g.id}`);
  }
});

console.log("Logros: qué los desbloquea");
check("la barra cuadrada se cuenta por lo recorrido, no por el tiempo (un stall quieto no vale)", () => {
  const len = GRIND_LINE_BY_ID.get("barra-cuadrada")!.length;
  const ride = (from: number, to: number) => run(new AchievementWatch(NOON), 61, (i, t) => ({ mode: "grind", grind: { style: "grind", time: t, line: "barra-cuadrada", at: from + ((to - from) * i) / 60 } }));
  assert.ok(ride(0, len * 0.8).has("cuadrada"));
  assert.ok(!ride(len * 0.5, len).has("cuadrada"));
  assert.ok(!grindOn("barra-cuadrada", 5, "stall").has("cuadrada"));
});
check("gradas 2,5 s; el hubba del banco no es el de la pirámide", () => {
  assert.ok(grindOn("gradas-ne-1", 2.55).has("gradas"));
  assert.ok(!grindOn("gradas-ne-1", 2.3).has("gradas"));
  assert.ok(!run(new AchievementWatch(NOON), 61, (i, t) => ({ mode: "grind", grind: { style: "slide", time: t, line: "hubba-bank-l", at: i } })).has("hubba"));
});
check("volcán: tiene que ser un stall en el borde", () => {
  assert.ok(grindOn("volcano-rim-0", 0.5, "stall").has("volcan"));
  assert.ok(!grindOn("volcano-rim-0", 2, "grind").has("volcan"));
});
check("aire de más de 1 s saliendo del piletón alto: sí; corto, o de otro lado, o cayéndote: no", () => {
  const alto = inside(PILETON_ALTO);
  const prin = inside(PRINCIPIANTE);
  const air = (from: Pt, secs: number, end: QuestSample["mode"] = "ride") => {
    const n = Math.round(secs / STEP);
    return run(new AchievementWatch(NOON), n + 3, (i) => ({ ...from, mode: i === 0 ? "ride" : i <= n ? "air" : end }));
  };
  assert.ok(air(alto, ALTO_AIR + 0.2).has("aire-alto"));
  assert.ok(!air(alto, ALTO_AIR - 0.3).has("aire-alto"));
  assert.ok(!air(prin, 2).has("aire-alto"));
  assert.ok(!air(alto, 2, "bail").has("aire-alto"));
});
check("ollie bajando la escalera del alto", () => {
  const w = new AchievementWatch(NOON);
  assert.deepEqual(w.feed(event({ type: "pop", nose: false }, { x: 1005, y: 87, z: 0, time: 10 })), []);
  assert.ok(w.feed(event({ type: "land", hard: false, spin: null }, { x: 891, y: 87, z: -20, time: 11 })).includes("escalera"));
  // Popping somewhere else doesn't count.
  const other = new AchievementWatch(NOON);
  other.feed(event({ type: "pop", nose: false }, { x: 600, y: 500, z: 0, time: 10 }));
  assert.ok(!other.feed(event({ type: "land", hard: false, spin: null }, { x: 891, y: 87, z: -20, time: 11 })).includes("escalera"));
});
check(`combo de ${PRO_COMBO}+ bancado adentro del pro`, () => {
  const pro = inside(PRO);
  const prin = inside(PRINCIPIANTE);
  const bank = (at: Pt, points: number) => new AchievementWatch(NOON).feed({ kind: "bank", combo: { names: ["Kickflip"], base: points, multiplier: 1, points }, s: sample(at) });
  assert.ok(bank(pro, PRO_COMBO).includes("pro-combo"));
  assert.ok(!bank(pro, PRO_COMBO - 1).includes("pro-combo"));
  assert.ok(!bank(prin, PRO_COMBO * 5).includes("pro-combo"));
});
check("primer graffiti: el trazo pintado", () => {
  assert.ok(new AchievementWatch(NOON).feed({ kind: "action", action: "paint" }).includes("graffiti"));
  assert.ok(!new AchievementWatch(NOON).feed({ kind: "action", action: "graffiti" }).includes("graffiti"));
});

console.log("Logros de grind con la física de verdad (equilibrio perfecto)");
/** Locks a grind on `id` a tenth along at `speed`, holds it (right stick held, balance kept) and feeds the watch. */
function realGrind(id: string, speed: number): Set<string> {
  const line = GRIND_LINE_BY_ID.get(id)!;
  const sim = new SkaterSim();
  controls.releaseAll();
  sim.s.heading = Math.atan2(line.dy, line.dx);
  Object.assign(sim.s, { x: line.ax, y: line.ay, z: line.h, vx: line.dx * speed, vy: line.dy * speed });
  controls.flickBegin();
  assert.ok((sim as unknown as { lockGrind: (...a: unknown[]) => boolean }).lockGrind(line, line.length * 0.1, speed, speed), `no engancha ${id}`);
  sim.s.mode = "grind";
  const watch = new AchievementWatch(NOON);
  const got = new Set<string>();
  const dt = 1 / 120;
  for (let k = 0; k < 900; k++) {
    if (sim.s.grind) {
      sim.s.grind.balance = 0;
      sim.s.grind.balanceVel = 0;
    }
    sim.step(dt, true);
    sim.drain();
    const g = sim.s.mode === "grind" ? sim.s.grind : null;
    for (const a of watch.feed({ kind: "step", dt, s: sample({ x: sim.s.x, y: sim.s.y, z: sim.s.z, mode: sim.s.mode, time: k * dt, grind: g ? { style: g.style, time: g.time, line: g.line.id, at: g.s } : null }) })) got.add(a);
  }
  controls.releaseAll();
  return got;
}
check("barras cuadrada y circular de punta a punta a velocidad normal; muy lento no llega", () => {
  assert.ok(realGrind("barra-cuadrada", 70).has("cuadrada"));
  assert.ok(realGrind("barra-circular", 70).has("circular"));
  assert.ok(!realGrind("barra-cuadrada", 35).has("cuadrada"));
});
check("hubba de la pirámide: desde arriba, bajándolo entero", () => {
  assert.ok(realGrind("hubba-pyramid-left-top-l", 70).has("hubba"));
  assert.ok(realGrind("hubba-pyramid-right-down-r", 50).has("hubba"));
});
check("gradas: 2,5 s con velocidad; despacio no alcanza", () => {
  assert.ok(realGrind("gradas-e-0-0", 110).has("gradas"), "rápido sí");
  // (with the grinds of 23-dic, less friction and down to 5 of speed, 45 lasts 2,9 s: 35 doesn't)
  assert.ok(!realGrind("gradas-e-0-0", 35).has("gradas"), "despacio no");
});

console.log("Logros: el server paga una vez");
const P = "p_achievementcheck01";
check("paga sus monedas una vez, y no existe uno inventado", () => {
  // (a S.K.A.T.E won, as the server records it from the live server)
  const base = { ...applyProfileOp(undefined, { op: "profile", player: P }).profile, wonModes: ["skate"] };
  const first = applyProfileOp(base, { op: "achievement", player: P, id: "skate" });
  assert.equal(first.reply.coins, ACHIEVEMENT_COINS.skate);
  assert.equal(first.profile.coins, base.coins + ACHIEVEMENT_COINS.skate!);
  assert.ok(first.profile.achievements?.skate);
  const again = applyProfileOp(first.profile, { op: "achievement", player: P, id: "skate" });
  assert.equal(again.reply.coins, 0);
  assert.equal(again.profile.coins, first.profile.coins);
  assert.throws(() => applyProfileOp(base, { op: "achievement", player: P, id: "inventado" }), /no existe/);
  // (carried over by other ops)
  const later = applyProfileOp(first.profile, { op: "profile", player: P }).profile;
  assert.ok(later.achievements?.skate);
});

console.log("Logros: lo que el server puede chequear, lo chequea");
check("sin pruebas no paga: compe, S.K.A.T.E, pro-combo, misiones, Discípulo; los demás piden una línea contada", () => {
  const base = applyProfileOp(undefined, { op: "profile", player: P }).profile;
  for (const id of ["compe", "skate", "pro-combo", "misiones", "diogenes-30", "cuadrada", "tunel"]) assert.throws(() => applyProfileOp(base, { op: "achievement", player: P, id }), /todavía no/, id);
  assert.ok(applyProfileOp({ ...base, compWins: 1 }, { op: "achievement", player: P, id: "compe" }).reply.coins);
  assert.ok(applyProfileOp({ ...base, bestCombo: 2500 }, { op: "achievement", player: P, id: "pro-combo" }).reply.coins);
  assert.ok(applyProfileOp({ ...base, daily: { day: 1, streak: 1, best: 30 } }, { op: "achievement", player: P, id: "diogenes-30" }).reply.coins);
  assert.ok(applyProfileOp({ ...base, lineAt: Date.now() }, { op: "achievement", player: P, id: "cuadrada" }).reply.coins);
  const all = Object.fromEntries(CURRENT_QUESTS.map((q) => [q, 1]));
  assert.ok(applyProfileOp({ ...base, quests: all }, { op: "achievement", player: P, id: "misiones" }).reply.coins);
  // The quests "Misión cumplida" checks are the park's quests now.
  assert.deepEqual([...CURRENT_QUESTS].sort(), QUESTS.map((q) => q.id).sort());
});
check("las categorías: con los trucos aprendidos, una vez; Profesional da la Tabla Pro", () => {
  const base = applyProfileOp(undefined, { op: "profile", player: P }).profile;
  const know = (n: number) => ({ ...base, learned: TRICK_CATALOG.slice(0, n).map((t) => t.id) });
  assert.deepEqual(CATEGORY_ACHIEVEMENTS.map((a) => a.name), LEVELS.slice(1).map((l) => l.name));
  for (const a of CATEGORY_ACHIEVEMENTS) {
    assert.equal(trickLevel(a.tricks!), a.name);
    assert.notEqual(trickLevel(a.tricks! - 1), a.name);
    assert.throws(() => applyProfileOp(know(a.tricks! - 1), { op: "achievement", player: P, id: a.id }), /todavía no/, a.id);
    const { profile, reply } = applyProfileOp(know(a.tricks!), { op: "achievement", player: P, id: a.id });
    assert.equal(reply.coins, a.coins);
    assert.equal(profile.boards.length, base.boards.length + (a.board ? 1 : 0));
    const again = applyProfileOp(profile, { op: "achievement", player: P, id: a.id }).profile;
    assert.deepEqual([again.coins, again.boards.length], [profile.coins, profile.boards.length]);
  }
  // (the prize can be ridden, and drawn over and saved like any other)
  const pro = applyProfileOp(know(TRICK_CATALOG.length), { op: "achievement", player: P, id: "cat-profesional" }).profile;
  const board = pro.boards.at(-1)!;
  assert.equal(applyProfileOp(pro, { op: "boardSelect", player: P, id: board.id }).profile.activeBoard, "b-pro");
  assert.deepEqual(applyProfileOp(pro, { op: "boardSave", player: P, board }).profile.boards.at(-1), board);
  // (whoever got one of the first designs has it swapped for the one now)
  const { model: _, ...old } = board;
  for (const was of [{ ...old, wheels: "#ffc93c" }, { ...old, trucks: "#17141f" }, { ...old, pro: "Ana" }, { ...old, proName: "ANA" }]) {
    assert.deepEqual(applyProfileOp({ ...pro, boards: [...base.boards, was] }, { op: "profile", player: P }).profile.boards.at(-1), board);
  }
  // Their name on it: printed, printed again with a new one, kept with other colours, and gone once they draw over it.
  const png = (s: string) => `data:image/png;base64,${s}`;
  const save = (p: typeof pro, over: object) => applyProfileOp(p, { op: "boardSave", player: P, board: { ...p.boards.at(-1)!, ...over } }).profile;
  const ana = save(pro, { bottom: png("ana"), model: "Ana" });
  assert.equal(ana.boards.at(-1)!.model, "Ana");
  assert.equal(save(ana, { deck: "#112233" }).boards.at(-1)!.model, "Ana");
  assert.equal(save(ana, { bottom: png("bea"), model: "Bea" }).boards.at(-1)!.model, "Bea");
  const drawn = save(ana, { bottom: png("dibujo") });
  assert.equal(drawn.boards.at(-1)!.model, undefined);
  assert.equal(save(drawn, { model: "Ana" }).boards.at(-1)!.model, undefined);
  // (any other board never has one)
  const plain = applyProfileOp(base, { op: "boardSave", player: P, board: { ...base.boards[0]!, model: "Ana" } }).profile;
  assert.equal(plain.boards[0]!.model, undefined);
});
check("ganar un S.K.A.T.E (verificado) anota el modo", () => {
  const base = applyProfileOp(undefined, { op: "profile", player: P }).profile;
  const won = applyProfileOp(base, { op: "prestigeGrant", player: P, comp: "c9", points: 20, mode: "skate" }).profile;
  assert.deepEqual(won.wonModes, ["skate"]);
  assert.ok(applyProfileOp(won, { op: "achievement", player: P, id: "skate" }).reply.coins);
});

console.log("Top semanal y mensual");
check("el mes va del 1 al último día, con las semanas que terminan en él", () => {
  assert.equal(monthOfWeek("2026-11-30"), "2026-12");
  // Split between two months: whole for the one it ends in.
  assert.equal(monthOfWeek("2026-12-28"), "2027-01");
  assert.deepEqual(weeksOfMonth("2026-12"), ["2026-11-30", "2026-12-07", "2026-12-14", "2026-12-21"]);
  assert.deepEqual(weeksOfMonth("2027-01"), ["2026-12-28", "2027-01-04", "2027-01-11", "2027-01-18", "2027-01-25"]);
  // Every week of a few years in one month, and only one.
  const months = Array.from({ length: 36 }, (_, i) => `${2026 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`);
  const all = months.flatMap(weeksOfMonth);
  assert.equal(new Set(all).size, all.length);
  all.slice(1).forEach((w, i) => assert.equal(Date.parse(w) - Date.parse(all[i]!), 7 * 86_400_000));
  const dec = monthOf(Date.UTC(2026, 11, 14, 12));
  assert.equal(dec.month, "2026-12");
  assert.equal(dec.prev, "2026-11");
  assert.equal(dec.endsAt, Date.UTC(2027, 0, 1, 3, 0));
  // December 31st, 23:59 in Buenos Aires: still December.
  assert.equal(monthOf(Date.UTC(2027, 0, 1, 2, 59)).month, "2026-12");
  assert.equal(monthOf(Date.UTC(2027, 0, 1, 3, 0)).month, "2027-01");
  assert.equal(monthOf(Date.UTC(2027, 0, 15)).prev, "2026-12");
});
check("el top 5 de cada semana suma puntos; empate: más semanas ganadas, después el mejor combo", () => {
  const row = (player: string, best: number, at = 0) => ({ player, name: player, char: "rata", best, at });
  const w1 = [row("a", 9000), row("b", 8000), row("c", 7000), row("d", 6000), row("e", 5000), row("f", 4000)];
  const w2 = [row("b", 9500), row("a", 9000), row("f", 100)];
  const month = rankMonth([w1, w2]);
  // (a and b: 17 points and a week won each; b's best combo is bigger)
  assert.deepEqual(month.map((r) => [r.player, r.points]), [["b", 17], ["a", 17], ["c", 5], ["f", 5], ["d", 3], ["e", 1]]);
  assert.equal(month[0]!.wins, 1);
  assert.equal(month[0]!.best, 9500);
  assert.equal(weekPoints(1), 10);
  assert.equal(weekPoints(6), 0);
});
check("premios: los 3 primeros (placa al 1º), nadie más", () => {
  assert.equal(MONTHLY_TOP, 5);
  assert.ok(monthPrize(1)?.plaque);
  assert.ok((monthPrize(1)?.prestige ?? 0) > (monthPrize(2)?.prestige ?? 0) && (monthPrize(2)?.prestige ?? 0) > (monthPrize(3)?.prestige ?? 0));
  for (let p = 2; p <= 3; p++) assert.ok(!monthPrize(p)?.plaque && (monthPrize(p)?.coins ?? 0) > 0, `${p}`);
  assert.equal(monthPrize(4), null);
  assert.equal(monthPrize(0), null);
});
check("se paga una sola vez por mes; la placa queda en el perfil", () => {
  const profile = applyProfileOp(undefined, { op: "profile", player: P }).profile;
  const coins = profile.coins;
  assert.ok(payMonthPrize(profile, "2026-11", 1));
  assert.equal(profile.coins, coins + monthPrize(1)!.coins);
  assert.equal(profile.prestige, monthPrize(1)!.prestige);
  assert.deepEqual(profile.champion, ["2026-11"]);
  assert.ok(!payMonthPrize(profile, "2026-11", 1));
  assert.equal(profile.coins, coins + monthPrize(1)!.coins);
  // Another month, 3rd: coins, no plaque.
  assert.ok(payMonthPrize(profile, "2026-12", 3));
  assert.ok(!payMonthPrize(profile, "2027-01", 4), "4º no cobra");
  assert.deepEqual(profile.champion, ["2026-11"]);
  // The plaque survives the next op.
  const kept = applyProfileOp(profile, { op: "profile", player: P }).profile;
  assert.deepEqual(kept.champion, ["2026-11"]);
  assert.deepEqual(kept.monthPrizes, ["2026-11", "2026-12"]);
});

console.log("Logros ocultos y la racha de Diógenes");
const bail: QuestInput = { kind: "event", e: { type: "bail", reason: "test" }, s: sample() };
const bankAt = (w: AchievementWatch) => w.feed({ kind: "bank", combo: { names: ["Ollie"], base: 10, multiplier: 1, points: 10 }, s: sample() });
check("hay logros ocultos, y están en la lista que paga el server", () => {
  for (const id of ["golpes", "sisifo", "trasnoche"]) {
    assert.ok(ACHIEVEMENTS.find((a) => a.id === id)?.hidden, id);
    assert.ok(ACHIEVEMENT_COINS[id] > 0, id);
  }
  assert.ok(ACHIEVEMENT_COINS["diogenes-30"] > 0);
});
check(`"Cien golpes" a la caída ${FALLS} (sumando entre sesiones), no antes`, () => {
  const w = new AchievementWatch(NOON);
  w.counts = { falls: FALLS - 2, fallsInRow: 0 };
  assert.ok(!w.feed(bail).includes("golpes"));
  bankAt(w);
  assert.ok(w.feed(bail).includes("golpes"));
  assert.ok(w.changed);
});
check(`"Sísifo": ${FALLS_IN_ROW} caídas seguidas; bancar un combo lo corta`, () => {
  const w = new AchievementWatch(NOON);
  for (let i = 0; i < FALLS_IN_ROW - 1; i++) assert.ok(!w.feed(bail).includes("sisifo"));
  bankAt(w);
  assert.equal(w.counts.fallsInRow, 0);
  for (let i = 0; i < FALLS_IN_ROW - 1; i++) assert.ok(!w.feed(bail).includes("sisifo"));
  assert.ok(w.feed(bail).includes("sisifo"));
});
check('"Trasnoche" entre las 3 y las 5 (hora de Buenos Aires), no a las 2 ni a las 5', () => {
  const at = (h: number, m = 0) => run(new AchievementWatch(() => Date.UTC(2026, 11, 13, h + 3, m)), 2, () => ({})).has("trasnoche");
  assert.ok(at(3) && at(4, 59));
  assert.ok(!at(2, 59) && !at(5) && !at(12));
});
check(`racha de Diógenes: un día por día, se corta si faltás uno, logro a los ${DIOGENES_DAYS}`, () => {
  let s: Streak = { day: -10, days: 0 };
  const d0 = dayNumber(Date.UTC(2026, 11, 13, 15));
  s = nextStreak(s, d0);
  assert.equal(s.days, 1);
  assert.equal(nextStreak(s, d0), s, "el mismo día cuenta una vez");
  for (let i = 1; i < DIOGENES_DAYS; i++) s = nextStreak(s, d0 + i);
  assert.equal(s.days, DIOGENES_DAYS);
  assert.equal(streakNow(s, d0 + DIOGENES_DAYS), DIOGENES_DAYS, "ayer cuenta");
  assert.equal(streakNow(s, d0 + DIOGENES_DAYS + 1), 0, "faltaste un día");
  assert.equal(nextStreak(s, d0 + DIOGENES_DAYS + 1).days, 1);
});

console.log("Túnel, manual largo");
check(`"Lavarropas": ${TUBE_LOOPS} vueltas en el túnel; caerse las vuelve a cero; el cradle no cuenta`, () => {
  const w = new AchievementWatch(NOON);
  const loop = (tube = true) => {
    const got = new Set<string>();
    for (const upZ of [1, 0, -0.9, 0, 1]) for (const id of w.feed({ kind: "step", s: sample({ shell: { tube, upZ } }), dt: STEP })) got.add(id);
    return got;
  };
  loop();
  loop(false);
  w.feed({ kind: "step", s: sample({ mode: "bail" }), dt: STEP });
  loop();
  assert.ok(!loop().has("tunel"), "counted across a fall or in the cradle");
  assert.ok(loop().has("tunel"));
});
check(`"Equilibrista": un manual de ${MANUAL_DIST / 15} m (cortarlo empieza de nuevo)`, () => {
  const w = new AchievementWatch(NOON);
  const manual = (secs: number, speed: number) => run(w, Math.round(secs / STEP), () => ({ manual: { nose: false, time: 0 }, speed }));
  assert.ok(!manual(1.5, 120).has("manual-20"));
  run(w, 1, () => ({}));
  assert.ok(!manual(1.5, 120).has("manual-20"), "two short manuals added up");
  assert.ok(manual(1.2, 120).has("manual-20"));
});

console.log("Chusmear: la ficha pública");
check("logros, compes ganadas y placas del podio (con el puesto), sin monedas ni ids", () => {
  let profile = applyProfileOp(undefined, { op: "profile", player: P }).profile;
  profile = { ...profile, wonModes: ["skate"] };
  profile = applyProfileOp(profile, { op: "achievement", player: P, id: "skate" } as never).profile;
  profile = applyProfileOp(profile, { op: "prestigeGrant", player: P, comp: "c1", points: 30 } as never).profile;
  profile = applyProfileOp(profile, { op: "prestigeGrant", player: P, comp: "c1", points: 30 } as never).profile;
  payMonthPrize(profile, "2026-10", 2);
  payMonthPrize(profile, "2026-11", 1);
  payMonthPrize(profile, "2026-12", 7);
  const kept = applyProfileOp(profile, { op: "profile", player: P }).profile;
  const card = publicCardOf(kept)!;
  assert.equal(card.achievements, 1);
  assert.equal(card.compWins, 1, "la misma compe paga una vez");
  assert.deepEqual(card.plaques, [{ month: "2026-11", place: 1 }, { month: "2026-10", place: 2 }]);
  assert.ok(card.prestige > 0 && card.board);
  for (const key of ["coins", "id", "owned"]) assert.ok(!(key in card), key);
});
check("campeones de antes (sin puesto guardado) tienen su placa de 1º", () => {
  assert.deepEqual(publicCardOf({ champion: ["2026-09"] })!.plaques, [{ month: "2026-09", place: 1 }]);
  assert.equal(publicCardOf(undefined), null);
});

if (failures) {
  console.log(`\n${failures} fallaron`);
  process.exit(1);
}
console.log("\ntodo ok");
