"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, Camera, MapPin, PencilSimple, Plus, Trash, UploadSimple } from "@phosphor-icons/react";
import { WORD_LIMITS, cleanSaid } from "@/lib/glossary/clean";
import { glossaryEditor, type Draft } from "@/lib/glossary/editor";
import type { GlossaryEntry } from "@/lib/glossary/entries";
import { glossary } from "@/lib/glossary/store";
import { imageUrl, words } from "@/lib/glossary/words";
import { cn } from "@/lib/utils";
import { GlossaryDraw } from "./glossary-draw";
import { WordPicture } from "./glossary-picture";
import { KINDS } from "./glossary-ui";
import { useWords } from "./glossary-words";
import { CloseButton } from "./ui/close-button";
import { GbcPanel, PanelTitle, PixelButton } from "./ui/pixel";

const FIELD = "w-full rounded-md border-[3px] border-ink bg-[#fffdf4] px-2.5 py-2 text-base leading-snug text-ink focus-visible:outline-4 focus-visible:outline-trim";
const LABEL = "font-display text-[12px] uppercase leading-none";
const SMALL = "flex size-9 items-center justify-center rounded-md border-2 border-ink bg-card disabled:opacity-30";

/** The dictionary's editor (moderators, from the pause): add, change and take out words, and make their pictures in the park. */
export function GlossaryEditor() {
  const { open, draft, drawing } = useSyncExternalStore(glossaryEditor.subscribe, glossaryEditor.get, glossaryEditor.get);
  /** Something's being saved or opened. */
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Leaving a word that's changed: asked first. */
  const [leaving, setLeaving] = useState<"back" | "close" | null>(null);
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  // (mounted with the pause: whoever was out for a photo is back)
  useEffect(() => glossaryEditor.stopShooting(), []);
  useEffect(() => {
    // (not on the way back from a photo: the word's being written)
    if (open && !glossaryEditor.get().draft) void run(() => words.loadToEdit());
  }, [open]);
  const leave = (how: "back" | "close") => {
    if (busy) return;
    if (draft?.dirty || drawing) setLeaving(how);
    else if (how === "back") glossaryEditor.back();
    else glossaryEditor.close();
  };
  const escape = useRef(() => {});
  useEffect(() => {
    escape.current = () => (leaving ? setLeaving(null) : leave(draft ? "back" : "close"));
  });
  useEffect(() => {
    if (!open) return;
    // (nothing typed or pressed here is for the game underneath)
    const onKey = (e: KeyboardEvent) => {
      e.stopPropagation();
      if (e.key !== "Escape") return;
      e.preventDefault();
      escape.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open]);
  if (!open) return null;

  return (
    <div data-pad-menu data-glossary className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-ink/70 p-3">
      <GbcPanel role="dialog" aria-modal="true" aria-labelledby="editor-title" className={cn("relative flex max-h-full w-full flex-col gap-3 p-4 short:p-3", drawing ? "max-w-4xl" : "max-w-xl")}>
        <div className="flex items-center gap-3">
          {draft && !drawing ? (
            <button type="button" className={SMALL} onClick={() => leave("back")} aria-label="Volver a la lista">
              <ArrowLeft className="size-5" weight="bold" aria-hidden="true" />
            </button>
          ) : null}
          <PanelTitle id="editor-title" className="min-w-0 flex-1 truncate">
            {drawing ? "Dibujá encima" : draft ? draft.entry.name || "Palabra nueva" : "Editar diccionario"}
          </PanelTitle>
          {drawing ? null : <CloseButton onClick={() => leave("close")} />}
        </div>
        {error ? (
          <p role="alert" className="rounded-md border-2 border-ink bg-[#ffd9d0] px-2.5 py-2 text-sm leading-snug text-ink">
            {error}
          </p>
        ) : null}
        {drawing ? (
          <GlossaryDraw drawing={drawing} busy={busy} onCancel={() => glossaryEditor.dropDrawing()} onDone={(marks) => void run(() => glossaryEditor.finishDrawing(marks))} />
        ) : draft ? (
          <WordForm draft={draft} busy={busy} run={run} />
        ) : (
          <WordList busy={busy} run={run} />
        )}
        {leaving ? (
          <Ask
            text={drawing ? "Se pierde la foto que no guardaste." : "Hay cambios sin guardar en esta palabra."}
            yes="Salir igual"
            onNo={() => setLeaving(null)}
            onYes={() => {
              setLeaving(null);
              setError(null);
              if (drawing) glossaryEditor.dropDrawing();
              else if (leaving === "back") glossaryEditor.back();
              else glossaryEditor.close();
            }}
          />
        ) : null}
      </GbcPanel>
    </div>
  );
}

type Run = (work: () => Promise<void>) => Promise<void>;

function Ask({ text, yes, onYes, onNo }: { text: string; yes: string; onYes: () => void; onNo: () => void }) {
  return (
    <div role="alertdialog" aria-modal="true" aria-label={text} className="absolute inset-0 z-10 flex items-center justify-center rounded-md bg-ink/60 p-4">
      <GbcPanel className="flex w-full max-w-xs flex-col gap-3 p-4">
        <p className="text-pretty text-base leading-snug">{text}</p>
        <div className="grid grid-cols-2 gap-2 [&>button]:px-2">
          <PixelButton tone="paper" autoFocus onClick={onNo}>
            Volver
          </PixelButton>
          <PixelButton onClick={onYes}>{yes}</PixelButton>
        </div>
      </GbcPanel>
    </div>
  );
}

function WordList({ busy, run }: { busy: boolean; run: Run }) {
  const { list, removed } = useWords();
  const photos = (e: GlossaryEntry) => e.photos?.length ?? 0;
  return (
    <>
      <PixelButton onClick={() => glossaryEditor.edit(null)}>
        <Plus className="size-4" weight="bold" aria-hidden="true" />
        Añadir palabra
      </PixelButton>
      <div className="flex min-h-0 flex-col gap-4 overflow-y-auto overscroll-contain pb-1 pr-1">
        {KINDS.map((kind) => (
          <section key={kind.id} aria-label={kind.name} className="flex flex-col gap-2">
            <h3 className={LABEL}>{kind.name}</h3>
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(6.75rem,1fr))] gap-2">
              {list
                .filter((e) => e.kind === kind.id)
                .map((e) => (
                  <li key={e.id}>
                    <button type="button" onClick={() => glossaryEditor.edit(e)} className="flex w-full flex-col overflow-hidden rounded-lg border-2 border-ink bg-card text-left active:scale-[0.97] focus-visible:outline-4 focus-visible:outline-trim">
                      <WordPicture entry={e} className="w-full border-b-2 border-ink" />
                      <span className="flex flex-col gap-0.5 px-1.5 py-1.5">
                        <span className="text-sm font-bold leading-tight">{e.name}</span>
                        <span className="text-[11px] leading-none text-muted-foreground">{photos(e) ? `${photos(e)} foto${photos(e) > 1 ? "s" : ""}` : "sin foto"}</span>
                      </span>
                    </button>
                  </li>
                ))}
            </ul>
          </section>
        ))}
        {removed.length ? (
          <section aria-label="Quitadas" className="flex flex-col gap-2">
            <h3 className={LABEL}>Quitadas</h3>
            <ul className="flex flex-col gap-1.5">
              {removed.map((e) => (
                <li key={e.id} className="flex items-center justify-between gap-2 rounded-lg border-2 border-dashed border-ink/40 px-2.5 py-1.5">
                  <span className="min-w-0 truncate text-sm">{e.name}</span>
                  <button type="button" disabled={busy} onClick={() => void run(() => words.setRemoved(e.id, false))} className="tap-area relative shrink-0 text-sm font-semibold underline underline-offset-2 disabled:opacity-50">
                    Volver a poner
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </>
  );
}

function Field({ label, help, children }: { label: string; help?: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className={LABEL}>{label}</span>
      {children}
      {help ? <span className="text-xs leading-snug text-muted-foreground">{help}</span> : null}
    </label>
  );
}

function WordForm({ draft, busy, run }: { draft: Draft; busy: boolean; run: Run }) {
  const { entry, isNew } = draft;
  const photos = entry.photos ?? [];
  const file = useRef<HTMLInputElement>(null);
  const [removing, setRemoving] = useState(false);
  // (as it's typed, commas and all)
  const [said, setSaid] = useState(entry.said.join(", "));
  const move = (from: number, to: number) => {
    const next = [...photos];
    next.splice(to, 0, ...next.splice(from, 1));
    glossaryEditor.change({ photos: next });
  };
  const rename = (name: string) => {
    // (a new word is linked in the texts by its own name, unless told otherwise)
    const own = isNew && said === entry.name;
    if (own) setSaid(name);
    glossaryEditor.change({ name, ...(own ? { said: cleanSaid([name]) } : {}) });
  };
  const ready = entry.name.trim() !== "" && entry.text.trim() !== "";
  const full = photos.length >= WORD_LIMITS.photos;
  return (
    <>
      <div className="flex min-h-0 flex-col gap-4 overflow-y-auto overscroll-contain p-1">
        <Field label="Palabra">
          <input className={FIELD} value={entry.name} maxLength={WORD_LIMITS.name} onChange={(e) => rename(e.target.value)} autoComplete="off" />
        </Field>
        <Field label="Qué es" help={`Una o dos frases, sin otras palabras difíciles. ${entry.text.length}/${WORD_LIMITS.text}`}>
          <textarea className={cn(FIELD, "resize-none")} rows={3} value={entry.text} maxLength={WORD_LIMITS.text} onChange={(e) => glossaryEditor.change({ text: e.target.value })} />
        </Field>

        <div className="flex flex-col gap-2" role="group" aria-label="Fotos">
          <span className={LABEL}>Fotos</span>
          {photos.length ? (
            <ol className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-2">
              {photos.map((p, i) => (
                <li key={p.id} className="flex flex-col gap-1.5 rounded-lg border-2 border-ink bg-card p-1.5">
                  <div className="relative">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={imageUrl(p.id, true)} alt={`Foto ${i + 1}`} className="aspect-[5/3] w-full rounded border-2 border-ink object-cover" />
                    <span className="absolute left-1 top-1 flex size-5 items-center justify-center rounded-full bg-ink font-display text-[11px] leading-none text-white">{i + 1}</span>
                  </div>
                  <div className="flex justify-between gap-1">
                    <button type="button" className={SMALL} disabled={i === 0} onClick={() => move(i, i - 1)} aria-label={`Foto ${i + 1}: mover antes`}>
                      <ArrowLeft className="size-4" weight="bold" aria-hidden="true" />
                    </button>
                    <button type="button" className={SMALL} disabled={i === photos.length - 1} onClick={() => move(i, i + 1)} aria-label={`Foto ${i + 1}: mover después`}>
                      <ArrowRight className="size-4" weight="bold" aria-hidden="true" />
                    </button>
                    <button type="button" className={SMALL} disabled={busy} onClick={() => void run(() => glossaryEditor.redraw(i))} aria-label={`Foto ${i + 1}: dibujar encima`} title="Dibujar encima">
                      <PencilSimple className="size-4" weight="bold" aria-hidden="true" />
                    </button>
                    <button type="button" className={SMALL} onClick={() => glossaryEditor.change({ photos: photos.filter((_, k) => k !== i) })} aria-label={`Foto ${i + 1}: sacar`} title="Sacar">
                      <Trash className="size-4" weight="bold" aria-hidden="true" />
                    </button>
                  </div>
                </li>
              ))}
            </ol>
          ) : null}
          <div className="grid grid-cols-2 gap-2 [&>button]:px-2">
            <PixelButton tone="accent" disabled={busy || full} onClick={() => glossaryEditor.shoot()}>
              <Camera className="size-5 shrink-0" weight="bold" aria-hidden="true" />
              Sacar foto
            </PixelButton>
            <PixelButton tone="paper" disabled={busy || full} onClick={() => file.current?.click()}>
              <UploadSimple className="size-5 shrink-0" weight="bold" aria-hidden="true" />
              Subir imagen
            </PixelButton>
          </div>
          <input
            ref={file}
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => {
              const [picked] = e.target.files ?? [];
              e.target.value = "";
              if (picked) void run(() => glossaryEditor.bring(picked));
            }}
          />
          <p className="text-xs leading-snug text-muted-foreground">{full ? `Hasta ${WORD_LIMITS.photos} fotos por palabra.` : "Con más de una, el jugador las ve como pasos, en este orden."}</p>
        </div>

        <Field label="Grupo">
          <select className={FIELD} value={entry.kind} onChange={(e) => glossaryEditor.change({ kind: e.target.value as GlossaryEntry["kind"] })}>
            {KINDS.map((k) => (
              <option key={k.id} value={k.id}>
                {k.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Cómo aparece en los textos" help="Separadas por comas, con sus plurales. En los retos y misiones se pueden tocar para ver qué son.">
          <input
            className={FIELD}
            value={said}
            onChange={(e) => {
              setSaid(e.target.value);
              glossaryEditor.change({ said: cleanSaid(e.target.value.split(",")) });
            }}
            autoComplete="off"
            autoCapitalize="none"
          />
        </Field>
        <div className="flex flex-col gap-1.5" role="group" aria-label="Dónde hay">
          <span className={LABEL}>Dónde hay</span>
          <p className="text-sm leading-snug">{entry.where ? `En x${Math.round(entry.where.x)} y${Math.round(entry.where.y)}: el jugador ve “Mostrame dónde hay”.` : "Sin lugar marcado."}</p>
          <div className="flex flex-wrap gap-2 [&>button]:px-3 [&>button]:py-2 [&>button]:text-[12px]">
            <PixelButton tone="paper" onClick={() => glossaryEditor.change({ where: { x: Math.round(glossary.here.x), y: Math.round(glossary.here.y) } })}>
              <MapPin className="size-4" weight="bold" aria-hidden="true" />
              Donde estoy parado
            </PixelButton>
            {entry.where ? (
              <PixelButton tone="paper" onClick={() => glossaryEditor.change({ where: undefined })}>
                Sin lugar
              </PixelButton>
            ) : null}
          </div>
        </div>
      </div>
      <div className="flex shrink-0 gap-2">
        {isNew ? null : (
          <PixelButton tone="paper" disabled={busy} onClick={() => setRemoving(true)} className="px-3">
            Quitar
          </PixelButton>
        )}
        <PixelButton disabled={busy || !ready || !draft.dirty} onClick={() => void run(() => glossaryEditor.save())} className="flex-1">
          {busy ? "Un momento…" : "Guardar"}
        </PixelButton>
      </div>
      {removing ? (
        <Ask
          text={`“${entry.name}” deja de verse en el diccionario. Queda en Quitadas, por si la querés de vuelta.`}
          yes="Quitar"
          onNo={() => setRemoving(false)}
          onYes={() => {
            setRemoving(false);
            void run(async () => {
              await words.setRemoved(entry.id, true);
              glossaryEditor.back();
            });
          }}
        />
      ) : null}
    </>
  );
}
