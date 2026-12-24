/**
 * Clothes, headless: `npx tsx scripts/outfit-check.ts`. The catalog is sound, the server sells each
 * piece once at its price and lets you wear only what's yours (or free), and an outfit survives the
 * trip through the live server (encodeOutfit / its FIT check).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { OUTFIT_ITEMS } from "../lib/outfit/catalog";
import { OUTFIT_CATEGORIES, OUTFIT_ID, decodeOutfit, encodeOutfit, type Outfit } from "../lib/outfit/types";
import { isYours, onSale } from "../lib/outfit/rotation";
import { applyProfileOp } from "../lib/server/park-rules";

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
const P = "p_outfitcheck000001";
const rich = () => {
  const p = applyProfileOp(undefined, { op: "profile", player: P }).profile;
  p.coins = 500;
  return p;
};

console.log("El catálogo");
check("ids únicos con fit:, categorías válidas, precios enteros, una gratis por categoría", () => {
  assert.equal(new Set(OUTFIT_ITEMS.map((i) => i.id)).size, OUTFIT_ITEMS.length);
  for (const i of OUTFIT_ITEMS) {
    assert.ok(OUTFIT_ID.test(i.id), i.id);
    assert.ok(OUTFIT_CATEGORIES.includes(i.category), i.id);
    assert.ok(Number.isInteger(i.price) && i.price >= 0 && i.price <= 500, i.id);
  }
  for (const c of OUTFIT_CATEGORIES) assert.ok(OUTFIT_ITEMS.some((i) => i.category === c && i.price === 0 && !i.season), `gratis en ${c}`);
});

console.log("Comprar y ponerse");
const paid = OUTFIT_ITEMS.find((i) => i.price > 0)!;
const free = OUTFIT_ITEMS.find((i) => i.price === 0 && !i.season)!;
check("comprar cobra el precio una vez", () => {
  const p = rich();
  const a = applyProfileOp(p, { op: "buy", player: P, item: paid.id }).profile;
  assert.equal(a.coins, 500 - paid.price);
  assert.ok(a.owned.includes(paid.id));
  const b = applyProfileOp(a, { op: "buy", player: P, item: paid.id }).profile;
  assert.equal(b.coins, a.coins);
});
check("sin monedas no se compra", () => {
  const p = rich();
  p.coins = paid.price - 1;
  assert.throws(() => applyProfileOp(p, { op: "buy", player: P, item: paid.id }), /monedas/);
});
check("ponerse: lo gratis siempre, lo pago solo si es tuyo, y en su categoría", () => {
  const p = rich();
  const wearFree = applyProfileOp(p, { op: "outfit", player: P, outfit: { [free.category]: free.id } }).profile;
  assert.equal(wearFree.outfit?.[free.category], free.id);
  assert.throws(() => applyProfileOp(p, { op: "outfit", player: P, outfit: { [paid.category]: paid.id } }), /todavía no/);
  const bought = applyProfileOp(p, { op: "buy", player: P, item: paid.id }).profile;
  const worn = applyProfileOp(bought, { op: "outfit", player: P, outfit: { [paid.category]: paid.id } }).profile;
  assert.equal(worn.outfit?.[paid.category], paid.id);
  const other = OUTFIT_CATEGORIES.find((c) => c !== paid.category)!;
  assert.throws(() => applyProfileOp(bought, { op: "outfit", player: P, outfit: { [other]: paid.id } as Outfit }), /no existe/);
  assert.throws(() => applyProfileOp(p, { op: "outfit", player: P, outfit: { gorra: "fit:inventada" } }), /no existe/);
  // Taking everything off is fine, and what you wear survives other ops.
  assert.deepEqual(applyProfileOp(worn, { op: "outfit", player: P, outfit: {} }).profile.outfit, {});
  assert.equal(applyProfileOp(worn, { op: "profile", player: P }).profile.outfit?.[paid.category], paid.id);
});

console.log("Regalo de las fiestas");
check("gratis hasta el último día incluido; después queda solo para quien se lo puso", () => {
  const hat = OUTFIT_ITEMS.find((i) => i.season)!;
  const last = Date.parse(`${hat.season!.until}T23:59:00-03:00`);
  const after = last + 2 * 60e3;
  assert.ok(onSale(hat.id, last) && isYours(hat, [], last));
  assert.ok(!onSale(hat.id, after) && !isYours(hat, [], after) && isYours(hat, [hat.id], after));
  const clock = Date.now;
  try {
    Date.now = () => last;
    const worn = applyProfileOp(rich(), { op: "outfit", player: P, outfit: { gorra: hat.id } }).profile;
    assert.ok(worn.owned.includes(hat.id));
    assert.equal(worn.coins, 500);
    Date.now = () => after;
    const again = applyProfileOp(applyProfileOp(worn, { op: "outfit", player: P, outfit: {} }).profile, { op: "outfit", player: P, outfit: { gorra: hat.id } }).profile;
    assert.equal(again.outfit?.gorra, hat.id);
    assert.equal(again.owned.filter((i) => i === hat.id).length, 1);
    assert.throws(() => applyProfileOp(rich(), { op: "outfit", player: P, outfit: { gorra: hat.id } }), /ya no está/);
  } finally {
    Date.now = clock;
  }
});

console.log("Online");
check("encode/decode ida y vuelta, y basura afuera", () => {
  const full: Outfit = {};
  for (const c of OUTFIT_CATEGORIES) full[c] = OUTFIT_ITEMS.find((i) => i.category === c)!.id;
  assert.deepEqual(decodeOutfit(encodeOutfit(full)), full);
  assert.deepEqual(decodeOutfit("g=fit:x,q=fit:y,r=<script>"), { gorra: "fit:x" });
  assert.equal(encodeOutfit({}), "");
});
check("el server en vivo deja pasar cualquier outfit del catálogo (su FIT)", () => {
  const src = readFileSync(new URL("../../realtime/server.mjs", import.meta.url), "utf8");
  const m = /const FIT = (\/.+\/);/.exec(src);
  assert.ok(m, "no encontré FIT en realtime/server.mjs");
  const FIT = new Function(`return ${m![1]}`)() as RegExp;
  const full: Outfit = {};
  for (const c of OUTFIT_CATEGORIES) full[c] = [...OUTFIT_ITEMS].reverse().find((i) => i.category === c)!.id;
  assert.ok(FIT.test(encodeOutfit(full)));
  for (const i of OUTFIT_ITEMS) assert.ok(FIT.test(encodeOutfit({ [i.category]: i.id })), i.id);
  assert.ok(!FIT.test("g=fit:x,<b>"));
});

if (failures) {
  console.log(`\n${failures} fallaron`);
  process.exit(1);
}
console.log("\ntodo ok");
