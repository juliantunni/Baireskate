"use client";

import { useState, useSyncExternalStore } from "react";
import { legacy } from "@/lib/legacy/client";
import { whereStore } from "@/lib/skate/where";
import { useHud } from "./use-hud";

const num = (v: string) => (v.trim() === "" ? NaN : Number(v.replace(",", ".")));

/**
 * Moderators only (signed in at /admin; Julián 30-dic): where you are, small, on screen (tap to copy: "x, y, z"; 15 = 1 m of height),
 * and a teleporter: type x and y (z optional, on the ground otherwise) and go.
 */
export function WhereAdmin() {
  const { phase } = useHud();
  const { admin } = useSyncExternalStore(legacy.subscribe, legacy.get, legacy.get);
  const at = useSyncExternalStore(whereStore.subscribe, whereStore.get, whereStore.get);
  const [copied, setCopied] = useState(false);
  const [open, setOpen] = useState(false);
  const [x, setX] = useState("");
  const [y, setY] = useState("");
  const [z, setZ] = useState("");
  if (!admin || (phase !== "playing" && phase !== "paused")) return null;
  const text = `x ${at.x} · y ${at.y} · z ${at.z}`;
  const go = () => {
    const tx = num(x);
    const ty = num(y);
    const tz = num(z);
    if (!Number.isFinite(tx) || !Number.isFinite(ty)) return;
    whereStore.go(tx, ty, Number.isFinite(tz) ? tz : undefined);
  };
  const field = "w-16 rounded border-2 border-ink bg-card px-1.5 py-1 text-[12px] tabular-nums text-ink";
  return (
    <div className="pointer-events-auto flex flex-col items-center gap-1">
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => {
            void navigator.clipboard
              ?.writeText(`${at.x}, ${at.y}, ${at.z}`)
              .then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1200);
              })
              .catch(() => undefined);
          }}
          className="hud-ink select-text rounded bg-ink/50 px-1.5 py-1 font-display text-[11px] leading-none tabular-nums text-card"
          title="Tocá para copiar las coordenadas"
          aria-label={`Coordenadas: ${text}. Tocá para copiarlas`}
        >
          {copied ? "¡Copiado!" : text}
        </button>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="rounded bg-ink/50 px-1.5 py-1 font-display text-[11px] uppercase leading-none text-card"
        >
          Ir a…
        </button>
      </div>
      {open ? (
        <form
          className="flex items-center gap-1 rounded-lg border-2 border-ink bg-card p-1 text-ink"
          onSubmit={(event) => {
            event.preventDefault();
            go();
          }}
          aria-label="Teletransportarse"
        >
          <input className={field} inputMode="decimal" placeholder="x" aria-label="x" value={x} onChange={(e) => setX(e.target.value)} />
          <input className={field} inputMode="decimal" placeholder="y" aria-label="y" value={y} onChange={(e) => setY(e.target.value)} />
          <input className={field} inputMode="decimal" placeholder="z (opc.)" aria-label="z, opcional" value={z} onChange={(e) => setZ(e.target.value)} />
          <button type="submit" className="rounded border-2 border-ink bg-primary px-2 py-1 font-display text-[11px] uppercase leading-none">
            Ir
          </button>
        </form>
      ) : null}
    </div>
  );
}
