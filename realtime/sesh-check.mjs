/** The SESH (sesh.mjs), on a fake clock: `node sesh-check.mjs`. */
import assert from "node:assert/strict";
import { createSesh, scheduledAt, PAUSE_MS, SESH_MS, WAIT_MS } from "./sesh.mjs";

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

function world(n, start = 1_000_000, auto = false) {
  let t = start;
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
      canRide: (p) => !p.away,
      look: (p) => ({ char: `cat-${p.id}` }),
      verifyHost: async (token) => (token === "good-token-123" ? "Host" : null),
    },
    { auto },
  );
  const run = (ms) => {
    for (let k = 0; k < ms; k += 250) {
      t += 250;
      sesh.tick();
    }
  };
  const take = (id, op) => {
    const box = inbox.get(id);
    const i = box.findIndex((m) => m.op === op);
    return i >= 0 ? box.splice(i, 1)[0] : null;
  };
  const state = () => all.filter((m) => m.op === "state").at(-1);
  /** Runs to the next turn (or the end) and whose it is. */
  const turn = () => {
    for (let k = 0; k < 400 && sesh.live; k++) {
      const was = sesh.live.turn;
      run(250);
      if (sesh.live?.turn && sesh.live.turn !== was) return sesh.live.turn.id;
    }
    return null;
  };
  const feeds = () => all.filter((m) => m.op === "feed").map((m) => m.text);
  return { sesh, players, inbox, run, state, turn, take, feeds, add, all, clock: () => t };
}

await check("bots don't ride nor count for the two it takes to start", async () => {
  const wed = Date.UTC(2026, 11, 30, 22, 0);
  const w = world(1, wed - 1000, true);
  for (const i of [8, 9]) w.add(i).bot = true;
  w.run(2000 + WAIT_MS + 60_000);
  assert.equal(w.state().phase, 0, "one person and two bots: still waiting");
  w.add(2);
  const rode = new Set();
  for (let id = w.turn(); id; id = w.turn()) rode.add(id);
  assert.deepEqual([...rode].sort(), ["s1", "s2"]);
});

await check("hosts don't ride nor count, whether they give the start or are just in", async () => {
  const wed = Date.UTC(2026, 11, 30, 22, 0);
  const w = world(2, wed, true);
  const host = w.players.get("s1");
  await w.sesh.message(host, { op: "here", token: "good-token-123" });
  w.run(WAIT_MS + 60_000);
  assert.equal(w.state().phase, 0, "a host and one more: still waiting");
  w.add(3);
  w.add(4);
  const rode = new Set();
  for (let id = w.turn(); id; id = w.turn()) rode.add(id);
  assert.deepEqual([...rode].sort(), ["s2", "s3", "s4"]);
  // By hand, one rider is enough; a host known in the middle of their countdown loses it.
  const v = world(2);
  await v.sesh.message(v.players.get("s1"), { op: "start", token: "good-token-123" });
  assert.equal(v.turn(), "s2");
  const z = world(1);
  z.sesh.start();
  z.run(5500);
  assert.equal(z.state().countdown.id, "s1");
  await z.sesh.message(z.players.get("s1"), { op: "here", token: "good-token-123" });
  z.run(500);
  assert.equal(z.state().countdown, null);
  assert.equal(z.turn(), null);
});

await check("nobody rides twice in a row from one phase to the next", () => {
  for (let n = 2; n <= 6; n++) {
    const w = world(n);
    w.sesh.start();
    const order = [];
    for (let id = w.turn(); id; id = w.turn()) order.push(id);
    assert.equal(order.length, n * 3);
    for (let i = 1; i < order.length; i++) assert.notEqual(order[i], order[i - 1]);
  }
});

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

const trick = (w, id, base) => w.sesh.message(w.players.get(id), { op: "combo", names: ["Kickflip"], base, multiplier: 1 });

await check("a turn: countdown of 5, to the start, another of 4 there, 20 seconds, best combo, and the next one with no question", () => {
  const w = world(3);
  w.sesh.start();
  assert.ok(w.feeds()[0].startsWith("¡Arranca la SESH! 3 fases"));
  w.run(5000);
  const first = w.state().countdown;
  assert.equal(first.in, 5000);
  assert.equal(w.feeds().at(-1), `Empieza ${first.name}.`);
  assert.equal(first.ready, false);
  w.run(5000);
  assert.deepEqual([w.state().countdown.ready, w.state().countdown.in, w.state().turn], [true, 4000, null]);
  w.run(4000);
  assert.equal(w.state().countdown, null);
  assert.equal(w.state().turn.left, 20_000);
  trick(w, first.id, 1200);
  trick(w, first.id, 100);
  const other = [...w.players.keys()].find((id) => id !== first.id);
  trick(w, other, 9000);
  w.run(22_000);
  const next = w.state().countdown;
  assert.ok(next && next.id !== first.id);
  assert.equal(w.feeds().at(-1), `${first.name} hizo 1.200 puntos. Sigue ${next.name}.`);
  assert.deepEqual(w.state().rank.map((r) => [r.name, r.best]), [[first.name, 1200]]);
  assert.equal(w.all.filter((m) => m.op === "ask").length, 0);
});

