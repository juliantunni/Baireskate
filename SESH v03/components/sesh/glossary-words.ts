"use client";

import { useEffect, useSyncExternalStore } from "react";
import { words, type WordsView } from "@/lib/glossary/words";

/** The dictionary as it is now, with the moderators' changes (asked for the first time somebody needs it). */
export function useWords(): WordsView {
  useEffect(() => words.load(), []);
  return useSyncExternalStore(words.subscribe, words.get, words.get);
}
