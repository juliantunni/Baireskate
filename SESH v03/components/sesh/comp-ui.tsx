"use client";

import { type ReactNode, useEffect, useState, useSyncExternalStore } from "react";
import { Trophy } from "lucide-react";
import { RACE_LAPS, RACE_PASSES, RACE_RINGS, lapOfPass } from "@/lib/comp/course";
import { PRESTIGE_PER_LEVEL, levelOf, levelProgress } from "@/lib/comp/prestige";
import { legacy } from "@/lib/legacy/client";
import { trickMoves } from "@/lib/progress/trick-moves";
import { DEFAULT_PREFS, prefs } from "@/lib/skate/prefs";
import { StickDrawing, byHand, goofyMove } from "./stick-tip";
import { SKATE_WORD, comp, compModes, modeName, type CompView, type SkateState } from "@/lib/multiplayer/comp";
import { duel } from "@/lib/multiplayer/duel";
import { net } from "@/lib/multiplayer/net";
import { cn } from "@/lib/utils";
import { GbcPanel, PixelButton } from "./ui/pixel";
import { TapAway } from "./ui/tap-away";
import { formatPoints, useHud } from "./use-hud";

const IDLE: CompView = { phase: "idle" };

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
const clock = (ms: number) => {
  const s = seconds(ms);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/** The trophy next to who's online: start a group competition. */
export function CompButton({ className, onPick }: { className: string; onPick?: () => void }) {
  const view = useSyncExternalStore(comp.subscribe, comp.get, () => IDLE);
  const { phase } = useHud();
  const busy = view.phase === "lobby" || view.phase === "countdown" || view.phase === "live" || duel.busy || phase !== "playing";
  return (
    <button
      type="button"
      onClick={() => {
        onPick?.();
        comp.pick();
      }}
      disabled={busy}
      aria-label="Armar una competencia"
      title="Competencias: carrera, mancha zombi, batalla de combos, S.K.A.T.E"
      className={cn(className, "disabled:opacity-40")}
    >
      <Trophy className="size-5" aria-hidden="true" />
    </button>
  );
}

const BIG = "combo-pop font-display text-4xl leading-none text-accent hud-ink";

/**
 * Competitions on screen, under the combo line: picking a mode, the invitation
 * (or your lobby), the countdown, what's going on while it runs, and the
 * result.
 */
export function CompPanel() {
  const view = useSyncExternalStore(comp.subscribe, comp.get, () => IDLE);
  const profile = useSyncExternalStore(legacy.subscribe, legacy.get, legacy.get);
  const { phase } = useHud();
  const counting = view.phase === "lobby" || view.phase === "countdown" || view.phase === "live" || view.phase === "result";
  const now = useTicker(counting || comp.note !== null);
  if (phase === "intro") return null;
  const note = comp.note && comp.note.until > now ? comp.note.text : null;
  const me = net.id;

  if (view.phase === "pick") {
    return (
      <>
        <TapAway onClose={() => comp.leave()} />
        <GbcPanel className="pointer-events-auto relative flex max-h-[calc(100dvh-1.5rem)] w-[min(36rem,86vw)] flex-col gap-2 overflow-y-auto p-3 *:shrink-0" role="dialog" aria-label={view.to ? `Desafiar a ${view.to.name}` : "Armar una competencia"}>
        <p className="font-display text-sm uppercase leading-none">{view.to ? `Desafiar a ${view.to.name}` : "Competencia"}</p>
        <p className="text-sm leading-snug text-muted-foreground">
          {view.to ? "1 vs 1. Elegí la modalidad: tiene que aceptar para arrancar." : "Elegí la modalidad: a los demás les llega la invitación."}
        </p>
        <div className="grid gap-1.5 sm:grid-cols-2">
          {compModes(net.features).map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => comp.open(m.id)}
              className="flex flex-col items-start gap-0.5 rounded-lg border-[3px] border-ink bg-card px-2.5 py-2 text-left shadow-[3px_3px_0_0_var(--ink)] active:translate-x-[3px] active:translate-y-[3px] active:shadow-none focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-trim"
            >
              <span className="font-display text-[14px] uppercase leading-none">{m.name}</span>
              <span className="text-sm leading-snug text-muted-foreground">{m.blurb}</span>
            </button>
          ))}
        </div>
        <PixelButton tone="paper" className="self-end px-3 py-2" onClick={() => comp.leave()}>
          Cancelar
        </PixelButton>
        </GbcPanel>
      </>
    );
  }

  if (view.phase === "lobby") {
    const left = seconds(view.until - now);
    if (view.to && view.mine) {
      return (
        <GbcPanel className="pointer-events-auto flex w-[min(22rem,86vw)] items-center gap-3 p-2.5" role="status">
          <p className="flex-1 text-sm leading-snug">
            Desafiaste a <strong>{view.to.name}</strong>: {modeName(view.mode).toLowerCase()}. Esperando que acepte…{" "}
            <span className="tabular-nums text-muted-foreground">{left}</span>
          </p>
          <PixelButton tone="paper" className="px-2 py-2" onClick={() => comp.leave()}>
            Cancelar
          </PixelButton>
        </GbcPanel>
      );
    }
    if (view.to) {
      return (
        <GbcPanel className="pointer-events-auto flex w-[min(22rem,86vw)] flex-col items-center gap-2 p-3 text-center" role="alertdialog" aria-label="Te desafiaron">
          <p className="text-base leading-snug">
            <strong>{view.host.name}</strong> te desafía: <strong>{modeName(view.mode).toLowerCase()}</strong>, 1 vs 1.
          </p>
          <div className="flex gap-2">
            <PixelButton onClick={() => comp.join()} disabled={duel.busy}>
              Aceptar ({left})
            </PixelButton>
            <PixelButton tone="paper" onClick={() => comp.leave()}>
              No
            </PixelButton>
          </div>
        </GbcPanel>
      );
    }
    if (!view.joined) {
      return (
        <GbcPanel className="pointer-events-auto flex w-[min(22rem,86vw)] flex-col items-center gap-2 p-3 text-center" role="alertdialog" aria-label="Invitación a una competencia">
          <p className="text-base leading-snug">
            <strong>{view.host.name}</strong> arma una <strong>{modeName(view.mode).toLowerCase()}</strong>.{" "}
            <span className="text-muted-foreground">
              {view.players.length} {view.players.length === 1 ? "anotado" : "anotados"}
            </span>
          </p>
          <div className="flex gap-2">
            <PixelButton onClick={() => comp.join()} disabled={duel.busy}>
              Unirme ({left})
            </PixelButton>
            <PixelButton tone="paper" onClick={() => comp.leave()}>
              No
            </PixelButton>
          </div>
        </GbcPanel>
      );
    }
    const enough = view.players.length >= view.min;
    return (
      <GbcPanel className="pointer-events-auto flex w-[min(22rem,86vw)] flex-col gap-2 p-3" role="status">
        <p className="font-display text-sm uppercase leading-none">
          {modeName(view.mode)} <span className="tabular-nums text-muted-foreground">· {left} s</span>
        </p>
        <p className="text-base leading-snug">
          {view.players.map((p) => p.name).join(", ")}
          {enough ? null : <span className="text-muted-foreground"> · esperando que se sume alguien…</span>}
        </p>
        <div className="flex justify-end gap-2">
          {view.mine ? (
            <PixelButton className="px-3 py-2" onClick={() => comp.go()} disabled={!enough}>
              ¡Arrancar!
            </PixelButton>
          ) : null}
          <PixelButton tone="paper" className="px-3 py-2" onClick={() => comp.leave()}>
            Salir
          </PixelButton>
        </div>
      </GbcPanel>
    );
  }

  if ((view.phase === "countdown" || view.phase === "live") && view.in) {
    const toStart = view.startsAt - now;
    const amZombie = view.zombies.includes(me);
    let line: ReactNode = null;
    if (view.mode === "race") {
      const mine = Math.max(comp.passes, view.progress[me] ?? 0);
      const done = view.finished.includes(me);
      // Place: who has more passes (the ones already over the line first, in order).
      const order = [...view.players].sort((a, b) => {
        const fa = view.finished.indexOf(a.id);
        const fb = view.finished.indexOf(b.id);
        if (fa >= 0 || fb >= 0) return (fa < 0 ? 99 : fa) - (fb < 0 ? 99 : fb);
        return (b.id === me ? mine : (view.progress[b.id] ?? 0)) - (a.id === me ? mine : (view.progress[a.id] ?? 0));
      });
      const place = order.findIndex((p) => p.id === me) + 1;
      line = done ? (
        <span>¡Llegaste {view.finished.indexOf(me) + 1}º!</span>
      ) : (
        <>
          <span>
            Vuelta {lapOfPass(mine)}/{RACE_LAPS}
          </span>
          <span className="text-muted-foreground">·</span>
          <span>
            Aro {(mine % RACE_RINGS.length) + 1}/{RACE_RINGS.length}
          </span>
          <span className="text-muted-foreground">·</span>
          <span className="text-accent">{place}º</span>
        </>
      );
      if (mine >= RACE_PASSES && !done) line = <span>¡Llegaste!</span>;
    } else if (view.mode === "zombie") {
      const humans = view.players.filter((p) => !view.zombies.includes(p.id)).length;
      line = (
        <>
          <span className="text-accent">{clock(view.endsAt - Math.max(now, view.startsAt))}</span>
          <span className={amZombie ? "text-[#ff4b4b]" : undefined}>{amZombie ? "Sos zombi: atrapalos" : "¡Escapá del zombi!"}</span>
          <span className="text-muted-foreground">·</span>
          <span>
            {humans} {humans === 1 ? "humano" : "humanos"}
          </span>
        </>
      );
    } else if (view.mode === "skate") {
      const k = view.skate;
      const mine = k?.turn === me;
      const turnName = mine ? "Vos" : (view.players.find((p) => p.id === k?.turn)?.name ?? "…");
      line = k ? (
        <>
          <span className="text-accent">{seconds(k.until - now)}s</span>
          <span>
            {k.role === "set" ? `${turnName} ${mine ? "ponés" : "pone"}` : mine ? "Vos copiás" : `${turnName} copia: ${k.trick ?? ""}`}
            {k.second ? " (2º intento)" : ""}
          </span>
        </>
      ) : (
        <span>Arranca {view.players[0]?.name ?? ""}</span>
      );
    } else {
      const top = [...view.players].sort((a, b) => (view.scores[b.id] ?? 0) - (view.scores[a.id] ?? 0)).slice(0, 3);
      line = (
        <>
          <span className="text-accent">{clock(view.endsAt - Math.max(now, view.startsAt))}</span>
          {top.map((p) => (
            <span key={p.id} className={p.id === me ? "text-accent" : undefined}>
              {p.id === me ? "VOS" : p.name.toUpperCase()} {formatPoints(view.scores[p.id] ?? 0)}
            </span>
          ))}
        </>
      );
    }
    return (
      // (S.K.A.T.E on a phone lying down: to the left a bit, clear of the trick's drawings at the right)
      <div className={cn("flex flex-col items-center gap-2", view.mode === "skate" && "short:mr-20 short:*:max-w-[15rem]")} aria-live="polite">
        <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 rounded-lg border-[3px] border-ink bg-ink/85 px-3 py-1.5 font-display text-[13px] leading-none text-foreground tabular-nums">
          <span className="uppercase">{modeName(view.mode)}</span>
          <span className="text-muted-foreground">·</span>
          {line}
        </div>
        {view.mode === "skate" && view.skate ? <SkateBoard skate={view.skate} players={view.players} me={me} /> : null}
        {view.phase === "countdown" ? (
          <p key={seconds(toStart)} className={BIG}>
            {toStart > 0 ? seconds(toStart) : "¡YA!"}
          </p>
        ) : now - view.startsAt < 900 ? (
          <p className={BIG}>¡YA!</p>
        ) : view.mode === "skate" && view.skate?.turn === me && comp.skateTurn ? (
          <p className="text-center font-display text-xl leading-none text-accent hud-ink">
            {view.skate.role === "set" ? "¡Te toca! Poné un truco" : "¡Te toca! Copiá:"}
          </p>
        ) : null}
        {view.mode === "skate" && view.phase === "live" && view.skate?.role === "match" && view.skate.trick && view.skate.setter !== me && !view.skate.out.includes(me) ? (
          <SkateTrick name={view.skate.trick} mine={view.skate.turn === me} />
        ) : null}
        {note ? <p className="rounded-lg bg-ink/75 px-2 py-1 text-sm leading-snug text-card">{note}</p> : null}
      </div>
    );
  }

  if (view.phase === "result") {
    const title = view.won ? "¡Ganaste!" : view.prestige > 0 ? "¡Sumaste prestigio!" : view.winners.length ? `Ganó ${view.winners.map((w) => w.name).join(", ")}` : "Sin ganador";
    const prestige = profile.prestige;
    return (
      <GbcPanel className="pointer-events-auto flex w-[min(22rem,86vw)] flex-col items-center gap-2 p-3 text-center" role="status">
        <p className="font-display text-sm uppercase leading-none text-muted-foreground">{modeName(view.mode)}</p>
        <p className="font-display text-lg uppercase leading-none">{title}</p>
        {view.mode === "zombie" ? (
          <div className="flex w-full flex-col gap-1">
            <p className="text-base leading-snug">
              {view.podium.filter((p) => !p.zombie).length
                ? `Quedaron humanos: ${view.podium
                    .filter((p) => !p.zombie)
                    .map((p) => p.name)
                    .join(", ")}.`
                : "No quedó ningún humano."}
            </p>
            <ul className="flex flex-col gap-0.5 text-left">
              {view.podium
                .filter((p) => p.zombie && (p.turned ?? 0) > 0)
                .sort((a, b) => (b.turned ?? 0) - (a.turned ?? 0))
                .map((p) => (
                  <li key={p.id} className={cn("flex items-baseline gap-2 text-base leading-snug", p.id === net.id && "font-semibold")}>
                    <span className="min-w-0 flex-1 truncate text-[#c22d2d]">{p.name}</span>
                    <span className="font-display text-[13px] tabular-nums text-muted-foreground">
                      {p.turned} {p.turned === 1 ? "contagio" : "contagios"}
                    </span>
                  </li>
                ))}
            </ul>
          </div>
        ) : (
          <ol className="flex w-full flex-col gap-0.5 text-left">
            {view.podium.slice(0, 3).map((p, i) => (
              <li key={p.id} className={cn("flex items-baseline gap-2 text-base leading-snug", p.id === net.id && "font-semibold")}>
                <span className="w-7 font-display text-[14px] tabular-nums">{i + 1}º</span>
                <span className="min-w-0 flex-1 truncate">{p.name}</span>
                <span className="font-display text-[13px] tabular-nums text-muted-foreground">
                  {view.mode === "skate"
                    ? p.letters
                      ? p.letters.split("").join(".")
                      : "sin letras"
                    : view.mode === "combo"
                    ? formatPoints(p.score ?? 0)
                    : p.done
                      ? clock(p.ms ?? 0)
                      : `${p.rings ?? 0}/${RACE_PASSES} aros`}
                </span>
              </li>
            ))}
          </ol>
        )}
        {view.prestige > 0 ? (
          <p className="rounded-lg bg-accent px-2 py-1 font-display text-[13px] leading-tight text-accent-foreground">
            +{view.prestige} de prestigio · Nivel {levelOf(prestige)} ({levelProgress(prestige)}/{PRESTIGE_PER_LEVEL})
          </p>
        ) : null}
        <PixelButton tone="paper" className="px-3 py-2" onClick={() => comp.leave()}>
          OK
        </PixelButton>
      </GbcPanel>
    );
  }

  return note ? (
    <p className="rounded-lg bg-ink/75 px-2 py-1 text-sm leading-snug text-card" role="status">
      {note}
    </p>
  ) : null;
}

