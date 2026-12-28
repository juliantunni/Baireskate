import { ACHIEVEMENTS } from "../achievements-rewards";
import { account } from "../account";
import { invitePath } from "../invite";
import { legacy } from "../legacy/client";
import { track } from "../metrics";
import { loadLogo, stampLogo } from "../skate/watermark";
import { TRICK_TOTAL, trickLevel } from "./catalog";

/**
 * "Compartir" on your card (skater-card.tsx): a picture with your skater and board in the park and your
 * numbers, to the phone's share sheet, or downloaded where there's none.
 */

/** The home's park, where your character stands, with nobody in it (menu-view.ts MENU_RIDER; wide, for any card, seen with a 30° lens). */
export const CARD_PARK = "/ui/card-park.webp";

const W = 1080;
const H = 1350;
/** The picture on top, the numbers under it, and the dark strip with the logo. */
const SHOT_H = 790;
const STRIP_H = 166;
const M = 48;
const INK = "#1c1a22";
const PAPER = "#f9f7f0";
const ORANGE = "#e87818";

export interface CardNumbers {
  name: string;
  crew?: string;
  level: number;
  /** (undefined: not known) */
  achievements?: number;
  compWins?: number;
  tricks?: number;
}

let park: Promise<HTMLImageElement | null> | null = null;
function loadPark(): Promise<HTMLImageElement | null> {
  park ??= new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => {
      park = null;
      resolve(null);
    };
    img.src = CARD_PARK;
  });
  return park;
}
/** The images it needs, ahead of the tap (a phone only shares right after one). */
export const warmCard = (): Promise<unknown> => Promise.all([loadPark(), loadLogo()]);

const fontOf = (name: string, fallback: string): string => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

/** `rider`: your skater and board as they're on screen, drawn this big on nothing. */
export async function cardPicture(rider: (w: number, h: number) => HTMLCanvasElement | null, me: CardNumbers): Promise<Blob> {
  const [back, logo] = await Promise.all([loadPark(), loadLogo()]);
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  const display = fontOf("--font-rubik", "Rubik, sans-serif");
  const sans = fontOf("--font-barlow", "'Barlow Condensed', sans-serif");

  ctx.fillStyle = "#8d6f66";
  ctx.fillRect(0, 0, W, SHOT_H);
  if (back) {
    const w = back.naturalWidth * (SHOT_H / back.naturalHeight);
    ctx.drawImage(back, (W - w) / 2, 0, w, SHOT_H);
  }
  const shot = rider(W, SHOT_H);
  if (shot) ctx.drawImage(shot, 0, 0);

  ctx.fillStyle = PAPER;
  ctx.fillRect(0, SHOT_H, W, H - SHOT_H);
  ctx.fillStyle = INK;
  ctx.fillRect(0, SHOT_H - 6, W, 12);
  ctx.fillRect(0, H - STRIP_H, W, STRIP_H);
  if (logo) stampLogo(ctx, logo, W, H, 0.55);

  const text = (value: string, x: number, y: number, size: number, max: number, { font = display, weight = 800, align = "left" as CanvasTextAlign, color = INK } = {}) => {
    ctx.textAlign = align;
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = color;
    let s = size;
    do ctx.font = `${weight} ${s}px ${font}`;
    while (ctx.measureText(value).width > max && --s > 20);
    ctx.fillText(value, x, y, max);
  };
  const box = (x: number, y: number, w: number, h: number, fill: string) => {
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.roundRect(x + 7, y + 7, w, h, 20);
    ctx.fill();
    ctx.fillStyle = fill;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 20);
    ctx.fill();
    ctx.stroke();
  };

  const top = SHOT_H + 6;
  const crewRoom = me.crew ? 360 : 0;
  text(me.name.toUpperCase(), M, top + 74, 60, W - M * 2 - crewRoom);
  if (me.crew) text(me.crew, W - M, top + 70, 40, crewRoom - 24, { font: sans, weight: 700, align: "right", color: "#5d5963" });

  const stats: [string, string][] = [
    [String(me.level), "Nivel"],
    [me.achievements === undefined ? "–" : `${me.achievements}/${ACHIEVEMENTS.length}`, "Logros"],
    [me.compWins === undefined ? "–" : String(me.compWins), "Compes ganadas"],
  ];
  const gap = 24;
  const bw = (W - M * 2 - gap * 2) / 3;
  stats.forEach(([value, label], i) => {
    const x = M + i * (bw + gap);
    box(x, top + 104, bw, 138, ORANGE);
    text(value, x + bw / 2, top + 178, 64, bw - 30, { align: "center" });
    text(label, x + bw / 2, top + 222, 34, bw - 30, { font: sans, weight: 700, align: "center" });
  });
  const known = me.tricks !== undefined;
  box(M, top + 270, W - M * 2, 82, ORANGE);
  text(`Trucos aprendidos: ${known ? `${me.tricks}/${TRICK_TOTAL}` : "–"}`, M + 28, top + 325, 40, 600, { font: sans, weight: 700 });
  if (known) text(trickLevel(me.tricks!).toUpperCase(), W - M - 28, top + 324, 34, 330, { align: "right" });

  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("no picture"))), "image/png"));
}

/** Where it's sent: your invite link if you have one (it pays you both), or the game's. */
function link(): string {
  const tag = legacy.myTag;
  return `${window.location.origin}${tag && account.earns() ? invitePath(tag) : "/"}`;
}

export async function shareCard(picture: Blob): Promise<"shared" | "saved"> {
  const file = new File([picture], "sesh-progreso.png", { type: "image/png" });
  if (typeof navigator.canShare === "function" && navigator.canShare({ files: [file] })) {
    try {
      // (the link goes in the text: with `url` some apps drop the picture)
      await navigator.share({ files: [file], title: "SESH", text: `Mirá mi progreso en SESH. Vení a patinar: ${link()}` });
      track("clip_share", { kind: "card", id: Date.now() });
      return "shared";
    } catch (error) {
      if ((error as Error).name === "AbortError") return "shared";
      // Not allowed after all: downloaded.
    }
  }
  const url = URL.createObjectURL(picture);
  const a = document.createElement("a");
  a.href = url;
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  track("clip_download", { kind: "card", id: Date.now() });
  return "saved";
}
