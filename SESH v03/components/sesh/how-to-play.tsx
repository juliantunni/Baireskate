"use client";

import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { TrickTable } from "./controls-help";
import { GyroToggle } from "./gyro-toggle";
import { GbcPanel, PanelTitle } from "./ui/pixel";

interface Slide {
  title: string;
  body: ReactNode;
}

/** On a touch screen: only the touch controls (no keys, no mouse). */
const Touch = createContext(false);

/** One control: what to press (with its keyboard key, except on touch screens) and what it does. */
function Row({ input, keys, children }: { input: string; keys?: string; children: ReactNode }) {
  const touch = useContext(Touch);
  if (touch) keys = undefined;
  return (
    <li className="flex flex-col gap-0.5">
      <span className="font-display text-[12px] uppercase leading-relaxed">
        {input}
        {keys ? <span className="ml-1 text-muted-foreground">({keys})</span> : null}
      </span>
      <span className="text-sm leading-snug">{children}</span>
    </li>
  );
}

function slides(touch: boolean): readonly Slide[] {
  return ALL_SLIDES.filter((s) => !(touch && s.desktopOnly)).map((s) => ({ ...s, body: touch && s.touchBody ? s.touchBody : s.body }));
}

/** A slide; `desktopOnly` ones (the mouse) aren't shown on touch screens, and `touchBody` replaces the body there. */
const ALL_SLIDES: readonly (Slide & { desktopOnly?: boolean; touchBody?: ReactNode })[] = [
  {
    title: "Moverse",
    body: (
      <ul className="flex flex-col gap-3">
        <Row input="Tocá la zona derecha" keys="W">
          Cada toque empuja. Tocá seguido y rápido para tomar velocidad.
        </Row>
        <Row input="Stick izq. a los lados" keys="A / D">
          Gira.
        </Row>
        <Row input="Stick izq. atrás" keys="S">
          Frena. Si vas rápido, powerslide.
        </Row>
        <Row input="Stick izq. en círculo" keys="C">
          Cambia a switch.
        </Row>
      </ul>
    ),
  },
  {
    title: "Solo con mouse",
    desktopOnly: true,
    body: (
      <ul className="flex flex-col gap-3">
        <Row input="Click derecho">
          Empuja. Clickeá seguido y rápido para tomar velocidad.
        </Row>
        <Row input="Click derecho mantenido + arrastrar">
          Es el stick izquierdo: a los lados gira, hacia atrás frena, hacia adelante salís por el borde, en círculo cambia a switch.
        </Row>
        <Row input="Click izquierdo + arrastrar">
          Es la zona derecha: flips, grabs, grinds y manuals, con los mismos gestos.
        </Row>
        <Row input="Doble click">
          Centra la cámara detrás del skater.
        </Row>
      </ul>
    ),
  },
  {
    title: "Con joystick",
    desktopOnly: true,
    body: (
      <ul className="flex flex-col gap-3">
        <Row input="Sticks">Los mismos gestos que en el celu: el izquierdo gira, frena, sale por el borde y en círculo cambia a switch; el derecho hace trucos, manuals, grabs y grinds.</Row>
        <Row input="A · X · B · Y">Ollie · empujar · hablar · ollie/nollie.</Row>
        <Row input="LB · RB · LT · RT">Grab · grind · manual · nose manual.</Row>
        <Row input="Back · Start · R3 · ↓">Cámara · pausa · centrar cámara · switch.</Row>
        <Row input="Ajustes">Tocá el cartel Joystick (abajo) o Pausa → Joystick para cambiar botones, ejes y la zona muerta.</Row>
      </ul>
    ),
  },
  {
    title: "Trucos",
    body: (
      <div className="flex flex-col gap-3">
        <p className="text-sm leading-snug">Deslizá el dedo en la zona derecha de la pantalla (o arrastrá con click izquierdo) con estos gestos, y soltá:</p>
        <TrickTable />
      </div>
    ),
    touchBody: (
      <div className="flex flex-col gap-3">
        <p className="text-sm leading-snug">Deslizá el dedo en la zona derecha de la pantalla con estos gestos, y soltá:</p>
        <TrickTable />
      </div>
    ),
  },
  {
    title: "En el aire",
    body: (
      <ul className="flex flex-col gap-3">
        <Row input="Stick izq. a los lados" keys="A / D">
          Girás: 180, 360, 540…
        </Row>
        <Row input="Zona der.: deslizá y mantené hacia un lado" keys="F">
          Grab. Cada dirección es uno distinto.
        </Row>
        <Row input="Nollie" keys="Q">
          Con Q (o Y en el joystick) los trucos salen nollie.
        </Row>
      </ul>
    ),
  },
  {
    title: "Manuals",
    body: (
      <ul className="flex flex-col gap-3">
        <Row input="Zona der.: deslizá abajo y mantené" keys="Z">
          Manual, rodando o al aterrizar.
        </Row>
        <Row input="Zona der.: deslizá arriba y mantené" keys="X">
          Nose manual, rodando o al aterrizar.
        </Row>
        <Row input="Soltar flickeando">Salís del manual con un flip.</Row>
        <Row input="Equilibrio">Inclinalo arriba o abajo para no caerte. Soltalo para terminar.</Row>
      </ul>
    ),
  },
  {
    title: "Grinds y slides",
    body: (
      <ul className="flex flex-col gap-3">
        <Row input="Tocá la zona derecha en el aire" keys="Shift / click izq.">
          Al caer sobre un rail o un cantero te enganchás solo y seguís deslizando sin mantener nada. Tocá otra vez para soltarte.
        </Row>
        <Row input="Ángulo de la tabla">Alineada: grind. Cruzada: slide.</Row>
        <Row input="Stick un poco abajo / arriba">De cola (5-0, tailslide) o de nariz (nosegrind, noseslide).</Row>
        <Row input="Tocar o deslizar arriba">Te bajás, o salís saltando con un ollie.</Row>
      </ul>
    ),
  },
  {
    title: "Bowls y quarters",
    body: (
      <ul className="flex flex-col gap-3">
        <Row input="Bajar una transición">Da más velocidad que patear.</Row>
        <Row input="Llegar al borde">Saltás derecho para arriba y volvés a la pared.</Row>
        <Row input="Stick izq. adelante en el borde" keys="W">
          Salís por encima.
        </Row>
        <Row input="Tocá al llegar al borde">En ángulo grindeás el coping. Derecho, stall.</Row>
        <Row input="Stalls">Stick abajo: tail stall. Arriba: nose stall. Izquierda: invert (solo en copings). Derecha: rock and roll. Centro: axle stall.</Row>
      </ul>
    ),
  },
  {
    title: "Los del park",
    body: (
      <ul className="flex flex-col gap-3">
        <Row input="En la entrada">Christian te da misiones para aprender: arrancar, ollies, flips, grinds y combos, y te explica cómo se hace cada cosa. También tiene tablas: comprás y pintás las tuyas.</Row>
        <Row input="Los demás">La Rata, al fondo a la izquierda, te enseña a pintar graffitis; la Mosca, el menú de tu skater; la Paloma, las cámaras.</Row>
        <Row input="Acercate" keys="E">
          Tocá el globo sobre su cabeza (o E, o el botón B del joystick). Cada misión da un premio, una sola vez.
        </Row>
        <Row input="La misión">Arriba a la izquierda ves lo que te falta y el dibujo de cómo mover los sticks. Los aros amarillos en el piso marcan dónde ir.</Row>
      </ul>
    ),
  },
  {
    title: "Duelos",
    body: (
      <ul className="flex flex-col gap-3">
        <Row input="Tocá a otro jugador">O las espadas en la lista de jugadores online: lo desafiás a un duelo.</Row>
        <Row input="Si acepta">Va hasta donde estás, cuenta regresiva y tienen 30 segundos.</Row>
        <Row input="Gana">El que suma más puntos con sus combos. Una caída pierde ese combo, no el duelo.</Row>
      </ul>
    ),
  },
  {
    title: "Competencias",
    body: (
      <ul className="flex flex-col gap-3">
        <Row input="El trofeo">Junto a los jugadores online: elegís carrera, mancha zombi o batalla de combos y a todos les llega la invitación.</Row>
        <Row input="Carrera">Todos a la entrada, cuenta regresiva y dos vueltas al park pasando por los aros en orden. Los rojos están en el aire: pasalos con ollie.</Row>
        <Row input="Mancha zombi">40 segundos. El zombi (nombre en rojo) contagia pasando a un metro. Los que sigan humanos al final ganan 5 de prestigio por cada zombi en juego; cada zombi, 5 por cada humano que contagió él.</Row>
        <Row input="Batalla de combos">Como el duelo, entre todos: 30 segundos, gana el que más suma.</Row>
        <Row input="Prestigio">Ganar una carrera o una batalla suma 10. Cada 50 subís de nivel (se ve junto a tu nombre; solo para cancherear).</Row>
      </ul>
    ),
  },
  {
    title: "Cámara y equilibrio",
    body: (
      <div className="flex flex-col gap-4">
        <ul className="flex flex-col gap-3">
          <Row input="Doble tap en la pantalla" keys="R">
            La cámara vuelve detrás del ratón.
          </Row>
          <Row input="Grinds y stalls">Equilibrá con el stick izq. o inclinando el teléfono. Si perdés el equilibrio en un stall, volvés a bajar a la rampa sin caerte.</Row>
        </ul>
        <GyroToggle />
      </div>
    ),
  },
];

