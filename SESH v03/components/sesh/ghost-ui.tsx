"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Ghost as GhostIcon, MessagesSquare, Share2 } from "lucide-react";
import { account } from "@/lib/account";
import { GHOST_S, ghostPath, sayGhost, type Ghost } from "@/lib/ghost";
import { net } from "@/lib/multiplayer/net";
import { track } from "@/lib/metrics";
import { ghostRun, type GhostState } from "@/lib/skate/ghost-run";
import { session } from "@/lib/skate/session";
import { tanda, type TandaView } from "@/lib/skate/tanda";
import { useCompeting } from "./quest-ui";
import { secondFinger } from "./second-finger";
import { CloseButton } from "./ui/close-button";
import { GbcPanel, PixelButton } from "./ui/pixel";
import { formatPoints, useHud } from "./use-hud";

const IDLE: GhostState = { kind: "idle" };
const NO_TANDA: TandaView = { left: null, points: 0, result: null };
const useGhost = () => useSyncExternalStore(ghostRun.subscribe, ghostRun.get, () => IDLE);

/** In the menu round the skater. */
export function GhostButton({ className, onPick }: { className: string; onPick: () => void }) {
  const competing = useCompeting();
  return (
    <button
      type="button"
      disabled={competing}
      onClick={() => {
        onPick();
        ghostRun.open();
      }}
      aria-label="Fantasma: grabá tu línea y desafiá a alguien"
      title="Fantasma: grabá tu línea y desafiá a alguien"
      className={className}
    >
      <GhostIcon className="size-5" aria-hidden="true" />
    </button>
  );
}

const lookNow = () => {
  const { char, board, fit } = net.look();
  return { char, board, fit };
};

