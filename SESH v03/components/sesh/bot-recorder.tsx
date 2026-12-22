"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { LINES_PER_SPOT, LINE_MAX_S, type HomeLineInfo } from "@/lib/home-lines";
import { net } from "@/lib/multiplayer/net";
import { homeBots, type Draft, type Place, type RecorderState } from "@/lib/skate/home-bots";
import { MENU_SPOTS, inSpotView, menuView } from "@/lib/skate/menu-view";
import { session } from "@/lib/skate/session";
import { cn } from "@/lib/utils";
import { PixelButton } from "./ui/pixel";
import { useHud } from "./use-hud";

/**
 * Internal tool (?diag&bots, previews and local only): skate a line, trim it, choose where on the home
 * it repeats, and see it there. K records and stops; L goes back to the starting mark.
 */

const IDLE: RecorderState = { kind: "idle" };
const SMALL = "px-2.5 py-2 text-[12px]";
const WIDE = 16 / 9;
const PHONE = 9 / 19;

/** The starting mark, kept while the page is open (the home and back). */
let mark: Place | null = null;

const share = (draft: Draft, spotId: string, aspect: number): number => {
  const spot = MENU_SPOTS.find((s) => s.id === spotId);
  if (!spot || !draft.states.length) return 0;
  return draft.states.filter((p) => inSpotView(spot, p[0] ?? 0, p[2] ?? 0, aspect)).length / draft.states.length;
};
const bestSpot = (draft: Draft): string => {
  const far = (id: string) => {
    const spot = MENU_SPOTS.find((s) => s.id === id)!;
    const p = draft.states[draft.states.length >> 1] ?? [];
    return Math.hypot((p[0] ?? 0) - spot.from.x, (p[2] ?? 0) - spot.from.y);
  };
  // (what a phone sees counts most; then the nearest)
  const worth = (id: string) => share(draft, id, PHONE) + share(draft, id, WIDE) * 0.5 - far(id) / 350;
  return [...MENU_SPOTS].sort((a, b) => worth(b.id) - worth(a.id))[0]!.id;
};

