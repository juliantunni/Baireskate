import { monthName } from "../../legacy/champion";
import type { Podium } from "../../legacy/types";
import { instantFilm } from "../photo";
import { PHOTO_SIDE, type PodiumPhoto } from "./podium-studio";

/**
 * The finished Polaroid of a month's podium: the photo taken in the park (podium-studio.ts) with the
 * instant-film look, everyone's name over their head and the month by hand on the wide bottom.
 */
const EDGE = 44;
export const POLAROID_W = PHOTO_SIDE + EDGE * 2;
export const POLAROID_H = 1032;
const PAPER = "#fbf7ef";
const INK = "#1d1830";

/** The marker the podium and the Polaroid are written with (Permanent Marker). */
export const markerFont = (): string => getComputedStyle(document.documentElement).getPropertyValue("--font-marker").trim() || "cursive";

/** `caption`: what's written on it (the month, unless told); `small`: a line under it. */
export function composePodium(podium: Podium, { picture, heads }: PodiumPhoto, caption = monthName(podium.month), small = ""): HTMLCanvasElement {
  const hand = markerFont();
  const film = picture.getContext("2d")!;
  instantFilm(film, PHOTO_SIDE, PHOTO_SIDE);
  const card = document.createElement("canvas");
  card.width = POLAROID_W;
  card.height = POLAROID_H;
  const ctx = card.getContext("2d")!;
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, POLAROID_W, POLAROID_H);
  ctx.drawImage(picture, EDGE, EDGE);
  // (the picture's edge, a hair darker than the paper)
  ctx.strokeStyle = "rgba(29,24,48,0.25)";
  ctx.lineWidth = 2;
  ctx.strokeRect(EDGE, EDGE, PHOTO_SIDE, PHOTO_SIDE);

  ctx.textAlign = "center";
  const xs = heads.map((h) => h.x).sort((a, b) => a - b);
  const room = xs.length > 1 ? Math.min(...xs.slice(1).map((x, i) => x - xs[i]!)) + 10 : 300;
  for (const { place, x, y } of heads) {
    const entry = podium.top.find((e) => e.place === place);
    if (entry) name(ctx, entry.name, EDGE + x, EDGE + y - 14, room, hand);
  }

  ctx.fillStyle = INK;
  ctx.font = `64px ${hand}`;
  ctx.fillText(caption, POLAROID_W / 2, EDGE + PHOTO_SIDE + (small ? 104 : 132), PHOTO_SIDE);
  if (small) {
    ctx.font = `34px ${hand}`;
    ctx.fillText(small, POLAROID_W / 2, EDGE + PHOTO_SIDE + 170, PHOTO_SIDE);
  }
  return card;
}

/** A name over a head: as big as fits, cut short if it's too long even small. */
function name(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, room: number, font: string): void {
  let size = 38;
  const wide = () => {
    ctx.font = `${size}px ${font}`;
    return ctx.measureText(text).width;
  };
  while (size > 24 && wide() > room) size -= 1;
  while (wide() > room && text.length > 2) text = `${text.replace(/…$/, "").slice(0, -1).trimEnd()}…`;
  ctx.fillStyle = INK;
  ctx.fillText(text, x, y);
}
