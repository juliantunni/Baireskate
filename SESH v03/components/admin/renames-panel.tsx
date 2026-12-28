"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Rename } from "@/lib/server/park-db";
import { renamePlayer, restoreName } from "@/lib/admin/renames";
import { GbcPanel, PixelButton } from "@/components/sesh/ui/pixel";

const when = (at: number) => new Date(at).toLocaleString("es-AR", { dateStyle: "short", timeStyle: "short" });

/** Someone to rename: from the ranking (or pasted by hand, with their public tag). */
interface Pick {
  tag: string;
  name: string;
}

/**
 * Names moderators gave players in place of their own (lib/server/names.ts): the ranking and crews
 * show it at once, the park within a minute, and the player is told. Pick someone from this week's
 * ranking, or paste a public tag (reports show it); in the park, a moderator also does it from the
 * player's menu.
 */
export function RenamesPanel({ onLoggedOut }: { onLoggedOut: () => void }) {
  const [renames, setRenames] = useState<Rename[] | null>(null);
  const [ranked, setRanked] = useState<Pick[]>([]);
  const [tag, setTag] = useState("");
  const [was, setWas] = useState<string | undefined>(undefined);
  const [name, setName] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const loggedOut = useRef(onLoggedOut);
  loggedOut.current = onLoggedOut;

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/renames", { cache: "no-store" });
      if (res.status === 401) return loggedOut.current();
      if (res.ok) setRenames(((await res.json()) as { renames: Rename[] }).renames);
      const [week, month] = await Promise.all(["/api/park?top=1", "/api/park?top=month"].map((u) => fetch(u, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null)));
      const rows = [...((week?.top ?? []) as Pick[]), ...((month?.top ?? []) as Pick[])];
      setRanked([...new Map(rows.filter((r) => r?.tag).map((r) => [r.tag, { tag: r.tag, name: r.name }])).values()]);
    } catch {
      setRenames((r) => r ?? []);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const save = async () => {
    setBusy(true);
    setNote(null);
    const r = await renamePlayer(tag.trim(), name, was);
    setBusy(false);
    if (!r.ok) return setNote(r.error);
    setNote(`Listo: ahora se llama ${name.trim()}.`);
    setName("");
    setTag("");
    setWas(undefined);
    void load();
  };

  const restore = async (t: string) => {
    setBusy(true);
    await restoreName(t);
    setBusy(false);
    void load();
  };

  return (
    <GbcPanel className="flex flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="font-display text-lg uppercase leading-none">Nombres</h2>
        <span className="text-sm text-muted-foreground">Cambiale el nombre a un jugador. En el park también desde su menú.</span>
      </div>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <label className="flex flex-col gap-1 text-xs">
          Jugador (código público)
          <input
            value={tag}
            onChange={(event) => {
              setTag(event.target.value);
              setWas(undefined);
            }}
            placeholder="ej. 3f9a0c…"
            className="w-44 rounded-md border-2 border-ink bg-card px-2 py-1.5 font-mono text-sm"
          />
        </label>
        <label className="flex flex-col gap-1 text-xs">
          Nombre nuevo
          <input value={name} maxLength={16} onChange={(event) => setName(event.target.value)} placeholder="Skater" className="w-40 rounded-md border-2 border-ink bg-card px-2 py-1.5 text-sm" />
        </label>
        <PixelButton type="submit" className="px-3 py-2 text-[12px]" disabled={busy || !/^[0-9a-f]{16}$/.test(tag.trim()) || !name.trim()}>
          Cambiar
        </PixelButton>
      </form>
      {note ? <p className="text-sm">{note}</p> : null}
      {ranked.length ? (
        <div className="flex flex-col gap-1.5">
          <h3 className="font-display text-sm uppercase leading-none">En el ranking</h3>
          <div className="flex flex-wrap gap-1.5">
            {ranked.map((r) => (
              <button
                key={r.tag}
                type="button"
                className="rounded-md border-2 border-ink bg-card px-2 py-1 text-xs"
                onClick={() => {
                  setTag(r.tag);
                  setWas(r.name);
                }}
              >
                {r.name}
              </button>
            ))}
          </div>
        </div>
      ) : null}
      {renames?.length ? (
        <div className="flex flex-col gap-2">
          <h3 className="font-display text-sm uppercase leading-none">Renombrados</h3>
          <ul className="flex flex-col gap-1.5">
            {renames.map((r) => (
              <li key={r.tag} className="flex flex-wrap items-center gap-2 rounded-lg border-2 border-ink bg-card p-2 text-sm">
                <span className="min-w-0 flex-1 break-words">
                  <strong>{r.name}</strong>
                  {r.was ? ` (era “${r.was}”)` : ""} · <code>{r.tag}</code> · {when(r.at)}
                </span>
                <PixelButton tone="paper" className="px-2.5 py-2 text-[12px]" disabled={busy} onClick={() => void restore(r.tag)}>
                  Devolverle el suyo
                </PixelButton>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </GbcPanel>
  );
}
