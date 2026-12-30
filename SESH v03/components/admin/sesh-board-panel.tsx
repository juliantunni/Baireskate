"use client";

import { useState } from "react";
import { BoardSpinner } from "@/components/sesh/board-spinner";
import { GbcPanel, PixelButton } from "@/components/sesh/ui/pixel";
import { SESH_BOARD } from "@/lib/quests/rewards";

/** Admin (only your computer and the previews): the SESH winner's board, to your own account, to try it without winning. */
export function SeshBoardPanel() {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [mine, setMine] = useState(false);
  const take = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/park", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ op: "seshBoard", player: localStorage.getItem("sesh-player") ?? "" }),
      });
      const body = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      setMine(body.ok === true);
      setMessage(body.ok ? "Listo: ya la tenés puesta. Está en Tus cosas, Tablas." : (body.error ?? "No se pudo, probá de nuevo."));
    } catch {
      setMessage("No se pudo, probá de nuevo.");
    }
    setBusy(false);
  };
  return (
    <GbcPanel className="flex items-center gap-4 p-4">
      <div className="h-36 w-22 shrink-0">
        <BoardSpinner board={SESH_BOARD} />
      </div>
      <div className="flex flex-col items-start gap-2">
        <h2 className="font-display text-lg uppercase leading-none">Tabla SESH</h2>
        <p className="text-base leading-snug text-muted-foreground">El premio del ganador de la SESH. Sumala a tu cuenta para probarla.</p>
        <PixelButton onClick={() => void take()} disabled={busy}>
          Dámela
        </PixelButton>
        {message ? (
          <p role="status" className="text-base leading-snug">
            {message}{" "}
            {mine ? (
              // (a full load: the game reads your boards on the way in)
              <a href="/" className="underline">
                Ir al park
              </a>
            ) : null}
          </p>
        ) : null}
      </div>
    </GbcPanel>
  );
}
