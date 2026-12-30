"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Radio } from "lucide-react";
import { legacy } from "@/lib/legacy/client";
import { net } from "@/lib/multiplayer/net";
import { sesh } from "@/lib/multiplayer/sesh";
import { cn } from "@/lib/utils";
import { HOST_PINK, SESH_BLUE } from "./chat-box";
import { PixelButton } from "./ui/pixel";
import { useHud } from "./use-hud";

/** How long a feed line stays in the broadcast. */
const LINE_MS = 7000;
const secs = (ms: number) => Math.max(0, Math.ceil(ms / 1000));
const fmt = (n: number) => n.toLocaleString("es-AR");

/**
 * The SESH's broadcast (Julián 30-dic), under the combo's line: whose turn it is or whose comes next, with its countdown ("Tu turno
 * comienza en…", highlighted, for whoever's it is), the sesh's top 3, and the last line (the automatic ones, and the host's with their
 * name in pink). While the sesh is on it can't be hidden. When you're asked whether you go next, the question with its yes and no.
 * Moderators also get the host's controls: something to say, and to start or end a sesh by hand.
 */
export function SeshBroadcast() {
  const { phase } = useHud();
  const view = useSyncExternalStore(sesh.subscribe, sesh.get, sesh.get);
  const { admin } = useSyncExternalStore(legacy.subscribe, legacy.get, legacy.get);
  const live = useSyncExternalStore(net.subscribe, net.get, net.get);
  const [, setTick] = useState(0);
  const ticking = view.on || view.ask !== null || view.feed.some((f) => Date.now() - f.at < LINE_MS);
  useEffect(() => {
    if (!ticking) return;
    const id = window.setInterval(() => setTick((n) => n + 1), 250);
    return () => window.clearInterval(id);
  }, [ticking]);
  if (phase !== "playing" && phase !== "paused") return null;
  const now = Date.now();
  const self = sesh.me();
  const line = [...view.feed].reverse().find((f) => now - f.at < LINE_MS);
  const hosting = admin && live.status === "online" && net.features.includes("sesh");

  if (!view.on) {
    // (the sesh's last words, just after it ends; and the button to start one, for moderators)
    if (!line && !hosting) return null;
    return (
      <div className="pointer-events-auto flex max-w-[min(24rem,calc(100vw-2rem))] flex-col items-center gap-1.5">
        {line ? <FeedLine line={line} /> : null}
        {hosting ? <HostStart nohost={view.nohost} /> : null}
      </div>
    );
  }

  const count = view.countdown;
  const turn = view.turn;
  const mineCount = !!count && count.id === self;
  const mineTurn = !!turn && turn.id === self;
  return (
    <div className="pointer-events-auto flex w-[min(24rem,calc(100vw-2rem))] flex-col items-stretch gap-1.5" role="status" aria-live="polite">
      <div className="flex flex-col gap-1 rounded-xl border-[3px] border-ink px-3 py-2 text-ink shadow-[3px_4px_0_0_var(--ink)]" style={{ background: SESH_BLUE }}>
        <div className="flex items-center gap-1.5 font-display text-[11px] uppercase leading-none">
          <Radio className="size-3.5 shrink-0 animate-pulse" aria-hidden="true" />
          <span className="flex-1">SESH en vivo</span>
          <span className="tabular-nums opacity-80">quedan {Math.max(0, Math.ceil((view.endsAt - now) / 60_000))} min</span>
        </div>
        {count ? (
          <p className={cn("rounded-lg px-2 py-1 text-center font-display uppercase leading-tight", mineCount ? "bg-accent text-[18px] text-accent-foreground" : "text-[14px]")}>
            {mineCount ? "Tu turno comienza en…" : `El turno de ${count.name} comienza en…`} <span className="tabular-nums">{secs(count.at - now)}</span>
          </p>
        ) : turn ? (
          <p className={cn("rounded-lg px-2 py-1 text-center font-display uppercase leading-tight", mineTurn ? "bg-accent text-[16px] text-accent-foreground" : "text-[13px]")}>
            {mineTurn ? "¡Tu turno! Tirá tu mejor combo" : `Turno de ${turn.name}`} · <span className="tabular-nums">{secs(turn.endsAt - now)} s</span>
          </p>
        ) : (
          <p className="text-center text-xs font-bold">Esperando al próximo…</p>
        )}
        {view.next && !count ? <p className="text-center text-[11px] font-bold opacity-80">Próximo: {view.next.id === self ? "vos" : view.next.name}</p> : null}
        {view.rank.length ? (
          <ol className="flex flex-wrap justify-center gap-x-2 text-[11px] font-bold tabular-nums">
            {view.rank.slice(0, 3).map((r, i) => (
              <li key={i}>
                {i + 1}.º {r.name} {fmt(r.best)}
              </li>
            ))}
          </ol>
        ) : null}
      </div>
      {/* (the question first: nothing above it comes and goes, so its buttons stay put) */}
      {view.ask !== null && !mineCount && !mineTurn && view.next?.id !== self ? <Ask until={view.ask} now={now} /> : null}
      {line ? <FeedLine line={line} /> : null}
      {hosting ? <HostSay nohost={view.nohost} /> : null}
    </div>
  );
}

