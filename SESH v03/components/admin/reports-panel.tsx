"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Mute, StoredReport } from "@/lib/server/park-db";
import { MUTE_LENGTHS } from "@/lib/server/mutes";
import { renamePlayer } from "@/lib/admin/renames";
import { GbcPanel, PixelButton } from "@/components/sesh/ui/pixel";

const when = (at: number) => new Date(at).toLocaleString("es-AR", { dateStyle: "short", timeStyle: "short" });

const until = (m: Mute) => (m.until === null ? "para siempre" : `hasta ${when(m.until)}`);

/**
 * What players reported from the game: chat lines and graffiti. A graffiti
 * can be erased from here; either kind is dismissed once dealt with. Whoever
 * said a reported line can be kept out of the chat, or of the online park,
 * and let back from the list of the muted (lib/server/mutes.ts).
 */
export function ReportsPanel({ onLoggedOut, erase }: { onLoggedOut: () => void; erase: (ids: string[]) => Promise<void> }) {
  const [reports, setReports] = useState<StoredReport[] | null>(null);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [mutes, setMutes] = useState<Mute[]>([]);
  // (the report whose mute choices are open)
  const [muting, setMuting] = useState<number | null>(null);
  // (the report whose player is being renamed, and the name typed)
  const [renaming, setRenaming] = useState<{ id: number; name: string; note?: string } | null>(null);
  const loggedOut = useRef(onLoggedOut);
  loggedOut.current = onLoggedOut;

  const load = useCallback(async () => {
    setError(false);
    try {
      const res = await fetch("/api/admin/reports", { cache: "no-store" });
      if (res.status === 401) return loggedOut.current();
      if (!res.ok) throw new Error();
      setReports(((await res.json()) as { reports: StoredReport[] }).reports);
      const m = await fetch("/api/admin/mutes", { cache: "no-store" });
      if (m.ok) setMutes(((await m.json()) as { mutes: Mute[] }).mutes);
    } catch {
      setError(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const dismiss = async (ids: number[]) => {
    setBusy(true);
    try {
      const res = await fetch("/api/admin/reports", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ids }) });
      if (res.status === 401) return loggedOut.current();
      const gone = new Set(ids);
      setReports((list) => list?.filter((r) => !gone.has(r.id)) ?? null);
    } finally {
      setBusy(false);
    }
  };

  /** `ms` undefined with `off`: let back. */
  const mute = async (body: { tag: string; name?: string; ms?: number | null; ban?: boolean; off?: boolean }) => {
    setBusy(true);
    try {
      const res = await fetch("/api/admin/mutes", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      if (res.status === 401) return loggedOut.current();
      setMuting(null);
      const m = await fetch("/api/admin/mutes", { cache: "no-store" });
      if (m.ok) setMutes(((await m.json()) as { mutes: Mute[] }).mutes);
    } finally {
      setBusy(false);
    }
  };
  const mutedOf = (tag: string) => mutes.find((m) => m.tag === tag);
  // How many different people reported each one's chat (of the reports here).
  const people = new Map<string, Set<string>>();
  for (const r of reports ?? []) if (r.kind === "chat") people.set(r.target, (people.get(r.target) ?? new Set()).add(r.by));

  return (
    <GbcPanel className="flex flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="font-display text-lg uppercase leading-none">Reportes</h2>
        <span className="text-sm text-muted-foreground">{reports ? `${reports.length} sin revisar` : error ? "No se pudieron cargar." : "Cargando…"}</span>
        <span className="flex-1" />
        <PixelButton tone="paper" className="px-3 py-2 text-[12px]" onClick={() => void load()} disabled={busy}>
          Actualizar
        </PixelButton>
      </div>
      {reports?.length === 0 ? <p className="text-sm text-muted-foreground">No hay reportes.</p> : null}
      <ul className="flex flex-col gap-2">
        {reports?.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center gap-2 rounded-lg border-2 border-ink bg-card p-2 text-sm">
            <span className="rounded bg-ink px-1.5 py-0.5 font-display text-[11px] uppercase text-card">{r.kind === "chat" ? "Chat" : "Graffiti"}</span>
            <span className="min-w-0 flex-1 break-words">
              {r.kind === "chat" ? (
                <>
                  <strong>{r.name ?? r.target}</strong>: “{r.text}”
                </>
              ) : (
                <>
                  Pieza de <code>{r.target}</code> ({r.ids?.length ?? 0} trazos){r.spot ? ` en x${r.spot.x} y${r.spot.y}` : ""}
                </>
              )}
              {r.auto ? (
                <span className="block text-xs font-bold">
                  {r.auto.verdict === "bad" ? "La IA lo borró sola" : "La IA no está segura: miralo vos"}: {r.auto.reason}
                </span>
              ) : null}
              {r.auto?.png?.startsWith("data:image/png;base64,") ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={r.auto.png} alt="La pieza como la vio la IA" className="mt-1 block max-h-40 rounded border border-ink bg-white" />
              ) : null}
              <span className="block text-xs text-muted-foreground">
                {when(r.at)} · {r.auto ? "revisión automática" : <>reportó <code>{r.by}</code></>}
                {r.kind === "chat" && (people.get(r.target)?.size ?? 0) > 1 ? ` · lo reportaron ${people.get(r.target)?.size} personas` : ""}
              </span>
              {r.kind === "chat" && mutedOf(r.target) ? (
                <span className="block text-xs font-bold">
                  {mutedOf(r.target)?.ban ? "Baneado del park" : "Silenciado"} {until(mutedOf(r.target) as Mute)}
                  {mutedOf(r.target)?.auto ? " (solo, por los reportes)" : ""}
                </span>
              ) : null}
            </span>
            {r.kind === "chat" ? (
              <PixelButton tone="paper" className="px-2.5 py-2 text-[12px]" disabled={busy} aria-expanded={muting === r.id} onClick={() => setMuting(muting === r.id ? null : r.id)}>
                Silenciar…
              </PixelButton>
            ) : null}
            {r.kind === "chat" ? (
              <PixelButton tone="paper" className="px-2.5 py-2 text-[12px]" disabled={busy} aria-expanded={renaming?.id === r.id} onClick={() => setRenaming(renaming?.id === r.id ? null : { id: r.id, name: "" })}>
                Cambiar nombre…
              </PixelButton>
            ) : null}
            {r.kind === "graffiti" && r.ids?.length && r.auto?.verdict !== "bad" ? (
              <PixelButton
                className="px-2.5 py-2 text-[12px]"
                disabled={busy}
                onClick={() => {
                  setBusy(true);
                  void erase(r.ids ?? []).then(() => dismiss([r.id]));
                }}
              >
                Borrar graffiti
              </PixelButton>
            ) : null}
            <PixelButton tone="paper" className="px-2.5 py-2 text-[12px]" disabled={busy} onClick={() => void dismiss([r.id])}>
              Descartar
            </PixelButton>
            {renaming?.id === r.id ? (
              <form
                className="flex w-full flex-wrap items-center gap-1.5"
                onSubmit={(event) => {
                  event.preventDefault();
                  setBusy(true);
                  void renamePlayer(r.target, renaming.name, r.name).then((res) => {
                    setBusy(false);
                    setRenaming(res.ok ? null : { ...renaming, note: res.error });
                  });
                }}
              >
                <input
                  value={renaming.name}
                  autoFocus
                  maxLength={16}
                  placeholder="Nombre nuevo"
                  onChange={(event) => setRenaming({ ...renaming, name: event.target.value })}
                  className="w-40 rounded-md border-2 border-ink bg-card px-2 py-1.5 text-sm"
                />
                <PixelButton type="submit" className="px-2 py-1.5 text-[11px]" disabled={busy || !renaming.name.trim()}>
                  Cambiar
                </PixelButton>
                {renaming.note ? <span className="text-xs text-destructive">{renaming.note}</span> : null}
              </form>
            ) : null}
            {muting === r.id ? (
              <div className="flex w-full flex-wrap items-center gap-1.5" role="group" aria-label="Silenciar en el chat">
                <span className="text-xs text-muted-foreground">Sin chat:</span>
                {MUTE_LENGTHS.map((l) => (
                  <PixelButton key={l.label} tone="paper" className="px-2 py-1.5 text-[11px]" disabled={busy} onClick={() => void mute({ tag: r.target, name: r.name, ms: l.ms })}>
                    {l.label}
                  </PixelButton>
                ))}
                <PixelButton className="px-2 py-1.5 text-[11px]" disabled={busy} onClick={() => void mute({ tag: r.target, name: r.name, ms: null, ban: true })}>
                  Banear del park
                </PixelButton>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
      {mutes.length ? (
        <div className="flex flex-col gap-2">
          <h3 className="font-display text-sm uppercase leading-none">Silenciados</h3>
          <ul className="flex flex-col gap-1.5">
            {mutes.map((m) => (
              <li key={m.tag} className="flex flex-wrap items-center gap-2 rounded-lg border-2 border-ink bg-card p-2 text-sm">
                <span className="min-w-0 flex-1 break-words">
                  <strong>{m.name ?? m.tag}</strong> · {m.ban ? "baneado del park" : "sin chat"} {until(m)}
                  {m.auto ? " (solo, por los reportes)" : ""}
                </span>
                <PixelButton tone="paper" className="px-2.5 py-2 text-[12px]" disabled={busy} onClick={() => void mute({ tag: m.tag, off: true })}>
                  Quitar
                </PixelButton>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </GbcPanel>
  );
}
