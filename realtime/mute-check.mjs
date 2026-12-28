/**
 * Chat mutes and bans from the game's /admin (mutes.mjs): `node mute-check.mjs`. The list rules, then a live server with a stub game
 * serving /api/mutes.
 */
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { createMutes, IP_MS } from "./mutes.mjs";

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
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const tagOf = (player) => createHash("sha256").update(player).digest("hex").slice(0, 16);

await check("list: by tag, till when, for good, bans", () => {
  const m = createMutes();
  const now = 1_000_000_000;
  m.set([
    { tag: "a", at: now, until: now + 1000, ban: false },
    { tag: "b", at: now, until: null, ban: true },
    { tag: "c", at: now - 5000, until: now - 1, ban: false },
    { bad: 1 },
  ]);
  assert.equal(m.size, 3);
  assert.equal(m.muted("a", "", now), true);
  assert.equal(m.banned("a", "", now), false);
  assert.equal(m.muted("a", "", now + 1000), false);
  assert.equal(m.muted("b", "", now + 1e12), true);
  assert.equal(m.banned("b", "", now), true);
  assert.equal(m.muted("c", "", now), false);
  assert.equal(m.muted("z", "", now), false);
});

await check("list: a guest's new browser on the same IP, for a day only", () => {
  const m = createMutes();
  const now = Date.now() + 1000;
  m.seen("a", "1.2.3.4");
  m.seen("before", "1.2.3.4");
  m.set([{ tag: "a", at: now, until: null, ban: true }]);
  assert.equal(m.banned("new", "1.2.3.4", now + 1000), true);
  assert.equal(m.banned("new", "5.6.7.8", now + 1000), false);
  assert.equal(m.banned("new", "1.2.3.4", now + IP_MS + 1), false);
  assert.equal(m.banned("a", "9.9.9.9", now + IP_MS + 1), true, "the tag itself stays");
  assert.equal(m.banned("before", "1.2.3.4", now + 1000), false, "who was already on that IP stays in");
  m.set([{ tag: "a", at: now, until: null, ban: false }]);
  assert.equal(m.muted("new", "1.2.3.4", now + 1000), false, "a chat mute is by tag only");
});

// --- live server, stub game ---
const GAME = 2621;
const PORT = 2622;
const muted = tagOf("p-muted0001");
const banned = tagOf("p-banned001");
let list = [{ tag: muted, at: Date.now(), until: null, ban: false }];
const renamed = tagOf("p-renamed01");
let names = [];
const game = createServer((req, res) => {
  if (req.url === "/api/mutes") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ mutes: list, names }));
    return;
  }
  res.writeHead(404);
  res.end();
}).listen(GAME);
const server = spawn(process.execPath, ["server.mjs"], {
  cwd: fileURLToPath(new URL(".", import.meta.url)),
  env: { ...process.env, PORT: String(PORT), KEEP_AWAKE: "0", BOTS: "0", GAME_URL: `http://127.0.0.1:${GAME}` },
  stdio: "ignore",
});
await wait(900);

function client(name, player) {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}`);
  const inbox = [];
  const c = {
    ws,
    inbox,
    closed: false,
    send: (m) => ws.send(JSON.stringify(m)),
    next: async (pred, ms = 1500) => {
      const t0 = Date.now();
      for (;;) {
        const i = inbox.findIndex(pred);
        if (i >= 0) return inbox.splice(i, 1)[0];
        if (Date.now() - t0 > ms) throw new Error(`${name}: timeout waiting`);
        await wait(15);
      }
    },
  };
  ws.onmessage = (e) => inbox.push(JSON.parse(e.data));
  ws.onclose = () => (c.closed = true);
  return new Promise((res) => {
    ws.onopen = () => {
      c.send({ t: "hello", player, name, char: "gato", best: 0 });
      res(c);
    };
  });
}

const ana = await client("Ana", "p-aaaaaaaa1");
await ana.next((m) => m.t === "welcome");
const mal = await client("Mal", "p-muted0001");
await mal.next((m) => m.t === "welcome");

await check("a muted player's line reaches nobody, and they're told", async () => {
  mal.send({ t: "chat", text: "hola" });
  const told = await mal.next((m) => m.t === "chat" && m.system);
  assert.match(told.text, /silenciado/);
  await wait(300);
  assert.equal(ana.inbox.some((m) => m.t === "chat" && !m.system), false);
});

await check("the others still chat", async () => {
  await wait(800);
  ana.send({ t: "chat", text: "buenas" });
  const got = await mal.next((m) => m.t === "chat" && !m.system);
  assert.equal(got.text, "buenas");
});

await check("banned: can't come in (the park looks full)", async () => {
  list = [...list, { tag: banned, at: Date.now(), until: null, ban: true }];
  names = [{ tag: renamed, name: "Patinador" }];
  // (the list is asked every minute; a fresh server asks at start)
  server.kill();
  await wait(300);
  const again = spawn(process.execPath, ["server.mjs"], {
    cwd: fileURLToPath(new URL(".", import.meta.url)),
    env: { ...process.env, PORT: String(PORT), KEEP_AWAKE: "0", BOTS: "0", GAME_URL: `http://127.0.0.1:${GAME}` },
    stdio: "ignore",
  });
  try {
    await wait(900);
    const b = await client("Ban", "p-banned001");
    await b.next((m) => m.t === "full");
    await wait(200);
    assert.equal(b.closed, true);
    const ok = await client("Ok", "p-okokok001");
    await ok.next((m) => m.t === "welcome");
    await check("renamed from /admin: everyone sees that name, and they're told", async () => {
      const r = await client("El coje abuelas", "p-renamed01");
      const told = await r.next((m) => m.t === "rename");
      assert.equal(told.name, "Patinador");
      const joined = await ok.next((m) => m.t === "join" && m.tag === renamed);
      assert.equal(joined.name, "Patinador");
      r.send({ t: "look", name: "El coje abuelas", char: "gato" });
      const look = await ok.next((m) => m.t === "look");
      assert.equal(look.name, "Patinador");
      r.ws.close();
    });
    await check("a name with an insult comes in as Skater", async () => {
      const x = await client("ElCojeAbuelas", "p-xxxxxxxx1");
      const joined = await ok.next((m) => m.t === "join" && m.tag === tagOf("p-xxxxxxxx1"));
      assert.equal(joined.name, "Skater");
      x.ws.close();
    });
    ok.ws.close();
  } finally {
    again.kill();
  }
});

ana.ws.close();
mal.ws.close();
server.kill();
game.close();
if (fails) {
  console.log(`${fails} failed`);
  process.exit(1);
}
console.log("all ok");
process.exit(0);
