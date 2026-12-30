"use client";

import { useState, useSyncExternalStore } from "react";
import { net } from "@/lib/multiplayer/net";
import { sesh } from "@/lib/multiplayer/sesh";
import { cn } from "@/lib/utils";

const SMALL = "rounded-md border-2 border-ink bg-card px-2 py-1.5 font-display text-[11px] uppercase leading-none disabled:opacity-40";

/** In the pause, for moderators: the SESH's host (start it, end it, or say something in its sign). */
export function SeshHost() {
  const view = useSyncExternalStore(sesh.subscribe, sesh.get, sesh.get);
  const live = useSyncExternalStore(net.subscribe, net.get, net.get);
  const [text, setText] = useState("");
  const [note, setNote] = useState<string | null>(null);
  if (live.status !== "online" || !net.features.includes("sesh")) return null;
  const order = async (op: "start" | "stop" | "say", words = "") => {
    const sent = await sesh.host(op, words);
    setNote(sent ? null : "No se pudo: entrá de nuevo en /admin.");
    if (sent && op === "say") setText("");
  };
  return (
    <div className="col-span-2 flex flex-col gap-1.5 rounded-lg border-2 border-dashed border-ink/40 p-2" role="group" aria-label="Host de la SESH (moderación)">
      <span className="flex items-center justify-between gap-2 font-display text-[11px] uppercase leading-none text-muted-foreground">
        Host de la SESH
        <span className="flex gap-1.5">
          {!view.on || view.phase === 0 ? (
            <button type="button" className={cn(SMALL, "bg-primary text-ink")} onClick={() => void order("start")}>
              {view.on ? "Dar la largada" : "Arrancar ahora"}
            </button>
          ) : null}
          {view.on ? (
            <button type="button" className={cn(SMALL, "text-ink")} onClick={() => void order("stop")}>
              Terminar
            </button>
          ) : null}
        </span>
      </span>
      {view.on && view.phase === 0 ? <p className="text-xs leading-snug text-muted-foreground">La gente ya puede entrar. Si nadie da la largada, arranca sola a los 10 minutos.</p> : null}
      {view.on ? <p className="text-xs leading-snug text-muted-foreground">Sos host: no te toca turno.</p> : null}
      {view.on ? (
        <form
          className="flex gap-1.5"
          onSubmit={(event) => {
            event.preventDefault();
            if (text.trim()) void order("say", text.trim());
          }}
        >
          <input
            className="min-w-0 flex-1 rounded-md border-2 border-ink bg-card px-2 py-1 text-base"
            maxLength={160}
            placeholder="Decir algo en el cartel…"
            aria-label="Decir algo en el cartel"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.stopPropagation()}
          />
          <button type="submit" className={SMALL} disabled={!text.trim()}>
            Decir
          </button>
        </form>
      ) : null}
      {view.nohost || note ? <p className="text-xs leading-snug text-destructive">{note ?? "El server no te reconoce como host."}</p> : null}
    </div>
  );
}
