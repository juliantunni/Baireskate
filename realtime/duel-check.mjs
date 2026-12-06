/**
 * Duel checks against a real live server: `node duel-check.mjs` (after `npm install`).
 * Starts the server on port 2599 with a 1.5 s duel and a 1 s countdown, plays a few duels with fake players.
 */
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
const SERVER = "ws://127.0.0.1:2599";
const server = spawn(process.execPath, ["server.mjs"], {
  cwd: fileURLToPath(new URL(".", import.meta.url)),
  env: { ...process.env, PORT: "2599", DUEL_MS: "1500", DUEL_COUNTDOWN_MS: "1000", KEEP_AWAKE: "0" },
  stdio: "ignore",
});
await new Promise((r) => setTimeout(r, 800));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
function client(name, player) {
  const ws = new WebSocket(SERVER);
  const inbox = [];
  const c = { ws, inbox, id: "", send: (m) => ws.send(JSON.stringify(m)),
    next: async (pred, ms = 3000) => { const t0 = Date.now(); for (;;) { const i = inbox.findIndex(pred); if (i >= 0) return inbox.splice(i, 1)[0]; if (Date.now() - t0 > ms) throw new Error(`${name}: timeout waiting`); await wait(20); } } };
  ws.onmessage = (e) => inbox.push(JSON.parse(e.data));
  return new Promise((res) => { ws.onopen = async () => { c.send({ t: "hello", player, name, char: "gato", best: 0 }); const w = await c.next((m) => m.t === "welcome"); c.id = w.id; res(c); }; });
}
let fails = 0;
const check = async (label, fn) => { try { await fn(); console.log("  ok  ", label); } catch (e) { fails++; console.log("  FAIL", label, e.message); } };

const a = await client("Ana", "p-aaaaaaaa1");
const b = await client("Beto", "p-bbbbbbbb2");
const c3 = await client("Caro", "p-cccccccc3");
a.send({ t: "s", p: [100, 0, 200, 0, 0, 0, 1, 100, 0, 200, 0, 0, 0, 1, 0, 0, 0, 32, 0, 0, 0, -1] });
await wait(50);

let duelId;
await check("invite reaches the challenged player", async () => {
  a.send({ t: "duel", op: "invite", to: b.id });
  const inv = await b.next((m) => m.t === "duel" && m.op === "invited");
  assert.equal(inv.name, "Ana");
  duelId = inv.id;
  await a.next((m) => m.t === "duel" && m.op === "pending");
});
await check("a third player can't challenge someone already in a duel", async () => {
  c3.send({ t: "duel", op: "invite", to: b.id });
  const e = await c3.next((m) => m.t === "duel" && m.op === "error");
  assert.match(e.text, /ya está en un duelo/);
});
await check("accepting starts it for both; the challenged one gets the spot", async () => {
  b.send({ t: "duel", op: "accept", id: duelId });
  const sa = await a.next((m) => m.t === "duel" && m.op === "start");
  const sb = await b.next((m) => m.t === "duel" && m.op === "start");
  assert.equal(sa.rival.name, "Beto");
  assert.equal(sb.rival.name, "Ana");
  assert.deepEqual(sb.spot.slice(0, 3), [100, 0, 200]);
  assert.equal(sa.spot, undefined);
});
await check("combos during the countdown don't count", async () => {
  a.send({ t: "duel", op: "combo", id: duelId, names: ["Kickflip"], base: 300, multiplier: 1 });
  const r = await a.next((m) => m.t === "duel" && m.op === "rejected");
  assert.equal(r.text, "fuera de tiempo");
});
await wait(1050);
await check("valid combos add up, both see the scores", async () => {
  a.send({ t: "duel", op: "combo", id: duelId, names: ["Kickflip", "BS 50-50 Grind", "Heelflip"], base: 1000, multiplier: 3 });
  const s = await b.next((m) => m.t === "duel" && m.op === "score");
  assert.equal(s.theirs, 3000);
  assert.equal(s.mine, 0);
});
await check("a multiplier bigger than its different tricks is refused", async () => {
  await wait(300);
  b.send({ t: "duel", op: "combo", id: duelId, names: ["Kickflip", "Fakie Kickflip", "Switch Kickflip"], base: 1000, multiplier: 3 });
  const r = await b.next((m) => m.t === "duel" && m.op === "rejected");
  assert.equal(r.text, "multiplicador inválido");
});
await check("impossible points are refused", async () => {
  await wait(300);
  b.send({ t: "duel", op: "combo", id: duelId, names: ["Ollie"], base: 999999, multiplier: 1 });
  const r = await b.next((m) => m.t === "duel" && m.op === "rejected");
  assert.equal(r.text, "puntos fuera de rango");
});
await check("spamming combos is refused", async () => {
  await wait(300);
  b.send({ t: "duel", op: "combo", id: duelId, names: ["Ollie"], base: 100, multiplier: 1 });
  b.send({ t: "duel", op: "combo", id: duelId, names: ["Ollie"], base: 100, multiplier: 1 });
  await b.next((m) => m.t === "duel" && m.op === "score");
  const r = await b.next((m) => m.t === "duel" && m.op === "rejected");
  assert.equal(r.text, "muy seguido");
});
await check("after the bell + late window: server decides, everyone hears", async () => {
  const ra = await a.next((m) => m.t === "duel" && m.op === "result", 6000);
  const rb = await b.next((m) => m.t === "duel" && m.op === "result", 6000);
  assert.equal(ra.outcome, "win"); assert.equal(ra.mine, 3000); assert.equal(ra.theirs, 100);
  assert.equal(rb.outcome, "lose");
  const chat = await c3.next((m) => m.t === "chat" && m.system && /ganó el duelo/.test(m.text));
  console.log("        chat:", chat.text);
});
await check("leaving mid-duel loses it", async () => {
  a.send({ t: "duel", op: "invite", to: b.id });
  const inv = await b.next((m) => m.t === "duel" && m.op === "invited");
  b.send({ t: "duel", op: "accept", id: inv.id });
  await a.next((m) => m.t === "duel" && m.op === "start");
  b.ws.close();
  const ra = await a.next((m) => m.t === "duel" && m.op === "result");
  assert.equal(ra.outcome, "win"); assert.equal(ra.forfeit, true);
});
await check("declining tells the challenger", async () => {
  await wait(3100);
  a.send({ t: "duel", op: "invite", to: c3.id });
  const inv = await c3.next((m) => m.t === "duel" && m.op === "invited");
  c3.send({ t: "duel", op: "decline", id: inv.id });
  await a.next((m) => m.t === "duel" && m.op === "declined");
});
console.log(fails ? `${fails} failed` : "all passed");
server.kill();
process.exit(fails ? 1 : 0);
