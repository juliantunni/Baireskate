/**
 * Playing a level of /admin nothing counts (lib/skate/level.ts): what would pay, spend, or be kept of you goes nowhere.
 * `npx tsx scripts/level-quiet-check.mts`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const sent: string[] = [];
const kept = new Map<string, string>();
const storage = {
  getItem: (k: string) => kept.get(k) ?? null,
  setItem: (k: string, v: string) => void kept.set(k, v),
  removeItem: (k: string) => void kept.delete(k),
};
const park = readFileSync(new URL("./fixtures/demo-aire.park.json", import.meta.url), "utf8");
const set = (name: string, value: unknown) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
set("window", Object.assign(new EventTarget(), { __seshPark: park, __seshLevel: { id: "demo-aire", name: "Demo", decor: null }, location: new URL("http://localhost/admin/nivel?id=demo-aire"), localStorage: storage, matchMedia: () => null }));
set("localStorage", storage);
set("location", new URL("http://localhost/admin/nivel?id=demo-aire"));
set("document", Object.assign(new EventTarget(), { visibilityState: "visible", referrer: "", documentElement: {} }));
set("navigator", { userAgent: "Chrome", sendBeacon: (url: string) => (sent.push(`beacon ${url}`), true) });
set("fetch", async (url: string, init?: RequestInit) => {
  sent.push(`${init?.method ?? "GET"} ${url} ${String(init?.body ?? "")}`);
  return Response.json({ profile: { coins: 500, owned: [], bestCombo: 0, boards: [] } });
});

const { ACTIVE_MAP } = await import("../lib/skate/maps/index.ts");
const { legacy } = await import("../lib/legacy/client.ts");
const { achievements } = await import("../lib/quests/achievements.ts");
const { quests } = await import("../lib/quests/tracker.ts");
const { track } = await import("../lib/metrics.ts");
const { hud } = await import("../lib/skate/hud-store.ts");
const { prefs } = await import("../lib/skate/prefs.ts");
const { LEVEL_NO_COUNT } = await import("../lib/skate/level.ts");

assert.equal(ACTIVE_MAP.id, "demo-aire", "the level is the map");
legacy.start();
await new Promise((r) => setTimeout(r, 30));
assert.equal(legacy.get().coins, 500, "who you are, as always");
const before = new Set(kept.keys());
const asked = () => sent.filter((s) => !/"op":"profile"|\/api\/admin |\/api\/auth/.test(s));
assert.deepEqual(asked(), [], "starting asks for nothing of Villa Luro's");

hud.update({ banked: { id: 99, names: ["Ollie"], base: 9000, multiplier: 3, points: 27000 } as never });
achievements.unlock("graffiti");
achievements.unlock("clip");
quests.action("graffiti");
track("skate");
legacy.addMark({ kind: "dirt", w: 1, a: 1, pts: [0, 0, 1, 1] } as never);
legacy.addStroke({ id: "s1", author: legacy.player, color: "#111111", width: 1, at: 1, tool: "marker", breaks: [], pts: [0, 0, 0, 0, 1, 0, 5, 0, 0, 0, 1, 0] } as never);
assert.equal(legacy.strokeList().length, 1, "what's painted shows");
legacy.erase(["s1"]);
assert.equal(await legacy.buy("color:red"), LEVEL_NO_COUNT, "nothing's for sale");
assert.equal(await legacy.buy("filter:vhs"), null, "but the filters, free");
assert.ok(await legacy.claimQuest("x"));
assert.ok(await legacy.claimAchievement("graffiti"));
assert.equal(await legacy.claimDaily(), null);
prefs.set({ character: "gato_gris" });
window.dispatchEvent(new Event("pagehide"));
await new Promise((r) => setTimeout(r, 30));
assert.deepEqual(asked(), [], "nothing told to the server");
assert.equal(legacy.get().coins, 500, "the same coins");
assert.deepEqual(achievements.get().done, {}, "no achievements");
assert.deepEqual([...kept.keys()].filter((k) => !before.has(k)), [], "nothing kept on the device");
console.log("ok   on a level nothing counts");
process.exit(0);