/** S.K.A.T.E: how the trick to match is done, drawn (also while you wait for your go, fainter). On a phone lying down, off to the side: in the middle it'd cover the skater. */
function SkateTrick({ name, mine }: { name: string; mine: boolean }) {
  const goofy = useSyncExternalStore(prefs.subscribe, prefs.get, () => DEFAULT_PREFS).stance === "goofy";
  const how = trickMoves(name, goofy);
  if (!how) return null;
  return (
    <GbcPanel className={cn("flex max-w-[min(20rem,86vw)] flex-col items-center gap-1.5 px-3 py-2 short:fixed short:right-[4.75rem] short:top-2 short:max-w-[13rem] short:px-2 short:py-1", !mine && "opacity-75")} role="img" aria-label={`Cómo se hace ${name}`}>
      <p className={cn("text-center font-display uppercase leading-none", mine ? "text-[15px]" : "text-[11px]")}>{name}</p>
      <div className="flex items-start justify-center gap-2">
        {byHand(how.moves).map((m, i) => (
          <StickDrawing key={`${name}-${i}`} move={goofy ? goofyMove(m) : m} size="size-14 short:size-11" />
        ))}
      </div>
      {how.notes.map((n) => (
        <p key={n} className="text-center text-xs font-semibold leading-tight">
          {n}
        </p>
      ))}
    </GbcPanel>
  );
}

