"use client";

import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { GraffitiStroke, ParkSync } from "@/lib/legacy/types";
import { PARK, VILLA_LURO } from "@/lib/skate/maps/villa-luro";
import { cn } from "@/lib/utils";
import { LevelsPanel } from "./levels-panel";
import { MetricsPanel } from "./metrics-panel";
import { ReportsPanel } from "./reports-panel";
import { RenamesPanel } from "./renames-panel";
import { SeshPhotosPanel } from "./sesh-photos-panel";
import { RiderTestPanel } from "./rider-test-panel";
import { OutfitTryPanel } from "./outfit-try-panel";
import { PoseEditorPanel } from "./pose-editor-panel";
import { SeshBoardPanel } from "./sesh-board-panel";
import { GbcPanel, PixelButton } from "@/components/sesh/ui/pixel";

/**
 * Moderation (at /admin, not linked from the game): log in with the
 * moderators' password, look through the park's graffiti (newest first, each
 * drawn flat, with where it is in the park and who painted it) and erase what
 * breaks the community's rules: one, a selection, or everything by someone.
 * "Moderar en el park" opens the game with the eraser able to take anyone's.
 */

type Status = "loading" | "login" | "off" | "in";
const PAGE = 60;

const fmtDate = (at: number) =>
  new Date(at).toLocaleString("es-AR", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" });

/**
 * A piece (a few strokes painted together) flattened onto the surface it's
 * painted on, fitted into the canvas; light paint goes on a dark background.
 */
function drawPiece(canvas: HTMLCanvasElement, strokes: readonly GraffitiStroke[]): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const W = canvas.width;
  const H = canvas.height;
  // The surface's facing: the average of every normal.
  let nx = 0;
  let ny = 0;
  let nz = 0;
  for (const k of strokes) {
    for (let i = 0; i + 5 < k.pts.length; i += 6) {
      nx += k.pts[i + 3]!;
      ny += k.pts[i + 4]!;
      nz += k.pts[i + 5]!;
    }
  }
  const nl = Math.hypot(nx, ny, nz) || 1;
  nx /= nl;
  ny /= nl;
  nz /= nl;
  // Two directions across it (three.js space: y is up).
  let u: [number, number, number];
  let v: [number, number, number];
  if (Math.abs(ny) > 0.8) {
    u = [1, 0, 0];
    v = [0, 0, -1];
  } else {
    const ul = Math.hypot(nz, nx) || 1;
    u = [nz / ul, 0, -nx / ul];
    v = [ny * u[2] - nz * u[1], nz * u[0] - nx * u[2], nx * u[1] - ny * u[0]];
  }
  const flat = strokes.map((k) => {
    const out: [number, number][] = [];
    for (let i = 0; i + 2 < k.pts.length; i += 6) {
      const x = k.pts[i]!;
      const y = k.pts[i + 1]!;
      const z = k.pts[i + 2]!;
      out.push([x * u[0] + y * u[1] + z * u[2], -(x * v[0] + y * v[1] + z * v[2])]);
    }
    return out;
  });
  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  flat.forEach((pts, j) => {
    const pad = strokes[j]!.width / 2 + 1;
    for (const [x, y] of pts) {
      x0 = Math.min(x0, x - pad);
      x1 = Math.max(x1, x + pad);
      y0 = Math.min(y0, y - pad);
      y1 = Math.max(y1, y + pad);
    }
  });
  // Light paint (by average brightness) on dark, dark paint on light.
  const light =
    strokes.reduce((sum, k) => {
      const c = parseInt(k.color.slice(1), 16);
      return sum + (((c >> 16) & 255) * 0.3 + ((c >> 8) & 255) * 0.59 + (c & 255) * 0.11) / 255;
    }, 0) /
      Math.max(1, strokes.length) >
    0.62;
  ctx.fillStyle = light ? "#3a3a46" : "#e8e6df";
  ctx.fillRect(0, 0, W, H);
  if (!Number.isFinite(x0)) return;
  const k = Math.min((W - 8) / (x1 - x0 || 1), (H - 8) / (y1 - y0 || 1));
  const ox = (W - (x1 - x0) * k) / 2 - x0 * k;
  const oy = (H - (y1 - y0) * k) / 2 - y0 * k;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  flat.forEach((pts, j) => {
    const stroke = strokes[j]!;
    ctx.strokeStyle = stroke.color;
    ctx.lineWidth = Math.max(1.5, stroke.width * k);
    const starts = new Set([0, ...(stroke.breaks ?? [])]);
    ctx.beginPath();
    pts.forEach(([x, y], i) => {
      if (starts.has(i)) ctx.moveTo(x * k + ox, y * k + oy);
      else ctx.lineTo(x * k + ox, y * k + oy);
    });
    if (pts.length === 1) ctx.lineTo(pts[0]![0] * k + ox + 0.1, pts[0]![1] * k + oy);
    ctx.stroke();
  });
}

