"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { SlidersHorizontal, X } from "@phosphor-icons/react";
import { cn } from "@/lib/utils";
import { cameraMode, type CameraMode } from "@/lib/skate/camera-mode";
import { LOOK_DEFAULTS, LOOK_FIELDS, LOOK_ON_PHONE, look, type LookKey } from "@/lib/skate/look";
import { TUNABLE_GROUPS, tuning, type Tunable } from "@/lib/skate/tuning";

/** (the server's snapshot: one object, always the same) */
const NO_CHILL = {};

/** One physics slider (the value: tap it to go back to the game's). */
function PhysRow({ t }: { t: Tunable }) {
  const v = tuning.get(t.key);
  const def = tuning.defaultOf(t.key);
  return (
    <label className="flex items-center gap-2 py-0.5 text-xs">
      <span className="w-28 shrink-0 leading-tight">{t.label}</span>
      <input type="range" min={t.min} max={t.max} step={t.step} value={v} onChange={(e) => tuning.set(t.key, Number(e.target.value))} className="min-w-0 flex-1 touch-none" />
      <button
        type="button"
        onClick={() => tuning.set(t.key, def)}
        title="Volver al valor del juego"
        className={v === def ? "w-12 text-right tabular-nums text-muted-foreground" : "w-12 text-right font-bold tabular-nums text-primary"}
      >
        {Number(v.toFixed(2))}
      </button>
    </label>
  );
}

/** Puts text on the clipboard (a phone on the computer's address, over http, has none: the old way). */
async function toClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.style.cssText = "position:fixed;opacity:0";
    document.body.append(area);
    area.select();
    const done = document.execCommand("copy");
    area.remove();
    if (!done) window.prompt("Copiá los valores:", text);
    return done;
  }
}

/** Where the panel never shows (an internal tool: local and preview only). */
const PRODUCTION = /(^|\.)seshplay\.com$|^seshplay\.vercel\.app$|^villaluroskate\.vercel\.app$/;
const ON_KEY = "sesh-look-panel";

/**
 * "Filtros": the game's look and camera, tuned while playing (lib/skate/look.ts). Turned on with
 * ?filtros on the address (kept on this device; ?filtros=0 takes it away) or F8; then a button
 * opens it. "Copiar" puts the values on the clipboard, to send.
 */