/** S.K.A.T.E: everyone's letters (lit as they're taken), who's on. */
function SkateBoard({ skate, players, me }: { skate: SkateState; players: readonly { id: string; name: string }[]; me: string }) {
  return (
    <ul className="flex flex-col gap-0.5 rounded-lg border-[3px] border-ink bg-ink/80 px-2.5 py-1.5">
      {players.map((p) => {
        const n = skate.letters[p.id] ?? 0;
        const out = skate.out.includes(p.id);
        return (
          <li key={p.id} className={cn("flex items-center gap-2 font-display text-[13px] leading-none", out && "opacity-50")}>
            <span className={cn("w-3 text-accent", skate.turn !== p.id && "invisible")}>▸</span>
            <span className={cn("min-w-0 max-w-[9rem] flex-1 truncate text-foreground", p.id === me && "text-accent")}>{p.id === me ? "VOS" : p.name.toUpperCase()}</span>
            <span className="flex gap-0.5 tabular-nums" aria-label={n ? `Letras: ${SKATE_WORD.slice(0, n)}` : "Sin letras"}>
              {SKATE_WORD.split("").map((ch, i) => (
                <span key={ch} className={i < n ? "text-[#ff4b4b]" : "text-foreground/25"}>
                  {ch}
                </span>
              ))}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Carrera: the nitro bar, up top beside the coins (a bolt and a long thin bar). Combos fill it in
 * yellow (it drains slowly between them); full, it turns white, glows and the nitro fires by itself;
 * while it burns the bar empties, blinking.
 */
export function NitroBar() {
  useSyncExternalStore(comp.subscribe, comp.get, () => IDLE);
  const { phase } = useHud();
  if (phase !== "playing" || !comp.racing) return null;
  const burning = comp.burn > 0;
  const level = burning ? comp.burn : comp.nitro;
  // Yellow, whiter as it nears the top.
  const white = burning ? 1 : Math.max(0, (comp.nitro - 0.7) / 0.3);
  const color = `color-mix(in oklab, #ffd23f ${Math.round((1 - white) * 100)}%, #ffffff)`;
  const glow = burning || white >= 1;
  return (
    <div
      role="meter"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(level * 100)}
      aria-label={burning ? "Nitro encendido" : `Nitro: ${Math.round(comp.nitro * 100)}%. Hacé trucos y combos para cargarlo`}
      className={cn("pointer-events-none flex items-center gap-1.5", burning && "animate-[nitro-blink_0.22s_steps(2,jump-none)_infinite]")}
    >
      <svg viewBox="0 0 16 24" className="h-6 w-4 shrink-0" aria-hidden="true" style={glow ? { filter: "drop-shadow(0 0 4px rgba(255,255,255,0.9))" } : undefined}>
        <path d="M10 0 1 14h6l-2 10 10-15H9l1-9z" fill={glow ? "#ffffff" : "#ffd23f"} stroke="var(--ink)" strokeWidth="1.5" strokeLinejoin="round" />
      </svg>
      <div
        className="relative h-3 w-[min(16rem,40vw)] overflow-hidden rounded-[3px] border-2 border-ink bg-[#6b6b70]"
        style={glow ? { boxShadow: "0 0 8px 2px rgba(255,255,255,0.85), 0 0 18px 4px rgba(255,210,63,0.5)" } : undefined}
      >
        <span aria-hidden="true" className="absolute inset-y-0 left-0" style={{ width: `${Math.round(level * 100)}%`, background: color }} />
      </div>
    </div>
  );
}