/** Clock and points, big and bare over the game (a tanda, a ghost). */
function Clock({ left, points, note }: { left: number; points: number; note?: string }) {
  return (
    <div className="flex flex-col items-center gap-1" role="timer" aria-label={`Quedan ${left} segundos`}>
      <span className="hud-ink font-display text-3xl leading-none tabular-nums text-card">{left > 0 ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}` : "¡Cerrá el combo!"}</span>
      <span className="hud-ink font-display text-base leading-none tabular-nums text-accent">{formatPoints(points)}</span>
      {note ? <span className="hud-ink text-sm font-semibold leading-none tabular-nums text-card">{note}</span> : null}
    </div>
  );
}

const SMALL = "px-3 py-2 text-[12px]";

/** The tanda's clock, with a way out of it. */
export function TandaClock() {
  const view = useSyncExternalStore(tanda.subscribe, tanda.get, () => NO_TANDA);
  const { phase } = useHud();
  if (view.left === null || phase !== "playing") return null;
  return (
    <div className="flex flex-col items-center gap-1.5" {...secondFinger}>
      <Clock left={view.left} points={view.points} />
      <button type="button" onClick={() => tanda.cancel()} className="tap-area hud-ink pointer-events-auto relative text-xs font-semibold leading-none text-card underline underline-offset-2">
        Dejar la tanda
      </button>
    </div>
  );
}

/** The ghost: its menu, the countdown, the clock, and what comes after. */
export function GhostPanel() {
  const state = useGhost();
  const { phase } = useHud();
  const rival = useSyncExternalStore(ghostRun.subscribe, ghostRun.challenge, () => null);
  const problem = useSyncExternalStore(ghostRun.subscribe, ghostRun.problem, () => null);
  useSyncExternalStore(account.subscribe, account.get, account.get);
  // In the park with a ghost's link: its challenge comes up.
  useEffect(() => {
    if (phase === "playing") ghostRun.offer();
  }, [phase, rival]);
  if (phase !== "playing") return null;

  if (state.kind === "idle") {
    return problem ? (
      <GbcPanel className="pointer-events-auto flex w-[min(20rem,86vw)] items-center gap-3 p-2.5" role="status">
        <p className="flex-1 text-sm leading-snug">{problem}</p>
        <CloseButton onClick={() => ghostRun.readProblem()} />
      </GbcPanel>
    ) : null;
  }
  if (state.kind === "countdown") {
    return (
      <div className="flex flex-col items-center gap-2 text-center" role="status">
        <span key={state.left} className="combo-pop hud-ink font-display text-6xl leading-none text-accent">{state.left}</span>
        <span className="hud-ink text-base font-semibold leading-tight text-card">{state.vs ? `Superá los ${formatPoints(state.vs.points)} de ${state.vs.name}` : `Tenés ${GHOST_S} segundos: hacé tu mejor línea`}</span>
      </div>
    );
  }
  if (state.kind === "run") {
    return (
      <div className="flex flex-col items-center gap-2" {...secondFinger}>
        <Clock left={state.left} points={state.points} note={state.vs ? `${state.vs.name}: ${formatPoints(state.theirs)} de ${formatPoints(state.vs.points)}` : "Grabando tu fantasma"} />
        {state.vs ? null : (
          <PixelButton className={`${SMALL} pointer-events-auto`} onClick={() => ghostRun.stop()}>
            Listo
          </PixelButton>
        )}
      </div>
    );
  }

  const earns = account.earns();
  const again = () => ghostRun.record(lookNow(), ghostRun.lastStart ?? undefined);
  return (
    <GbcPanel className="pointer-events-auto relative z-30 flex max-h-[calc(100dvh-3rem)] w-[min(22rem,88vw)] flex-col gap-3 overflow-y-auto overscroll-contain p-3 short:gap-2 short:p-2" role="dialog" aria-label="Fantasma">
      <div className="flex items-center gap-2">
        <GhostIcon className="size-5 shrink-0" aria-hidden="true" />
        <h2 className="flex-1 font-display text-sm uppercase leading-tight">
          {state.kind === "result" ? (state.points > state.vs.points ? "¡Le ganaste!" : state.points === state.vs.points ? "Empate" : "Te ganó") : state.kind === "sent" ? "Tu fantasma está listo" : state.kind === "take" ? "Tu línea" : "Fantasma"}
        </h2>
        <CloseButton onClick={() => ghostRun.close()} />
      </div>
      {state.kind === "menu" ? (
        <>
          {rival ? (
            <div className="flex flex-col gap-2 rounded-lg border-[3px] border-ink bg-accent p-2.5 text-accent-foreground">
              <p className="text-sm font-semibold leading-snug">
                {rival.name} te desafía: {formatPoints(rival.points)} puntos en {GHOST_S} segundos. Patinás al lado de su fantasma.
              </p>
              <PixelButton autoFocus onClick={() => ghostRun.race()}>
                ¡Dale!
              </PixelButton>
            </div>
          ) : null}
          <p className="text-sm leading-snug">Grabá una línea de {GHOST_S} segundos desde donde estás y mandá el link. El que lo abra patina contra tu fantasma, aunque no estés conectado.</p>
          <PixelButton tone={rival ? "paper" : "primary"} onClick={() => ghostRun.record(lookNow())}>
            Grabar mi fantasma
          </PixelButton>
        </>
      ) : null}
      {state.kind === "take" ? (
        <>
          <p className="font-display text-2xl leading-none tabular-nums">{formatPoints(state.points)}</p>
          {state.points <= 0 ? (
            <p className="text-sm leading-snug">No cerraste ningún combo: sin puntos no hay desafío.</p>
          ) : earns ? (
            <PixelButton autoFocus disabled={state.saving} onClick={() => void ghostRun.send()}>
              {state.saving ? "Guardando…" : "Crear el link"}
            </PixelButton>
          ) : (
            <p className="text-sm leading-snug">Para mandar tu fantasma tenés que entrar con Google: el que lo recibe ve tu nombre.</p>
          )}
          {state.error ? (
            <p role="alert" className="text-sm leading-snug text-destructive">
              {state.error}
            </p>
          ) : null}
          <PixelButton tone="paper" onClick={again}>
            Grabar otra vez
          </PixelButton>
        </>
      ) : null}
      {state.kind === "sent" ? (
        <>
          <p className="text-sm leading-snug">{formatPoints(state.points)} puntos. Mandásela a quien quieras desafiar.</p>
          <ShareGhost id={state.id} text={`Hice ${formatPoints(state.points)} puntos en ${GHOST_S} segundos. ¿Me ganás?`} />
        </>
      ) : null}
      {state.kind === "result" ? (
        <>
          <dl className="grid grid-cols-2 gap-2 text-center">
            {([["Vos", state.points], [state.vs.name, state.vs.points]] as const).map(([who, points], i) => (
              <div key={i} className="flex flex-col gap-1 rounded-lg border-2 border-ink p-2">
                <dt className="truncate text-xs text-muted-foreground">{who}</dt>
                <dd className="font-display text-lg leading-none tabular-nums">{formatPoints(points)}</dd>
              </div>
            ))}
          </dl>
          <AfterRace key={state.points} vs={state.vs} points={state.points} again={again} />
        </>
      ) : null}
    </GbcPanel>
  );
}

/** After racing one: again, yours back or, if you beat them, telling the others (they get the same ghost to try). */
function AfterRace({ vs, points, again }: { vs: Ghost; points: number; again: () => void }) {
  const [telling, setTelling] = useState(false);
  // (in the buttons' place: all of it doesn't fit on a phone lying down)
  if (telling) return <ShareGhost id={vs.id} text={`Le gané a ${vs.name}: ${formatPoints(points)} a ${formatPoints(vs.points)} en ${GHOST_S} segundos. ¿Vos podés?`} />;
  return (
    <>
      <PixelButton autoFocus onClick={() => ghostRun.race()}>
        Revancha
      </PixelButton>
      <PixelButton tone="paper" onClick={again}>
        Grabar el mío y devolvérsela
      </PixelButton>
      {points > vs.points ? (
        <PixelButton tone="paper" onClick={() => setTelling(true)}>
          <Share2 className="size-4" aria-hidden="true" />
          Contar que le ganaste
        </PixelButton>
      ) : null}
    </>
  );
}

/** A ghost's link, out to the world: the park's chat, the phone's share sheet (or WhatsApp), or copied. */
function ShareGhost({ id, text }: { id: string; text: string }) {
  const [note, setNote] = useState<string | null>(null);
  const [said, setSaid] = useState(false);
  useSyncExternalStore(net.subscribe, net.get, net.get);
  const url = `${window.location.origin}${ghostPath(id)}`;
  const canShare = typeof navigator.share === "function";
  const sent = () => track("ghost_share", { id });
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setNote("Link copiado.");
      sent();
    } catch {
      setNote("No se pudo copiar solo: mantené apretado el link y copialo.");
    }
  };
  const share = async () => {
    try {
      await navigator.share({ title: "SESH", text, url });
      sent();
    } catch (error) {
      if ((error as Error).name !== "AbortError") setNote("No se pudo compartir. Copiá el link.");
    }
  };
  return (
    <>
      <p className="select-all break-all rounded-md border-2 border-ink px-2 py-1.5 text-xs">{url}</p>
      <div className="flex flex-col gap-2 short:grid short:grid-cols-2">
        {canShare ? (
          <PixelButton onClick={() => void share()}>
            <Share2 className="size-4" aria-hidden="true" />
            Compartir
          </PixelButton>
        ) : (
          <PixelButton
            onClick={() => {
              window.open(`https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`, "_blank", "noopener");
              sent();
            }}
          >
            <Share2 className="size-4" aria-hidden="true" />
            WhatsApp
          </PixelButton>
        )}
        {net.canChat ? (
          <PixelButton
            tone="paper"
            className="short:order-last short:col-span-2"
            disabled={said}
            onClick={() => {
              net.say(sayGhost(text, id));
              setSaid(true);
              sent();
            }}
          >
            <MessagesSquare className="size-4" aria-hidden="true" />
            {said ? "Ya está en el chat" : "Tirarlo al chat del park"}
          </PixelButton>
        ) : null}
        <PixelButton tone="paper" onClick={() => void copy()}>
          Copiar el link
        </PixelButton>
      </div>
      {note ? (
        <p role="status" className="text-sm leading-snug">
          {note}
        </p>
      ) : null}
    </>
  );
}

/** On a chat line with a challenge: to take it. */
export function AcceptGhost({ id, name }: { id: string; name: string }) {
  const competing = useCompeting();
  const { phase } = useHud();
  if (phase !== "playing" && phase !== "paused") return null;
  return (
    <button
      type="button"
      disabled={competing}
      onClick={() => {
        if (phase === "paused") session.resume();
        void ghostRun.accept(id);
      }}
      aria-label={`Aceptar el desafío de ${name || "Skater"}`}
      className="tap-area pointer-events-auto relative mt-0.5 flex h-7 items-center gap-1 self-start rounded-lg border-2 border-ink bg-accent px-2 font-display text-[11px] uppercase leading-none text-accent-foreground disabled:opacity-50"
    >
      <GhostIcon className="size-3.5" aria-hidden="true" />
      ¡Dale!
    </button>
  );
}

/** On the home screen, come with a ghost's link: who's waiting for you. */
export function GhostInvite() {
  const rival = useSyncExternalStore(ghostRun.subscribe, ghostRun.challenge, () => null);
  const problem = useSyncExternalStore(ghostRun.subscribe, ghostRun.problem, () => null);
  useEffect(() => void ghostRun.load(), []);
  if (!rival && !problem) return null;
  return (
    <p role="status" className="flex items-center gap-2 rounded-lg border-[3px] border-ink bg-accent px-3 py-2 text-sm font-semibold leading-snug text-accent-foreground shadow-[3px_3px_0_0_var(--ink)]">
      <GhostIcon className="size-5 shrink-0" aria-hidden="true" />
      {rival ? `${rival.name} te desafía: superá sus ${formatPoints(rival.points)} puntos.` : problem}
    </p>
  );
}
