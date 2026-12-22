"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { monthName } from "@/lib/legacy/champion";
import { podiums } from "@/lib/legacy/podiums";
import type { Podium } from "@/lib/legacy/types";
import { POLAROID_H, POLAROID_W, PodiumCamera } from "@/lib/skate/render3d/podium-photo";
import { cn } from "@/lib/utils";
import { CloseButton } from "./ui/close-button";

/** The gallery of monthly podiums, opened from the little Polaroids on the fence by the entrance. */
export function PodiumGallery() {
  const open = useSyncExternalStore(podiums.subscribe, () => podiums.get().open, () => false);
  return open ? <Gallery /> : null;
}

const ARROW =
  "flex size-11 shrink-0 items-center justify-center rounded-full border-[3px] border-ink bg-[#f6f4ea] text-ink shadow-[2px_2px_0_0_var(--ink)] active:scale-95 disabled:opacity-30 focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-trim";

/** One month's Polaroid at a time, the newest first: swipe, the arrows or the keys go to the older ones. */
function Gallery() {
  const { data, failed } = useSyncExternalStore(podiums.subscribe, podiums.get, podiums.get);
  const [camera, setCamera] = useState<PodiumCamera | null>(null);
  const [at, setAt] = useState(0);
  const row = useRef<HTMLDivElement>(null);
  const close = () => podiums.close();

  useEffect(() => {
    const c = new PodiumCamera();
    setCamera(c);
    return () => c.dispose();
  }, []);

  const list = data?.podiums ?? [];
  // Before any month has closed: the empty podium of the one being played.
  const waiting = !!data && list.length === 0;
  const shown: Podium[] = waiting ? [{ month: data.next.month, top: [] }] : list;
  const go = (to: number) => {
    const el = row.current;
    if (el) el.scrollTo({ left: Math.max(0, Math.min(shown.length - 1, to)) * el.clientWidth, behavior: "smooth" });
  };

  const latest = useRef({ go, at });
  latest.current = { go, at };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") podiums.close();
      else if (event.key === "ArrowLeft" || event.code === "KeyA") latest.current.go(latest.current.at - 1);
      else if (event.key === "ArrowRight" || event.code === "KeyD") latest.current.go(latest.current.at + 1);
      else return;
      event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  return (
    <div data-pad-menu role="dialog" aria-modal="true" aria-labelledby="podium-title" className="pointer-events-auto fixed inset-0 z-40 flex flex-col items-center bg-ink/80 pb-[max(1rem,env(safe-area-inset-bottom))] pt-[max(1rem,env(safe-area-inset-top))]">
      <div className="flex w-full max-w-lg shrink-0 items-center justify-between gap-3 px-4 short:pointer-events-none short:absolute short:z-10 short:max-w-none short:px-6 short:[&>*]:pointer-events-auto">
        <h2 id="podium-title" className="font-display text-lg uppercase leading-none text-white">
          Podios del mes
        </h2>
        <CloseButton onClick={close} />
      </div>

      {data ? (
        <div
          ref={row}
          className="flex min-h-0 w-full flex-1 snap-x snap-mandatory overflow-x-auto overflow-y-hidden overscroll-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          onScroll={(e) => setAt(Math.round(e.currentTarget.scrollLeft / Math.max(1, e.currentTarget.clientWidth)))}
        >
          {shown.map((podium, i) => (
            <div key={podium.month} className="flex h-full w-full shrink-0 snap-center items-center justify-center p-5 short:p-2 [container-type:size]" onClick={(e) => e.target === e.currentTarget && close()}>
              <Polaroid podium={podium} camera={camera} wanted={Math.abs(i - at) <= 1} tilt={[-1.5, 1.2, -0.6][i % 3]!} />
            </div>
          ))}
        </div>
      ) : (
        <p className="flex flex-1 items-center px-6 text-center text-base text-white/80">{failed ? "No se pudieron cargar las polaroids. Probá de nuevo en un rato." : "Buscando las polaroids…"}</p>
      )}

      {waiting ? (
        <p className="shrink-0 px-6 text-center text-base leading-snug text-white short:absolute short:bottom-4 short:left-2 short:max-w-[14rem] short:text-left">
          Todavía no hay podio. El primero sale el {new Date(data.next.endsAt).toLocaleDateString("es-AR", { day: "numeric", month: "long", timeZone: "America/Argentina/Buenos_Aires" })}, con el top 3 del mes.
        </p>
      ) : shown.length > 1 ? (
        <div className="flex shrink-0 items-center gap-5 short:absolute short:bottom-4 short:right-6 short:gap-3">
          <button type="button" className={ARROW} onClick={() => go(at - 1)} disabled={at === 0} aria-label="Más nueva">
            <ChevronLeft className="size-6" aria-hidden="true" />
          </button>
          <span className="min-w-16 text-center font-display text-sm text-white" aria-live="polite">
            {at + 1} de {shown.length}
          </span>
          <button type="button" className={ARROW} onClick={() => go(at + 1)} disabled={at >= shown.length - 1} aria-label="Más vieja">
            <ChevronRight className="size-6" aria-hidden="true" />
          </button>
        </div>
      ) : null}
    </div>
  );
}

/** `wanted`: on screen or next to it (only then it's drawn). */
function Polaroid({ podium, camera, wanted, tilt }: { podium: Podium; camera: PodiumCamera | null; wanted: boolean; tilt: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [done, setDone] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!camera || !wanted || done) return;
    let on = true;
    void (async () => {
      const shot = await camera.take(podium, podium.top.length ? await podiums.boardsOf(podium.month) : {});
      if (!on || !shot || !canvas.current) return;
      canvas.current.getContext("2d")?.drawImage(shot, 0, 0);
      setDone(true);
    })().catch((error: unknown) => {
      console.error("[podium]", error);
      if (on) setFailed(true);
    });
    return () => {
      on = false;
    };
  }, [camera, wanted, done, podium]);
  const who = [...podium.top].sort((a, b) => a.place - b.place).map((e) => `${e.place}º ${e.name}`);
  return (
    <div
      className="relative bg-[#fbf7ef] shadow-[3px_4px_3px_rgba(0,0,0,0.55)]"
      style={{ aspectRatio: `${POLAROID_W} / ${POLAROID_H}`, width: `min(100cqw, ${(POLAROID_W / POLAROID_H) * 100}cqh, 32rem)`, transform: `rotate(${tilt}deg)` }}
    >
      <canvas ref={canvas} width={POLAROID_W} height={POLAROID_H} role="img" aria-label={`Podio de ${monthName(podium.month)}${who.length ? `: ${who.join(", ")}` : ""}`} className={cn("size-full transition-opacity duration-500", done ? "opacity-100" : "opacity-0")} />
      {done ? null : <p className="absolute inset-0 flex items-center justify-center text-base text-[#5d5d5d]">{failed ? "No se pudo revelar." : "Revelando…"}</p>}
    </div>
  );
}