/** A piece: strokes by the same person, painted close together in place and time (a word, a tag…). */
interface Piece {
  id: string;
  author: string;
  at: number;
  x: number;
  y: number;
  strokes: GraffitiStroke[];
}
const PIECE_GAP_MS = 3 * 60_000;
const PIECE_REACH = 75;

function piecesOf(strokes: readonly GraffitiStroke[]): Piece[] {
  const out: Piece[] = [];
  /** The newest open piece of each author. */
  const open = new Map<string, Piece>();
  // Oldest first, so each stroke joins what was painted just before it.
  for (const k of [...strokes].sort((a, b) => a.at - b.at)) {
    const x = k.pts[0] ?? 0;
    const y = k.pts[2] ?? 0;
    const p = open.get(k.author);
    if (p && k.at - p.at < PIECE_GAP_MS && Math.hypot(x - p.x, y - p.y) < PIECE_REACH) {
      p.strokes.push(k);
      p.at = k.at;
      continue;
    }
    const piece = { id: k.id, author: k.author, at: k.at, x, y, strokes: [k] };
    open.set(k.author, piece);
    out.push(piece);
  }
  return out.sort((a, b) => b.at - a.at);
}

function PiecePreview({ piece }: { piece: Piece }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (ref.current) drawPiece(ref.current, piece.strokes);
  }, [piece]);
  return <canvas ref={ref} width={200} height={130} className="h-[130px] w-full rounded-md bg-[#e8e6df]" aria-hidden="true" />;
}

const OUTLINE = PARK.map((q) => `${q.x.toFixed(0)},${q.y.toFixed(0)}`).join(" ");

/** Where it is in the park: a dot on its outline. */
function ParkDot({ x, y }: { x: number; y: number }) {
  return (
    <svg viewBox={`0 0 ${VILLA_LURO.width} ${VILLA_LURO.height}`} className="h-10 w-24 shrink-0" role="img" aria-label="Dónde está en el park">
      <polygon points={OUTLINE} className="fill-card stroke-ink" strokeWidth={8} />
      <circle cx={x} cy={y} r={26} fill="#e83c3c" stroke="#181820" strokeWidth={8} />
    </svg>
  );
}

/** To the recorder of the riders behind the home (components/sesh/bot-recorder.tsx). */
function BotsLink() {
  return (
    <a href="/?diag&bots" className="self-start rounded-lg border-[3px] border-ink bg-card px-3 py-2 font-display text-[13px] uppercase text-card-foreground shadow-[3px_3px_0_0_var(--ink)]">
      Grabar bots de la home
    </a>
  );
}

