"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { StoredReport } from "@/lib/server/park-db";
import { GbcPanel, PixelButton } from "@/components/sesh/ui/pixel";

const when = (at: number) => new Date(at).toLocaleString("es-AR", { dateStyle: "short", timeStyle: "short" });

/**
 * What players reported from the game: chat lines and graffiti. A graffiti
 * can be erased from here; either kind is dismissed once dealt with.
 */
export function ReportsPanel({ onLoggedOut, erase }: { onLoggedOut: () => void; erase: (ids: string[]) => Promise<void> }) {
  const [reports, setReports] = useState<StoredReport[] | null>(null);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const loggedOut = useRef(onLoggedOut);
  loggedOut.current = onLoggedOut;

  const load = useCallback(async () => {
    setError(false);
    try {
      const res = await fetch("/api/admin/reports", { cache: "no-store" });
      if (res.status === 401) return loggedOut.current();
      if (!res.ok) throw new Error();
      setReports(((await res.json()) as { reports: StoredReport[] }).reports);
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
              <span className="block text-xs text-muted-foreground">
                {when(r.at)} · reportó <code>{r.by}</code>
              </span>
            </span>
            {r.kind === "graffiti" && r.ids?.length ? (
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
          </li>
        ))}
      </ul>
    </GbcPanel>
  );
}
