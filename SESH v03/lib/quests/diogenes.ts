import { PARK } from "../skate/maps/villa-luro";
import { GRIND_LINES, SPAWN, heightAt, isBlocked } from "../skate/world";

/**
 * Diógenes: the only human in the park, a splinter of the skater plague. He sleeps somewhere new every
 * day (Buenos Aires time): a flat spot at street level, clear of the bowls, the obstacles, the rails and
 * the other regulars. Every day he has a different line from the history of thought for whoever comes
 * close. Same spot and same line for everyone on the same day (it comes from the date, not the server).
 */

export interface Quote {
  text: string;
  author: string;
  /** When: a year, or "c. 350 a. C." */
  year: string;
}

export const QUOTES: readonly Quote[] = [
  { text: "Correte, que me tapás el sol.", author: "Diógenes de Sinope, a Alejandro Magno", year: "c. 336 a. C." },
  { text: "Busco un hombre.", author: "Diógenes de Sinope, con su lámpara a pleno día", year: "c. 350 a. C." },
  { text: "Soy ciudadano del mundo.", author: "Diógenes de Sinope", year: "c. 350 a. C." },
  { text: "Un chico me ganó en sencillez.", author: "Diógenes de Sinope, al tirar su cuenco", year: "c. 350 a. C." },
  { text: "Les muevo la cola a los que me dan algo, les ladro a los que no, y a los sinvergüenzas los muerdo.", author: "Diógenes de Sinope", year: "c. 340 a. C." },
  { text: "Solo sé que no sé nada.", author: "Sócrates", year: "c. 399 a. C." },
  { text: "Una vida sin examen no merece ser vivida.", author: "Sócrates, en la Apología de Platón", year: "399 a. C." },
  { text: "Conócete a ti mismo.", author: "Inscripción del templo de Apolo en Delfos", year: "s. VI a. C." },
  { text: "Nadie se baña dos veces en el mismo río.", author: "Heráclito de Éfeso", year: "c. 500 a. C." },
  { text: "El carácter de un hombre es su destino.", author: "Heráclito de Éfeso", year: "c. 500 a. C." },
  { text: "El sol es nuevo cada día.", author: "Heráclito de Éfeso", year: "c. 500 a. C." },
  { text: "El hombre es la medida de todas las cosas.", author: "Protágoras", year: "c. 450 a. C." },
  { text: "Una golondrina no hace verano.", author: "Aristóteles, Ética a Nicómaco", year: "c. 340 a. C." },
  { text: "El hombre es por naturaleza un animal político.", author: "Aristóteles, Política", year: "c. 330 a. C." },
  { text: "La muerte no es nada para nosotros: mientras somos, ella no es; y cuando ella es, ya no somos.", author: "Epicuro, Carta a Meneceo", year: "c. 300 a. C." },
  { text: "Dadme un punto de apoyo y moveré el mundo.", author: "Arquímedes de Siracusa", year: "c. 250 a. C." },
  { text: "Cada uno es artífice de su propia fortuna.", author: "Apio Claudio el Ciego", year: "c. 300 a. C." },
  { text: "Un viaje de mil leguas empieza con un paso.", author: "Lao Tse, Tao Te King", year: "c. 400 a. C." },
  { text: "Saber que sabés lo que sabés, y que no sabés lo que no sabés: eso es saber.", author: "Confucio, Analectas", year: "c. 500 a. C." },
  { text: "Todo lo que somos es el resultado de lo que hemos pensado.", author: "Dhammapada, enseñanzas de Buda", year: "c. 250 a. C." },
  { text: "Aprovechá el día, y confiá lo menos posible en el mañana.", author: "Horacio, Odas", year: "23 a. C." },
  { text: "No es pobre el que tiene poco, sino el que desea más.", author: "Séneca, Cartas a Lucilio", year: "c. 64" },
  { text: "No es que tengamos poco tiempo, es que perdemos mucho.", author: "Séneca, Sobre la brevedad de la vida", year: "c. 49" },
  { text: "No nos perturban las cosas, sino las opiniones que tenemos de las cosas.", author: "Epicteto, Enquiridión", year: "c. 125" },
  { text: "Lo que impide la acción hace avanzar la acción. Lo que se interpone en el camino se vuelve el camino.", author: "Marco Aurelio, Meditaciones", year: "c. 170" },
  { text: "Pienso, luego existo.", author: "René Descartes, Discurso del método", year: "1637" },
  { text: "El hombre es un lobo para el hombre.", author: "Thomas Hobbes, De Cive", year: "1642" },
  { text: "El hombre no es más que una caña, la más débil de la naturaleza; pero es una caña que piensa.", author: "Blaise Pascal, Pensamientos", year: "1670" },
  { text: "El corazón tiene razones que la razón no conoce.", author: "Blaise Pascal, Pensamientos", year: "1670" },
  { text: "No reír, no llorar, no detestar, sino entender.", author: "Baruch Spinoza, Tratado político", year: "1677" },
  { text: "Hay que cultivar nuestro jardín.", author: "Voltaire, Cándido", year: "1759" },
  { text: "El hombre nace libre, y en todas partes está encadenado.", author: "Jean-Jacques Rousseau, El contrato social", year: "1762" },
  { text: "Atrevete a saber.", author: "Immanuel Kant, ¿Qué es la Ilustración?", year: "1784" },
  { text: "La vida solo se entiende mirando para atrás, pero hay que vivirla mirando para adelante.", author: "Søren Kierkegaard, Diarios", year: "1843" },
  { text: "Todo lo sólido se desvanece en el aire.", author: "Karl Marx y Friedrich Engels, Manifiesto comunista", year: "1848" },
  { text: "Hay que llevar un caos adentro para poder dar a luz una estrella que baila.", author: "Friedrich Nietzsche, Así habló Zaratustra", year: "1883" },
  { text: "Lo que no me mata me hace más fuerte.", author: "Friedrich Nietzsche, Crepúsculo de los ídolos", year: "1888" },
  { text: "Sin música, la vida sería un error.", author: "Friedrich Nietzsche, Crepúsculo de los ídolos", year: "1888" },
  { text: "El que tiene un porqué para vivir soporta casi cualquier cómo.", author: "Friedrich Nietzsche, Crepúsculo de los ídolos", year: "1888" },
  { text: "Caminante, no hay camino: se hace camino al andar.", author: "Antonio Machado, Proverbios y cantares", year: "1912" },
  { text: "Yo soy yo y mi circunstancia.", author: "José Ortega y Gasset, Meditaciones del Quijote", year: "1914" },
  { text: "De lo que no se puede hablar, hay que callar.", author: "Ludwig Wittgenstein, Tractatus", year: "1921" },
  { text: "Los límites de mi lenguaje son los límites de mi mundo.", author: "Ludwig Wittgenstein, Tractatus", year: "1921" },
  { text: "Hay que imaginarse a Sísifo feliz.", author: "Albert Camus, El mito de Sísifo", year: "1942" },
  { text: "Lo esencial es invisible a los ojos.", author: "Antoine de Saint-Exupéry, El principito", year: "1943" },
  { text: "El infierno son los otros.", author: "Jean-Paul Sartre, A puerta cerrada", year: "1944" },
  { text: "El hombre está condenado a ser libre.", author: "Jean-Paul Sartre, El existencialismo es un humanismo", year: "1946" },
  { text: "El tiempo es la sustancia de que estoy hecho.", author: "Jorge Luis Borges, Nueva refutación del tiempo", year: "1947" },
  { text: "En lo más hondo del invierno aprendí, por fin, que había en mí un verano invencible.", author: "Albert Camus, Regreso a Tipasa", year: "1952" },
  { text: "Y sin embargo, se mueve.", author: "Galileo Galilei, según la leyenda", year: "1633" },
  { text: "Ser o no ser: esa es la cuestión.", author: "William Shakespeare, Hamlet", year: "1603" },
  { text: "Hay más cosas en el cielo y en la tierra, Horacio, de las que sueña tu filosofía.", author: "William Shakespeare, Hamlet", year: "1603" },
  { text: "El que lee mucho y anda mucho, ve mucho y sabe mucho.", author: "Miguel de Cervantes, Don Quijote", year: "1615" },
  { text: "Toda la vida es sueño, y los sueños, sueños son.", author: "Pedro Calderón de la Barca, La vida es sueño", year: "1635" },
];

