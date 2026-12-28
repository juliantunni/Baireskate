/**
 * The SESH mark on clips and photos: the logo in white, bottom left, with the game's address beside it
 * (small), so whoever sees it shared knows where to play.
 */

export const SESH_URL = "seshplay.com";

let logoImage: Promise<HTMLImageElement | null> | null = null;
/** The SESH logo with BETA in it (public/sesh-beta-logo.svg, Julián 27-dic), loaded once. */
export function loadLogo(): Promise<HTMLImageElement | null> {
  logoImage ??= new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = "/sesh-beta-logo.svg";
  });
  return logoImage;
}

/**
 * The logo as a white sticker bottom left, and the address to its right, level with the logo's middle.
 * `urlSize`: the address's letters, of the logo's height (photos 0.4; clips, watched smaller, 0.5).
 */
export function stampLogo(ctx: CanvasRenderingContext2D, logo: HTMLImageElement, w: number, h: number, urlSize = 0.4): void {
  const lw = Math.round(Math.min(w, h * 1.6) * 0.22);
  const lh = Math.round(lw * (205 / 611.47));
  const m = Math.round(Math.min(w, h) * 0.04);
  ctx.save();
  ctx.drawImage(whiteLogo(logo, lw, lh), m, h - lh - m);
  const size = Math.max(10, Math.round(lh * urlSize));
  const font = getComputedStyle(document.documentElement).getPropertyValue("--font-barlow").trim() || "'Barlow Condensed', sans-serif";
  ctx.font = `700 ${size}px ${font}`;
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  const x = m + lw + Math.round(size * 0.6);
  const ink = ctx.measureText(SESH_URL);
  const y = Math.round(h - m - lh / 2 + (ink.actualBoundingBoxAscent - ink.actualBoundingBoxDescent) / 2);
  ctx.lineJoin = "round";
  ctx.lineWidth = Math.max(2, size * 0.28);
  ctx.strokeStyle = "rgba(28,26,34,0.85)";
  ctx.strokeText(SESH_URL, x, y);
  ctx.fillStyle = "#fff";
  ctx.fillText(SESH_URL, x, y);
  ctx.restore();
}

let whiteCache: HTMLCanvasElement | null = null;
/** The logo as a plain white silhouette at this size (made once per size). */
function whiteLogo(logo: HTMLImageElement, w: number, h: number): HTMLCanvasElement {
  if (whiteCache?.width === w && whiteCache.height === h) return whiteCache;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d");
  if (g) {
    g.drawImage(logo, 0, 0, w, h);
    g.globalCompositeOperation = "source-in";
    g.fillStyle = "#fff";
    g.fillRect(0, 0, w, h);
  }
  whiteCache = c;
  return c;
}
