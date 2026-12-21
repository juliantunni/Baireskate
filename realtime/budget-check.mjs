// Bandwidth budget: 32 riders in the park must not cost more than BUDGET_GB per hour of server upload.
// Also checks the state codec is the same file on the server and in the game.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { loadTest, describe } from "./load-test.mjs";
import { packStates, unpackStates } from "./state-codec.mjs";

const BUDGET_GB = 1.8; // per hour, 32 riders (legacy JSON was ~8.8)

const here = readFileSync(new URL("./state-codec.mjs", import.meta.url), "utf8");
const game = readFileSync(new URL("../SESH v03/lib/multiplayer/state-codec.mjs", import.meta.url), "utf8");
assert.equal(here, game, "state-codec.mjs differs between realtime/ and SESH v03/lib/multiplayer/");

const p = [1177.25, 2.5, 227.5, 0, 0.7071, 0, 0.7071, 1178, 1.2, 226, 0, 0.7071, 0, 0.7071, 0.5, -0.2, 12345.678, 33, 0, 1.5, 95, -1, 0, 0, -1, -1, -1, 0];
const [back] = unpackStates(packStates([{ n: 7, p }]));
assert.equal(back.n, 7);
p.forEach((v, i) => assert.ok(Math.abs(back.p[i] - v) < 0.06, `slot ${i}: ${v} → ${back.p[i]}`));

const r = await loadTest({ bots: 32, seconds: 15, port: 2660 });
console.log(describe(r));
const gb = (r.perPlayer * r.inside * 3600) / 1e9;
assert.equal(r.inside, 32, "not all bots got in");
assert.ok(r.p99 < 250, `state delay p99 ${r.p99} ms`);
assert.ok(gb < BUDGET_GB, `${gb.toFixed(2)} GB/h is over the ${BUDGET_GB} GB/h budget`);
console.log(`budget ok: ${gb.toFixed(2)} GB/h < ${BUDGET_GB}`);
process.exit(0);
