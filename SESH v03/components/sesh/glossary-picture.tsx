"use client";

import { useRef, useState } from "react";
import { CaretLeft, CaretRight } from "@phosphor-icons/react";
import type { GlossaryEntry } from "@/lib/glossary/entries";
import { imageUrl } from "@/lib/glossary/words";
import { cn } from "@/lib/utils";
import { GLOSSARY_ART, GlossaryArt } from "./glossary-art";

/** A word's picture, small (the lists): its first photo, or its drawing, or just the word if it has neither yet. */
export function WordPicture({ entry, className }: { entry: GlossaryEntry; className?: string }) {
  const [first] = entry.photos ?? [];
  // eslint-disable-next-line @next/next/no-img-element
  if (first) return <img src={imageUrl(first.id, true)} alt="" loading="lazy" decoding="async" draggable={false} className={cn("aspect-[5/3] bg-[#eaf3f5] object-cover", className)} />;
  if (GLOSSARY_ART[entry.id]) return <GlossaryArt id={entry.id} className={className} />;
  return (
    <span className={cn("flex aspect-[5/3] items-center justify-center bg-[#eaf3f5] font-display text-3xl uppercase leading-none text-ink/30", className)} aria-hidden="true">
      {entry.name.slice(0, 2)}
    </span>
  );
}

const ARROW = "tap-area absolute top-1/2 flex size-9 -translate-y-1/2 items-center justify-center rounded-lg border-[3px] border-ink bg-[#f6f4ea] text-ink active:scale-95 disabled:invisible";

/** A word's pictures on its card: one, or a carousel (its steps) to swipe or go through with the arrows. */
export function WordPictures({ entry, className }: { entry: GlossaryEntry; className?: string }) {
  const strip = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  const photos = entry.photos ?? [];
  if (!photos.length) return GLOSSARY_ART[entry.id] ? <GlossaryArt id={entry.id} className={cn("w-full rounded-md border-2 border-ink", className)} /> : null;
  const go = (to: number) => strip.current?.scrollTo({ left: to * strip.current.clientWidth, behavior: "smooth" });
  return (
    <div className={cn("flex w-full flex-col gap-2", className)} role={photos.length > 1 ? "group" : undefined} aria-label={photos.length > 1 ? "Pasos" : undefined}>
      <div className="relative">
        <div
          ref={strip}
          onScroll={(e) => setAt(Math.round(e.currentTarget.scrollLeft / Math.max(1, e.currentTarget.clientWidth)))}
          className="flex snap-x snap-mandatory overflow-x-auto overscroll-x-contain rounded-md border-2 border-ink bg-[#eaf3f5] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {photos.map((p, i) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={p.id} src={imageUrl(p.id)} alt={photos.length > 1 ? `${entry.name}, paso ${i + 1}` : entry.name} decoding="async" draggable={false} className="aspect-[5/3] w-full shrink-0 snap-start snap-always object-cover" />
          ))}
        </div>
        {photos.length > 1 ? (
          <>
            <button type="button" className={cn(ARROW, "left-1.5")} disabled={at === 0} onClick={() => go(at - 1)} aria-label="Paso anterior">
              <CaretLeft className="size-5" weight="bold" aria-hidden="true" />
            </button>
            <button type="button" className={cn(ARROW, "right-1.5")} disabled={at >= photos.length - 1} onClick={() => go(at + 1)} aria-label="Paso siguiente">
              <CaretRight className="size-5" weight="bold" aria-hidden="true" />
            </button>
          </>
        ) : null}
      </div>
      {photos.length > 1 ? (
        <p className="flex items-center justify-center gap-1.5 font-display text-[12px] leading-none" aria-live="polite">
          {photos.map((p, i) => (
            <span key={p.id} className={cn("size-2 rounded-full border-2 border-ink", i === at && "bg-primary")} aria-hidden="true" />
          ))}
          <span className="ml-1 tabular-nums">
            {at + 1} / {photos.length}
          </span>
        </p>
      ) : null}
    </div>
  );
}
