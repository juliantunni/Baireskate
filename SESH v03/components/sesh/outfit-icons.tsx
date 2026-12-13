import type { OutfitItem, OutfitStyle } from "@/lib/outfit/catalog";
import type { OutfitCategory } from "@/lib/outfit/types";
import { cn } from "@/lib/utils";

/**
 * The clothes shop's drawings: flat shapes with an ink outline, like the board editor's swatches. Each
 * piece's thumbnail is its silhouette in its own colours; the categories are the same silhouettes in
 * solid ink. All on a 48 x 48 grid.
 */

const INK = "#1c1a22";
const hex = (n: number) => `#${n.toString(16).padStart(6, "0")}`;

/** Each style: its body (filled with the main colour) and details (the second colour). */
const SHAPES: Record<OutfitStyle, { body: string; detail?: string }> = {
  cap: { body: "M9 30 C9 17 17 11 25 11 C33 11 39 18 39 27 L39 30 Z", detail: "M33 28 L46 30 L44 33 L31 33 Z" },
  "cap-back": { body: "M9 30 C9 17 17 11 25 11 C33 11 39 18 39 27 L39 30 Z", detail: "M15 28 L2 30 L4 33 L17 33 Z" },
  beanie: { body: "M9 31 C9 18 16 10 24 10 C32 10 39 18 39 31 Z", detail: "M7 29 H41 V37 H7 Z" },
  bucket: { body: "M13 29 C13 18 18 12 24 12 C30 12 35 18 35 29 Z", detail: "M13 28 H35 L43 35 H5 Z" },
  tee: { body: "M17 8 L24 11 L31 8 L42 15 L38 23 L34 21 L34 41 L14 41 L14 21 L10 23 L6 15 Z" },
  longsleeve: { body: "M17 7 L24 10 L31 7 L39 12 L44 34 L38 35 L34 20 L34 41 L14 41 L14 20 L10 35 L4 34 L9 12 Z", detail: "M38 35 L44 34 L45 38 L39 39 Z M10 35 L4 34 L3 38 L9 39 Z" },
  hoodie: { body: "M15 10 C15 4 33 4 33 10 L39 13 L44 35 L38 36 L34 21 L34 42 L14 42 L14 21 L10 36 L4 35 L9 13 Z", detail: "M22 12 L21 21 L22.5 21 L23 12 Z M26 12 L26.5 21 L28 21 L27 12 Z" },
  tank: { body: "M17 7 L21 7 C21 12 27 12 27 7 L31 7 L32 17 L34 21 L34 41 L14 41 L14 21 L16 17 Z" },
  baggy: { body: "M12 8 H36 L40 42 L27 42 L24 20 L21 42 L8 42 Z" },
  cargo: { body: "M13 8 H35 L37 42 L26 42 L24 20 L22 42 L11 42 Z", detail: "M11 24 H17 V31 H11 Z M31 24 H37 V31 H31 Z" },
  shorts: { body: "M12 12 H36 L39 32 L27 32 L24 22 L21 32 L9 32 Z" },
  jogger: { body: "M14 8 H34 L33 38 L26 38 L24 20 L22 38 L15 38 Z", detail: "M15 37 H22 V42 H15 Z M26 37 H33 V42 H26 Z" },
  lowtop: { body: "M6 26 C6 22 10 20 14 20 L22 21 C28 23 33 25 38 26 C42 27 43 29 43 31 L6 31 Z", detail: "M5 31 H44 V36 H5 Z" },
  hightop: { body: "M7 27 L8 11 L22 11 L23 20 C29 22 34 24 39 25 C43 26 44 28 44 31 L7 31 Z", detail: "M6 31 H45 V36 H6 Z" },
  slipon: { body: "M6 27 C6 23 10 21 15 21 L24 22 C30 23 35 25 39 26 C42 27 43 29 43 31 L6 31 Z", detail: "M6 27 H43 V31 H6 Z" },
  chunky: { body: "M7 23 C7 19 11 17 15 17 L23 18 C29 20 34 22 38 23 C42 24 43 26 43 28 L7 28 Z", detail: "M5 28 H45 V37 H5 Z" },
};

/** A piece's thumbnail for the shop's grid. */
export function ItemThumb({ item, className }: { item: OutfitItem; className?: string }) {
  const shape = SHAPES[item.style];
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true" className={cn("size-full", className)}>
      <g stroke={INK} strokeWidth="2.5" strokeLinejoin="round">
        <path d={shape.body} fill={hex(item.color)} />
        {shape.detail ? <path d={shape.detail} fill={hex(item.accent)} /> : null}
      </g>
    </svg>
  );
}

/** The category's silhouette in solid ink (the board: a deck from the side, wheels down). */
const CATEGORY_SHAPE: Record<OutfitCategory | "tabla", OutfitStyle | null> = { gorra: "cap", remera: "tee", pantalon: "shorts", zapas: "lowtop", tabla: null };

export function CategoryIcon({ category, className }: { category: OutfitCategory | "tabla"; className?: string }) {
  const style = CATEGORY_SHAPE[category];
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true" className={cn("size-full", className)} fill="currentColor">
      {style ? (
        <>
          <path d={SHAPES[style].body} />
          {SHAPES[style].detail ? <path d={SHAPES[style].detail} /> : null}
        </>
      ) : (
        <>
          <path d="M3 21 C3 19 5 19 7 21 L9 23 H39 L41 21 C43 19 45 19 45 21 C45 24 42 27 39 27 H9 C6 27 3 24 3 21 Z" />
          <circle cx="14" cy="31" r="3.5" />
          <circle cx="34" cy="31" r="3.5" />
        </>
      )}
    </svg>
  );
}

/** A coat hanger, drawn like lucide's icons (24 grid, stroke in the text colour), for the menu round your skater. */
export function HangerIcon({ className, ...props }: React.ComponentProps<"svg">) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={cn("size-6", className)}
      {...props}
    >
      <path d="M9.5 6.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V11" />
      <path d="M12 11 3 17.2c-.9.6-.5 1.8.6 1.8h16.8c1.1 0 1.5-1.2.6-1.8Z" />
    </svg>
  );
}
