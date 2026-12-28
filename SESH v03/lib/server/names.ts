import { cleanName } from "@/lib/profanity.mjs";
import { parkStore } from "./park-db";

/**
 * The names everyone sees, fixed on the way out (rankings, podiums, cards, crews): a name a moderator
 * gave a player in /admin wins, and a name with an insult saved before the filter caught it shows as
 * "Skater". Stored data stays as it is: lifting a rename gives the player's own back.
 */

/** The moderators' names, kept a little per server instance (they change rarely). */
let cached: { at: number; names: Map<string, string> } | null = null;
const CACHE_MS = 30_000;

export async function forcedNames(): Promise<Map<string, string>> {
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.names;
  const names = new Map((await parkStore.renames().catch(() => [])).map((r) => [r.tag, r.name] as const));
  cached = { at: Date.now(), names };
  return names;
}

/** After a moderator renames someone: the next answer reads it again. */
export const forgetForcedNames = () => {
  cached = null;
};

const TAG = /^[0-9a-f]{16}$/;

/**
 * The same answer with every player's name as shown: any object with a public `tag` and a `name`
 * (rows, members, podiums), an invite's `byTag` and `by`, and crew names (an object with a crew `key`
 * or a `crew` name on a card) with an insult become "Crew".
 */
export async function withShownNames<T>(body: T): Promise<T> {
  const names = await forcedNames();
  const fix = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(fix);
    if (!value || typeof value !== "object") return value;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = fix(v);
    if (typeof out.tag === "string" && TAG.test(out.tag) && typeof out.name === "string") out.name = names.get(out.tag) ?? (cleanName(out.name) || "Skater");
    if (typeof out.byTag === "string" && typeof out.by === "string") {
      out.by = names.get(out.byTag) ?? (cleanName(out.by) || "Skater");
      if (typeof out.name === "string") out.name = cleanName(out.name) || "Crew";
    }
    if (typeof out.key === "string" && typeof out.name === "string" && !("tag" in out)) out.name = cleanName(out.name) || "Crew";
    if (typeof out.crew === "string" && out.crew && !cleanName(out.crew)) out.crew = "Crew";
    return out;
  };
  return fix(body) as T;
}