const AR_OFFSET_MS = 3 * 3_600_000;
const DAY_MS = 86_400_000;

/** Days since 1970 in Buenos Aires (a new one at midnight there). */
export function dayNumber(now = Date.now()): number {
  return Math.floor((now - AR_OFFSET_MS) / DAY_MS);
}

/** A number from the day that jumps around (so tomorrow's spot isn't next to today's). */
function hash(n: number): number {
  let h = (n ^ 0x9e3779b9) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

/** Every quote once before any repeats: the day picks its place in a shuffled round of them. */
export function quoteOf(day: number): Quote {
  const n = QUOTES.length;
  const round = Math.floor(day / n);
  const order = QUOTES.map((_, i) => i).sort((a, b) => hash(round * 1000 + a) - hash(round * 1000 + b));
  return QUOTES[order[((day % n) + n) % n]!]!;
}

type Pt = { x: number; y: number };
function inPolygon(poly: readonly Pt[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** Room he needs all round: flat street level this far out. */
const CLEAR_R = 18;
/** How far from any rail, ledge or coping. */
const LINE_CLEAR = 25;
/** How far from the other regulars and from where everyone starts. */
const PEOPLE_CLEAR = 40;

let cached: Pt[] | null = null;

/** Where he may sleep: flat street-level spots in the park, clear of everything that's ridden. */
export function diogenesSpots(others: readonly Pt[]): readonly Pt[] {
  if (cached) return cached;
  const spots: Pt[] = [];
  const xs = PARK.map((p) => p.x);
  const ys = PARK.map((p) => p.y);
  const lineDist = (l: (typeof GRIND_LINES)[number], x: number, y: number) => {
    const t = Math.max(0, Math.min(l.length, (x - l.ax) * l.dx + (y - l.ay) * l.dy));
    return Math.hypot(l.ax + l.dx * t - x, l.ay + l.dy * t - y);
  };
  for (let x = Math.min(...xs); x <= Math.max(...xs); x += 10) {
    for (let y = Math.min(...ys); y <= Math.max(...ys); y += 10) {
      if (!inPolygon(PARK, x, y) || Math.abs(heightAt(x, y)) > 0.05) continue;
      let flat = true;
      for (let a = 0; a < 8 && flat; a++) {
        for (const r of [6, 12, CLEAR_R]) {
          const px = x + Math.cos((a * Math.PI) / 4) * r;
          const py = y + Math.sin((a * Math.PI) / 4) * r;
          if (!inPolygon(PARK, px, py) || Math.abs(heightAt(px, py)) > 0.05) {
            flat = false;
            break;
          }
        }
      }
      if (!flat || isBlocked(x, y, x, y, 1, 6)) continue;
      if (GRIND_LINES.some((l) => lineDist(l, x, y) < LINE_CLEAR)) continue;
      if ([...others, SPAWN].some((o) => Math.hypot(o.x - x, o.y - y) < PEOPLE_CLEAR)) continue;
      spots.push({ x, y });
    }
  }
  cached = spots;
  return spots;
}

/** Where he is today, which way he faces, and what he has to say. */
export function diogenesToday(others: readonly Pt[], now = Date.now()): { day: number; x: number; y: number; heading: number; quote: Quote } {
  const day = dayNumber(now);
  const spots = diogenesSpots(others);
  const h = hash(day);
  const spot = spots[h % Math.max(1, spots.length)] ?? { x: SPAWN.x - 60, y: SPAWN.y };
  return { day, x: spot.x, y: spot.y, heading: ((h >>> 8) % 628) / 100, quote: quoteOf(day) };
}
