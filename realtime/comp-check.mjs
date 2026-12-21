/**
 * Group competition checks against a real live server: `node comp-check.mjs` (after `npm install`).
 * Starts the server on port 2598 with short lobbies and rounds, and plays a race, a mancha zombi and a
 * combo battle with fake players (who send made-up positions, like the game does).
 */
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { RACE_GRID, RACE_LAPS, RACE_RINGS, ZOMBIE_START } from "./race-course.mjs";

const PORT = 2598;
const SERVER = `ws://127.0.0.1:${PORT}`;
const server = spawn(process.execPath, ["server.mjs"], {
  cwd: fileURLToPath(new URL(".", import.meta.url)),
  env: {
    ...process.env,
    PORT: String(PORT),
    KEEP_AWAKE: "0",
    COMP_LOBBY_MS: "1200",
    COMP_COUNTDOWN_MS: "300",
    COMP_RACE_MS: "30000",
    COMP_TAIL_MS: "600",
    COMP_ZOMBIE_MS: "1500",
    COMP_COMBO_MS: "1200",
    COMP_SKATE_TURN_MS: "700",
  },
  stdio: "ignore",
});
await new Promise((r) => setTimeout(r, 800));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function client(name, player) {
  const ws = new WebSocket(SERVER);
  const inbox = [];
  const c = {
    ws,
    inbox,
    id: "",
    name,
    send: (m) => ws.send(JSON.stringify(m)),
    /** Where I am (park x, y and height), as the game sends it. */
    at: (x, y, h = 0) => ws.send(JSON.stringify({ t: "s", p: [x, h, y, 0, 0, 0, 1] })),
    next: async (pred, ms = 3000) => {
      const t0 = Date.now();
      for (;;) {
        const i = inbox.findIndex(pred);
        if (i >= 0) return inbox.splice(i, 1)[0];
        if (Date.now() - t0 > ms) throw new Error(`${name}: timeout waiting`);
        await wait(15);
      }
    },
    drop: (pred) => {
      for (let i = inbox.length - 1; i >= 0; i--) if (pred(inbox[i])) inbox.splice(i, 1);
    },
  };
  ws.onmessage = (e) => inbox.push(JSON.parse(e.data));
  return new Promise((res) => {
    ws.onopen = async () => {
      c.send({ t: "hello", player, name, char: "gato", best: 0, lvl: 3 });
      const w = await c.next((m) => m.t === "welcome");
      c.id = w.id;
      res(c);
    };
  });
}
const comp = (op) => (m) => m.t === "comp" && m.op === op;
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

const a = await client("Ana", "p-aaaaaaaa1");
const b = await client("Beto", "p-bbbbbbbb2");
const c3 = await client("Caro", "p-cccccccc3");
for (const p of [a, b, c3]) p.at(700, 500);
await wait(60);

