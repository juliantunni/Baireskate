"use client";

import { useState, type ReactNode } from "react";
import { Share2 } from "lucide-react";
import { PixelButton } from "./ui/pixel";

/**
 * A link, out to the world: the phone's share sheet (or WhatsApp, where there's none), or copied. `children`:
 * other ways to send it (the chat). `onSent` each time it goes.
 */
export function ShareLink({ url, text, onSent, children }: { url: string; text: string; onSent: () => void; children?: ReactNode }) {
  const [note, setNote] = useState<string | null>(null);
  const canShare = typeof navigator.share === "function";
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setNote("Link copiado.");
      onSent();
    } catch {
      setNote("No se pudo copiar solo: mantené apretado el link y copialo.");
    }
  };
  const share = async () => {
    try {
      await navigator.share({ title: "SESH", text, url });
      onSent();
    } catch (error) {
      if ((error as Error).name !== "AbortError") setNote("No se pudo compartir. Copiá el link.");
    }
  };
  return (
    <>
      <p className="select-all break-all rounded-md border-2 border-ink px-2 py-1.5 text-xs">{url}</p>
      <div className="flex flex-col gap-2 short:grid short:grid-cols-2">
        {canShare ? (
          <PixelButton onClick={() => void share()}>
            <Share2 className="size-4" aria-hidden="true" />
            Compartir
          </PixelButton>
        ) : (
          <PixelButton
            onClick={() => {
              window.open(`https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`, "_blank", "noopener");
              onSent();
            }}
          >
            <Share2 className="size-4" aria-hidden="true" />
            WhatsApp
          </PixelButton>
        )}
        {children}
        <PixelButton tone="paper" onClick={() => void copy()}>
          Copiar el link
        </PixelButton>
      </div>
      {note ? (
        <p role="status" className="text-sm leading-snug">
          {note}
        </p>
      ) : null}
    </>
  );
}
