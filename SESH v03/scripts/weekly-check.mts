/**
 * The week's news (lib/weekly.ts), headless: `npx tsx scripts/weekly-check.mts`. When the next meet-up is
 * (Buenos Aires' clock), the week before one, and who won it.
 */
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { seshGoogleUrl, seshIcs } from "../lib/sesh-calendar";
import { nextSesh, nextSeshAt, pastSeshes, SESH_TIMES, WEEKLY, weeklyNews } from "../lib/weekly";
import { weekBefore, weekOf } from "../lib/server/park-rules";

const times = [{ weekday: 5, hour: 21 }, { weekday: 0, hour: 0, minute: 30 }];
const at = (iso: string) => nextSesh(Date.parse(`${iso}-03:00`), times);
assert.equal(nextSesh(Date.now(), []), null);
assert.equal(at("2026-12-22T12:00:00"), "el viernes 21:00");
assert.equal(at("2026-12-24T23:30:00"), "mañana 21:00");
assert.equal(at("2026-12-25T10:00:00"), "hoy 21:00");
assert.equal(at("2026-12-25T21:40:00"), "ahora");
assert.equal(at("2026-12-25T23:10:00"), "el domingo 0:30");
assert.equal(at("2026-12-27T03:00:00"), "el viernes 21:00");
// (the real ones: hours on the clock)
assert.ok(SESH_TIMES.every((t) => t.weekday >= 0 && t.weekday <= 6 && t.hour >= 0 && t.hour <= 23));
assert.equal(nextSesh(Date.parse("2026-12-24T10:00:00-03:00")), "el sábado 12:00");
assert.equal(nextSesh(Date.parse("2026-12-30T18:00:00-03:00")), "hoy 19:00");
assert.equal(nextSeshAt(Date.parse("2026-12-28T05:00:00-03:00")), Date.parse("2026-12-30T19:00:00-03:00"));
assert.equal(nextSeshAt(Date.now(), []), null);
assert.deepEqual(pastSeshes(7, Date.parse("2026-12-30T18:59:00-03:00")), [Date.parse("2026-12-26T12:00:00-03:00")]);
assert.deepEqual(pastSeshes(7, Date.parse("2026-12-30T19:30:00-03:00")), [Date.parse("2026-12-30T19:00:00-03:00"), Date.parse("2026-12-26T12:00:00-03:00")]);
const monday = Date.parse("2026-12-28T05:00:00-03:00");
assert.match(seshIcs(monday)!, /DTSTART:20261230T220000Z\r\nDTEND:20261231T000000Z\r\n/);
assert.match(seshGoogleUrl(monday)!, /dates=20261230T220000Z%2F20261231T000000Z/);
console.log("  ok   the next meet-up");

assert.equal(weekBefore("2026-12-21"), "2026-12-14");
assert.equal(weekBefore("2026-01-05"), "2025-12-29");
assert.ok(WEEKLY.every((n) => n.id && n.title && n.text.length >= 1 && n.text.length <= 3));
assert.equal(new Set(WEEKLY.map((n) => n.id)).size, WEEKLY.length);
assert.deepEqual(WEEKLY.map((n) => n.from), WEEKLY.map((n) => n.from).sort());
assert.equal(weeklyNews(Date.parse("2026-12-31T23:59:00-03:00")).id, "2026-12-28");
assert.equal(weeklyNews(Date.parse("2027-01-01T00:00:00-03:00")).id, "2027-01-01");
console.log("  ok   the week before");

// Who won last week, from a park kept in a file.
delete process.env.DATABASE_URL;
const dir = await mkdtemp(path.join(tmpdir(), "sesh-weekly-"));
process.chdir(dir);
const { week } = weekOf();
const row = (name: string, best: number) => ({ name, char: "gato", best, at: 1 });
await mkdir(".data/park", { recursive: true });
await writeFile(
  ".data/park/park.json",
  JSON.stringify({ weekly: { week, entries: { "player-ccc": row("Caro", 10) } }, weeks: { [weekBefore(week)]: { "player-aaa": row("Ana", 500), "player-bbb": row("Beto", 900) } } }),
);
const { parkStore } = await import("../lib/server/park-db");
const top = await parkStore.weekly();
assert.equal(top.top[0]?.name, "Caro");
assert.equal(top.last?.name, "Beto");
assert.equal(top.last?.best, 900);
console.log("  ok   who won last week");
process.exit(0);
