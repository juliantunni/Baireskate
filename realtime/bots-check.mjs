/**
 * Bot checks (bots.mjs): `node bots-check.mjs`. The schedule (10 minutes of every hour, all together at times,
 * or two, or one), the lines they skate, falls and standing around, and a live server showing them
 * to a player (with the lines served from a stand-in for the game's server).
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { createBots, onNow, scheduled, RIDERS, CAT_NAMES, SESSION_MS, WINDOW_MS, fallState, prepare } from "./bots.mjs";
import { unpackStates } from "./state-codec.mjs";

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
const seeded = (seed) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

/** A made-up line: rolling along x, with a few tricks (airborne, a flip) and stopping at the end. */
function line(id, x0, { still = false } = {}) {
  const t = [];
  const states = [];
  for (let i = 0; i < 300; i++) {
    const air = !still && i % 60 > 40 && i % 60 < 52;
    const stopped = still || i > 280;
    const x = x0 + (still ? 0 : Math.min(i, 280) * 4);
    const s = [x, air ? 8 : 1, 300, 0, 0.7, 0, 0.71, x, air ? 7.75 : 0.75, 300, 0, 0.7, 0, 0.71, 0.5, 0, i * 0.1, 32 | (air ? 4 : 0), 0, 0, stopped ? 0 : 90, -1, 0, 0, air ? 3 : -1, -1, -1, 0];
    t.push(i * 50);
    states.push(s);
  }
  return { id, spot: "cradle", look: { char: "rata", board: {} }, t, states };
}
const LINES = [line("a", 100), line("b", 400), line("c", 700), line("d", 1000), line("e", 300, { still: true }), line("f", 900, { still: true })];

await check("each bot is on 10 minutes of every hour, and they come together, in twos, alone or none", () => {
  const seen = [0, 0, 0, 0];
  for (let w = 0; w < 600; w++) {
    const start = 1_800_000_000_000 + w * WINDOW_MS;
    const on = [0, 0, 0];
    for (let m = 0; m < WINDOW_MS; m += 20_000) {
      let n = 0;
      for (let i = 0; i < 3; i++) if (scheduled(i, start + m)) (on[i] += 20_000), n++;
      seen[n]++;
    }
    for (let i = 0; i < 3; i++) assert.equal(on[i], SESSION_MS, `bot ${i} in window ${w}: ${on[i]} ms`);
  }
  for (let n = 0; n <= 3; n++) assert.ok(seen[n] > 0, `never ${n} at once`);
});

await check("the cats take turns: always exactly one of nann, cofi and BLDX on, 10 minutes each of every 30", () => {
  const cats = RIDERS.map((r, i) => (r.turn === undefined ? -1 : i)).filter((i) => i >= 0);
  assert.deepEqual(cats.map((i) => RIDERS[i].name), ["nann", "cofi", "BLDX"]);
  const start = 1_800_000_000_000;
  const on = new Map(cats.map((i) => [i, 0]));
  for (let m = 0; m < 6 * 60 * 60_000; m += 30_000) {
    const now = cats.filter((i) => onNow(i, start + m));
    assert.equal(now.length, 1, `at ${m / 60_000} min: ${now.length}`);
    on.set(now[0], on.get(now[0]) + 30_000);
  }
  for (const [i, ms] of on) assert.equal(ms, 2 * 60 * 60_000, RIDERS[i].name);
});

await check("a landing after a trick is a place to fall; a still line has none", () => {
  const c = prepare(LINES[0]);
  assert.ok(c.landings.length >= 3);
  assert.equal(c.still, false);
  assert.equal(c.endsStopped, true);
  const s = prepare(LINES[4]);
  assert.equal(s.still, true);
  assert.equal(s.landings.length, 0);
});

await check("a fall: slides to a stop along the line, on the floor (bail), the board away; then up with the board", () => {
  const c = prepare(LINES[0]);
  const from = c.landings[0];
  const a = fallState(c, from, 0.1);
  const b = fallState(c, from, 0.6);
  const c2 = fallState(c, from, 0.9);
  assert.equal(a.length, 28);
  assert.ok(a[21] >= 0 && b[21] >= 0, "bail slot");
  assert.ok(b[0] > a[0] && b[0] === c2[0], "slides, then stops");
  assert.equal(b[1], c.states[from][1], "on the floor it landed on");
  assert.ok(Math.hypot(b[7] - b[0], b[9] - b[2]) > 3, "board away");
  const up = fallState(c, from, 2);
  assert.equal(up[21], -1);
  assert.equal(up[7], up[0]);
  assert.equal(up[20], 0);
});

