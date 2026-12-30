"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { SeshPhoto } from "@/lib/server/park-db";
import { GbcPanel, PixelButton } from "@/components/sesh/ui/pixel";

type Listed = Omit<SeshPhoto, "photo">;
const API = "/api/admin/sesh-photos";
const day = (at: number) => new Date(at).toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long", timeZone: "America/Argentina/Buenos_Aires" });

/** The podium's Polaroid of each SESH (Julián 30-dic), to download for the game's own posts. */
export function SeshPhotosPanel({ onLoggedOut }: { onLoggedOut: () => void }) {
  const [photos, setPhotos] = useState<Listed[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [confirm, setConfirm] = useState<string | null>(null);
  const loggedOut = useRef(onLoggedOut);
  loggedOut.current = onLoggedOut;

  const load = useCallback(async () => {
    try {
      const res = await fetch(API, { cache: "no-store" });
      if (res.status === 401) return loggedOut.current();
      if (!res.ok) throw new Error(String(res.status));
      setPhotos(((await res.json()) as { photos: Listed[] }).photos);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const drop = async (id: string) => {
    setConfirm(null);
    await fetch(API, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id }) }).catch(() => null);
    void load();
  };

  return (
    <GbcPanel className="flex flex-col gap-3 p-4">
      <h2 className="font-display text-lg uppercase leading-none">Podios de la Sesh</h2>
      {failed ? <p className="text-base text-primary">No se pudieron cargar.</p> : null}
      {photos && !photos.length ? <p className="text-base leading-snug text-muted-foreground">Todavía no hay fotos. Aparecen solas cuando termina una Sesh.</p> : null}
      {photos?.length ? (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-4">
          {photos.map((p) => {
            const src = `${API}?photo=${encodeURIComponent(p.id)}`;
            return (
              <li key={p.id} className="flex flex-col gap-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={src} loading="lazy" alt={`Podio de la Sesh del ${day(p.at)}`} className="w-full shadow-[2px_3px_3px_rgba(0,0,0,0.45)]" />
                <p className="text-base font-semibold leading-snug first-letter:uppercase">{day(p.at)}</p>
                <ol className="text-sm leading-snug">
                  {p.top.map((r) => (
                    <li key={r.place}>
                      {r.place}.º {r.name}: {r.best.toLocaleString("es-AR")}
                    </li>
                  ))}
                </ol>
                <div className="flex flex-wrap gap-2">
                  <a href={src} download={`sesh-podio-${new Date(p.at).toISOString().slice(0, 10)}.jpg`} className="rounded-lg border-[3px] border-ink bg-primary px-2.5 py-2 font-display text-[12px] uppercase leading-none text-primary-foreground shadow-[2px_2px_0_0_var(--ink)]">
                    Descargar
                  </a>
                  <PixelButton tone="paper" className="px-2.5 py-2 text-[12px]" onClick={() => (confirm === p.id ? void drop(p.id) : setConfirm(p.id))}>
                    {confirm === p.id ? "¿Seguro? Borrar" : "Borrar"}
                  </PixelButton>
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}
    </GbcPanel>
  );
}
