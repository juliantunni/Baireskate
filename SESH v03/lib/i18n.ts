/**
 * The game's language (Julián 31-dic): Spanish, or English for whoever's browser or phone is set in English. Picked
 * once, at load: the browser's languages in order (the first that's Spanish or English wins; neither: Spanish), or
 * what they chose in the pause (saved here, "sesh-lang"); a change reloads the page.
 *
 * A text is written in both, side by side, where it is: `L("Patinar", "Skate")`. In a component that the server
 * also draws (the start screen), `useL()` (lib/use-lang.ts) instead, so the first draw is the server's (Spanish) and it switches
 * after.
 */
export type Lang = "es" | "en";
const KEY = "sesh-lang";

function detect(): Lang {
  if (typeof window === "undefined") return "es";
  try {
    const saved = window.localStorage.getItem(KEY);
    if (saved === "es" || saved === "en") return saved;
  } catch {
    // (private mode)
  }
  const langs = navigator.languages?.length ? navigator.languages : [navigator.language ?? ""];
  for (const l of langs) {
    const code = l.toLowerCase().slice(0, 2);
    if (code === "es") return "es";
    if (code === "en") return "en";
  }
  return "es";
}

export const lang: Lang = detect();
if (typeof document !== "undefined") document.documentElement.lang = lang;
export const english = lang === "en";

/** The text in the game's language. */
export const L = (es: string, en: string): string => (english ? en : es);

/** Pick another language: saved, and the game starts again in it. */
export function setLang(next: Lang): void {
  if (next === lang) return;
  try {
    window.localStorage.setItem(KEY, next);
  } catch {
    // (it lasts this visit only)
  }
  window.location.reload();
}
