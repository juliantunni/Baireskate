"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { duel, type DuelView } from "@/lib/multiplayer/duel";
import { GbcPanel, PixelButton } from "./ui/pixel";
import { formatPoints, useHud } from "./use-hud";

const IDLE: DuelView = { phase: "idle" };

/** Re-renders a few times a second while something on screen counts down. */
function useTicker(on: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    const timer = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(timer);
  }, [on]);
  return now;
}

const seconds = (ms: number) => Math.max(0, Math.ceil(ms / 1000));

/**
 * Duels on screen: "challenge them?", the invite, the countdown, the clock with
 * both scores while it runs, and who won. Sits under the combo line, centred.
 */
export function DuelPanel() {
  const view = useSyncExternalStore(duel.subscribe, duel.get, () => IDLE);
  const { phase } = useHud();
  const counting = view.phase !== "idle" && view.phase !== "confirm";
  const now = useTicker(counting || duel.note !== null);
  if (phase === "intro") return null;

  const note = duel.note && duel.note.until > now ? duel.note.text : null;

  if (view.phase === "confirm") {
    return (
      <GbcPanel className="pointer-events-auto flex max-w-xs flex-col items-center gap-3 p-3 text-center" role="dialog" aria-label="Desafiar a duelo">
        <p className="text-sm leading-snug">
          ¿Desafiar a <strong>{view.name}</strong> a un duelo de 30 segundos?
        </p>
        <div className="flex gap-2">
          <PixelButton onClick={() => duel.invite(view.to, view.name)}>Desafiar</PixelButton>
          <PixelButton tone="paper" onClick={() => duel.decline()}>
            Cancelar
          </PixelButton>
        </div>
      </GbcPanel>
    );
  }

  if (view.phase === "inviting") {
    return (
      <GbcPanel className="pointer-events-auto flex max-w-xs items-center gap-3 p-2 text-center" role="status">
        <p className="text-sm leading-snug">
          Esperando a {view.name}… <span className="tabular-nums text-muted-foreground">{seconds(view.until - now)}</span>
        </p>
        <PixelButton tone="paper" className="px-2 py-2" onClick={() => duel.decline()}>
          Cancelar
        </PixelButton>
      </GbcPanel>
    );
  }

  if (view.phase === "invited") {
    return (
      <GbcPanel className="pointer-events-auto flex max-w-xs flex-col items-center gap-3 p-3 text-center" role="alertdialog" aria-label="Te desafiaron a un duelo">
        <p className="text-sm leading-snug">
          <strong>{view.name}</strong> te desafía a un duelo de 30 segundos. Si aceptás, vas a donde está.
        </p>
        <div className="flex gap-2">
          <PixelButton onClick={() => duel.accept()}>Aceptar ({seconds(view.until - now)})</PixelButton>
          <PixelButton tone="paper" onClick={() => duel.decline()}>
            Rechazar
          </PixelButton>
        </div>
      </GbcPanel>
    );
  }

  if (view.phase === "countdown" || view.phase === "live") {
    const toStart = view.startsAt - now;
    return (
      <div className="flex flex-col items-center gap-2" aria-live="polite">
        <div className="flex items-center gap-2 rounded-lg border-[3px] border-ink bg-ink/85 px-3 py-1.5 font-display text-[13px] leading-none text-foreground tabular-nums">
          <span className="text-accent">{view.phase === "live" ? `0:${String(seconds(view.endsAt - now)).padStart(2, "0")}` : "DUELO"}</span>
          <span>VOS {formatPoints(view.mine)}</span>
          <span className="text-muted-foreground">·</span>
          <span>
            {view.rival.toUpperCase()} {formatPoints(view.theirs)}
          </span>
        </div>
        {view.phase === "countdown" ? (
          <p key={seconds(toStart)} className="combo-pop font-display text-4xl leading-none text-accent [text-shadow:3px_3px_0_var(--ink)]">
            {toStart > 0 ? seconds(toStart) : "¡YA!"}
          </p>
        ) : now - view.startsAt < 900 ? (
          <p className="combo-pop font-display text-3xl leading-none text-accent [text-shadow:3px_3px_0_var(--ink)]">¡YA!</p>
        ) : now > view.endsAt ? (
          <p className="font-display text-[13px] leading-none text-foreground [text-shadow:2px_2px_0_var(--ink)]">¡Tiempo! Contando…</p>
        ) : null}
      </div>
    );
  }

  if (view.phase === "result") {
    const title = view.outcome === "win" ? "¡Ganaste!" : view.outcome === "lose" ? "Perdiste" : "Empate";
    return (
      <GbcPanel className="pointer-events-auto flex max-w-xs flex-col items-center gap-2 p-3 text-center" role="status">
        <p className="font-display text-sm uppercase leading-none">{title}</p>
        <p className="text-sm leading-snug tabular-nums">
          {view.forfeit ? `${view.rival} se fue del duelo. ` : null}
          Vos {formatPoints(view.mine)} · {view.rival} {formatPoints(view.theirs)}
        </p>
        <PixelButton tone="paper" className="px-3 py-2" onClick={() => duel.decline()}>
          OK
        </PixelButton>
      </GbcPanel>
    );
  }

  return note ? (
    <p className="rounded-lg bg-ink/75 px-2 py-1 text-xs leading-snug text-card" role="status">
      {note}
    </p>
  ) : null;
}
