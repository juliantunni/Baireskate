"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Minus } from "lucide-react";
import { crew } from "@/lib/multiplayer/crew";
import { dm } from "@/lib/multiplayer/dm";
import { controls } from "@/lib/skate/input";
import { CloseButton } from "./ui/close-button";
import { cn } from "@/lib/utils";
import { GbcPanel, PixelButton } from "./ui/pixel";
import { useHud } from "./use-hud";

/**
 * The private conversation on screen (HUD's left column, under the chat): the lines, and
 * accept / turn down when it's a request to you. Minimize leaves a chip under
 * the chat tab; the X ends the conversation for both.
 */
export function DmWindow() {
  const view = useSyncExternalStore(dm.subscribe, dm.get, dm.get);
  const cv = useSyncExternalStore(crew.subscribe, crew.get, crew.get);
  const { phase } = useHud();
  const [text, setText] = useState("");
  const list = useRef<HTMLOListElement>(null);
  const chat = view.chats.find((c) => c.id === view.active) ?? null;
  const shown = !!chat && !view.minimized && phase !== "intro";

  useEffect(() => {
    if (shown) list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [shown, chat?.lines.length]);

  if (!shown || !chat) return null;
  const invite = chat.invite;
  const canWrite = chat.state === "new" || chat.state === "open";

  return (
    <GbcPanel role="dialog" aria-label={`Mensajes con ${chat.name}`} className="pointer-events-auto flex w-[min(18rem,62vw)] flex-col gap-2 p-2.5">
      <div className="flex items-center gap-2">
        <p className="min-w-0 flex-1 truncate font-display text-[13px] uppercase leading-none">{chat.name}</p>
        <button type="button" onClick={() => dm.minimize()} aria-label="Minimizar" className="tap-area flex size-9 items-center justify-center rounded-lg border-2 border-ink">
          <Minus className="size-4" aria-hidden="true" />
        </button>
        {/* (an invitation is answered, not closed) */}
        {invite ? null : (
          <CloseButton onClick={() => dm.close(chat.id)} label="Cerrar la conversación" />
        )}
      </div>
      {chat.lines.length ? (
        <ol ref={list} className="flex max-h-[min(11rem,26dvh)] flex-col gap-1 overflow-y-auto" aria-label="Mensajes">
          {chat.lines.map((line) => (
            <li
              key={line.key}
              className={cn(
                "max-w-[85%] break-words rounded-lg px-2 py-1 text-sm leading-snug",
                line.self ? "self-end bg-secondary text-secondary-foreground" : "self-start border-2 border-ink bg-card",
              )}
            >
              {line.text}
              <time dateTime={new Date(line.at).toISOString()} className="ml-1.5 align-baseline text-[10px] tabular-nums opacity-60">
                {new Date(line.at).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hour12: false })}
              </time>
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-sm leading-snug text-muted-foreground">Escribile: le llega como pedido y tiene que aceptar para que puedan hablar.</p>
      )}
      {chat.note ? <p className="text-xs leading-snug text-muted-foreground">{chat.note}</p> : null}
      {invite ? (
        <>
          {cv.error ? (
            <p role="alert" className="text-xs font-semibold leading-snug text-destructive">
              {cv.error}
            </p>
          ) : null}
          <div className="flex gap-2">
            <PixelButton className="flex-1 px-2 py-2" disabled={cv.busy} onClick={() => void crew.accept(invite.id)}>
              ¡Dale!
            </PixelButton>
            <PixelButton
              tone="paper"
              className="flex-1 px-2 py-2"
              disabled={cv.busy}
              onClick={() => {
                dm.refuseInvite(chat.id);
                void crew.decline(invite.id);
              }}
            >
              Nope
            </PixelButton>
          </div>
        </>
      ) : chat.state === "asked" ? (
        <div className="flex gap-2">
          <PixelButton className="flex-1 px-2 py-2" onClick={() => dm.accept(chat.id)}>
            Aceptar
          </PixelButton>
          <PixelButton tone="paper" className="flex-1 px-2 py-2" onClick={() => dm.close(chat.id)}>
            No
          </PixelButton>
        </div>
      ) : canWrite ? (
        <form
          className="flex items-center gap-1.5"
          onSubmit={(event) => {
            event.preventDefault();
            dm.send(chat.id, text);
            setText("");
          }}
        >
          <input
            value={text}
            maxLength={120}
            autoComplete="off"
            enterKeyHint="send"
            aria-label={`Mensaje para ${chat.name}`}
            placeholder="Escribí…"
            onFocus={() => controls.releaseAll()}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              // (keys typed here aren't for the game)
              event.stopPropagation();
              if (event.key === "Escape") event.currentTarget.blur();
            }}
            className="h-9 min-w-0 flex-1 rounded-lg border-2 border-ink bg-card px-2 text-sm text-card-foreground outline-none placeholder:text-muted-foreground"
          />
          <button type="submit" className="h-9 rounded-lg border-[3px] border-ink bg-secondary px-2 font-display text-[11px] uppercase leading-none text-secondary-foreground">
            Enviar
          </button>
        </form>
      ) : null}
    </GbcPanel>
  );
}
