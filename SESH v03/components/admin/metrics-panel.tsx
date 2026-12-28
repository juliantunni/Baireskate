"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { MetricsSummary, MetricsTutorial } from "@/lib/server/metrics";
import { QUEST_BY_ID } from "@/lib/quests/quests";
import { TUTORIAL, TUTOR_NAME } from "@/lib/quests/tutorial";
import { cn } from "@/lib/utils";
import { GbcPanel, PixelButton } from "@/components/sesh/ui/pixel";
import { METRICS_OFF_KEY } from "@/lib/metrics-off";
import { OUTFIT_ITEMS } from "@/lib/outfit/catalog";

const ENVS = [
  { id: "production", label: "Producción" },
  { id: "preview", label: "Preview" },
  { id: "development", label: "Local" },
] as const;

const pct = (part: number | null, whole: number) => (part === null ? "—" : whole === 0 ? "0%" : `${Math.round((part / whole) * 100)}%`);

/** Anonymous play numbers: players per day, new players, and who comes back (day 1, day 7). */
export function MetricsPanel({ onLoggedOut }: { onLoggedOut: () => void }) {
  const [env, setEnv] = useState<string>("production");
  const [data, setData] = useState<MetricsSummary | null | "none">(null);
  const [error, setError] = useState(false);
  // A device that opens /admin is the team's: its play doesn't count (it can be switched back on).
  const [counted, setCounted] = useState(false);
  useEffect(() => {
    try {
      if (localStorage.getItem(`${METRICS_OFF_KEY}-seen`) !== "1") {
        localStorage.setItem(METRICS_OFF_KEY, "1");
        localStorage.setItem(`${METRICS_OFF_KEY}-seen`, "1");
      }
      setCounted(localStorage.getItem(METRICS_OFF_KEY) !== "1");
    } catch {
      // No storage: nothing to switch.
    }
  }, []);
  const toggleCounted = () => {
    try {
      if (counted) localStorage.setItem(METRICS_OFF_KEY, "1");
      else localStorage.removeItem(METRICS_OFF_KEY);
      setCounted(!counted);
    } catch {
      // No storage.
    }
  };
  const loggedOut = useRef(onLoggedOut);
  loggedOut.current = onLoggedOut;

  const load = useCallback(async () => {
    setData(null);
    setError(false);
    try {
      const res = await fetch(`/api/metrics?env=${env}`, { cache: "no-store" });
      if (res.status === 401) return loggedOut.current();
      if (!res.ok) throw new Error();
      const body = (await res.json()) as { summary: MetricsSummary | null };
      setData(body.summary ?? "none");
    } catch {
      setError(true);
    }
  }, [env]);

  useEffect(() => {
    void load();
  }, [load]);

  const th = "px-2 py-1 text-left font-display text-[11px] uppercase leading-none text-muted-foreground";
  const td = "px-2 py-1 tabular-nums";
  return (
    <GbcPanel className="flex flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-display text-xl uppercase leading-none">Métricas</h2>
        <span className="flex-1" />
        {ENVS.map((e) => (
          <PixelButton key={e.id} tone={env === e.id ? "accent" : "paper"} className="px-2.5 py-1.5 text-[12px]" onClick={() => setEnv(e.id)}>
            {e.label}
          </PixelButton>
        ))}
        <PixelButton tone="paper" className="px-2.5 py-1.5 text-[12px]" onClick={() => void load()}>
          Recargar
        </PixelButton>
      </div>
      <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        {counted ? "Lo que jugás en este dispositivo se cuenta en las métricas." : "Este dispositivo no se cuenta en las métricas (es del equipo)."}
        <PixelButton tone="paper" className="px-2.5 py-1.5 text-[12px]" onClick={toggleCounted}>
          {counted ? "No contar este dispositivo" : "Contarlo"}
        </PixelButton>
      </p>
      {error ? <p className="text-sm text-primary">No se pudieron cargar las métricas.</p> : null}
      {data === null && !error ? <p className="text-sm text-muted-foreground">Cargando…</p> : null}
      {data === "none" ? <p className="text-sm text-muted-foreground">Sin base de datos (falta DATABASE_URL): no hay métricas.</p> : null}
      {data && data !== "none" ? (
        <>
          <p className="text-base">
            Total: <b>{data.totals.players}</b> jugadores, <b>{data.totals.skaters}</b> entraron al park, <b>{data.totals.quests}</b> quests,{" "}
            <b>{data.totals.clips}</b> clips grabados, <b>{data.totals.shares}</b> clips y <b>{data.totals.photoShares}</b> fotos compartidos o bajados (cada uno una vez por acción).
          </p>
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="overflow-x-auto">
              <h3 className="mb-1 font-display text-[13px] uppercase">Por día (últimos 14)</h3>
              <table className="w-full text-sm">
                <thead>
                  <tr>
                    <th className={th}>Día</th>
                    <th className={th}>Entraron</th>
                    <th className={th} title="Jugadores a los que el juego les terminó de cargar (los que fallaron) · mediana de segundos">Cargó</th>
                    <th className={th} title="Tocaron Patinar en la portada">Tocó</th>
                    <th className={th}>Patinaron</th>
                    <th className={th}>Nuevos</th>
                    <th className={th}>Quests</th>
                    <th className={th}>Clips</th>
                    <th className={th} title="Clips compartidos o bajados, cada uno una vez por acción">Compartidos</th>
                    <th className={th} title="Fotos compartidas o bajadas, cada una una vez por acción">Fotos</th>
                    <th className={th} title="Mediana de minutos patinando por sesión (cantidad de sesiones)">Sesión</th>
                  </tr>
                </thead>
                <tbody>
                  {data.days.map((d) => (
                    <tr key={d.day} className={cn(d.visitors === 0 && "text-muted-foreground")}>
                      <td className={td}>{d.day.slice(5)}</td>
                      <td className={td}>{d.visitors}</td>
                      <td className={td}>
                        {d.loaded}
                        {d.loadFailed ? <span className="text-primary"> ({d.loadFailed} ✗)</span> : null}
                        {d.loadSec === null ? null : <span className="text-muted-foreground"> · {d.loadSec}s</span>}
                      </td>
                      <td className={td}>{d.tapped}</td>
                      <td className={td}>{d.skaters}</td>
                      <td className={td}>{d.newPlayers}</td>
                      <td className={td}>{d.quests}</td>
                      <td className={td}>{d.clips}</td>
                      <td className={td}>{d.shares}</td>
                      <td className={td}>{d.photoShares}</td>
                      <td className={td}>{d.sessionMin === null ? "—" : `${d.sessionMin} min (${d.sessions})`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="overflow-x-auto">
              <h3 className="mb-1 font-display text-[13px] uppercase">Vuelven (por día en que llegaron)</h3>
              {data.cohorts.length === 0 ? (
                <p className="text-sm text-muted-foreground">Todavía no hay jugadores nuevos.</p>
              ) : (
                <table className="w-full text-sm">
                  <thead>
                    <tr>
                      <th className={th}>Llegaron</th>
                      <th className={th}>Jugadores</th>
                      <th className={th}>Día 1</th>
                      <th className={th}>Día 7</th>
                      <th className={th}>Volvieron</th>
                      <th className={th}>Patinaron</th>
                      <th className={th}>Día 1</th>
                      <th className={th}>Día 7</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.cohorts.map((c) => (
                      <tr key={c.day}>
                        <td className={td}>{c.day.slice(5)}</td>
                        <td className={td}>{c.players}</td>
                        <td className={td}>{pct(c.d1, c.players)}</td>
                        <td className={td}>{pct(c.d7, c.players)}</td>
                        <td className={td}>{pct(c.back, c.players)}</td>
                        <td className={td}>{c.skaters}</td>
                        <td className={td}>{pct(c.skD1, c.skaters)}</td>
                        <td className={td}>{pct(c.skD7, c.skaters)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <p className="mt-1 text-[12px] text-muted-foreground">Día 1 / Día 7: qué parte volvió a abrir el juego al día siguiente / a la semana. Volvieron: en cualquier momento, 6 horas o más después de la primera vez (seguir de largo a la medianoche no cuenta). Las tres últimas columnas, solo de los que patinaron ese primer día. “—”: todavía no pasó ese tiempo.</p>
              {data.seshes.length ? (
                <p className="mt-2 text-sm">
                  <strong>Seshes:</strong> {data.seshes.map((s) => `${s.start.slice(5)} h: ${s.players} jugadores (${s.back} que ya habían venido, ${s.skaters} patinaron)`).join(" · ")}
                </p>
              ) : null}
            </div>
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="overflow-x-auto">
              <h3 className="mb-1 font-display text-[13px] uppercase">Ganchos diarios (últimos 14)</h3>
              <table className="w-full text-sm">
                <thead>
                  <tr>
                    <th className={th}>Día</th>
                    <th className={th} title="Hablaron con Diógenes y cobraron el día">Diógenes</th>
                    <th className={th} title="La racha más larga entre los que cobraron ese día">Racha máx.</th>
                    <th className={th} title="Retos del día cumplidos: fácil / medio / difícil">Retos F/M/D</th>
                    <th className={th} title="Entraron con Google desde el juego (cuántos traían monedas de invitado)">Logins</th>
                    <th className={th} title="Invitaciones: links mandados / abiertos por alguien sin cuenta / cuentas nuevas que llegaron por una / cobradas">Invitaciones</th>
                    <th className={th} title="Compras en la sección Esta semana, y monedas gastadas ahí">Shop semanal</th>
                  </tr>
                </thead>
                <tbody>
                  {data.engagement.map((e) => {
                    const empty = e.daily + e.retos[0] + e.retos[1] + e.retos[2] + e.logins + e.weeklyBuys + e.invites[0] + e.invites[1] === 0;
                    return (
                      <tr key={e.day} className={cn(empty && "text-muted-foreground")}>
                        <td className={td}>{e.day.slice(5)}</td>
                        <td className={td}>{e.daily}</td>
                        <td className={td}>{e.topStreak || "—"}</td>
                        <td className={td}>{e.retos.join(" / ")}</td>
                        <td className={td}>{e.logins ? `${e.logins} (${e.loginsWithCoins} con $)` : 0}</td>
                        <td className={td}>{e.invites.join(" / ")}</td>
                        <td className={td}>{e.weeklyBuys ? `${e.weeklyBuys} · $${e.weeklyCoins}` : 0}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="overflow-x-auto">
              <h3 className="mb-1 font-display text-[13px] uppercase">Lo más comprado de Esta semana (14 días)</h3>
              {data.weeklyItems.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nadie compró en la sección semanal todavía.</p>
              ) : (
                <table className="w-full text-sm">
                  <thead>
                    <tr>
                      <th className={th}>Prenda</th>
                      <th className={th}>Compras</th>
                      <th className={th}>Monedas</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.weeklyItems.map((w) => (
                      <tr key={w.id}>
                        <td className={td}>{OUTFIT_ITEMS.find((o) => o.id === w.id)?.name ?? w.id}</td>
                        <td className={td}>{w.buys}</td>
                        <td className={td}>${w.coins}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <h3 className="mb-1 mt-4 font-display text-[13px] uppercase">Origen (nuevos, últimos 14)</h3>
              {(data.origins ?? []).length === 0 ? (
                <p className="text-sm text-muted-foreground">Todavía no hay jugadores nuevos.</p>
              ) : (
                <table className="w-full text-sm">
                  <thead>
                    <tr>
                      <th className={th} title="El ?src= del link por el que llegaron la primera vez (directo: sin)">Origen</th>
                      <th className={th}>Visitantes</th>
                      <th className={th}>Patinaron</th>
                      <th className={th} title="Volvieron al día siguiente (de los que ya pasó un día)">Día 1</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.origins.map((o) => (
                      <tr key={o.src}>
                        <td className={td}>{o.src}</td>
                        <td className={td}>{o.players}</td>
                        <td className={td}>{o.skaters}</td>
                        <td className={td}>{o.d1Of ? pct(o.d1, o.d1Of) : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <h3 className="mb-1 mt-4 font-display text-[13px] uppercase">Tutorial (personas, últimos 14)</h3>
              <TutorialFunnel data={data.tutorial} th={th} td={td} />
              <h3 className="mb-1 mt-4 font-display text-[13px] uppercase">Combos y caídas (últimos 14)</h3>
              <table className="w-full text-sm">
                <thead>
                  <tr>
                    <th className={th}>Día</th>
                    <th className={th}>Sesiones</th>
                    <th className={th}>Combos</th>
                    <th className={th}>Caídas</th>
                    <th className={th} title="De todos los puntos hechos, qué parte se perdió en caídas">Perdido</th>
                    <th className={th} title="Mediana del mejor combo de cada sesión">Mejor combo</th>
                    <th className={th} title="Mediana de monedas ganadas por sesión, por cualquier motivo">Monedas</th>
                  </tr>
                </thead>
                <tbody>
                  {data.play.map((p) => (
                    <tr key={p.day} className={cn(p.sessions === 0 && "text-muted-foreground")}>
                      <td className={td}>{p.day.slice(5)}</td>
                      <td className={td}>{p.sessions}</td>
                      <td className={td}>{p.combos}</td>
                      <td className={td}>{p.falls}</td>
                      <td className={td}>{p.lostShare === null ? "—" : pct(p.lostShare, 1)}</td>
                      <td className={td}>{p.sessions ? p.best.toLocaleString("es-AR") : "—"}</td>
                      <td className={td}>{p.sessions ? `$${p.coins}` : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-1 text-[12px] text-muted-foreground">Combos y caídas cuentan desde el 23/12. Lo semanal cuenta desde que se agregaron estas métricas (21/12); los días anteriores salen en 0.</p>
            </div>
          </div>
        </>
      ) : null}
    </GbcPanel>
  );
}

/**
 * Where people leave the tutorial: of those who skated in those days, how many got to each step (different players, each step once per
 * browser), in the tutorial's order: talked to each regular, Christian's offer, each quest taken, each of its objectives, done.
 */
function TutorialFunnel({ data, th, td }: { data: MetricsTutorial | undefined; th: string; td: string }) {
  if (!data) return <p className="text-sm text-muted-foreground">Sin datos.</p>;
  const find = (step: string, f: Partial<Record<"npc" | "quest" | "id" | "yes", string>>) =>
    data.steps.find((r) => r.step === step && Object.entries(f).every(([k, v]) => r[k as "npc"] === v))?.players ?? 0;
  const done = (quest: string) => data.done.find((d) => d.quest === quest)?.players ?? 0;
  const rows: { label: string; players: number; indent?: number }[] = [{ label: "Patinaron", players: data.skaters }];
  for (const t of TUTORIAL) {
    rows.push({ label: `Habló con ${TUTOR_NAME[t.npc] ?? t.npc}`, players: find("talk", { npc: t.npc }) });
    if (t.npc === "christian") {
      rows.push({ label: "Le dijo que sí a los tips", players: find("tips", { yes: "1" }), indent: 1 });
      rows.push({ label: "Le dijo que no", players: find("tips", { yes: "0" }), indent: 1 });
    }
    for (const q of t.quests) {
      const def = QUEST_BY_ID.get(q);
      rows.push({ label: `Aceptó ${def?.name ?? q}`, players: find("accept", { quest: q }), indent: 1 });
      for (const o of def?.objectives ?? []) rows.push({ label: o.label, players: find("objective", { quest: q, id: o.id }), indent: 2 });
      rows.push({ label: `Terminó ${def?.name ?? q}`, players: done(q), indent: 1 });
    }
  }
  return (
    <table className="w-full text-sm">
      <thead>
        <tr>
          <th className={th}>Paso</th>
          <th className={th}>Personas</th>
          <th className={th} title="De los que patinaron">%</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i}>
            <td className={td} style={{ paddingLeft: `${0.5 + (r.indent ?? 0)}rem` }}>
              {r.label}
            </td>
            <td className={td}>{r.players}</td>
            <td className={td}>{pct(r.players, data.skaters)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