console.log("Carrera");
let raceId;
await check("opening one invites everybody", async () => {
  a.send({ t: "comp", op: "open", mode: "race" });
  const lb = await b.next(comp("lobby"));
  assert.equal(lb.mode, "race");
  assert.equal(lb.host.name, "Ana");
  assert.deepEqual(lb.players.map((p) => p.name), ["Ana"]);
  raceId = lb.id;
  await c3.next(comp("lobby"));
});
await check("only one at a time", async () => {
  c3.send({ t: "comp", op: "open", mode: "zombie" });
  const err = await c3.next(comp("error"));
  assert.match(err.text, /sumate/);
});
await check("joining shows in everyone's lobby; a duel with someone in it is refused", async () => {
  b.send({ t: "comp", op: "join", id: raceId });
  const lb = await c3.next((m) => comp("lobby")(m) && m.players.length === 2);
  assert.deepEqual(lb.players.map((p) => p.name), ["Ana", "Beto"]);
  c3.send({ t: "duel", op: "invite", to: b.id });
  const err = await c3.next((m) => m.t === "duel" && m.op === "error");
  assert.match(err.text, /competencia/);
});
await check("the host starts it: racers get their place on the grid, others just hear", async () => {
  a.send({ t: "comp", op: "go", id: raceId });
  const sa = await a.next(comp("start"));
  const sb = await b.next(comp("start"));
  const sc = await c3.next(comp("start"));
  assert.equal(sa.in, true);
  assert.deepEqual(sa.spot, RACE_GRID[0]);
  // Facing the first ring.
  const first = RACE_RINGS[1];
  assert.ok(Math.abs(sa.spot.heading - Math.atan2(first.y - sa.spot.y, first.x - sa.spot.x)) < 1e-9);
  assert.deepEqual(sb.spot, RACE_GRID[1]);
  assert.equal(sc.in, false);
  assert.equal(sc.spot, undefined);
});
const passes = RACE_RINGS.length * RACE_LAPS;
const ringOf = (n) => RACE_RINGS[(n + 1) % RACE_RINGS.length];
await check("a pass during the countdown doesn't count", async () => {
  a.at(ringOf(0).x, ringOf(0).y);
  a.send({ t: "comp", op: "ring", id: raceId, k: 0 });
  await wait(150);
  assert.equal(a.inbox.filter(comp("progress")).length, 0);
});
await wait(250);
await check("a pass far from the ring is refused", async () => {
  a.at(100, 100);
  await wait(30);
  a.send({ t: "comp", op: "ring", id: raceId, k: 0 });
  const r = await a.next(comp("rejected"));
  assert.match(r.text, /aro/);
});
await check("passes out of order don't count", async () => {
  a.at(ringOf(3).x, ringOf(3).y);
  await wait(30);
  a.send({ t: "comp", op: "ring", id: raceId, k: 3 });
  await wait(120);
  assert.equal(a.inbox.filter(comp("progress")).length, 0);
});
await check("real passes count, and everyone in the race sees the progress", async () => {
  a.at(ringOf(0).x, ringOf(0).y);
  // (from the grid at a believable speed: the time since the start depends on the timers above)
  await wait((Math.hypot(ringOf(0).x - RACE_GRID[0].x, ringOf(0).y - RACE_GRID[0].y) / 400) * 1000 + 30);
  a.send({ t: "comp", op: "ring", id: raceId, k: 0 });
  const pr = await b.next(comp("progress"));
  assert.equal(pr.progress[a.id], 1);
});
await check("going through rings faster than anyone can ride is refused", async () => {
  a.at(ringOf(1).x, ringOf(1).y);
  await wait(10);
  a.send({ t: "comp", op: "ring", id: raceId, k: 1 });
  const r = await a.next(comp("rejected"));
  assert.match(r.text, /rápido/);
});
/** Rides pass n to the end, at a believable speed. */
const ride = async (p, from, to) => {
  for (let n = from; n < to; n++) {
    const ring = ringOf(n);
    const prev = n === 0 ? RACE_GRID[0] : ringOf(n - 1);
    await wait((Math.hypot(ring.x - prev.x, ring.y - prev.y) / 400) * 1000 + 15);
    p.at(ring.x, ring.y);
    await wait(10);
    p.send({ t: "comp", op: "ring", id: raceId, k: n });
  }
};
await check("two laps, two racers: the first over the line wins and it ends there", async () => {
  a.drop(() => true);
  b.drop(() => true);
  b.at(ringOf(0).x, ringOf(0).y);
  await Promise.all([ride(a, 1, passes), ride(b, 0, 10)]);
  const done = await c3.next((m) => m.t === "chat" && /llegó 1º/.test(m.text), 5000);
  assert.match(done.text, /Ana/);
  const res = await c3.next(comp("result"), 3000);
  assert.equal(res.winners[0].name, "Ana");
  assert.equal(res.podium[0].name, "Ana");
  assert.equal(res.podium[0].place, 1);
  assert.equal(res.podium[1].name, "Beto");
  assert.equal(res.podium[1].done, false);
  assert.equal(res.prestige, 10);
});
await check("the result is there for a prize claim: winners by public tag", async () => {
  const r = await fetch(`http://127.0.0.1:${PORT}/comp/${raceId}`).then((x) => x.json());
  assert.equal(r.winners.length, 1);
  assert.match(r.winners[0], /^[0-9a-f]{16}$/);
  assert.equal(r.points, 10);
  const none = await fetch(`http://127.0.0.1:${PORT}/comp/nope`);
  assert.equal(none.status, 404);
});