function FeedLine({ line }: { line: { kind: "auto" | "host"; name?: string; text: string } }) {
  return line.kind === "host" ? (
    <p className="rounded-lg bg-ink/85 px-2 py-1 text-center text-xs font-bold leading-snug text-card">
      <span style={{ color: HOST_PINK }}>{line.name}:</span> {line.text}
    </p>
  ) : (
    <p className="rounded-lg border-2 border-ink px-2 py-1 text-center text-xs font-bold leading-snug text-ink" style={{ background: SESH_BLUE }}>
      {line.text}
    </p>
  );
}

function Ask({ until, now }: { until: number; now: number }) {
  return (
    <div className="flex items-center gap-2 rounded-xl border-[3px] border-ink bg-accent px-3 py-2 text-accent-foreground shadow-[3px_4px_0_0_var(--ink)]">
      <span className="flex-1 font-display text-[14px] uppercase leading-tight">
        ¿Vas próximo? <span className="tabular-nums text-[11px] opacity-70">{secs(until - now)} s</span>
      </span>
      <PixelButton className="px-3 py-2" onClick={() => sesh.answer(true)}>
        ¡Voy!
      </PixelButton>
      <PixelButton tone="paper" className="px-3 py-2" onClick={() => sesh.answer(false)}>
        Paso
      </PixelButton>
    </div>
  );
}

function HostStart({ nohost }: { nohost: boolean }) {
  return (
    <div className="flex items-center gap-2">
      <button type="button" onClick={() => void sesh.host("start")} className="rounded-lg border-2 border-ink bg-card px-2 py-1 font-display text-[11px] uppercase leading-none text-ink">
        Arrancar sesh ahora
      </button>
      {nohost ? <span className="text-[11px] font-bold text-card">El server no te reconoce como host.</span> : null}
    </div>
  );
}

function HostSay({ nohost }: { nohost: boolean }) {
  const [text, setText] = useState("");
  return (
    <form
      className="flex items-center gap-1 rounded-lg border-2 border-ink bg-card p-1 text-ink"
      onSubmit={(event) => {
        event.preventDefault();
        const t = text.trim();
        if (!t) return;
        void sesh.host("say", t);
        setText("");
      }}
      aria-label="Hablar como host"
    >
      <input
        className="min-w-0 flex-1 rounded border-2 border-ink bg-card px-1.5 py-1 text-xs"
        maxLength={160}
        placeholder={nohost ? "El server no te reconoce como host" : "Decir algo como host…"}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => e.stopPropagation()}
      />
      <button type="submit" className="rounded border-2 border-ink px-2 py-1 font-display text-[11px] uppercase leading-none" style={{ background: HOST_PINK }}>
        Decir
      </button>
      <button type="button" onClick={() => void sesh.host("stop")} className="rounded border-2 border-ink bg-card px-2 py-1 font-display text-[11px] uppercase leading-none">
        Terminar
      </button>
    </form>
  );
}