export function AdminApp({ tools = false }: { tools?: boolean }) {
  const [status, setStatus] = useState<Status>("loading");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [strokes, setStrokes] = useState<GraffitiStroke[] | null>(null);
  const [author, setAuthor] = useState<string | null>(null);
  const [shown, setShown] = useState(PAGE);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [confirm, setConfirm] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    void fetch("/api/admin", { cache: "no-store" })
      .then((r) => r.json() as Promise<{ admin: boolean; configured: boolean }>)
      .then((r) => setStatus(r.admin ? "in" : r.configured ? "login" : "off"))
      .catch(() => setStatus("login"));
  }, []);

  /** Every stroke in the park (the same pages the game gets). */
  const load = useCallback(async () => {
    setStrokes(null);
    const all = new Map<string, GraffitiStroke>();
    let since = 0;
    for (let page = 0; page < 50; page++) {
      const res = await fetch(`/api/park?since=${since}&seq=0`, { cache: "no-store" });
      const sync = (await res.json()) as ParkSync;
      for (const k of sync.strokes ?? []) all.set(k.id, k);
      since = sync.rev;
      if (!sync.more) break;
    }
    setStrokes([...all.values()].sort((a, b) => b.at - a.at));
  }, []);

  useEffect(() => {
    if (status === "in") void load();
  }, [status, load]);

  const login = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/admin", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password }) });
      const body = (await res.json()) as { error?: string };
      if (res.ok) {
        setPassword("");
        setStatus("in");
      } else setError(body.error ?? "No se pudo entrar.");
    } catch {
      setError("Sin conexión.");
    } finally {
      setBusy(false);
    }
  };

  const logout = async () => {
    await fetch("/api/admin", { method: "DELETE" }).catch(() => undefined);
    setStatus("login");
    setStrokes(null);
  };

  const erase = async (ids: string[]) => {
    if (ids.length === 0) return;
    setBusy(true);
    setConfirm(null);
    let erased = 0;
    try {
      for (let i = 0; i < ids.length; i += 500) {
        const res = await fetch("/api/admin/erase", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ids: ids.slice(i, i + 500) }) });
        if (res.status === 401) {
          setStatus("login");
          return;
        }
        if (!res.ok) throw new Error();
        erased += ((await res.json()) as { erased: number }).erased;
      }
      const gone = new Set(ids);
      setStrokes((list) => list?.filter((k) => !gone.has(k.id)) ?? null);
      setPicked(new Set());
      setNote(`Listo: ${erased} ${erased === 1 ? "graffiti borrado" : "graffitis borrados"}.`);
    } catch {
      setNote("No se pudo borrar. Probá de nuevo.");
    } finally {
      setBusy(false);
    }
  };

  const byAuthor = useMemo(() => {
    const counts = new Map<string, number>();
    for (const k of strokes ?? []) counts.set(k.author, (counts.get(k.author) ?? 0) + 1);
    return counts;
  }, [strokes]);
  const pieces = useMemo(() => piecesOf(strokes ?? []), [strokes]);
  const list = useMemo(() => pieces.filter((p) => !author || p.author === author), [pieces, author]);
  const idsOf = (ps: readonly Piece[]) => ps.flatMap((p) => p.strokes.map((k) => k.id));

  /** A delete button that asks once more before doing it. */
  const Sure = ({ id, label, ids, className }: { id: string; label: string; ids: string[]; className?: string }) =>
    confirm === id ? (
      <span className={cn("flex gap-1.5", className)}>
        <PixelButton className="px-2.5 py-2 text-[12px]" onClick={() => void erase(ids)} disabled={busy}>
          Sí, borrar
        </PixelButton>
        <PixelButton tone="paper" className="px-2.5 py-2 text-[12px]" onClick={() => setConfirm(null)}>
          No
        </PixelButton>
      </span>
    ) : (
      <PixelButton tone="paper" className={cn("px-2.5 py-2 text-[12px]", className)} onClick={() => setConfirm(id)} disabled={busy || ids.length === 0}>
        {label}
      </PixelButton>
    );

  if (status === "loading") return <main className="grid min-h-dvh place-items-center bg-background text-foreground">Cargando…</main>;

  if (status !== "in") {
    return (
      <main className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-background p-4 text-foreground">
        <GbcPanel className="flex w-full max-w-sm flex-col gap-3 p-5">
          <h1 className="font-display text-2xl uppercase leading-none">Moderación</h1>
          {status === "off" ? (
            <p className="text-base leading-snug">
              El acceso de moderación no está configurado: falta la variable de entorno <code>ADMIN_PASSWORD</code> en el servidor.
            </p>
          ) : (
            <form className="flex flex-col gap-3" onSubmit={(e) => void login(e)}>
              <label htmlFor="admin-pass" className="font-display text-[12px] uppercase leading-none text-muted-foreground">
                Contraseña
              </label>
              <input
                id="admin-pass"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="rounded-lg border-[3px] border-ink bg-card px-2 py-1.5 text-base text-card-foreground outline-none focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-trim"
              />
              {error ? (
                <p role="alert" className="text-sm text-primary">
                  {error}
                </p>
              ) : null}
              <PixelButton type="submit" disabled={busy || password.length === 0}>
                Entrar
              </PixelButton>
            </form>
          )}
        </GbcPanel>
        {tools ? (
          <div className="w-full max-w-6xl">
            <div className="flex flex-col gap-4">
              <BotsLink />
              <RiderTestPanel />
              <OutfitTryPanel />
              <PoseEditorPanel />
            </div>
          </div>
        ) : null}
      </main>
    );
  }

  const selected = idsOf(pieces.filter((p) => picked.has(p.id)));
  return (
    <main className="fixed inset-0 overflow-y-auto bg-background p-3 text-foreground select-text md:p-6">
      <div className="mx-auto flex max-w-6xl flex-col gap-4">
        <header className="flex flex-wrap items-center gap-3">
          <h1 className="font-display text-2xl uppercase leading-none">Moderación de graffitis</h1>
          <span className="text-base text-muted-foreground">{strokes ? `${pieces.length} piezas (${strokes.length} trazos) en el park` : "Cargando…"}</span>
          <span className="flex-1" />
          <a href="/" className="rounded-lg border-[3px] border-ink bg-card px-3 py-2 font-display text-[13px] uppercase text-card-foreground shadow-[3px_3px_0_0_var(--ink)]">
            Moderar en el park
          </a>
          <a href="/camara" className="rounded-lg border-[3px] border-ink bg-card px-3 py-2 font-display text-[13px] uppercase text-card-foreground shadow-[3px_3px_0_0_var(--ink)]">
            Cámara de la sesh
          </a>
          <PixelButton tone="paper" className="px-3 py-2" onClick={() => void load()} disabled={busy}>
            Recargar
          </PixelButton>
          <PixelButton tone="paper" className="px-3 py-2" onClick={() => void logout()}>
            Salir
          </PixelButton>
        </header>
        <LevelsPanel onLoggedOut={() => setStatus("login")} />
        {tools ? (
          <>
            <SeshBoardPanel />
            <BotsLink />
            <RiderTestPanel />
              <OutfitTryPanel />
            <PoseEditorPanel />
          </>
        ) : null}
        <ReportsPanel onLoggedOut={() => setStatus("login")} erase={erase} />
        <SeshPhotosPanel onLoggedOut={() => setStatus("login")} />
        <RenamesPanel onLoggedOut={() => setStatus("login")} />
        <MetricsPanel onLoggedOut={() => setStatus("login")} />
        <p className="text-base leading-snug text-muted-foreground">
          Lo más nuevo primero. Los trazos que una misma persona pintó juntos (en el mismo lugar, con pocos minutos de diferencia) forman una pieza; cada
          una se ve aplanada sobre la superficie donde está, con un punto rojo en el mapa del park. En el juego, logueado acá, el borrador del modo
          graffiti borra el de cualquiera.
        </p>

        <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2 rounded-lg border-[3px] border-ink bg-card p-2 text-card-foreground shadow-[3px_3px_0_0_var(--ink)]">
          {author ? (
            <>
              <span className="text-base">
                Autor <code>{author.slice(0, 8)}</code>: {list.length} {list.length === 1 ? "pieza" : "piezas"}, {byAuthor.get(author) ?? 0} trazos
              </span>
              <PixelButton tone="paper" className="px-2.5 py-2 text-[12px]" onClick={() => setAuthor(null)}>
                Ver todos
              </PixelButton>
              <Sure id="author" label="Borrar todos los de este autor" ids={idsOf(list)} />
            </>
          ) : (
            <span className="text-base">Tocá “del autor” en un graffiti para ver todo lo que pintó esa persona.</span>
          )}
          <span className="flex-1" />
          <span className="text-base tabular-nums">{picked.size} seleccionados</span>
          {picked.size ? (
            <PixelButton tone="paper" className="px-2.5 py-2 text-[12px]" onClick={() => setPicked(new Set())}>
              Ninguno
            </PixelButton>
          ) : null}
          <Sure id="picked" label="Borrar seleccionados" ids={selected} />
        </div>
        {note ? (
          <p role="status" className="rounded-lg bg-ink/80 px-3 py-2 text-base text-card">
            {note}
          </p>
        ) : null}

        {strokes === null ? (
          <p className="text-base">Cargando los graffitis…</p>
        ) : list.length === 0 ? (
          <p className="text-base">No hay graffitis.</p>
        ) : (
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-3">
            {list.slice(0, shown).map((p) => {
              const on = picked.has(p.id);
              const colors = [...new Set(p.strokes.map((k) => k.color))].slice(0, 6);
              return (
                <li key={p.id} className={cn("flex flex-col gap-2 rounded-lg border-[3px] border-ink bg-card p-2 text-card-foreground", on && "outline outline-4 outline-primary")}>
                  <label className="cursor-pointer">
                    <input
                      type="checkbox"
                      className="sr-only"
                      checked={on}
                      onChange={() =>
                        setPicked((cur) => {
                          const next = new Set(cur);
                          if (next.has(p.id)) next.delete(p.id);
                          else next.add(p.id);
                          return next;
                        })
                      }
                    />
                    <span className="sr-only">Seleccionar</span>
                    <PiecePreview piece={p} />
                  </label>
                  <div className="flex items-center gap-2">
                    <ParkDot x={p.x} y={p.y} />
                    <div className="flex min-w-0 flex-col text-sm leading-tight">
                      <span>{fmtDate(p.at)}</span>
                      <span className="flex items-center gap-1 text-muted-foreground">
                        {colors.map((c) => (
                          <span key={c} className="inline-block size-3 rounded-sm border border-ink" style={{ background: c }} aria-hidden="true" />
                        ))}
                        {p.strokes.length} {p.strokes.length === 1 ? "trazo" : "trazos"}
                      </span>
                      <span className="text-muted-foreground">
                        Autor <code>{p.author.slice(0, 8)}</code> · {byAuthor.get(p.author) ?? 0} trazos
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <PixelButton tone="paper" className="px-2 py-1.5 text-[11px]" onClick={() => setAuthor(p.author)}>
                      Del autor
                    </PixelButton>
                    <Sure id={p.id} label="Borrar" ids={p.strokes.map((k) => k.id)} />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {list.length > shown ? (
          <PixelButton tone="paper" className="self-center" onClick={() => setShown((n) => n + PAGE)}>
            Ver más ({list.length - shown})
          </PixelButton>
        ) : null}
      </div>
    </main>
  );
}
