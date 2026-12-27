import { randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { sql } from "drizzle-orm";
import { getDb, type Db } from "@/lib/db";
import type { GlossaryEntry, GlossaryRow } from "@/lib/glossary/entries";

/**
 * The moderators' changes to the dictionary and its pictures: in the database (shared by the previews and the
 * real site), or in .data/glossary on your own computer. A word taken out keeps what it was, to bring it back.
 */
export interface GlossaryStore {
  rows(): Promise<GlossaryRow[]>;
  /** (also back in, if it was out) */
  save(entry: GlossaryEntry): Promise<void>;
  setRemoved(id: string, removed: boolean): Promise<void>;
  addImage(image: Buffer, small: Buffer): Promise<string>;
  image(id: string, small: boolean): Promise<Buffer | null>;
}

const newId = () => `i_${randomBytes(8).toString("hex")}`;

export function fileGlossary(dir = path.join(process.cwd(), ".data", "glossary")): GlossaryStore {
  // (built at run time, out of the bundler's sight: it would ship the whole project with the function)
  const at = (name: string) => [dir, name].join(path.sep);
  const file = at("words.json");
  const read = async (): Promise<GlossaryRow[]> => {
    try {
      return JSON.parse(await readFile(/* turbopackIgnore: true */ file, "utf8")) as GlossaryRow[];
    } catch {
      return [];
    }
  };
  const put = async (id: string, change: (row: GlossaryRow) => GlossaryRow) => {
    const rows = await read();
    const i = rows.findIndex((r) => r.id === id);
    const next = change(rows[i] ?? { id, data: null, removed: false });
    if (i < 0) rows.push(next);
    else rows[i] = next;
    await mkdir(dir, { recursive: true });
    await writeFile(/* turbopackIgnore: true */ file, JSON.stringify(rows));
  };
  return {
    rows: read,
    save: (entry) => put(entry.id, () => ({ id: entry.id, data: entry, removed: false })),
    setRemoved: (id, removed) => put(id, (r) => ({ ...r, removed })),
    addImage: async (image, small) => {
      const id = newId();
      await mkdir(dir, { recursive: true });
      await writeFile(/* turbopackIgnore: true */ at(id), image);
      await writeFile(/* turbopackIgnore: true */ at(`${id}-s`), small);
      return id;
    },
    // (the id's checked by the route: never a path)
    image: (id, small) => readFile(/* turbopackIgnore: true */ at(small ? `${id}-s` : id)).catch(() => null),
  };
}

export function dbGlossary(db: Db): GlossaryStore {
  let ready: Promise<unknown> | null = null;
  const table = () =>
    (ready ??= (async () => {
      await db.execute(sql`create table if not exists park_glossary (id text primary key, data jsonb, removed boolean not null default false, at timestamptz not null default now())`);
      await db.execute(sql`create table if not exists park_glossary_images (id text primary key, image bytea not null, small bytea not null, at timestamptz not null default now())`);
    })().catch((error: unknown) => {
      ready = null;
      throw error;
    }));
  return {
    rows: async () => {
      await table();
      const { rows } = await db.execute(sql`select id, data, removed from park_glossary order by at, id`);
      return rows.map((r) => ({ id: String(r.id), data: (r.data as GlossaryEntry | null) ?? null, removed: r.removed === true }));
    },
    save: async (entry) => {
      await table();
      await db.execute(sql`insert into park_glossary (id, data) values (${entry.id}, ${JSON.stringify(entry)}::jsonb) on conflict (id) do update set data = excluded.data, removed = false`);
      // Pictures no word has any more (a day later: someone may still be writing the word they're for).
      await db.execute(sql`delete from park_glossary_images i where i.at < now() - interval '1 day' and not exists (select 1 from park_glossary g where strpos(g.data::text, i.id) > 0)`);
    },
    setRemoved: async (id, removed) => {
      await table();
      await db.execute(sql`insert into park_glossary (id, removed) values (${id}, ${removed}) on conflict (id) do update set removed = excluded.removed`);
    },
    addImage: async (image, small) => {
      await table();
      const id = newId();
      await db.execute(sql`insert into park_glossary_images (id, image, small) values (${id}, ${image}, ${small})`);
      return id;
    },
    image: async (id, small) => {
      await table();
      const { rows } = await db.execute(small ? sql`select small as image from park_glossary_images where id = ${id}` : sql`select image from park_glossary_images where id = ${id}`);
      return rows[0] ? (rows[0].image as Buffer) : null;
    },
  };
}

let store: GlossaryStore | null = null;
export const glossaryStore = (): GlossaryStore => {
  if (!store) {
    const db = getDb();
    store = db ? dbGlossary(db) : fileGlossary();
  }
  return store;
};
