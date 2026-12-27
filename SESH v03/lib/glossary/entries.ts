import { CRADLE_SPOT, PILETON_ALTO, PIRAMIDE, PRINCIPIANTE } from "../skate/maps/villa-luro";
import { GRIND_LINES, SHELLS } from "../skate/world";
import { BOX } from "../quests/quests";
import type { Mark } from "./marks";

/**
 * The skater's dictionary: what each word of the park means, for whoever has never stepped on a board. One
 * or two short sentences without other jargon, a drawing (components/sesh/glossary-art.tsx, by `id`) and,
 * for the parts of the park, where there's one. Any text shown with <Terms> links these words by itself.
 *
 * These are the ones the game ships with: a moderator adds, changes and takes out words from the game's own
 * editor (components/sesh/glossary-editor.tsx), and that's laid over these (mergeWords).
 */
export interface GlossaryPhoto {
  /** The picture as it's seen, the drawing on it included (lib/server/glossary.ts keeps it). */
  id: string;
  /** The clean picture under the drawing, and the drawing, to go on with it later (only sent to moderators). */
  base?: string;
  marks?: Mark[];
}
export interface GlossaryEntry {
  id: string;
  name: string;
  kind: "park" | "truco" | "jerga";
  /** How it turns up in a text, besides its name (plurals, the local nicknames): whole words. */
  said: readonly string[];
  text: string;
  where?: { x: number; y: number };
  /** In order: more than one is a carousel (the steps of a trick). None: the drawing. */
  photos?: readonly GlossaryPhoto[];
}

/** What a moderator did to a word: `data` in place of the game's own (or a new one), or taken out. */
export interface GlossaryRow {
  id: string;
  data: GlossaryEntry | null;
  removed: boolean;
}

type Pt = { x: number; y: number };
const centre = (poly: readonly Pt[]): Pt => ({ x: poly.reduce((a, p) => a + p.x, 0) / poly.length, y: poly.reduce((a, p) => a + p.y, 0) / poly.length });
const line = (is: (id: string) => boolean): Pt | undefined => {
  const l = GRIND_LINES.find((g) => is(g.id));
  return l && { x: (l.ax + l.bx) / 2, y: (l.ay + l.by) / 2 };
};
const pipe = SHELLS.find((s): s is Extract<(typeof SHELLS)[number], { kind: "pipe" }> => s.kind === "pipe" && !s.bridge);