console.log("Mancha zombi");
let zid;
let first;
await check("three in; one of them a zombie, sent to the entrance", async () => {
  await wait(5200); // (the open gap)
  for (const p of [a, b, c3]) p.drop(() => true);
  b.send({ t: "comp", op: "open", mode: "zombie" });
  zid = (await a.next(comp("lobby"))).id;
  a.send({ t: "comp", op: "join", id: zid });
  c3.send({ t: "comp", op: "join", id: zid });
  const st = await a.next(comp("start"), 3000);
  assert.equal(st.zombies.length, 1);
  first = st.zombies[0];
  const zombie = [a, b, c3].find((p) => p.id === first);
  const zs = zombie === a ? st : await zombie.next(comp("start"));
  assert.deepEqual(zs.spot, ZOMBIE_START);
});
await check("the zombie gets someone within a metre; further off is safe", async () => {
  const zombie = [a, b, c3].find((p) => p.id === first);
  const [h1, h2] = [a, b, c3].filter((p) => p !== zombie);
  await wait(350);
  zombie.at(500, 500);
  h1.at(510, 505); // 11 away
  h2.at(560, 500); // 60 away
  const inf = await h2.next(comp("infected"));
  assert.equal(inf.who, h1.id);
  assert.equal(inf.by, zombie.id);
  await wait(250);
  assert.equal(h2.inbox.filter(comp("infected")).length, 0);
  // Keep their positions fresh till the end.
  const keep = setInterval(() => {
    zombie.at(500, 500);
    h1.at(510, 505);
    h2.at(560, 500);
  }, 200);
  const res = await h2.next(comp("result"), 3000);
  clearInterval(keep);
  assert.deepEqual(res.winners.map((w) => w.id), [h2.id]);
  // The survivor: 5 for each of the 2 zombies left; the first zombie: 5 for the one it turned; the turned one: nothing.
  assert.equal(res.awards[h2.id], 10);
  assert.equal(res.awards[zombie.id], 5);
  assert.equal(res.awards[h1.id], undefined);
  const rec = await fetch(`http://127.0.0.1:${PORT}/comp/${zid}`).then((x) => x.json());
  assert.deepEqual(Object.values(rec.awards).sort(), [10, 5].sort());
});
await check("with only two it's tag: the zombie passes it on; whoever has it at the bell gets nothing", async () => {
  await wait(5200);
  for (const p of [a, b, c3]) p.drop(() => true);
  c3.send({ t: "comp", op: "open", mode: "zombie" });
  const id = (await a.next(comp("lobby"))).id;
  a.send({ t: "comp", op: "join", id });
  const st = await a.next(comp("start"), 3000);
  const z = st.zombies[0];
  await wait(350);
  const keep = setInterval(() => {
    a.at(300, 300);
    c3.at(305, 300);
  }, 100);
  const passed = await a.next((m) => comp("infected")(m) && m.duo === true, 3000);
  assert.equal(passed.by, z);
  assert.deepEqual(passed.zombies, [passed.who]);
  const res = await a.next(comp("result"), 3000);
  clearInterval(keep);
  // (not tagged straight back: the first zombie ends human)
  assert.deepEqual(res.winners.map((w) => w.id), [z]);
  assert.equal(res.awards[z], 10);
  assert.equal(res.awards[passed.who], undefined);
});
await check("race podium and prestige scale with the field", async () => {
  const { raceFinishers, racePrestige } = await import("./comp.mjs");
  assert.deepEqual([2, 3, 4, 8].map(raceFinishers), [1, 2, 3, 3]);
  assert.deepEqual([1, 2, 3].map((p) => racePrestige(p, 2)), [10, 5, 3]);
  assert.deepEqual([1, 2, 3, 4].map((p) => racePrestige(p, 6)), [18, 9, 5, 0]);
});

