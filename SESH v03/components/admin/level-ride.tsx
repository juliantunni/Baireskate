"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import type { LevelInfo } from "@/lib/server/levels";
import { runParkTest, type ParkTest, type ParkTestState } from "@/lib/skate/render3d/park-test";
import { GestureZone } from "@/components/sesh/gesture-zone";
import { MoveStick } from "@/components/sesh/move-stick";
import { useTouch } from "@/components/sesh/use-touch";

/** (they let go of the focus: the space bar would press them again) */
function Tool({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.currentTarget.blur();
        onClick();
      }}
      className="rounded-xl bg-black/60 px-3 py-2 text-sm font-bold active:bg-black/80"
    >
      {children}
    </button>
  );
}

/** A level being skated (level-page.tsx): the game's physics, light, cameras and characters, on your own. */
export function LevelRide({ id, name, decor, onError }: { id: string; name: string; decor: ArrayBuffer | null; onError: (e: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const game = useRef<ParkTest | null>(null);
  const [state, setState] = useState<ParkTestState | null>(null);
  const [levels, setLevels] = useState<LevelInfo[]>([]);
  const touch = useTouch();

  useEffect(() => {
    let gone = false;
    // (let the page show up before the work of building the park)
    const wait = setTimeout(() => {
      runParkTest(box.current!, decor, setState)
        .then((g) => {
          if (gone) g.stop();
          else game.current = g;
        })
        .catch((e: Error) => onError(e.message));
    }, 30);
    return () => {
      gone = true;
      clearTimeout(wait);
      game.current?.stop();
      game.current = null;
    };
  }, [decor, onError]);

  useEffect(() => {
    void fetch("/api/admin/levels", { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<{ levels: LevelInfo[] }>) : { levels: [] }))
      .then((r) => setLevels(r.levels))
      .catch(() => undefined);
  }, []);

  const combo = state?.combo;
  return (
    <>
      <div ref={box} className="absolute inset-0" />
      {!state ? <p className="absolute inset-0 grid place-items-center text-lg font-bold">Armando {name}…</p> : null}
      {touch && state ? (
        <div className="pointer-events-none absolute inset-0 select-none">
          <GestureZone active />
          <div className="absolute bottom-[max(1rem,env(safe-area-inset-bottom))] left-[max(1rem,env(safe-area-inset-left))]">
            <MoveStick active />
          </div>
        </div>
      ) : null}
      <div className="pointer-events-none absolute inset-x-3 top-[max(0.75rem,env(safe-area-inset-top))] flex flex-wrap items-start justify-between gap-2 *:pointer-events-auto">
        <div className="flex flex-wrap gap-2">
          <a href="/admin" className="rounded-xl bg-white px-3 py-2 text-sm font-bold text-black">
            Salir
          </a>
          <select
            aria-label="Nivel"
            value={id}
            onChange={(e) => window.location.assign(e.target.value ? `/admin/nivel?id=${encodeURIComponent(e.target.value)}` : "/")}
            className="max-w-48 rounded-xl bg-black/60 px-3 py-2 text-sm font-bold"
          >
            <option value="">Villa Luro</option>
            {(levels.some((l) => l.id === id) ? levels : [{ id, name }, ...levels]).map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <Tool onClick={() => game.current?.restart()}>Inicio</Tool>
          <Tool onClick={() => game.current?.view()}>Cámara</Tool>
          <Tool onClick={() => game.current?.foot()}>A pie</Tool>
          <Tool onClick={() => game.current?.rider(1)}>Personaje</Tool>
          <Tool onClick={() => game.current?.time()}>{state?.time ?? "Hora"}</Tool>
        </div>
      </div>
      {combo ? (
        <p className={`pointer-events-none absolute inset-x-0 top-28 text-center text-3xl font-black drop-shadow-lg ${combo.done ? "text-yellow-300" : ""}`}>
          {(combo.base * combo.multiplier).toLocaleString("es-AR")}
          <span className="block text-base font-bold text-white">{combo.names.slice(-4).join(" + ")}</span>
        </p>
      ) : null}
      {!touch ? (
        <p className="pointer-events-none absolute inset-x-0 bottom-4 text-center text-sm drop-shadow">
          WASD: andar · Clic izquierdo y arrastrar: trucos y grinds · B: a pie · V: cámara · C: personaje · T: hora del día · R: volver al inicio · 1 a 4: otros inicios · También con joystick
        </p>
      ) : null}
    </>
  );
}
