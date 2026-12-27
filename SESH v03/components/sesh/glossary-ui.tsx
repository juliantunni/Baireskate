"use client";

import { useEffect, useSyncExternalStore, type ReactNode } from "react";
import { MapPin } from "lucide-react";
import type { GlossaryEntry } from "@/lib/glossary/entries";
import { useWords } from "./glossary-words";
import { glossary } from "@/lib/glossary/store";
import { track } from "@/lib/metrics";
import { goalsPanel } from "@/lib/quests/goals-panel";
import { session } from "@/lib/skate/session";
import { cn } from "@/lib/utils";
import { WordPicture, WordPictures } from "./glossary-picture";
import { CloseButton } from "./ui/close-button";
import { GbcPanel, PanelTitle, PixelButton } from "./ui/pixel";
import { useHud } from "./use-hud";

/** A text with the skater words in it to be tapped: each opens what it means. */
export function Terms({ children }: { children: string }) {
  const { split } = useWords();
  return (
    <>
      {split(children).map((part, i): ReactNode =>
        part.id ? (
          <button
            key={i}
            type="button"
            onClick={(e) => {
              // (in the park the space bar is the ollie, not this button again)
              e.currentTarget.blur();
              track("glosario", { id: part.id! });
              glossary.look(part.id!);
            }}
            aria-label={`${part.text}: qué es`}
            className="tap-area pointer-events-auto relative inline underline decoration-primary decoration-[3px] underline-offset-[3px]"
          >
            {part.text}
          </button>
        ) : (
          part.text
        ),
      )}
    </>
  );
}

export const KINDS: readonly { id: GlossaryEntry["kind"]; name: string }[] = [
  { id: "park", name: "El park" },
  { id: "truco", name: "Los trucos" },
  { id: "jerga", name: "Cómo se habla" },
];

/** What a word means (a card), and the whole dictionary (from the pause and the day's challenges). */
export function GlossaryPanels() {
  const { word, list } = useSyncExternalStore(glossary.subscribe, glossary.get, glossary.get);
  const { phase } = useHud();
  const { byId } = useWords();
  const open = word !== null || list;
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      event.preventDefault();
      if (glossary.get().word) glossary.look(null);
      else glossary.closeList();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open]);
  const entry = word ? byId.get(word) : undefined;
  if (phase !== "playing" && phase !== "paused") return null;
  return (
    <>
      {list ? <Dictionary /> : null}
      {entry ? <WordCard key={entry.id} entry={entry} /> : null}
    </>
  );
}

const SHEET = "pointer-events-auto fixed inset-0 flex items-center justify-center bg-ink/60 p-4";

function WordCard({ entry }: { entry: GlossaryEntry }) {
  const close = () => glossary.look(null);
  const { where } = entry;
  return (
    <div data-pad-menu data-glossary className={cn(SHEET, "z-50")} onClick={(e) => e.target === e.currentTarget && close()}>
      <GbcPanel role="dialog" aria-modal="true" aria-labelledby="word-title" className="radial-pop flex max-h-full w-full max-w-[19rem] flex-col gap-3 overflow-y-auto p-4 short:max-w-md">
        <div className="flex items-center justify-between gap-3">
          <PanelTitle id="word-title">{entry.name}</PanelTitle>
          <CloseButton onClick={close} />
        </div>
        <div className="flex flex-col gap-3 short:flex-row">
          <WordPictures entry={entry} className="short:w-52 short:shrink-0 short:self-start" />
          <p className="text-pretty text-base leading-snug">{entry.text}</p>
        </div>
        {where ? (
          <PixelButton
            onClick={() => {
              glossary.go({ ...where, name: entry.name });
              glossary.closeList();
              goalsPanel.close();
              // (from the pause: back to the park)
              session.resume();
            }}
          >
            <MapPin className="size-4" aria-hidden="true" />
            Mostrame dónde hay
          </PixelButton>
        ) : null}
      </GbcPanel>
    </div>
  );
}

function Dictionary() {
  const { list } = useWords();
  return (
    <div data-pad-menu data-glossary className={cn(SHEET, "z-40")} onClick={(e) => e.target === e.currentTarget && glossary.closeList()}>
      <GbcPanel role="dialog" aria-modal="true" aria-labelledby="dictionary-title" className="flex max-h-full w-full max-w-md flex-col gap-3 p-4">
        <div className="flex items-center justify-between gap-3">
          <PanelTitle id="dictionary-title">Diccionario skater</PanelTitle>
          <CloseButton onClick={() => glossary.closeList()} />
        </div>
        <div className="flex min-h-0 flex-col gap-4 overflow-y-auto overscroll-contain pb-1 pr-1">
          {KINDS.map((kind) => (
            <section key={kind.id} aria-label={kind.name} className="flex flex-col gap-2">
              <h3 className="font-display text-[13px] uppercase leading-none">{kind.name}</h3>
              <ul className="grid grid-cols-[repeat(auto-fill,minmax(6.75rem,1fr))] gap-2">
                {list.filter((e) => e.kind === kind.id).map((e) => (
                  <li key={e.id}>
                    <button
                      type="button"
                      onClick={() => glossary.look(e.id)}
                      className="flex w-full flex-col overflow-hidden rounded-lg border-2 border-ink bg-card text-left active:scale-[0.97] focus-visible:outline-4 focus-visible:outline-trim"
                    >
                      <WordPicture entry={e} className="w-full border-b-2 border-ink" />
                      <span className="px-1.5 py-1.5 text-sm font-bold leading-tight">{e.name}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </GbcPanel>
    </div>
  );
}
