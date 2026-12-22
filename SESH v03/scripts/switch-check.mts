import assert from "node:assert/strict";

/** Another account on the same device: the last one's progress put away, each one's name back. npx tsx scripts/switch-check.mts */
const store = new Map<string, string>();
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
} as Storage;
const { switchPlayer } = await import("../lib/account");

store.set("sesh-player", "p-one");
store.set("sesh-learned", JSON.stringify(["ollie", "kickflip"]));
store.set("sesh-achievements", JSON.stringify({ a: 1 }));
store.set("sesh-quests", "{}");
store.set("sesh-seen", JSON.stringify(["npc:rata", "news:crew-2"]));
store.set("sesh-graphics", "baja");
store.set("sesh-prefs", JSON.stringify({ name: "cuka", character: "gato_gris", stance: "goofy" }));

switchPlayer("p-one", "p-two");
assert.equal(store.get("sesh-learned"), undefined, "the tricks stay with the first account");
assert.equal(store.get("sesh-achievements"), undefined);
assert.equal(store.get("sesh-seen"), JSON.stringify(["news:crew-2"]), "news read stays read; who the first one met doesn't");
assert.equal(store.get("sesh-quests"), undefined);
assert.equal(store.get("sesh-graphics"), "baja", "the device's settings stay");
const two = JSON.parse(store.get("sesh-prefs")!);
assert.equal(two.name, "", "a new account picks its name");
assert.equal(two.character, undefined);
assert.equal(two.stance, "goofy");

store.set("sesh-prefs", JSON.stringify({ ...two, name: "Koche", character: "gato_bru" }));
switchPlayer("p-two", "p-one");
const one = JSON.parse(store.get("sesh-prefs")!);
assert.equal(one.name, "cuka", "back to the first: its name");
assert.equal(one.character, "gato_gris");
switchPlayer("p-one", null);
assert.equal(JSON.parse(store.get("sesh-prefs")!).name, "", "signed out: no one's name");
console.log("switch checks passed");
