"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type DragEvent } from "react";
import { TRIED_PARK_KEY, readPark } from "@/lib/skate/maps/park-file";
import type { ParkTestState } from "@/lib/skate/render3d/park-test";

/** The decoration waits here between picking the files and the reload that builds the map with them. */
const CACHE = "sesh-park";
const DECOR_URL = "/parks/decorado.glb";
const never = () => () => undefined;

function tried(): string | null {
  try {
    return sessionStorage.getItem(TRIED_PARK_KEY);
  } catch {
    return null;
  }
}

/** Keeps the park and starts again: the map is built as the game's code loads, so it takes a fresh page. */
async function take(files: File[]): Promise<void> {
  const json = files.find((f) => f.name.endsWith(".json"));
  if (!json) throw new Error("Falta el archivo .park.json.");
  const text = await json.text();
  const { decor } = readPark(text);
  const glb = decor ? files.find((f) => f.name === decor.file) : undefined;
  if (decor && !glb) throw new Error(`Este park tiene decorado: soltá también ${decor.file}.`);
  const cache = await caches.open(CACHE);
  await cache.delete(DECOR_URL);
  if (glb) await cache.put(DECOR_URL, new Response(glb));
  sessionStorage.setItem(TRIED_PARK_KEY, text);
  window.location.reload();
}

/** /parks: drop what the SESH Parks add-on exported and skate it. */
export function ParkTest() {
  const text = useSyncExternalStore(never, tried, () => null);
  const [error, setError] = useState("");
  const [over, setOver] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const open = (files: Iterable<File> | null) => {
    if (files) take([...files]).catch((e: Error) => setError(e.message));
  };
  const drag = {
    onDragOver: (e: DragEvent) => {
      e.preventDefault();
      setOver(true);
    },
    onDragLeave: () => setOver(false),
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      setOver(false);
      open(e.dataTransfer.files);
    },
  };
  return (
    <main className="fixed inset-0 bg-ink font-sans text-white" {...drag}>
      <input ref={picker} type="file" multiple accept=".json,.glb" className="hidden" onChange={(e) => open(e.target.files)} />
      {text ? <Ride text={text} onChange={() => picker.current?.click()} onError={setError} /> : null}
      {!text ? (
        <button type="button" onClick={() => picker.current?.click()} className={`absolute inset-6 flex flex-col items-center justify-center gap-3 rounded-3xl border-4 border-dashed px-6 text-center ${over ? "border-white" : "border-white/40"}`}>
          <span className="text-3xl font-bold">Soltá acá tu park</span>
          <span className="text-lg text-white/70">El .park.json que exportó Blender, y el .glb si tiene decorado</span>
        </button>
      ) : null}
      {error ? (
        <p role="alert" className="absolute inset-x-6 bottom-10 mx-auto max-w-xl rounded-2xl bg-red-600 px-5 py-3 text-center text-lg font-bold">
          {error}
        </p>
      ) : null}
    </main>
  );
}

function Ride({ text, onChange, onError }: { text: string; onChange: () => void; onError: (e: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [name, setName] = useState("");
  const [state, setState] = useState<ParkTestState | null>(null);
  useEffect(() => {
    let stop: (() => void) | null = null;
    let gone = false;
    void (async () => {
      const { map, decor } = readPark(text);
      setName(map.name);
      const kept = decor ? await (await caches.open(CACHE)).match(DECOR_URL) : undefined;
      const { runParkTest } = await import("@/lib/skate/render3d/park-test");
      if (gone || !box.current) return;
      const end = await runParkTest(box.current, kept ? await kept.arrayBuffer() : null, setState);
      if (gone) end.stop();
      else stop = end.stop;
    })().catch((e: Error) => onError(e.message));
    return () => {
      gone = true;
      stop?.();
    };
  }, [text, onError]);
  const m = (v: number) => v.toFixed(1).replace(".", ",");
  return (
    <>
      <div ref={box} className="absolute inset-0" />
      <div className="pointer-events-none absolute left-4 top-4 rounded-2xl bg-black/60 px-4 py-3 text-sm leading-relaxed">
        <p className="text-lg font-bold">{name}</p>
        {state ? (
          <p>
            X {m(state.x)} · Y {m(state.y)} · alto {m(state.z)} m
          </p>
        ) : (
          <p>Armando el park…</p>
        )}
      </div>
      <button type="button" onClick={onChange} className="absolute right-4 top-4 rounded-2xl bg-white px-4 py-2 font-bold text-black">
        Cambiar de park
      </button>
      {state?.combo ? (
        <p className="pointer-events-none absolute inset-x-0 top-24 text-center text-3xl font-black drop-shadow-lg">
          {(state.combo.base * state.combo.multiplier).toLocaleString("es-AR")}
          <span className="block text-base font-bold">{state.combo.names.slice(-4).join(" + ")}</span>
        </p>
      ) : null}
      <p className="pointer-events-none absolute inset-x-0 bottom-4 text-center text-sm text-white drop-shadow">
        WASD: andar · Clic izquierdo y arrastrar: trucos y grinds · B: bajarse de la tabla · V: cámara · C: personaje · T: hora del día · R: volver al inicio · 1 a 4: otros inicios
      </p>
    </>
  );
}