export const GLOSSARY: readonly GlossaryEntry[] = [
  // --- The park ---
  { id: "bowl", name: "Bowl", kind: "park", said: ["bowl", "bowls", "bowlsito"], text: "Una pileta vacía de paredes curvas. Se patina adentro: bajás por una pared y el envión te sube por la otra.", where: centre(PRINCIPIANTE) },
  { id: "coping", name: "Coping", kind: "park", said: ["coping", "copings"], text: "El borde redondo de arriba de un bowl o una rampa. Ahí se frena o se desliza la tabla.", where: line((id) => id.startsWith("bowl-principiante-coping")) },
  { id: "hubba", name: "Hubba", kind: "park", said: ["hubba", "hubbas"], text: "Un murito inclinado que baja al costado de una escalera o una rampa. Te subís arriba y lo bajás deslizando.", where: line((id) => id === "hubba-bank-l") },
  { id: "barra", name: "Barra o baranda", kind: "park", said: ["barra", "barras", "baranda", "barandas"], text: "Un caño de metal para subirse y deslizar. En el park hay una cuadrada y una circular.", where: line((id) => id === "barra-circular") },
  { id: "cajon", name: "Cajón", kind: "park", said: ["cajón"], text: "Los dos escalones bajitos y anchos. Se suben de un salto y se patina arriba.", where: { x: (BOX.x0 + BOX.x1) / 2, y: (BOX.y0 + BOX.y1) / 2 } },
  { id: "pileton", name: "Piletón", kind: "park", said: ["piletones", "piletón", "piletón alto", "piletón bajo"], text: "Un pozo grande de piso plano, con rampas en los bordes y obstáculos adentro. Hay uno alto y uno bajo.", where: centre(PILETON_ALTO) },
  { id: "piramide", name: "Pirámide", kind: "park", said: ["pirámide", "pirámides"], text: "Una loma con rampas a los costados y la punta plana. Se cruza saltando de una rampa a la otra.", where: centre(PIRAMIDE) },
  { id: "volcan", name: "Volcán", kind: "park", said: ["volcán"], text: "Una rampa redonda alrededor de una columna. Subís y te frenás en el borde de arriba.", where: line((id) => id.startsWith("volcano-rim")) },
  { id: "gradas", name: "Gradas", kind: "park", said: ["gradas"], text: "Los escalones largos contra la reja, para sentarse o para deslizar por el borde.", where: line((id) => id.startsWith("gradas-e-1")) },
  { id: "tubo", name: "Tubo", kind: "park", said: ["tubo", "tubos", "túnel"], text: "Un caño gigante de cemento que se patina por adentro. Con velocidad das la vuelta entera, cabeza abajo.", where: pipe && { x: (pipe.ax + pipe.bx) / 2, y: (pipe.ay + pipe.by) / 2 } },
  { id: "cradle", name: "Cradle", kind: "park", said: ["cradle", "cradles"], text: "Media bola de cemento al fondo del bowl pro. La pared sigue por arriba tuyo y te deja casi cabeza abajo.", where: CRADLE_SPOT },
  { id: "flat", name: "Flat", kind: "park", said: ["flat"], text: "El piso plano, sin rampas ni obstáculos. Donde se aprenden los trucos." },
  // --- What you do ---
  { id: "ollie", name: "Ollie", kind: "truco", said: ["ollie", "ollies"], text: "El salto con la tabla pegada a los pies. Es la base de casi todo lo demás." },
  { id: "flip", name: "Kickflip", kind: "truco", said: ["kickflip", "kickflips", "flip", "flips"], text: "Un ollie en el que la tabla da una vuelta sobre sí misma, como un tornillo, y la agarrás con los pies." },
  { id: "shove", name: "Shove-it", kind: "truco", said: ["shove-it", "shove-its"], text: "La tabla gira media vuelta abajo tuyo, acostada, y vos no girás." },
  { id: "manual", name: "Manual", kind: "truco", said: ["nose manual", "nose manuals", "manual", "manuals", "manuales"], text: "Rodar en equilibrio sobre dos ruedas. Sobre las de atrás es manual; sobre las de adelante, nose manual." },
  { id: "grind", name: "Grind", kind: "truco", said: ["grind", "grinds", "grindeá", "grindear"], text: "Deslizar por un borde o una barra apoyando los fierros de abajo de la tabla (los trucks)." },
  { id: "slide", name: "Slide", kind: "truco", said: ["slide", "slides"], text: "Deslizar por un borde o una barra con la madera de la tabla, cruzada." },
  { id: "stall", name: "Stall", kind: "truco", said: ["stall", "stalls"], text: "Subir hasta el borde y quedarte clavado ahí un segundo antes de volver a bajar." },
  { id: "aire", name: "Aire", kind: "truco", said: [], text: "Salir volando por arriba del borde de una rampa y volver a caer adentro." },
  { id: "grab", name: "Grab", kind: "truco", said: ["grab", "grabs"], text: "Agarrar la tabla con la mano en el aire. Cada forma de agarrarla tiene su nombre." },
  { id: "combo", name: "Combo", kind: "truco", said: ["combo", "combos"], text: "Varios trucos seguidos sin caerte ni parar. Cada truco distinto multiplica los puntos." },
  // --- How they talk ---
  { id: "goofy", name: "Regular y goofy", kind: "jerga", said: ["goofy"], text: "Con qué pie vas adelante: regular es el izquierdo, goofy el derecho. Ninguno es mejor." },
  { id: "fsbs", name: "FS y BS", kind: "jerga", said: ["FS", "BS", "frontside", "backside"], text: "Frontside (FS) es de frente al obstáculo; backside (BS), de espaldas. El mismo truco cambia según cómo llegás." },
  { id: "fakie", name: "Fakie", kind: "jerga", said: ["fakie"], text: "Ir rodando para atrás, sin cambiar los pies de lugar." },
  { id: "sesh", name: "Sesh", kind: "jerga", said: [], text: "Juntarse a patinar. De ahí sale el nombre del juego." },
];

export const GLOSSARY_IDS: ReadonlySet<string> = new Set(GLOSSARY.map((e) => e.id));

/** The game's words with the moderators' changes over them; the new ones after. `removed`: only the ones taken out. */
export function mergeWords(rows: readonly GlossaryRow[], removed = false): GlossaryEntry[] {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const all = [...GLOSSARY.map((e) => ({ entry: byId.get(e.id)?.data ?? e, out: byId.get(e.id)?.removed ?? false })), ...rows.filter((r) => !GLOSSARY_IDS.has(r.id) && r.data).map((r) => ({ entry: r.data!, out: r.removed }))];
  return all.filter((w) => w.out === removed).map((w) => w.entry);
}

// (\b doesn't know accents: letters on neither side; Safari before 16.4 has no lookbehind, so the one before is kept in a group)
const LETTER = "A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9";
const literal = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export type SplitTerms = (text: string) => { text: string; id?: string }[];

/** Cuts a text where these words are (each word once: the first time it's said). */
export function termSplitter(entries: readonly GlossaryEntry[]): SplitTerms {
  const ids = new Map<string, string>();
  for (const e of entries) for (const s of e.said) if (!ids.has(s.toLowerCase())) ids.set(s.toLowerCase(), e.id);
  if (!ids.size) return (text) => [{ text }];
  // (the longest first: "nose manual" before "manual")
  const words = [...ids.keys()].sort((a, b) => b.length - a.length);
  const find = new RegExp(`(^|[^${LETTER}])(${words.map(literal).join("|")})(?![${LETTER}])`, "gi");
  return (text) => {
    const out: { text: string; id?: string }[] = [];
    const used = new Set<string>();
    let from = 0;
    find.lastIndex = 0;
    for (let m = find.exec(text); m; m = find.exec(text)) {
      const word = m[2]!;
      const at = m.index + m[1]!.length;
      // (the letter after may be the one before the next)
      find.lastIndex = at + word.length;
      const id = ids.get(word.toLowerCase());
      if (!id || used.has(id)) continue;
      used.add(id);
      if (at > from) out.push({ text: text.slice(from, at) });
      out.push({ text: word, id });
      from = at + word.length;
    }
    if (from < text.length) out.push({ text: text.slice(from) });
    return out;
  };
}
