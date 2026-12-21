/**
 * Crew checks against a real live server: `node crew-check.mjs`. The private chat, the
 * invitation nudge, "look again", and voice set to crew only.
 */
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const PORT = 2603;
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
const KEY = "crew-key-aaaaaaaaaaaaaaaa";
const a = await client("Ana", "p-aaaaaaaa1", { crew: KEY });
const b = await client("Beto", "p-bbbbbbbb2");
const c = await client("Caro", "p-cccccccc3");
const none = async (who, pred, ms = 300) => {
  await wait(ms);
  assert.equal(who.inbox.findIndex(pred), -1, "it got through");
};

await check("the crew's chat reaches only the crew (the key from hello or later)", async () => {
  b.send({ t: "crew", key: KEY });
  await wait(100);
  a.send({ t: "cchat", text: "hola crew" });
  const got = await b.next((m) => m.t === "cchat");
  assert.equal(got.text, "hola crew");
  assert.equal(got.name, "Ana");
  await a.next((m) => m.t === "cchat");
  await none(c, (m) => m.t === "cchat");
});
await check("no key, no crew chat; a wrong key isn't taken", async () => {
  c.send({ t: "crew", key: "x" });
  await wait(750);
  c.send({ t: "cchat", text: "me cuelo" });
  await none(a, (m) => m.t === "cchat" && m.text === "me cuelo");
});
await check("an invitation nudge, and 'look again' for the crew", async () => {
  a.send({ t: "cinvite", to: c.id });
  const n = await c.next((m) => m.t === "cinvite");
  assert.equal(n.from, a.id);
  await wait(1600);
  a.send({ t: "cup", key: KEY });
  await b.next((m) => m.t === "cup");
  await none(c, (m) => m.t === "cup");
});
await check("an invitation right after a 'look again' still gets there", async () => {
  await wait(1600);
  a.send({ t: "cup", key: KEY });
  a.send({ t: "cinvite", to: c.id });
  await c.next((m) => m.t === "cinvite");
});
await check("voice for the crew only: on for them, off for the rest; the handshake only between them", async () => {
  c.send({ t: "voice", on: true });
  await a.next((m) => m.t === "voice" && m.id === c.id && m.on === true);
  b.send({ t: "voice", on: true });
  await a.next((m) => m.t === "voice" && m.id === b.id && m.on === true);
  a.send({ t: "voice", on: true, crew: true });
  await b.next((m) => m.t === "voice" && m.id === a.id && m.on === true);
  await c.next((m) => m.t === "voice" && m.id === a.id && m.on === false);
  a.send({ t: "rtc", to: b.id, data: { sdp: { type: "offer", sdp: "x" } } });
  await b.next((m) => m.t === "rtc" && m.from === a.id);
  a.send({ t: "rtc", to: c.id, data: { sdp: { type: "offer", sdp: "x" } } });
  c.send({ t: "rtc", to: a.id, data: { sdp: { type: "offer", sdp: "x" } } });
  await none(c, (m) => m.t === "rtc");
  await none(a, (m) => m.t === "rtc" && m.from === c.id);
});
await check("joining late: a crew-only voice shows off to outsiders, on to the crew", async () => {
  const d = await client("Dani", "p-dddddddd4");
  assert.equal(d.welcome.players.find((p) => p.id === a.id).voice, false);
  const e = await client("Eli", "p-eeeeeeee5", { crew: KEY });
  assert.equal(e.welcome.players.find((p) => p.id === a.id).voice, true);
  d.ws.close();
  e.ws.close();
});

server.kill();
console.log(fails ? `${fails} failed` : "all passed");
process.exit(fails ? 1 : 0);