console.log("Batalla de combos");
await check("everyone's combos add up; the most points wins; a fake combo is refused", async () => {
  await wait(5200);
  for (const p of [a, b, c3]) p.drop(() => true);
  a.send({ t: "comp", op: "open", mode: "combo" });
  const id = (await b.next(comp("lobby"))).id;
  b.send({ t: "comp", op: "join", id });
  c3.send({ t: "comp", op: "join", id });
  const sb = await b.next(comp("start"), 3000);
  assert.ok(sb.spot, "goes to the host");
  await wait(350);
  b.send({ t: "comp", op: "combo", id, names: ["Kickflip", "Heelflip"], base: 1000, multiplier: 2 });
  c3.send({ t: "comp", op: "combo", id, names: ["Kickflip"], base: 500, multiplier: 1 });
  a.send({ t: "comp", op: "combo", id, names: ["Ollie"], base: 900, multiplier: 5 });
  const r = await a.next(comp("rejected"));
  assert.match(r.text, /multiplicador/);
  const res = await c3.next(comp("result"), 4000);
  assert.deepEqual(res.winners.map((w) => w.name), ["Beto"]);
  assert.equal(res.podium[0].score, 2000);
  assert.equal(res.podium[1].score, 500);
});
await check("a lobby nobody joins is called off", async () => {
  await wait(5200);
  for (const p of [a, b, c3]) p.drop(() => true);
  a.send({ t: "comp", op: "open", mode: "race" });
  const closed = await b.next(comp("closed"), 3000);
  assert.match(closed.text, /nadie/);
});
await check("someone arriving during a lobby is told about it; levels go round", async () => {
  await wait(5200);
  b.send({ t: "comp", op: "open", mode: "combo" });
  await a.next(comp("lobby"));
  const d = await client("Dani", "p-dddddddd4");
  await d.next(comp("lobby"));
  const welcome = d.inbox;
  assert.ok(true, welcome);
  const join = await a.next((m) => m.t === "join");
  assert.equal(join.lvl, 3);
  d.ws.close();
});

console.log("Desafío 1 vs 1");
await check("a private challenge goes only to who's challenged; accepting starts it for the two", async () => {
  await wait(1500);
  for (const p of [a, b, c3]) p.drop(() => true);
  a.send({ t: "comp", op: "open", mode: "combo", to: c3.id });
  const lb = await c3.next(comp("lobby"));
  assert.equal(lb.private, true);
  assert.equal(lb.to.id, c3.id);
  assert.equal(lb.max, 2);
  b.send({ t: "comp", op: "join", id: lb.id });
  c3.send({ t: "comp", op: "join", id: lb.id });
  const sa = await a.next(comp("start"));
  assert.equal(sa.in, true);
  await c3.next(comp("start"));
  await wait(200);
  assert.ok(!b.inbox.some((m) => m.t === "comp" && (m.op === "lobby" || m.op === "start")), "others don't see it");
  const res = await a.next(comp("result"), 4000);
  assert.deepEqual(res.players.sort(), [a.id, c3.id].sort());
});
await check("saying no ends the challenge and tells who sent it", async () => {
  b.drop(() => true);
  b.send({ t: "comp", op: "open", mode: "race", to: c3.id });
  const lb = await c3.next(comp("lobby"));
  c3.send({ t: "comp", op: "leave", id: lb.id });
  const closed = await b.next(comp("closed"));
  assert.match(closed.text, /no aceptó/);
});

