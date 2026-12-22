/**
 * Private message and public-board look checks against a real live server: `node dm-check.mjs`.
 */
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const PORT = 2599;
const server = spawn(process.execPath, ["server.mjs"], {
  cwd: fileURLToPath(new URL(".", import.meta.url)),
  env: { ...process.env, PORT: String(PORT), KEEP_AWAKE: "0" },
  stdio: "ignore",
});
await new Promise((r) => setTimeout(r, 800));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function client(name, player, extra = {}) {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}`);
  const inbox = [];
  const c = {
    ws,
    inbox,
    id: "",
    send: (m) => ws.send(JSON.stringify(m)),
    next: async (pred, ms = 2000) => {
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
  return new Promise((res) => {
    ws.onopen = async () => {
      c.send({ t: "hello", player, name, char: "gato", best: 0, ...extra });
      c.welcome = await c.next((m) => m.t === "welcome");
      c.id = c.welcome.id;
      res(c);
    };
  });
}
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
const dm = (op) => (m) => m.t === "dm" && m.op === op;

const a = await client("Ana", "p-aaaaaaaa1", { pub: true, art: "b-1-abc" });
const b = await client("Beto", "p-bbbbbbbb2");

await check("public board and its drawings' version travel with the look", async () => {
  const ana = b.welcome.players.find((p) => p.id === a.id);
  assert.equal(ana.pub, true);
  assert.equal(ana.art, "b-1-abc");
  a.send({ t: "look", name: "Ana", char: "gato", pub: false, art: "x y" });
  const look = await b.next((m) => m.t === "look");
  assert.equal(look.pub, false);
  assert.equal(look.art, "");
});
await check("the first message is a request; nothing else goes through until it's accepted", async () => {
  a.send({ t: "dm", op: "text", to: b.id, text: "hola!" });
  const ask = await b.next(dm("ask"));
  assert.equal(ask.from, a.id);
  assert.equal(ask.text, "hola!");
  await wait(750);
  a.send({ t: "dm", op: "text", to: b.id, text: "che?" });
  await a.next(dm("pending"));
  assert.ok(!b.inbox.some(dm("text")));
});
await check("accepting opens it both ways", async () => {
  b.send({ t: "dm", op: "accept", from: a.id });
  await a.next(dm("accepted"));
  await wait(750);
  b.send({ t: "dm", op: "text", to: a.id, text: "buenas" });
  const t = await a.next(dm("text"));
  assert.equal(t.text, "buenas");
});
await check("closing tells the other; then it's a request again", async () => {
  a.send({ t: "dm", op: "close", to: b.id });
  await b.next(dm("closed"));
  await wait(750);
  b.send({ t: "dm", op: "text", to: a.id, text: "volví" });
  await a.next(dm("ask"));
});
await check("declining tells who asked", async () => {
  a.send({ t: "dm", op: "decline", from: b.id });
  await b.next(dm("declined"));
});
await check("leaving the park ends the conversation", async () => {
  await wait(750);
  a.send({ t: "dm", op: "text", to: b.id, text: "otra" });
  await b.next(dm("ask"));
  b.send({ t: "dm", op: "accept", from: a.id });
  await a.next(dm("accepted"));
  b.ws.close();
  await a.next(dm("closed"));
});

await check("a hello reaches the one who's tapped, not more than one every two seconds", async () => {
  const c = await client("Caro", "p-cccccccc3");
  assert.ok(c.welcome.features.includes("wave"));
  a.send({ t: "wave", to: c.id });
  a.send({ t: "wave", to: c.id });
  a.send({ t: "wave", to: a.id });
  const m = await c.next((m) => m.t === "wave");
  assert.equal(m.from, a.id);
  await wait(300);
  assert.ok(![...a.inbox, ...c.inbox].some((m) => m.t === "wave"));
});

server.kill();
console.log(fails ? `${fails} failed` : "all passed");
process.exit(fails ? 1 : 0);