export function LookPanel() {
  const values = useSyncExternalStore(look.subscribe, look.get, () => LOOK_DEFAULTS);
  const camera = useSyncExternalStore(cameraMode.subscribe, cameraMode.get, (): CameraMode => "seguir");
  useSyncExternalStore(tuning.subscribe, tuning.version, () => 0);
  const [physOpen, setPhysOpen] = useState(false);
  const [allowed, setAllowed] = useState(false);
  const [on, setOn] = useState(false);
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [chillCopied, setChillCopied] = useState(false);
  const chillEdit = useSyncExternalStore(look.subscribe, look.chillEdit, () => false);
  const chillValues = useSyncExternalStore(look.subscribe, look.chillValues, () => NO_CHILL);

  useEffect(() => {
    if (PRODUCTION.test(window.location.hostname)) return;
    setAllowed(true);
    const q = new URLSearchParams(window.location.search);
    try {
      if (q.has("filtros")) {
        if (q.get("filtros") === "0") localStorage.removeItem(ON_KEY);
        else localStorage.setItem(ON_KEY, "1");
      }
      setOn(localStorage.getItem(ON_KEY) === "1");
    } catch {
      setOn(q.has("filtros"));
    }
    const key = (e: KeyboardEvent) => {
      if (e.code !== "F8") return;
      e.preventDefault();
      setOn(true);
      setOpen((o) => !o);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  if (!allowed || !on) return null;
  if (!open)
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="pointer-events-auto fixed bottom-3 left-1/2 z-50 flex -translate-x-1/2 items-center gap-1.5 rounded-full border-2 border-ink bg-card px-3 py-1.5 font-display text-xs uppercase text-ink shadow-[2px_2px_0_0_var(--ink)]"
      >
        <SlidersHorizontal className="size-4" weight="bold" aria-hidden="true" />
        Filtros
      </button>
    );

  const groups = [...new Set(LOOK_FIELDS.map((f) => f.group))];
  // The riders' size (engine3d RIDER_SIZE): read when the game starts, so it goes in with a reload.
  const size = (() => {
    try {
      return Number(localStorage.getItem("sesh-escala")) || 0.6;
    } catch {
      return 0.6;
    }
  })();
  const setSize = (v: number) => {
    const url = new URL(window.location.href);
    url.searchParams.delete("chicos");
    url.searchParams.set("escala", String(v));
    window.location.href = url.toString();
  };
  const copy = async () => {
    // (what isn't neutral, and what was turned back to it; which kind of device they're for)
    // (the usual ones: the chill mode's own go with "Copiar chill")
    const changed = LOOK_FIELDS.filter((f) => look.usual(f.key) !== f.def || look.usual(f.key) !== LOOK_DEFAULTS[f.key]).map((f) => [f.key, look.usual(f.key)]);
    // (and the physics changed in its section, apart: they're the same on every device)
    const phys = TUNABLE_GROUPS.flatMap((g) => g.items).filter((t) => tuning.get(t.key) !== tuning.defaultOf(t.key)).map((t) => [t.key, tuning.get(t.key)]);
    const text = JSON.stringify({ para: LOOK_ON_PHONE ? "celu" : "compu", ...Object.fromEntries(changed), ...(phys.length ? { fisica: Object.fromEntries(phys) } : {}) }, null, 1);
    if (!(await toClipboard(text))) return;
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  const chillGroup = TUNABLE_GROUPS.find((g) => g.title === "Modo chill");
  // Only the chill mode: its physics and its own camera and look (what differs from the usual).
  const copyChill = async () => {
    const fisica = Object.fromEntries((chillGroup?.items ?? []).map((t) => [t.key, tuning.get(t.key)]));
    const text = JSON.stringify({ para: LOOK_ON_PHONE ? "celu" : "compu", modo: "chill", fisica, camara: chillValues }, null, 1);
    if (!(await toClipboard(text))) return;
    setChillCopied(true);
    setTimeout(() => setChillCopied(false), 1500);
  };
  return (
    <div
      role="dialog"
      aria-label="Filtros"
      className="pointer-events-auto fixed inset-y-2 right-2 z-50 flex w-[min(19rem,calc(100vw-1rem))] portrait:max-sm:left-2 portrait:max-sm:top-auto portrait:max-sm:h-[46dvh] portrait:max-sm:w-auto flex-col rounded-lg border-[3px] border-ink bg-card/95 text-card-foreground shadow-[3px_3px_0_0_var(--ink)]"
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div className="flex items-center gap-2 border-b-2 border-ink px-3 py-2">
        <SlidersHorizontal className="size-5" weight="bold" aria-hidden="true" />
        <h2 className="flex-1 font-display text-sm uppercase leading-none">Filtros</h2>
        <button type="button" onClick={() => void copy()} className="rounded-md border-2 border-ink px-2 py-1 text-xs font-bold">
          {copied ? "¡Copiado!" : "Copiar"}
        </button>
        <button type="button" onClick={() => { look.reset(); tuning.reset(); }} className="rounded-md border-2 border-ink px-2 py-1 text-xs font-bold">
          Reset
        </button>
        <button type="button" onClick={() => setOpen(false)} aria-label="Cerrar" className="flex size-7 items-center justify-center rounded-full border-2 border-ink bg-[#ff0b6d] text-white">
          <X className="size-4" weight="bold" aria-hidden="true" />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto px-3 py-2">
        <section className="mb-3">
          <h3 className="mb-1 font-display text-[11px] uppercase text-muted-foreground">Personajes</h3>
          <label className="flex items-center gap-2 py-0.5 text-xs">
            <span className="w-28 shrink-0 leading-tight">Escala (recarga)</span>
            <select value={String(size)} onChange={(e) => setSize(Number(e.target.value))} className="min-w-0 flex-1 rounded border-2 border-ink bg-card px-1 py-0.5">
              {[0.5, 0.6, 0.65, 0.7, 0.75, 0.8, 0.9, 1].map((v) => (
                <option key={v} value={String(v)}>
                  {v === 0.6 ? "0.6 (normal)" : v === 1 ? "1 (modelo)" : v}
                </option>
              ))}
            </select>
          </label>
        </section>
        <section className="mb-3 rounded-md border-2 border-ink p-2">
          <div className="mb-1 flex items-center gap-2">
            <h3 className="flex-1 font-display text-[11px] uppercase">Modo chill</h3>
            <button type="button" onClick={() => void copyChill()} className="rounded-md border-2 border-ink px-2 py-1 text-xs font-bold">
              {chillCopied ? "¡Copiado!" : "Copiar chill"}
            </button>
          </div>
          <label className="flex min-h-9 items-center gap-2 py-0.5 text-xs font-bold">
            <input type="checkbox" checked={chillEdit} onChange={(e) => look.setChillEdit(e.target.checked)} className="size-5 shrink-0 accent-primary" />
            Editar la cámara del modo chill (lo prende; lo que muevas abajo queda solo para él)
          </label>
          {chillGroup?.items.map((t) => <PhysRow key={t.key} t={t} />)}
        </section>
        <section className="mb-3">
          <button type="button" aria-expanded={physOpen} onClick={() => setPhysOpen(!physOpen)} className="mb-1 flex min-h-9 w-full items-center justify-between rounded-md border-2 border-ink px-2 text-xs font-bold">
            Física {physOpen ? "▲" : "▼"}
          </button>
          {physOpen
            ? TUNABLE_GROUPS.map((g) => (
                <div key={g.title} className="mb-2">
                  <h3 className="mb-1 font-display text-[11px] uppercase text-muted-foreground">{g.title}</h3>
                  {g.items.map((t) => <PhysRow key={t.key} t={t} />)}
                </div>
              ))
            : null}
        </section>
        <div className="mb-3 flex gap-1.5" role="group" aria-label="Cámara que estás viendo">
          {(["seguir", "alta"] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={camera === m}
              onClick={() => cameraMode.set(m)}
              className={cn("min-h-9 flex-1 rounded-md border-2 border-ink px-2 text-xs font-bold", camera === m ? "bg-primary text-primary-foreground" : "bg-card")}
            >
              {m === "seguir" ? "Ver cámara baja" : "Ver cámara alta"}
            </button>
          ))}
        </div>
        {groups.map((g) => (
          <section key={g} className="mb-3">
            <h3 className="mb-1 font-display text-[11px] uppercase text-muted-foreground">{g}</h3>
            {LOOK_FIELDS.filter((f) => f.group === g).map((f) => f.key === "deepFollow" ? (
              <label key={f.key} className="flex min-h-9 items-center gap-2 py-0.5 text-xs font-bold">
                <input
                  type="checkbox"
                  checked={values.deepFollow === 1}
                  onChange={(e) => {
                    cameraMode.set("seguir");
                    look.show(null);
                    look.set({ deepFollow: e.target.checked ? 1 : 0 });
                  }}
                  className="size-5 shrink-0 accent-primary"
                />
                La cámara baja sigue como siempre (sin subir)
              </label>
            ) : (
              <label key={f.key} className="flex items-center gap-2 py-0.5 text-xs">
                <span className="w-28 shrink-0 leading-tight">{f.name}</span>
                <input
                  type="range"
                  min={f.min}
                  max={f.max}
                  step={f.step}
                  value={values[f.key]}
                  disabled={g.startsWith("Deep end") && values.deepFollow === 1}
                  onChange={(e) => {
                    // (what you move is what you see)
                    if (f.key === "fogHigh") cameraMode.set("alta");
                    else if (g !== "Imagen" && g !== "Niebla") cameraMode.set(g.endsWith("cámara alta") || g === "Cámara alta" ? "alta" : "seguir");
                    look.show(g.startsWith("Velocidad") ? "speed" : g.startsWith("Deep end") ? "deep" : null);
                    look.set({ [f.key as LookKey]: Number(e.target.value) });
                  }}
                  className="min-w-0 flex-1 touch-none disabled:opacity-40"
                />
                <button
                  type="button"
                  onClick={() => (chillEdit ? look.unsetChill(f.key as LookKey) : look.set({ [f.key as LookKey]: LOOK_DEFAULTS[f.key] }))}
                  title={chillEdit ? "Volver al valor de siempre" : "Volver al valor del juego"}
                  className={(chillEdit ? !(f.key in chillValues) : values[f.key] === LOOK_DEFAULTS[f.key]) ? "w-10 text-right tabular-nums text-muted-foreground" : "w-10 text-right font-bold tabular-nums text-primary"}
                >
                  {values[f.key]}
                </button>
              </label>
            ))}
          </section>
        ))}
      </div>
    </div>
  );
}
