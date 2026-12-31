"use client";

import { useSyncExternalStore } from "react";
import { lang, type Lang } from "./i18n";

const never = () => () => {};
/** The language, in a component the server also draws (Spanish on the server and while hydrating). */
export const useLang = (): Lang => useSyncExternalStore(never, () => lang, () => "es" as const);
/** `L`, in a component the server also draws. */
export function useL(): (es: string, en: string) => string {
  const now = useLang();
  return (es, en) => (now === "en" ? en : es);
}
/** False on the server and while hydrating, true after: for a text built from module-level strings (already in the browser's language). */
export const useHydrated = (): boolean => useSyncExternalStore(never, () => true, () => false);
