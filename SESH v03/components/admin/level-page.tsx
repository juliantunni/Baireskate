"use client";

import { type ComponentType, useEffect, useState } from "react";

const API = "/api/admin/levels";

/**
 * Gets a level's files and only then brings in the game's code: the map is built as that code loads
 * (lib/skate/maps/index.ts), so nothing imported here may touch it.
 */
export function LevelPage({ id }: { id: string }) {
  const [error, setError] = useState("");
  const [ready, setReady] = useState<{ Ride: ComponentType<{ id: string; name: string; decor: ArrayBuffer | null; onError: (e: string) => void }>; name: string; decor: ArrayBuffer | null } | null>(null);
  useEffect(() => {
    let gone = false;
    void (async () => {
      const from = (file: string) => fetch(`${API}?id=${encodeURIComponent(id)}&file=${file}`, { cache: "no-store" });
      const res = await from("park");
      if (res.status === 401) return window.location.replace("/admin");
      if (!res.ok) throw new Error(res.status === 404 ? "Ese nivel no existe: quizás lo borraron." : "No se pudo cargar el nivel. Probá de nuevo.");
      const text = await res.text();
      const { readPark } = await import("@/lib/skate/maps/park-file");
      const { map, decor } = readPark(text);
      const glb = decor ? await from("glb") : null;
      if (glb && !glb.ok) throw new Error("No se pudo cargar el decorado del nivel. Probá de nuevo.");
      const bytes = glb ? await glb.arrayBuffer() : null;
      if (gone) return;
      (window as { __seshPark?: string }).__seshPark = text;
      const { LevelRide } = await import("./level-ride");
      if (!gone) setReady({ Ride: LevelRide, name: map.name, decor: bytes });
    })().catch((e: Error) => setError(e.message));
    return () => {
      gone = true;
    };
  }, [id]);
  return (
    <main className="fixed inset-0 overflow-hidden bg-ink font-sans text-white">
      {ready ? <ready.Ride id={id} name={ready.name} decor={ready.decor} onError={setError} /> : null}
      {!ready && !error ? <p className="absolute inset-0 grid place-items-center text-lg font-bold">Cargando el nivel…</p> : null}
      {error ? (
        <div role="alert" className="absolute inset-x-6 top-1/3 mx-auto flex max-w-xl flex-col items-center gap-4 rounded-2xl bg-red-600 px-5 py-4 text-center text-lg font-bold">
          {error}
          <a href="/admin" className="rounded-xl bg-white px-4 py-2 text-base text-black">
            Volver a los niveles
          </a>
        </div>
      ) : null}
    </main>
  );
}
