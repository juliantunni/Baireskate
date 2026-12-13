/**
 * Park achievements and the monthly top, headless: `npx tsx scripts/achievement-check.ts`.
 * What unlocks each achievement (fed as the engine feeds the quest tracker), the server paying each
 * once, and the month's prizes paid once with the champion's plaque.
 */
import assert from "node:assert/strict";
import { ACHIEVEMENTS, ACHIEVEMENT_COINS } from "../lib/achievements-rewards";
import { ALTO_AIR, AchievementWatch, GRINDS, PRO_COMBO } from "../lib/quests/achievements-watch";
import { inPolygon } from "../lib/quests/quests";
import type { QuestInput, QuestSample } from "../lib/quests/types";
import { applyProfileOp, monthOf, monthPrize, payMonthPrize, MONTHLY_TOP } from "../lib/server/park-rules";
import { PILETON_ALTO, PRO, PRINCIPIANTE } from "../lib/skate/maps/villa-luro";
import { controls } from "../lib/skate/input";
import { SkaterSim, type SkateEvent } from "../lib/skate/physics";
import { GRIND_LINES, GRIND_LINE_BY_ID } from "../lib/skate/world";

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
const grindOn = (line: string, secs: number, style = "grind") => run(new AchievementWatch(), Math.round(secs / STEP) + 1, (_i, t) => ({ mode: "grind", grind: { style, time: t, line } }));
const event = (e: SkateEvent, s: Partial<QuestSample>): QuestInput => ({ kind: "event", e, s: sample(s) });

console.log("Logros: la lista");
check("entre 10 y 15 logros, ids únicos, todos pagan algo", () => {
  assert.ok(ACHIEVEMENTS.length >= 10 && ACHIEVEMENTS.length <= 15, `${ACHIEVEMENTS.length}`);
  assert.equal(new Set(ACHIEVEMENTS.map((a) => a.id)).size, ACHIEVEMENTS.length);
  for (const a of ACHIEVEMENTS) assert.ok(a.coins > 0 && a.coins <= 20 && a.name && a.text, a.id);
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
  const ride = (from: number, to: number) => run(new AchievementWatch(), 61, (i, t) => ({ mode: "grind", grind: { style: "grind", time: t, line: "barra-cuadrada", at: from + ((to - from) * i) / 60 } }));
  assert.ok(ride(0, len * 0.8).has("cuadrada"));
  assert.ok(!ride(len * 0.5, len).has("cuadrada"));
  assert.ok(!grindOn("barra-cuadrada", 5, "stall").has("cuadrada"));
});
check("gradas 2,5 s; el hubba del banco no es el de la pirámide", () => {
  assert.ok(grindOn("gradas-ne-1", 2.55).has("gradas"));
  assert.ok(!grindOn("gradas-ne-1", 2.3).has("gradas"));
  assert.ok(!run(new AchievementWatch(), 61, (i, t) => ({ mode: "grind", grind: { style: "slide", time: t, line: "hubba-bank-l", at: i } })).has("hubba"));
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
    return run(new AchievementWatch(), n + 3, (i) => ({ ...from, mode: i === 0 ? "ride" : i <= n ? "air" : end }));
  };
  assert.ok(air(alto, ALTO_AIR + 0.2).has("aire-alto"));
  assert.ok(!air(alto, ALTO_AIR - 0.3).has("aire-alto"));
  assert.ok(!air(prin, 2).has("aire-alto"));
  assert.ok(!air(alto, 2, "bail").has("aire-alto"));
});
check("ollie bajando la escalera del alto", () => {
  const w = new AchievementWatch();
  assert.deepEqual(w.feed(event({ type: "pop", nose: false }, { x: 1005, y: 87, z: 0, time: 10 })), []);
  assert.ok(w.feed(event({ type: "land", hard: false, spin: null }, { x: 891, y: 87, z: -20, time: 11 })).includes("escalera"));
  // Popping somewhere else doesn't count.
  const other = new AchievementWatch();
  other.feed(event({ type: "pop", nose: false }, { x: 600, y: 500, z: 0, time: 10 }));
  assert.ok(!other.feed(event({ type: "land", hard: false, spin: null }, { x: 891, y: 87, z: -20, time: 11 })).includes("escalera"));
});
check(`combo de ${PRO_COMBO}+ bancado adentro del pro`, () => {
  const pro = inside(PRO);
  const prin = inside(PRINCIPIANTE);
  const bank = (at: Pt, points: number) => new AchievementWatch().feed({ kind: "bank", combo: { names: ["Kickflip"], base: points, multiplier: 1, points }, s: sample(at) });
  assert.ok(bank(pro, PRO_COMBO).includes("pro-combo"));
  assert.ok(!bank(pro, PRO_COMBO - 1).includes("pro-combo"));
  assert.ok(!bank(prin, PRO_COMBO * 5).includes("pro-combo"));
});
check("primer graffiti: el trazo pintado", () => {
  assert.ok(new AchievementWatch().feed({ kind: "action", action: "paint" }).includes("graffiti"));
  assert.ok(!new AchievementWatch().feed({ kind: "action", action: "graffiti" }).includes("graffiti"));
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
  const watch = new AchievementWatch();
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
  assert.ok(realGrind("gradas-e-0-0", 110).has("gradas"));
  assert.ok(!realGrind("gradas-e-0-0", 45).has("gradas"));
});

console.log("Logros: el server paga una vez");
const P = "p_achievementcheck01";
check("paga sus monedas una vez, y no existe uno inventado", () => {
  const base = applyProfileOp(undefined, { op: "profile", player: P }).profile;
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

console.log("Top del mes");
check("el mes es el de Buenos Aires (UTC-3)", () => {
  assert.equal(monthOf(Date.UTC(2026, 11, 1, 2, 59)).month, "2026-11");
  const dec = monthOf(Date.UTC(2026, 11, 1, 3, 0));
  assert.equal(dec.month, "2026-12");
  assert.equal(dec.prev, "2026-11");
  assert.equal(dec.endsAt, Date.UTC(2027, 0, 1, 3, 0));
  assert.equal(monthOf(Date.UTC(2027, 0, 15)).prev, "2026-12");
});
check("premios: placa al 1º, prestigio al podio, monedas hasta el 10º", () => {
  assert.ok(monthPrize(1)?.plaque);
  assert.ok((monthPrize(1)?.prestige ?? 0) > (monthPrize(2)?.prestige ?? 0) && (monthPrize(2)?.prestige ?? 0) > (monthPrize(3)?.prestige ?? 0));
  for (let p = 2; p <= MONTHLY_TOP; p++) assert.ok(!monthPrize(p)?.plaque && (monthPrize(p)?.coins ?? 0) > 0, `${p}`);
  assert.equal(monthPrize(MONTHLY_TOP + 1), null);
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
  // Another month, 5th: coins, no plaque.
  assert.ok(payMonthPrize(profile, "2026-12", 5));
  assert.deepEqual(profile.champion, ["2026-11"]);
  // The plaque survives the next op.
  const kept = applyProfileOp(profile, { op: "profile", player: P }).profile;
  assert.deepEqual(kept.champion, ["2026-11"]);
  assert.deepEqual(kept.monthPrizes, ["2026-11", "2026-12"]);
});

if (failures) {
  console.log(`\n${failures} fallaron`);
  process.exit(1);
}
console.log("\ntodo ok");