/**
 * How to play, one topic per slide: arrows, dots, swipe or the keyboard's
 * arrow keys to move, Esc to close.
 */
export function HowToPlay({ onClose }: { onClose: () => void }) {
  // Phones and tablets: only the touch controls.
  const [touch] = useState(() => typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches);
  const SLIDES = slides(touch);
  const [index, setIndex] = useState(0);
  const swipeFrom = useRef<number | null>(null);
  const slide = SLIDES[index] ?? SLIDES[0];
  const last = SLIDES.length - 1;
  const go = (next: number) => setIndex(Math.max(0, Math.min(last, next)));

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "ArrowRight") setIndex((i) => Math.min(last, i + 1));
      else if (event.key === "ArrowLeft") setIndex((i) => Math.max(0, i - 1));
      else if (event.key === "Escape") onClose();
      else return;
      event.stopPropagation();
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [last, onClose]);

  if (!slide) return null;

  return (
    <div data-pad-menu className="pointer-events-auto absolute inset-0 z-30 flex items-center justify-center bg-ink/70 p-4">
      <GbcPanel role="dialog" aria-modal="true" aria-labelledby="howto-title" className="flex w-full max-w-sm flex-col gap-4 p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex flex-col gap-1">
            <span className="font-display text-[11px] uppercase text-muted-foreground">
              Cómo jugar · {index + 1}/{SLIDES.length}
            </span>
            <PanelTitle id="howto-title">{slide.title}</PanelTitle>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="flex size-9 shrink-0 items-center justify-center rounded-lg border-[3px] border-ink bg-card focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-trim shadow-[3px_3px_0_0_var(--ink)]"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        <div
          aria-live="polite"
          className="min-h-56 touch-pan-y select-none"
          onPointerDown={(event) => {
            swipeFrom.current = event.clientX;
          }}
          onPointerUp={(event) => {
            if (swipeFrom.current === null) return;
            const dx = event.clientX - swipeFrom.current;
            swipeFrom.current = null;
            if (Math.abs(dx) > 40) go(index + (dx < 0 ? 1 : -1));
          }}
        >
          <Touch.Provider value={touch}>{slide.body}</Touch.Provider>
        </div>

        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => go(index - 1)}
            disabled={index === 0}
            aria-label="Anterior"
            className="flex size-10 items-center justify-center rounded-lg border-[3px] border-ink bg-card shadow-[3px_3px_0_0_var(--ink)] enabled:active:translate-y-0.5 enabled:active:shadow-none disabled:opacity-30"
          >
            <ChevronLeft className="size-5" aria-hidden="true" />
          </button>
          <div className="flex gap-1.5" role="tablist" aria-label="Temas">
            {SLIDES.map((s, i) => (
              <button
                key={s.title}
                type="button"
                role="tab"
                aria-selected={i === index}
                aria-label={s.title}
                onClick={() => go(i)}
                className={cn("size-2.5 rounded-full border-2 border-ink", i === index ? "bg-ink" : "bg-card")}
              />
            ))}
          </div>
          <button
            type="button"
            onClick={() => (index === last ? onClose() : go(index + 1))}
            aria-label={index === last ? "Listo" : "Siguiente"}
            className="flex h-10 min-w-10 items-center justify-center rounded-lg border-[3px] border-ink bg-primary px-2 font-display text-[12px] uppercase shadow-[3px_3px_0_0_var(--ink)] active:translate-x-[3px] active:translate-y-[3px] active:shadow-none"
          >
            {index === last ? "Listo" : <ChevronRight className="size-5" aria-hidden="true" />}
          </button>
        </div>
      </GbcPanel>
    </div>
  );
}
