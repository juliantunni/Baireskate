"use client";

import { type ComponentType, useEffect, useState } from "react";
import type { Level } from "@/lib/skate/level";

const API = "/api/admin/levels";

/**
 * Gets a level's files and only then brings in the game: the map is built as its code loads (lib/skate/maps/index.ts,
 * lib/skate/level.ts), so nothing imported here may touch it.
 */
export function LevelPage({ id }: { id: string }) {
  const [error, setError] = useState("");
  const [game, setGame] = useState<{ App: ComponentType } | null>(null);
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
      const level: Level = { id, name: map.name, decor: glb ? await glb.arrayBuffer() : null };
      if (gone) return;
      Object.assign(window, { __seshPark: text, __seshLevel: level });
      const { LevelApp } = await import("@/components/sesh/level-app");
      if (!gone) setGame({ App: LevelApp });
    })().catch((e: Error) => setError(e.message));
    return () => {
      gone = true;
    };
  }, [id]);
  if (game) return <game.App />;
  return (
    <main className="fixed inset-0 overflow-hidden bg-ink font-sans text-white">
      {error ? (
        <div role="alert" className="absolute inset-x-6 top-1/3 mx-auto flex max-w-xl flex-col items-center gap-4 rounded-2xl bg-red-600 px-5 py-4 text-center text-lg font-bold">
          {error}
          <a href="/admin" className="rounded-xl bg-white px-4 py-2 text-base text-black">
            Volver a los niveles
          </a>
        </div>
      ) : (
        <p className="absolute inset-0 grid place-items-center text-lg font-bold">Cargando el nivel…</p>
      )}
    </main>
  );
}
