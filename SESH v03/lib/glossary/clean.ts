import type { GlossaryEntry, GlossaryPhoto } from "./entries";
import { MARKS_MAX, MARK_POINTS_MAX, MARK_TOOLS, MARK_UNIT, type Mark, type MarkTool } from "./marks";

/** The rules of a dictionary word written by a moderator: the same in the editor and on the server. */
export const WORD_LIMITS = { name: 28, text: 240, said: 16, saidLength: 28, photos: 8 };
export const WORD_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
export const IMAGE_ID = /^i_[0-9a-f]{16}$/;

const line = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

/** The other ways of saying it, one of each (upper or lower case is the same). */
export function cleanSaid(list: readonly unknown[]): string[] {
  const out = new Map<string, string>();
  for (const v of list) {
    const s = line(v, WORD_LIMITS.saidLength);
    if (s && !out.has(s.toLowerCase())) out.set(s.toLowerCase(), s);
  }
  return [...out.values()].slice(0, WORD_LIMITS.said);
}

function cleanMark(v: unknown): Mark | null {
  const m = (v ?? {}) as { t?: unknown; c?: unknown; p?: unknown };
  if (!MARK_TOOLS.includes(m.t as MarkTool) || !/^#[0-9a-f]{6}$/i.test(String(m.c)) || !Array.isArray(m.p) || m.p.length < 2) return null;
  const p = m.p.slice(0, MARK_POINTS_MAX).map((n) => Math.min(MARK_UNIT, Math.max(0, Math.round(Number(n) || 0))));
  return { t: m.t as MarkTool, c: String(m.c), p: p.length % 2 ? p.slice(0, -1) : p };
}

function cleanPhoto(v: unknown): GlossaryPhoto | null {
  const f = (v ?? {}) as { id?: unknown; base?: unknown; marks?: unknown };
  if (!IMAGE_ID.test(String(f.id))) return null;
  const marks = (Array.isArray(f.marks) ? f.marks : []).slice(0, MARKS_MAX).flatMap((m) => cleanMark(m) ?? []);
  return { id: String(f.id), ...(IMAGE_ID.test(String(f.base)) ? { base: String(f.base) } : {}), ...(marks.length ? { marks } : {}) };
}

/** A word as it's kept, or null if it isn't one. */
export function cleanEntry(v: unknown): GlossaryEntry | null {
  const e = (v ?? {}) as Partial<Record<keyof GlossaryEntry, unknown>>;
  const id = String(e.id ?? "");
  const name = line(e.name, WORD_LIMITS.name);
  const text = line(e.text, WORD_LIMITS.text);
  if (!WORD_ID.test(id) || !name || !text || (e.kind !== "park" && e.kind !== "truco" && e.kind !== "jerga")) return null;
  const where = e.where as { x?: unknown; y?: unknown } | undefined;
  const at = where && Number.isFinite(where.x) && Number.isFinite(where.y) ? { x: Math.round(Number(where.x)), y: Math.round(Number(where.y)) } : null;
  const photos = (Array.isArray(e.photos) ? e.photos : []).slice(0, WORD_LIMITS.photos).flatMap((f) => cleanPhoto(f) ?? []);
  return { id, name, kind: e.kind, said: cleanSaid(Array.isArray(e.said) ? e.said : []), text, ...(at ? { where: at } : {}), ...(photos.length ? { photos } : {}) };
}

/** A new word's id, from its name and nobody else's. */
export function newWordId(name: string, taken: ReadonlySet<string>): string {
  const base = name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32) || "palabra";
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  return id;
}