await check("over a long time: lines (never two on the same one), falls, no photos, and they leave", () => {
  let clock = 1_800_000_000_000;
  let id = 1;
  const events = { join: 0, leave: 0, photo: 0, falls: 0, recordedLine: 0 };
  const bots = createBots(
    {
      newId: () => id++,
      join: () => events.join++,
      leave: () => events.leave++,
      photo: () => events.photo++,
      state: (bot) => {
        if (bot.p[21] >= 0) events.falls++;
      },
    },
    { now: () => clock, random: seeded(7) },
  );
  bots.setClips(LINES);
  let hidden = 0;
  let max = 0;
  for (let n = 0; n < (6 * WINDOW_MS) / 100; n++) {
    clock += 100;
    bots.tick(clock);
    const lines = [...bots.online.values()].filter((b) => b.on?.mode === "line").map((b) => b.on.clip.id);
    assert.equal(new Set(lines).size, lines.length, "two on the same line");
    for (const b of bots.online.values()) if ((b.p[17] & 32) === 0) hidden++;
    max = Math.max(max, bots.online.size);
  }
  assert.ok(events.join >= 15, `joins ${events.join}`);
  assert.ok(events.leave >= events.join - 3);
  assert.ok(events.falls > 0, "no falls");
  assert.equal(events.photo, 0, "a bot took a photo");
  assert.ok(hidden > 0, "never between lines");
  assert.ok(max <= 4, `at once: ${max}`);
  for (const b of bots.online.values()) assert.equal(b.char, RIDERS[b.i].char);
});

// --- A live server showing them --------------------------------------------------------------------

const game = createServer((req, res) => {
  const spot = new URL(req.url, "http://x").searchParams.get("spot");
  res.writeHead(200, { "content-type": "application/json" });
  res.end(JSON.stringify({ lines: spot === "cradle" ? LINES : [] }));
});
await new Promise((r) => game.listen(2611, "127.0.0.1", r));
const server = spawn(process.execPath, ["server.mjs"], {
  cwd: fileURLToPath(new URL(".", import.meta.url)),
  env: { ...process.env, PORT: "2612", KEEP_AWAKE: "0", BOTS: "1", BOTS_ALWAYS: "1", GAME_URL: "http://127.0.0.1:2611" },
  stdio: "ignore",
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
await wait(1500);

await check("a player sees the bots: in who's online, riding (packed states), counted in /health, and they wave back", async () => {
  const ws = new WebSocket("ws://127.0.0.1:2612");
  ws.binaryType = "arraybuffer";
  const inbox = [];
  const states = new Map();
  ws.onmessage = (e) => {
    if (typeof e.data === "string") return inbox.push(JSON.parse(e.data));
    for (const s of unpackStates(e.data) ?? []) states.set(s.n, s.p);
  };
  await new Promise((r) => (ws.onopen = r));
  ws.send(JSON.stringify({ t: "hello", player: "p-zzzzzzzz9", name: "Zoe", char: "gato", best: 0, caps: ["bin"] }));
  for (let i = 0; i < 50 && !inbox.some((m) => m.t === "welcome"); i++) await wait(50);
  const welcome = inbox.find((m) => m.t === "welcome");
  const bots = welcome.players.filter((p) => p.tag.startsWith("bot"));
  assert.equal(bots.length, RIDERS.length, `bots in welcome: ${welcome.players.length}`);
  assert.equal(bots.filter((p) => p.char === "cucaracha" && p.name === "Cucaracha").length, 3);
  // The cats: names from the list, all different.
  const cats = bots.filter((p) => p.char !== "cucaracha");
  assert.ok(cats.every((p) => CAT_NAMES.includes(p.name)), cats.map((p) => p.name).join(", "));
  assert.equal(new Set(cats.map((p) => p.name)).size, cats.length);
  await wait(600);
  assert.ok(states.size >= 2, `states from ${states.size}`);
  const health = await (await fetch("http://127.0.0.1:2612/health")).json();
  assert.equal(health.players, RIDERS.length + 1);
  ws.send(JSON.stringify({ t: "wave", to: bots[0].id }));
  for (let i = 0; i < 80 && !inbox.some((m) => m.t === "wave"); i++) await wait(50);
  assert.ok(inbox.some((m) => m.t === "wave" && m.from === bots[0].id), "no wave back");
  ws.send(JSON.stringify({ t: "duel", op: "invite", to: bots[1].id }));
  for (let i = 0; i < 40 && !inbox.some((m) => m.t === "duel"); i++) await wait(50);
  assert.match(inbox.find((m) => m.t === "duel")?.text ?? "", /ahora no puede/);
  ws.close();
});

server.kill();
game.close();
console.log(fails ? `\n${fails} failed` : "\nall ok");
process.exit(fails ? 1 : 0);
