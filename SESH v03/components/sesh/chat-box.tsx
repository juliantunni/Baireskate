"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Crown } from "lucide-react";
import { controls } from "@/lib/skate/input";
import { net } from "@/lib/multiplayer/net";
import { cn } from "@/lib/utils";
import { OnlinePlayers } from "./online-players";
import { useHud } from "./use-hud";

/** Whether the chat line is open (the HUD's chat button and the T / Enter keys open it). */
const listeners = new Set<() => void>();
let chatOpen = false;
export const chatPanel = {
  get: () => chatOpen,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  set(open: boolean) {
    if (open === chatOpen) return;
    chatOpen = open;
    // Keys held when the box opens would stay pressed while typing.
    if (open) controls.releaseAll();
    listeners.forEach((l) => l());
  },
};

/** How long a line stays in the log on screen. */
const LOG_MS = 12_000;

/** Who's online (and the voice toggle), right under your combo. */
export function OnlineBar() {
  const view = useSyncExternalStore(net.subscribe, net.get, net.get);
  return view.status === "off" ? null : <OnlinePlayers />;
}

/** The last few chat lines (they fade after a while). */
export function ChatLog() {
  const view = useSyncExternalStore(net.subscribe, net.get, net.get);
  const [now, setNow] = useState(() => Date.now());
  const recent = view.log.filter((line) => now - line.at < LOG_MS);
  const newest = view.log.at(-1)?.at ?? 0;
  useEffect(() => {
    if (Date.now() - newest >= LOG_MS) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [newest]);

  if (view.status === "off") return null;
  return (
    <div className="flex max-w-[min(18rem,60vw)] flex-col items-start gap-1.5">
      <ol className="flex flex-col items-start gap-1" aria-live="polite" aria-label="Chat del parque">
        {recent.map((line) =>
          line.system ? (
            <li key={line.key} className="flex items-center gap-1.5 rounded-lg border-2 border-ink bg-accent px-2 py-1 text-xs font-bold leading-snug text-accent-foreground">
              <Crown className="size-3.5 shrink-0" aria-hidden="true" />
              {line.text}
            </li>
          ) : (
            <li key={line.key} className="rounded-lg bg-ink/75 px-2 py-1 text-xs leading-snug text-card">
              <span className={cn("font-bold", line.self ? "text-accent" : "text-trim")}>{line.name || "Skater"}:</span> {line.text}
            </li>
          ),
        )}
      </ol>
    </div>
  );
}

/** The line to type in (open with T or Enter while riding; Enter sends, Esc closes). */
export function ChatInput() {
  const { phase } = useHud();
  const open = useSyncExternalStore(chatPanel.subscribe, chatPanel.get, () => false);
  const view = useSyncExternalStore(net.subscribe, net.get, net.get);
  const [text, setText] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const online = view.status === "online";

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (chatPanel.get() || !net.canChat || (phase !== "playing" && phase !== "watching") || event.repeat) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;
      if (event.code === "KeyT" || event.code === "Enter") {
        event.preventDefault();
        chatPanel.set(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase]);

  // Leaving the ride (pause, graffiti) or losing the server closes it.
  useEffect(() => {
    if ((phase !== "playing" && phase !== "watching") || !online) chatPanel.set(false);
  }, [phase, online]);

  useEffect(() => {
    if (open) input.current?.focus();
  }, [open]);

  if (!open) return null;
  const close = () => {
    chatPanel.set(false);
    input.current?.blur();
  };
  return (
    <form
      className="pointer-events-auto flex w-[min(28rem,86vw)] items-center gap-2 rounded-lg border-[3px] border-ink bg-card p-1.5 shadow-[3px_3px_0_0_var(--ink)]"
      onSubmit={(event) => {
        event.preventDefault();
        net.say(text);
        setText("");
        close();
      }}
    >
      <label htmlFor="sesh-chat" className="sr-only">
        Mensaje para el parque
      </label>
      <input
        id="sesh-chat"
        ref={input}
        value={text}
        maxLength={120}
        autoComplete="off"
        enterKeyHint="send"
        placeholder="Decile algo al parque…"
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            close();
          }
          // (Enter while composing Chinese / Japanese / Korean text picks the characters, it doesn't send.)
          if (event.key === "Enter" && (event.nativeEvent.isComposing || event.keyCode === 229)) event.preventDefault();
        }}
        onBlur={() => chatPanel.set(false)}
        className="min-w-0 flex-1 bg-transparent px-1.5 py-1 text-sm leading-relaxed text-card-foreground outline-none placeholder:text-muted-foreground"
      />
      <button
        type="submit"
        onMouseDown={(event) => event.preventDefault()}
        className="rounded-lg border-[3px] border-ink bg-secondary px-2 py-1 font-display text-[11px] uppercase leading-none text-secondary-foreground"
      >
        Enviar
      </button>
    </form>
  );
}