async function ask<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api/home-lines${path}`, { cache: "no-store", ...init }).catch(() => null);
  if (!res) throw new Error("Sin conexión.");
  if (res.status === 401) throw new Error("admin");
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(body.error ?? "No se pudo.");
  return body;
}
const send = (method: string, body: unknown): RequestInit => ({ method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

function Trouble({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <p role="alert" className="text-xs font-semibold leading-snug text-destructive">
      {text === "admin" ? (
        <>
          Para guardar tenés que{" "}
          <a href="/admin" target="_blank" rel="noreferrer" className="underline">
            entrar como moderador
          </a>{" "}
          y volver a probar.
        </>
      ) : (
        text
      )}
    </p>
  );
}

export function BotRecorder() {
  const { phase } = useHud();
  const state = useSyncExternalStore(homeBots.subscribe, homeBots.recorder, () => IDLE);
  const [list, setList] = useState(false);
  const [marked, setMarked] = useState(mark !== null);
  const [now, setNow] = useState(0);
  const busy = state.kind === "countdown" || state.kind === "recording";

  const toggle = () => {
    const { kind } = homeBots.recorder();
    if (kind === "idle") {
      setList(false);
      const { char, board, fit } = net.look();
      homeBots.record({ char, board, fit });
    } else if (kind !== "draft") homeBots.stop();
  };
  const back = () => mark && homeBots.goTo(mark);
  useEffect(() => {
    if (phase !== "playing") return;
    const onKey = (event: KeyboardEvent) => {
      if (event.repeat || (event.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName))) return;
      if (event.code === "KeyK") toggle();
      if (event.code === "KeyL") back();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase]);
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(() => setNow(performance.now()), 100);
    return () => clearInterval(timer);
  }, [busy]);
  if (phase !== "playing") return null;

  return (
    <section
      aria-label="Grabador de bots"
      className="pointer-events-auto relative z-30 flex w-[min(17rem,calc(100vw-5.5rem))] flex-col gap-2 rounded-lg border-[3px] border-ink bg-card p-2 text-card-foreground shadow-[3px_3px_0_0_var(--ink)]"
      // (the space bar's the ollie, not the last button pressed)
      onClick={() => document.activeElement instanceof HTMLButtonElement && document.activeElement.blur()}
    >
      {state.kind === "draft" ? (
        <DraftEditor draft={state.draft} />
      ) : (
        <>
          <div className="flex flex-wrap gap-1.5">
            <PixelButton className={SMALL} onClick={toggle}>
              {state.kind === "idle"
                ? "● Grabar (K)"
                : state.kind === "countdown"
                  ? `Arranca en ${Math.max(1, Math.ceil((state.until - now) / 1000))}`
                  : `■ Parar · ${Math.max(0, Math.floor((now - state.from) / 1000))}/${LINE_MAX_S} s`}
            </PixelButton>
            {busy ? null : (
              <>
                <PixelButton
                  tone="paper"
                  className={SMALL}
                  onClick={() => {
                    mark = { ...homeBots.here };
                    setMarked(true);
                  }}
                >
                  Marcar salida
                </PixelButton>
                <PixelButton tone="paper" className={SMALL} disabled={!marked} onClick={back}>
                  A la salida (L)
                </PixelButton>
                <PixelButton tone="paper" className={SMALL} aria-expanded={list} onClick={() => setList(!list)}>
                  Líneas
                </PixelButton>
              </>
            )}
          </div>
          {list && !busy ? <LineList /> : null}
        </>
      )}
    </section>
  );
}

function DraftEditor({ draft }: { draft: Draft }) {
  const end = draft.t.at(-1) ?? 0;
  const [from, setFrom] = useState(0);
  const [to, setTo] = useState(end);
  const [spot, setSpot] = useState(() => bestSpot(draft));
  const [saving, setSaving] = useState(false);
  const [trouble, setTrouble] = useState<string | null>(null);
  const cut = homeBots.cut(draft, from, to);
  const save = async () => {
    setSaving(true);
    setTrouble(null);
    try {
      await ask("", send("POST", { spot, ...cut }));
      homeBots.discard();
      look(spot);
    } catch (error) {
      setTrouble((error as Error).message);
      setSaving(false);
    }
  };
  const slider = (label: string, value: number, set: (v: number) => void) => (
    <label className="flex items-center gap-2 text-xs">
      <span className="w-14 shrink-0">{label}</span>
      <input
        type="range"
        min={0}
        max={end}
        step={50}
        value={value}
        onChange={(e) => set(Number(e.target.value))}
        onPointerUp={() => homeBots.preview(cut)}
        onKeyUp={() => homeBots.preview(cut)}
        className="min-w-0 flex-1 accent-[#e87818]"
      />
      <span className="w-9 text-right tabular-nums">{(value / 1000).toFixed(1)} s</span>
    </label>
  );
  return (
    <>
      <p className="text-xs leading-snug">La línea se repite en el park. Recortala y elegí en qué lugar de la home va.</p>
      {slider("Empieza", from, (v) => setFrom(Math.min(v, to - 1000)))}
      {slider("Termina", to, (v) => setTo(Math.max(v, from + 1000)))}
      <select value={spot} onChange={(e) => setSpot(e.target.value)} aria-label="Lugar de la home" className="min-h-9 rounded-md border-2 border-ink bg-card px-2 text-sm">
        {MENU_SPOTS.map((s, i) => (
          <option key={s.id} value={s.id}>
            {i + 1}. {s.label}
          </option>
        ))}
      </select>
      <p className="text-xs leading-snug text-muted-foreground">
        En cuadro: {Math.round(share(cut, spot, PHONE) * 100)}% en celu, {Math.round(share(cut, spot, WIDE) * 100)}% en compu.
      </p>
      <Trouble text={trouble} />
      <div className="flex gap-1.5">
        <PixelButton className={cn(SMALL, "flex-1")} disabled={saving} onClick={() => void save()}>
          {saving ? "Guardando…" : "Guardar y ver"}
        </PixelButton>
        <PixelButton tone="paper" className={SMALL} disabled={saving} onClick={() => homeBots.discard()}>
          Descartar
        </PixelButton>
      </div>
    </>
  );
}

/** To the home, on that place, with no menu over it. */
function look(spot: string): void {
  menuView.forceSpot(spot);
  menuView.setStage("park");
  homeBots.reload();
  homeBots.setPreviewing(true);
  session.quit();
}

function LineList({ only, onChange }: { only?: string; onChange?: () => void }) {
  const [lines, setLines] = useState<HomeLineInfo[] | null>(null);
  const [trouble, setTrouble] = useState<string | null>(null);
  const [sure, setSure] = useState<string | null>(null);
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    let gone = false;
    ask<{ lines: HomeLineInfo[] }>("")
      .then((r) => !gone && setLines(r.lines))
      .catch((e: Error) => !gone && setTrouble(e.message));
    return () => {
      gone = true;
    };
  }, [turn]);
  const act = async (path: string, init: RequestInit) => {
    try {
      await ask(path, init);
      setTurn((n) => n + 1);
      setTrouble(null);
      onChange?.();
    } catch (error) {
      setTrouble((error as Error).message);
    }
  };
  return (
    <div className="flex max-h-[40dvh] flex-col gap-2 overflow-y-auto text-xs">
      <Trouble text={trouble} />
      {MENU_SPOTS.map((spot, i) => {
        if (only && spot.id !== only) return null;
        const here = lines?.filter((l) => l.spot === spot.id) ?? [];
        return (
          <div key={spot.id} className="flex flex-col gap-1">
            <div className="flex items-center gap-2">
              <span className="min-w-0 flex-1 font-semibold">
                {i + 1}. {spot.label} ({here.length})
              </span>
              {only ? null : (
                <PixelButton tone="paper" className="px-2 py-1.5 text-[11px]" onClick={() => look(spot.id)}>
                  Ver
                </PixelButton>
              )}
            </div>
            {here.length > LINES_PER_SPOT ? <p className="leading-snug text-muted-foreground">Se ven las {LINES_PER_SPOT} más nuevas.</p> : null}
            {here.map((l, n) => (
              <div key={l.id} className="flex items-center gap-2 border-t border-ink/20 pt-1">
                <span className="min-w-0 flex-1">
                  Línea {n + 1} · {l.seconds} s
                </span>
                <label className="flex min-h-8 items-center gap-1">
                  <input type="checkbox" checked={l.live} onChange={(e) => void act("", send("PATCH", { id: l.id, live: e.target.checked }))} />
                  En producción
                </label>
                <button
                  type="button"
                  className="min-h-8 underline"
                  onClick={() => {
                    if (sure === l.id) void act(`?id=${encodeURIComponent(l.id)}`, { method: "DELETE" });
                    else setSure(l.id);
                  }}
                >
                  {sure === l.id ? "¿Seguro?" : "Borrar"}
                </button>
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}

/** The home as it's seen behind the menu, from the recorder: its lines, the other places, and back to skate. */
export function BotPreview() {
  useEffect(() => menuView.setStage("park"), []);
  const [at, setAt] = useState(() => Math.max(0, MENU_SPOTS.findIndex((s) => s.id === menuView.spot().id)));
  const go = (step: number) => {
    const next = (at + step + MENU_SPOTS.length) % MENU_SPOTS.length;
    menuView.forceSpot(MENU_SPOTS[next]!.id);
    setAt(next);
  };
  const leave = () => {
    homeBots.setPreviewing(false);
    menuView.forceSpot(null);
    session.start();
    if (mark) homeBots.goTo(mark);
  };
  const spot = MENU_SPOTS[at]!;
  return (
    <div className="pointer-events-auto absolute inset-x-0 bottom-0 z-20 flex justify-center p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      <div className="flex w-full max-w-sm flex-col gap-2 rounded-lg border-[3px] border-ink bg-card p-2 text-card-foreground shadow-[3px_3px_0_0_var(--ink)]">
        <div className="flex gap-1.5">
          <PixelButton tone="paper" className={SMALL} aria-label="Lugar anterior" onClick={() => go(-1)}>
            ◀
          </PixelButton>
          <PixelButton className={cn(SMALL, "flex-1")} onClick={leave}>
            Volver a grabar
          </PixelButton>
          <PixelButton tone="paper" className={SMALL} aria-label="Lugar siguiente" onClick={() => go(1)}>
            ▶
          </PixelButton>
        </div>
        <LineList key={spot.id} only={spot.id} onChange={() => homeBots.reload()} />
      </div>
    </div>
  );
}
