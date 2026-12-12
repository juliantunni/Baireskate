/**
 * Brings back graffiti that was erased (the eraser, the eye "clean what you see", undo): it copies them
 * from a Neon branch of the database taken at a moment before the erase.
 *
 * 1. Neon console > Branches > New branch > "Past data": pick a time just before the erase.
 * 2. In a terminal on this folder (PowerShell):
 *      $env:DATABASE_URL="<connection string of production, branch main>"
 *      $env:PAST_DATABASE_URL="<connection string of the new branch>"
 *      npx tsx scripts/restore-graffiti.mts          (only shows what it would bring back)
 *      npx tsx scripts/restore-graffiti.mts --go     (brings them back)
 *    Optional: --author=<player tag> to bring back only one player's; --from-rev=<N> only what was erased
 *    at park revision N or later (the listing shows each erase: a "clean what you see" is one big batch).
 * 3. Delete the branch in Neon afterwards.
 *
 * What comes back: the strokes on the past branch that are gone now AND are listed as erased now (so
 * something erased them after that moment; a reset of the whole park isn't undone). They get a new
 * revision, so every player's game picks them up on its next sync.
 */
import pg from "pg";

const now = process.env.DATABASE_URL;
const past = process.env.PAST_DATABASE_URL;
if (!now || !past) {
  console.error("Faltan DATABASE_URL (producción) y PAST_DATABASE_URL (la rama del pasado).");
  process.exit(1);
}
if (now === past) {
  console.error("Las dos URLs son iguales: PAST_DATABASE_URL tiene que ser la rama nueva.");
  process.exit(1);
}
const go = process.argv.includes("--go");
const author = process.argv.find((a) => a.startsWith("--author="))?.slice("--author=".length);
const fromRev = Number(process.argv.find((a) => a.startsWith("--from-rev="))?.slice("--from-rev=".length) ?? 0);

const cur = new pg.Client({ connectionString: now });
const old = new pg.Client({ connectionString: past });
await cur.connect();
await old.connect();
try {
  const erasedRev = new Map((await cur.query<{ id: string; rev: string }>("select id, rev from park_erased")).rows.map((r) => [r.id, Number(r.rev)]));
  const alive = new Set((await cur.query<{ id: string }>("select id from park_strokes")).rows.map((r) => r.id));
  const before = (
    await old.query<{ id: string; author: string; at: string; data: unknown }>(
      "select id, author, at, data from park_strokes" + (author ? " where author = $1" : ""),
      author ? [author] : [],
    )
  ).rows;
  const gone = before.filter((r) => erasedRev.has(r.id) && !alive.has(r.id));
  // Each erase (one revision): how many strokes, whose.
  const batches = new Map<number, { n: number; authors: Set<string> }>();
  for (const r of gone) {
    const rev = erasedRev.get(r.id)!;
    const b = batches.get(rev) ?? { n: 0, authors: new Set<string>() };
    b.n++;
    b.authors.add(r.author || "(sin autor)");
    batches.set(rev, b);
  }
  console.log("Borrados por revisión:");
  for (const [rev, b] of [...batches].sort((a, b) => a[0] - b[0])) console.log(`  rev ${rev}: ${b.n} trazos (${[...b.authors].join(", ")})`);
  const back = gone.filter((r) => erasedRev.get(r.id)! >= fromRev);
  const byAuthor = new Map<string, number>();
  for (const r of back) byAuthor.set(r.author || "(sin autor)", (byAuthor.get(r.author || "(sin autor)") ?? 0) + 1);
  console.log(`En la rama del pasado: ${before.length} trazos. Borrados desde entonces: ${back.length}.`);
  for (const [a, n] of byAuthor) console.log(`  ${a}: ${n}`);
  if (back.length === 0 || !go) {
    if (back.length && !go) console.log("Nada cambió. Para recuperarlos, corré lo mismo con --go");
  } else {
    await cur.query("begin");
    const { rows } = await cur.query<{ rev: string }>("update park_meta set rev = rev + 1 where id = 1 returning rev");
    const rev = Number(rows[0]!.rev);
    for (const r of back) {
      await cur.query("insert into park_strokes (id, rev, author, at, data) values ($1, $2, $3, $4, $5) on conflict (id) do nothing", [
        r.id,
        rev,
        r.author,
        r.at,
        JSON.stringify(r.data),
      ]);
    }
    await cur.query("delete from park_erased where id = any($1)", [back.map((r) => r.id)]);
    await cur.query("commit");
    console.log(`Listo: ${back.length} trazos recuperados (revisión ${rev}).`);
  }
} catch (e) {
  await cur.query("rollback").catch(() => {});
  throw e;
} finally {
  await cur.end();
  await old.end();
}
