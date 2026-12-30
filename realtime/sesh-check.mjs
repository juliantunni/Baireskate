/** The SESH (sesh.mjs), on a fake clock: `node sesh-check.mjs`. */
import assert from "node:assert/strict";
import { createSesh, scheduledAt, SESH_MS } from "./sesh.mjs";

let fails = 0;
const check = async (label, fn) => {
  try {
    await fn();
    console.log("  ok  ", label);
  } catch (e) {
    fails++;
    console.log("  FAIL", label, e.message);
  }
};

function world(n) {
  let t = 1_000_000;
  const players = new Map();
  const inbox = new Map();
  const all = [];
  const add = (i) => {
    const p = { id: `s${i}`, tag: `tag${i}`, name: `P${i}`, ws: `s${i}` };
    players.set(p.id, p);
    inbox.set(p.id, []);
    return p;
  };
  for (let i = 1; i <= n; i++) add(i);
  let seed = 7;
  const sesh = createSesh(
    {
      players,
      send: (ws, msg) => inbox.get(ws)?.push(msg),
      broadcast: (msg) => {
        all.push(msg);
        for (const box of inbox.values()) box.push(msg);
      },
      now: () => t,
      random: () => (seed = (seed * 16807) % 2147483647) / 2147483647,
      verifyHost: async (token) => (token === "good-token-123" ? "Host" : null),
    },
    { auto: false },
  );
  const run = (ms) => {
    for (let k = 0; k < ms; k += 250) {
      t += 250;
      sesh.tick();
    }
  };
  const asked = () => [...inbox.entries()].filter(([, box]) => box.some((m) => m.op === "ask")).map(([id]) => id);
  const take = (id, op) => {
    const box = inbox.get(id);
    const i = box.findIndex((m) => m.op === op);
    return i >= 0 ? box.splice(i, 1)[0] : null;
  };
  const feeds = () => all.filter((m) => m.op === "feed").map((m) => m.text);
  return { sesh, players, inbox, run, asked, take, feeds, add, all, clock: () => t };
}

await check("schedule: Wednesday 19 h and Saturday 12 h, Buenos Aires, 30 minutes", () => {
  // 2026-12-30 is a Wednesday: 19 h there is 22 h UTC.
  const wed = Date.UTC(2026, 11, 30, 22, 0);
  assert.equal(scheduledAt(wed), wed);
  assert.equal(scheduledAt(wed + SESH_MS - 1), wed);
  assert.equal(scheduledAt(wed + SESH_MS), null);
  assert.equal(scheduledAt(wed - 1), null);
  const sat = Date.UTC(2027, 0, 2, 15, 0);
  assert.equal(scheduledAt(sat + 60_000), sat);
  assert.equal(scheduledAt(Date.UTC(2026, 11, 31, 22, 0)), null, "not on Thursday");
});

await check("a turn: asked, yes, countdown, go, best combo, its result in the feed", () => {
  const w = world(3);
  w.sesh.start();
  assert.ok(w.feeds()[0].startsWith("¡Arrancó la SESH!"));
  const [first] = w.asked();
  assert.ok(first, "nobody asked");
  w.take(first, "ask");
  w.sesh.message(w.players.get(first), { op: "yes" });
  w.run(250);
  assert.ok(w.feeds().some((f) => f.startsWith(`El turno de ${w.players.get(first).name} empieza`)));
  w.run(5000);
  assert.ok(w.take(first, "go"), "not sent to the entrance");
  // While they ride, the next one is asked.
  const others = w.asked().filter((id) => id !== first);
  assert.equal(others.length, 1, "the next one isn't asked during the turn");
  // Two combos: the best counts; one from someone else doesn't.
  w.sesh.message(w.players.get(first), { op: "combo", names: ["Kickflip", "50-50 Grind"], base: 600, multiplier: 2 });
  w.sesh.message(w.players.get(first), { op: "combo", names: ["Ollie"], base: 100, multiplier: 1 });
  w.sesh.message(w.players.get(others[0]), { op: "combo", names: ["Ollie"], base: 100, multiplier: 1 });
  w.run(20_000 + 2250);
  assert.ok(w.feeds().some((f) => f === `${w.players.get(first).name} hizo 1.200 puntos. Va 1.º en la sesh.`), w.feeds().join(" | "));
  const state = w.all.filter((m) => m.op === "state").at(-1);
  assert.deepEqual(state.rank, [{ name: w.players.get(first).name, best: 1200 }]);
});

await check("a no, or no answer, and the next one is asked; nobody goes twice in a round", () => {
  const w = world(3);
  w.sesh.start();
  const [a] = w.asked();
  w.take(a, "ask");
  w.sesh.message(w.players.get(a), { op: "no" });
  const [b] = w.asked();
  assert.ok(b && b !== a, "a no didn't pass it on");
  w.take(b, "ask");
  w.run(10_250);
  const [c] = w.asked();
  assert.ok(c && c !== a && c !== b, "no answer didn't pass it on");
  w.take(c, "ask");
  w.sesh.message(w.players.get(c), { op: "yes" });
  w.run(5500);
  assert.ok(w.take(c, "go"));
  // Everyone's had a go or passed: a new round, and anyone can be asked again.
  const [d] = w.asked();
  assert.ok(d && d !== c, "the one riding was asked");
});

await check("whoever leaves mid-turn: the turn ends; the sesh ends at its time, with its podium", () => {
  const w = world(2);
  w.sesh.start();
  const [a] = w.asked();
  w.take(a, "ask");
  w.sesh.message(w.players.get(a), { op: "yes" });
  w.run(5500);
  w.sesh.message(w.players.get(a), { op: "combo", names: ["Kickflip"], base: 300, multiplier: 1 });
  w.players.delete(a);
  w.run(500);
  assert.ok(w.feeds().some((f) => f.startsWith("P") && f.includes("300 puntos")));
  w.run(SESH_MS);
  assert.ok(w.feeds().at(-1).startsWith("Terminó la SESH. 1.º"), w.feeds().at(-1));
  assert.equal(w.sesh.live, null);
});

await check("hosts: only with a token the game vouches for; their lines go in the feed", async () => {
  const w = world(2);
  const p = w.players.get("s1");
  await w.sesh.message(p, { op: "start", token: "bad-token-000" });
  assert.equal(w.sesh.live, null);
  assert.ok(w.take("s1", "nohost"));
  await w.sesh.message(p, { op: "start", token: "good-token-123" });
  assert.ok(w.sesh.live);
  await w.sesh.message(p, { op: "say", token: "good-token-123", text: "  ¡Vamos   que se viene!  " });
  const line = w.all.filter((m) => m.op === "feed" && m.kind === "host").at(-1);
  assert.deepEqual([line.name, line.text], ["P1", "¡Vamos que se viene!"]);
  await w.sesh.message(w.players.get("s2"), { op: "say", text: "yo también" });
  assert.equal(w.all.filter((m) => m.op === "feed" && m.kind === "host").length, 1);
  await w.sesh.message(p, { op: "stop", token: "good-token-123" });
  assert.equal(w.sesh.live, null);
});

if (fails) {
  console.log(`${fails} failed`);
  process.exit(1);
}
console.log("all ok");
