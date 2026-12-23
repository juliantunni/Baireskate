// What explains the controls says it for the device in use, and only for it.
import { TRICK_CATALOG } from "../lib/progress/catalog";
import { QUESTS } from "../lib/quests/quests";
import { dailyQuest } from "../lib/quests/daily";
import { dailyPicks, dailyQuestId } from "../lib/quests/daily-picks";
import { forDevice, type Device } from "../lib/skate/input-device";

/** Words that belong to the other ones. */
const FOREIGN: Record<Device, RegExp> = {
  touch: /click|mouse|\bWASD\b|\b[WDVRTM]\b|\bR3\b|\bL3\b|joystick|\bcompu\b/,
  keys: /\bdedo\b|\btoc(á|ar)\b|doble tap|desliz(á|ar) la pantalla|zona derecha|stick|\bR3\b|\bL3\b|joystick/i,
  pad: /\bdedo\b|\btocá\b|doble tap|zona derecha|click|mouse|\bWASD\b|teclado|\bcompu\b/i,
};
const texts: [string, string][] = [];
for (const t of TRICK_CATALOG) texts.push([t.id, t.tip.text]);
// (and every challenge of the day: a few months of days have them all)
const daily = new Map(Array.from({ length: 120 }, (_, d) => dailyPicks(d).map((c) => [c, dailyQuest(dailyQuestId(d, c))!] as const)).flat());
for (const q of [...QUESTS, ...daily.values()]) {
  [q.name, q.description, ...q.offer, ...q.done].forEach((s) => texts.push([q.id, s]));
  for (const o of q.objectives) texts.push([`${q.id}/${o.id}`, o.label], [`${q.id}/${o.id}`, o.tip?.text ?? ""]);
}
let bad = 0;
for (const device of ["touch", "keys", "pad"] as const) {
  for (const [id, text] of texts) {
    const said = forDevice(text, device);
    // (the joystick can't paint: that one says to use the mouse)
    const ok = !/[{}|%]|undefined/.test(said) && (!FOREIGN[device].test(said) || (device === "pad" && id === "r1-graffiti/paint"));
    if (!ok) { bad++; console.log("FAIL", device, id, said); }
    else if (process.argv.includes("-v")) console.log(device, id, "·", said);
  }
}
console.log(bad ? `${bad} mal` : `ok   ${texts.length} textos, cada uno para celu, compu y joystick`);
process.exit(bad ? 1 : 0);