console.log("S.K.A.T.E");
await check("turns: set, match or take a letter, last-letter second try, out at SKATE, last one wins", async () => {
  await wait(2500);
  for (const p of [a, b, c3]) p.drop(() => true);
  a.send({ t: "comp", op: "open", mode: "skate" });
  const lb = await b.next(comp("lobby"));
  const id = lb.id;
  b.send({ t: "comp", op: "join", id });
  await a.next((m) => comp("lobby")(m) && m.players.length === 2);
  a.send({ t: "comp", op: "go", id });
  const st = await a.next(comp("start"));
  assert.equal(st.mode, "skate");
  const turn = async (who, role) => {
    const m = await a.next((x) => comp("skate")(x) && x.turn === who.id && x.role === role, 3000);
    b.drop(comp("skate"));
    return m;
  };
  // Ana sets a kickflip; Beto copies it.
  let t = await turn(a, "set");
  a.send({ t: "comp", op: "skate", id, go: t.go, landed: true, name: "Kickflip" });
  t = await turn(b, "match");
  assert.equal(t.trick, "Kickflip");
  assert.equal(t.last.name, "Kickflip");
  b.send({ t: "comp", op: "skate", id, go: t.go, landed: true, name: "Kickflip" });
  // Ana keeps setting; a stale go doesn't count.
  t = await turn(a, "set");
  a.send({ t: "comp", op: "skate", id, go: t.go - 1, landed: true, name: "Heelflip" });
  a.send({ t: "comp", op: "skate", id, go: t.go, landed: true, name: "Heelflip" });
  // Beto: the wrong trick is a letter (S), then four more misses (the last with a second try).
  for (let n = 1; n <= 5; n++) {
    t = await turn(b, "match");
    b.send({ t: "comp", op: "skate", id, go: t.go, landed: true, name: n === 1 ? "Kickflip" : "Pop Shuvit" });
    if (n < 5) {
      const set = await turn(a, "set");
      assert.equal(set.letters[b.id], n);
      a.send({ t: "comp", op: "skate", id, go: set.go, landed: true, name: "Heelflip" });
    }
  }
  // Fifth: second try (still on 4 letters), then Ana sets a Fakie Heelflip and Beto runs out the clock.
  t = await turn(b, "match");
  assert.equal(t.last.again, true);
  assert.equal(t.letters[b.id], 4);
  const res = await a.next(comp("result"), 4000);
  assert.deepEqual(res.winners.map((w) => w.name), ["Ana"]);
  assert.equal(res.podium[1].letters, "SKATE");
  assert.ok(res.awards[a.id] > 0);
});
await check("missing the set passes it on, no letter", async () => {
  await wait(5200);
  for (const p of [a, b, c3]) p.drop(() => true);
  b.send({ t: "comp", op: "open", mode: "skate" });
  const lb = await a.next(comp("lobby"));
  a.send({ t: "comp", op: "join", id: lb.id });
  await b.next((m) => comp("lobby")(m) && m.players.length === 2);
  b.send({ t: "comp", op: "go", id: lb.id });
  let t = await b.next((x) => comp("skate")(x) && x.turn === b.id && x.role === "set", 3000);
  b.send({ t: "comp", op: "skate", id: lb.id, go: t.go, landed: false, why: "se cayó" });
  t = await b.next((x) => comp("skate")(x) && x.turn === a.id && x.role === "set", 3000);
  assert.equal(t.letters[b.id], 0);
  assert.equal(t.last.why, "se cayó");
  b.send({ t: "comp", op: "leave", id: lb.id });
  const res = await a.next(comp("result"), 3000);
  assert.deepEqual(res.winners.map((w) => w.name), ["Ana"]);
});

server.kill();
console.log(fails ? `${fails} failed` : "all passed");
process.exit(fails ? 1 : 0);
