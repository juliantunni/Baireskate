"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { LevelInfo } from "@/lib/server/levels";
import { GbcPanel, PixelButton } from "@/components/sesh/ui/pixel";

const API = "/api/admin/levels";
const MAX_MB = 4.2;
const LINK = "rounded-lg border-[3px] border-ink bg-primary px-2.5 py-2 font-display text-[12px] uppercase leading-none text-primary-foreground shadow-[2px_2px_0_0_var(--ink)]";
const when = (at: number) => new Date(at).toLocaleString("es-AR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

const size = (bytes: number) => (bytes < 1e6 ? `${Math.ceil(bytes / 1000)} KB` : `${(bytes / 1e6).toFixed(1).replace(".", ",")} MB`);

/** The level selector: Villa Luro and the parks made in Blender, only for whoever is logged in here. */
export function LevelsPanel({ onLoggedOut }: { onLoggedOut: () => void }) {
  const [levels, setLevels] = useState<LevelInfo[] | null>(null);
  const [note, setNote] = useState<{ text: string; bad: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const loggedOut = useRef(onLoggedOut);
  loggedOut.current = onLoggedOut;

  /** A request, and what it says if it went wrong. */
  const ask = useCallback(async (url: string, init?: RequestInit): Promise<unknown> => {
    const res = await fetch(url, { cache: "no-store", ...init });
    if (res.status === 401) {
      loggedOut.current();
      throw new Error("Se venció la sesión: entrá de nuevo.");
    }
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    if (!res.ok) throw new Error(body?.error ?? (res.status === 413 ? `Los archivos pesan demasiado: el máximo es ${MAX_MB} MB.` : "No se pudo. Probá de nuevo."));
    return body;
  }, []);

  const load = useCallback(async () => {
    try {
      setLevels(((await ask(API)) as { levels: LevelInfo[] }).levels);
    } catch (error) {
      setNote({ text: (error as Error).message, bad: true });
    }
  }, [ask]);
  useEffect(() => {
    void load();
  }, [load]);

  /** As many parks as were picked, each with the .glb of its own name. */
  const upload = async (files: File[]) => {
    const parks = files.filter((f) => f.name.endsWith(".json"));
    setBusy(true);
    setNote(null);
    try {
      if (!parks.length) throw new Error("Falta el archivo .park.json.");
      for (const park of parks) {
        const form = new FormData();
        const glb = files.find((f) => f.name === park.name.replace(/(\.park)?\.json$/, ".glb"));
        if (park.size + (glb?.size ?? 0) > MAX_MB * 1e6) throw new Error(`${park.name}: pesa demasiado, el máximo es ${MAX_MB} MB con el .glb. Achicá las texturas del decorado.`);
        form.set("park", park);
        if (glb) form.set("glb", glb);
        await ask(API, { method: "POST", body: form });
      }
      setNote({ text: parks.length > 1 ? `Subidos ${parks.length} niveles.` : "Nivel subido.", bad: false });
    } catch (error) {
      setNote({ text: (error as Error).message, bad: true });
    } finally {
      setBusy(false);
      void load();
    }
  };

  const drop = async (id: string) => {
    setConfirm(null);
    try {
      await ask(`${API}?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      setNote({ text: "Nivel borrado.", bad: false });
    } catch (error) {
      setNote({ text: (error as Error).message, bad: true });
    }
    void load();
  };

  return (
    <div
      id="niveles"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        void upload([...e.dataTransfer.files]);
      }}
    >
      <GbcPanel className="flex flex-col gap-3 p-4">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="font-display text-lg uppercase leading-none">Niveles</h2>
          <span className="flex-1" />
          <input
            ref={picker}
            type="file"
            multiple
            accept=".json,.glb"
            className="hidden"
            aria-label="Archivos del nivel"
            onChange={(e) => {
              const files = [...(e.target.files ?? [])];
              e.target.value = "";
              if (files.length) void upload(files);
            }}
          />
          <PixelButton className="px-3 py-2 text-[12px]" disabled={busy} onClick={() => picker.current?.click()}>
            {busy ? "Subiendo…" : "Subir nivel"}
          </PixelButton>
        </div>
        <p className="text-base leading-snug text-muted-foreground">Exportá el park en Blender y elegí juntos el .park.json y el .glb, o soltalos acá. Si ya estaba, se reemplaza. Solo se ven con sesión de admin.</p>
        {note ? (
          <p role="status" className={note.bad ? "text-base text-primary" : "text-base"}>
            {note.text}
          </p>
        ) : null}
        <ul className="flex flex-col gap-2">
          <li className="flex flex-wrap items-center gap-2 rounded-lg border-[3px] border-ink p-2">
            <span className="text-base font-semibold">Villa Luro</span>
            <span className="text-sm text-muted-foreground">El juego completo</span>
            <span className="flex-1" />
            <a href="/" className={LINK}>
              Jugar
            </a>
          </li>
          {levels?.map((l) => (
            <li key={l.id} className="flex flex-wrap items-center gap-2 rounded-lg border-[3px] border-ink p-2">
              <span className="text-base font-semibold">{l.name}</span>
              <span className="text-sm text-muted-foreground">
                {Math.round(l.width)} × {Math.round(l.length)} m · {size(l.bytes)} · {when(l.at)}
              </span>
              <span className="flex-1" />
              <div className="flex gap-2">
                {/* (a page of its own, loaded afresh: the map is built as the game's code loads) */}
                <a href={`/admin/nivel?id=${encodeURIComponent(l.id)}`} className={LINK}>
                  Jugar
                </a>
                <PixelButton tone="paper" className="px-2.5 py-2 text-[12px]" onClick={() => (confirm === l.id ? void drop(l.id) : setConfirm(l.id))}>
                  {confirm === l.id ? "¿Seguro? Borrar" : "Borrar"}
                </PixelButton>
              </div>
            </li>
          ))}
        </ul>
      </GbcPanel>
    </div>
  );
}