await check("three phases: everyone once in each, a 10 s pause with the ranking between them, and the end with its podium", () => {
  const w = world(4);
  w.sesh.start();
  for (let phase = 1; phase <= 3; phase++) {
    const went = new Set();
    for (let i = 1; i <= 4; i++) {
      const id = w.turn();
      assert.equal(w.sesh.live.phase, phase);
      went.add(id);
      trick(w, id, Number(id.slice(1)) * 100);
    }
    assert.equal(went.size, 4, `someone went twice in phase ${phase}`);
    w.run(22_000);
    if (phase < 3) {
      assert.equal(w.state().pause.left, PAUSE_MS);
      assert.equal(w.state().rank.length, 4);
    }
  }
  assert.equal(w.sesh.live, null);
  assert.equal(w.state().on, false);
  const end = w.all.find((m) => m.op === "end");
  assert.deepEqual(end.rank.map((r) => r.name), ["P4", "P3", "P2", "P1"]);
  assert.equal(w.take("s4", "podium").place, 1);
  assert.equal(w.take("s2", "podium").place, 3);
  assert.equal(w.take("s1", "podium"), null, "the fourth gets no podium");
  const kept = w.sesh.podium(end.id);
  assert.deepEqual(kept.takers.sort(), ["tag2", "tag3", "tag4"]);
  assert.equal(kept.top[0].char, "cat-s4");
});

await check("someone who comes in mid-phase rides in it; who's away or leaves doesn't hold it up", () => {
  const w = world(2);
  w.sesh.start();
  const a = w.turn();
  w.add(3);
  w.players.get("s3").away = true;
  w.add(4);
  trick(w, a, 300);
  w.players.delete(a);
  w.run(500);
  assert.ok(w.feeds().at(-1).includes("hizo 300 puntos. Sigue"));
  const rest = [w.turn(), w.turn()];
  assert.ok(rest.includes("s4") && !rest.includes("s3"));
  w.run(22_000);
  assert.ok(w.state().pause, "the phase didn't close");
});

await check("nobody of the podium is left: someone else's game takes the picture", () => {
  const w = world(1);
  w.sesh.start();
  const a = w.turn();
  trick(w, a, 500);
  w.players.delete(a);
  w.add(2);
  w.run(500);
  w.sesh.stop();
  assert.equal(w.take("s2", "podium").place, 0);
});

const WED = Date.UTC(2026, 11, 30, 22, 0);
await check("a scheduled one opens and waits for its host's start", async () => {
  const w = world(3, WED, true);
  w.run(4 * 60_000);
  assert.equal(w.sesh.live.phase, 0);
  assert.equal(w.state().on, true);
  assert.ok(w.feeds()[0].startsWith("¡Se viene la SESH!"));
  await w.sesh.message(w.players.get("s1"), { op: "start", token: "good-token-123" });
  assert.ok(w.feeds().at(-1).startsWith("¡Arranca la SESH!"));
  w.run(5250);
  assert.equal(w.sesh.live.phase, 1);
  assert.ok(w.state().countdown);
  await w.sesh.message(w.players.get("s1"), { op: "start", token: "good-token-123" });
  assert.equal(w.sesh.live.phase, 1, "a second start changed something");
});

await check("with no host it starts by itself after ten minutes, with two; alone, it gives up at its time", () => {
  const w = world(2, WED, true);
  w.run(WAIT_MS - 1000);
  assert.equal(w.sesh.live.phase, 0);
  w.run(2000);
  assert.equal(w.sesh.live.phase, 1);
  const alone = world(1, WED, true);
  alone.run(SESH_MS + 1000);
  assert.equal(alone.sesh.live, null);
  assert.equal(alone.all.filter((m) => m.countdown).length, 0);
});

await check("SESH_MS after the start of the turns, the phase it's in is the last", () => {
  const w = world(70);
  w.sesh.start();
  w.run(SESH_MS + 60_000);
  assert.equal(w.sesh.live.phase, 1);
  w.run(70 * 32_000 - SESH_MS);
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
