"use client";

import { L } from "@/lib/i18n";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ChevronDown, Crown, Flag, Mail, MessagesSquare } from "lucide-react";
import type { Phase } from "@/lib/skate/hud-store";
import { controls } from "@/lib/skate/input";
import { legacy } from "@/lib/legacy/client";
import { blocked } from "@/lib/multiplayer/block";
import { dm } from "@/lib/multiplayer/dm";
import { net, type ChatLine } from "@/lib/multiplayer/net";
import { crew } from "@/lib/multiplayer/crew";
import { cn } from "@/lib/utils";
import { AcceptGhost } from "./ghost-ui";
import { OnlinePlayers, VoiceToggle } from "./online-players";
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

/** Which chat: the park's or your crew's (only with a crew). */
export type ChatChannel = "park" | "crew";
const channelListeners = new Set<() => void>();
let channel: ChatChannel = "park";
export const chatChannel = {
  get: (): ChatChannel => channel,
  subscribe(listener: () => void) {
    channelListeners.add(listener);
    return () => channelListeners.delete(listener);
  },
  set(next: ChatChannel) {
    if (next === channel) return;
    channel = next;
    channelListeners.forEach((l) => l());
  },
};
/** The channel in use: the crew's only while you have one. */
function useChannel(): ChatChannel {
  const ch = useSyncExternalStore(chatChannel.subscribe, chatChannel.get, () => "park" as const);
  const cv = useSyncExternalStore(crew.subscribe, crew.get, crew.get);
  return cv.crew ? ch : "park";
}

/** The lines to show of the channel in use (and the park's), without who you've blocked. */
function useChatLines(): { ch: ChatChannel; parkLog: ChatLine[]; log: ChatLine[] } {
  const view = useSyncExternalStore(net.subscribe, net.get, net.get);
  const cv = useSyncExternalStore(crew.subscribe, crew.get, crew.get);
  const blockedList = useSyncExternalStore(blocked.subscribe, blocked.get, blocked.get);
  const ch = useChannel();
  // (the park muted: only your crew's lines, yours and the park's own news)
  const parkLog = view.log.filter((line) => (!line.tag || !blockedList.includes(line.tag)) && (!net.parkMuted || line.self || line.system || crew.isMate(line.tag)));
  if (ch === "park") return { ch, parkLog, log: parkLog };
  return { ch, parkLog, log: cv.log.filter((line) => !line.tag || !blockedList.includes(line.tag)).map((line) => ({ ...line, system: false })) };
}

/** Park or crew: which chat you read (and write to). */
function ChannelPicker({ ch, unread, onPick }: { ch: ChatChannel; unread: number; onPick?: () => void }) {
  return (
    <span className="flex h-6 rounded-lg border-2 border-ink font-display text-[11px] uppercase leading-none" role="radiogroup" aria-label={L("Qué chat", "Which chat")}>
      {(["park", "crew"] as const).map((c) => (
        <button
          key={c}
          type="button"
          role="radio"
          aria-checked={ch === c}
          onClick={() => {
            chatChannel.set(c);
            onPick?.();
          }}
          className={cn("tap-area flex items-center gap-1 px-1.5 first:rounded-l-[6px] last:rounded-r-[6px]", ch === c ? "bg-secondary text-secondary-foreground" : "bg-card/90 text-card-foreground")}
        >
          {c === "park" ? "Park" : "Crew"}
          {c === "crew" && unread > 0 && ch !== "crew" ? <span className="rounded bg-accent px-1 tabular-nums text-accent-foreground">{unread}</span> : null}
        </button>
      ))}
    </span>
  );
}

/** How long a line stays in the log on screen. */
const LOG_MS = 12_000;

/** Reports a chat line, after asking. */
function ReportLine({ line, onDone }: { line: ChatLine; onDone: () => void }) {
  const [state, setState] = useState<"ask" | "sending" | string>("ask");
  if (state !== "ask" && state !== "sending") {
    return (
      <span className="flex items-center gap-1.5 text-[11px] text-trim">
        {state}
        <button type="button" onClick={onDone} className="underline">
          Ok
        </button>
      </span>
    );
  }
  return (
    <span className="flex items-center gap-1.5 text-[11px] text-trim">
      {L("¿Reportar este mensaje?", "Report this message?")}
      <button
        type="button"
        disabled={state === "sending"}
        className="rounded border border-trim px-1.5 font-bold"
        onClick={() => {
          setState("sending");
          void legacy
            .report({ kind: "chat", target: line.tag, name: line.name, text: line.text })
            .then((why) => setState(why ?? L("Gracias, lo vamos a revisar.", "Thanks, we'll look into it.")));
        }}
      >
        {L("Sí", "Yes")}
      </button>
      <button type="button" className="underline" onClick={onDone}>
        No
      </button>
    </span>
  );
}

/** When it was said, as the clock on your device shows it ("17:41"). */
const timeOf = (at: number) => new Date(at).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hour12: false });

/**
 * Who said it: a tap starts a private conversation with them (Julián 28-dic), while they're still in the park (and not blocked, and the live
 * server can do it).
 */
function Sender({ line, tappable }: { line: ChatLine; tappable: boolean }) {
  const view = useSyncExternalStore(net.subscribe, net.get, net.get);
  const label = <span className={cn("font-bold", line.self ? "text-accent" : "text-trim")}>{line.name || "Skater"}:</span>;
  const who = line.self || !line.tag ? undefined : view.roster.find((p) => p.tag === line.tag);
  if (!tappable || !who || blocked.has(line.tag) || !net.features.includes("dm")) return label;
  return (
    <button
      type="button"
      onClick={() => dm.open(who.id, who.name, who.tag)}
      aria-label={L(`Mandarle un mensaje privado a ${who.name || "este skater"}`, `Send a private message to ${who.name || "this skater"}`)}
      title={L("Mensaje privado", "Private message")}
      className="underline decoration-dotted underline-offset-2 hover:decoration-solid"
    >
      {label}
    </button>
  );
}

/** One chat line (in the history, a player's line can be reported). */
function Line({ line, reportable }: { line: ChatLine; reportable: boolean }) {
  const [reporting, setReporting] = useState(false);
  if (line.system) {
    return (
      <li
        className="flex items-center gap-1.5 rounded-lg border-2 border-ink bg-accent px-2 py-1 text-xs font-bold leading-snug text-accent-foreground"
      >
        <Crown className="size-3.5 shrink-0" aria-hidden="true" />
        <span className="min-w-0 flex-1">{line.text}</span>
        {reportable ? (
          <time dateTime={new Date(line.at).toISOString()} className="shrink-0 text-[10px] font-normal opacity-70">
            {timeOf(line.at)}
          </time>
        ) : null}
      </li>
    );
  }
  return (
    <li className="flex flex-col gap-0.5 rounded-lg bg-ink/75 px-2 py-1 text-xs leading-snug text-card">
      <span className="flex items-start gap-1">
        <span className="min-w-0 flex-1 break-words">
          <Sender line={line} tappable={reportable} />{" "}
          {line.text}
        </span>
        {reportable ? (
          <time dateTime={new Date(line.at).toISOString()} className="shrink-0 pt-px text-[10px] tabular-nums opacity-60">
            {timeOf(line.at)}
          </time>
        ) : null}
        {reportable && !line.self && line.tag && !reporting ? (
          <button type="button" onClick={() => setReporting(true)} aria-label={L(`Reportar el mensaje de ${line.name}`, `Report ${line.name}'s message`)} title={L("Reportar", "Report")} className="shrink-0 opacity-60 hover:opacity-100">
            <Flag className="size-3" aria-hidden="true" />
          </button>
        ) : null}
      </span>
      {line.ghost && !line.self ? <AcceptGhost id={line.ghost} name={line.name} /> : null}
      {reporting ? <ReportLine line={line} onDone={() => setReporting(false)} /> : null}
    </li>
  );
}

/** The last park line read: kept between the HUD's log and photo mode's. */
let lastSeen = 0;

/**
 * The park's chat, next to who's online (`online`). Minimized, as every visit starts: its button, and the
 * newest lines for a few seconds. Open: the whole conversation (scroll back to follow it),
 * where a line can be reported. Your private conversations show up as chips.
 */
export function ChatLog({ online = false }: { online?: boolean }) {
  const view = useSyncExternalStore(net.subscribe, net.get, net.get);
  const dms = useSyncExternalStore(dm.subscribe, dm.get, dm.get);
  const cv = useSyncExternalStore(crew.subscribe, crew.get, crew.get);
  const { ch, parkLog, log } = useChatLines();
  const [open, setOpen] = useState(false);
  const [seen, setSeenState] = useState(() => lastSeen);
  const setSeen = (key: number) => {
    lastSeen = key;
    setSeenState(key);
  };
  const [now, setNow] = useState(() => Date.now());
  const list = useRef<HTMLOListElement>(null);
  const recent = log.filter((line) => now - line.at < LOG_MS).slice(-4);
  const newest = log.at(-1);
  const unseen = open || ch === "crew" ? 0 : parkLog.filter((line) => line.key > seen && !line.self).length;
  // Reading the crew's chat: its lines are read as they come.
  crew.reading = open && ch === "crew";
  useEffect(() => {
    if (open && ch === "crew" && cv.unread) crew.read();
  }, [open, ch, cv.unread]);
  useEffect(() => () => {
    crew.reading = false;
  }, []);

  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (!next) setSeen(newest?.key ?? 0);
  };

  useEffect(() => {
    if (!newest || Date.now() - newest.at >= LOG_MS) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [newest]);
  // Open: follow the newest line.
  useEffect(() => {
    if (open) {
      list.current?.scrollTo({ top: list.current.scrollHeight });
      setSeen(newest?.key ?? 0);
    }
  }, [open, newest]);

  if (view.status === "off") return null;
  const chips = dms.chats.filter((c) => dms.minimized || c.id !== dms.active);

  return (
    <div className="flex max-w-[min(18rem,60vw,100%)] flex-col items-start gap-1.5">
      <div className="pointer-events-auto flex flex-wrap items-center gap-1.5">
        {online ? <OnlinePlayers /> : null}
        <button
          type="button"
          onClick={toggle}
          aria-expanded={open}
          aria-label="Chat"
          title="Chat"
          className="tap-area flex h-6 items-center gap-1 rounded-lg border-2 border-ink bg-card/90 px-1.5 font-display text-[11px] uppercase leading-none text-card-foreground"
        >
          <MessagesSquare className="size-3.5" aria-hidden="true" />
          {unseen > 0 ? <span className="rounded bg-accent px-1 tabular-nums text-accent-foreground">{unseen}</span> : null}
          <ChevronDown className={cn("size-3.5 transition-transform", open && "rotate-180")} aria-hidden="true" />
        </button>
        {cv.crew ? <ChannelPicker ch={ch} unread={cv.unread} onPick={() => setSeen(view.log.at(-1)?.key ?? 0)} /> : null}
        {open && net.canChat ? (
          <button
            type="button"
            onClick={() => chatPanel.set(true)}
            className="tap-area flex h-6 items-center rounded-lg border-2 border-ink bg-secondary px-1.5 font-display text-[11px] uppercase leading-none text-secondary-foreground"
          >
            Escribir
          </button>
        ) : null}
        {chips.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => dm.show(c.id)}
            className={cn(
              "tap-area flex h-6 max-w-[9rem] items-center gap-1 rounded-lg border-2 border-ink px-1.5 text-[11px] font-bold leading-none",
              c.state === "asked" || c.unread > 0 ? "bg-accent text-accent-foreground" : "bg-card/90 text-card-foreground",
            )}
            title={c.state === "asked" ? L(`${c.name} quiere hablar con vos`, `${c.name} wants to talk to you`) : L(`Mensajes con ${c.name}`, `Messages with ${c.name}`)}
          >
            <Mail className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">{c.name}</span>
            {c.unread > 0 ? <span className="tabular-nums">({c.unread})</span> : null}
          </button>
        ))}
      </div>
      {open ? (
        <ol
          ref={list}
          className="pointer-events-auto flex max-h-[min(14rem,32dvh)] w-[min(18rem,60vw)] max-w-full flex-col items-stretch gap-1 overflow-y-auto rounded-lg border-2 border-ink bg-ink/60 p-1"
          aria-label={ch === "crew" ? L("Chat de la crew", "Crew chat") : L("Chat del parque", "Park chat")}
        >
          {log.length === 0 ? <li className="px-1 text-xs text-card/80">{ch === "crew" ? L("Nadie de la crew dijo nada todavía.", "Nobody in the crew has said anything yet.") : L("Todavía nadie dijo nada.", "Nobody has said anything yet.")}</li> : null}
          {log.map((line) => (
            <Line key={line.key} line={line} reportable />
          ))}
        </ol>
      ) : (
        <ol className="flex flex-col items-start gap-1" aria-live="polite" aria-label={L("Chat del parque", "Park chat")}>
          {recent.map((line) => (
            <Line key={line.key} line={line} reportable={false} />
          ))}
        </ol>
      )}
    </div>
  );
}

/** The keyboard on a phone covers the bottom of the page: how many px (0: none). */
function useKeyboardInset(): number {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const measure = () => setInset(Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)));
    measure();
    vv.addEventListener("resize", measure);
    vv.addEventListener("scroll", measure);
    return () => {
      vv.removeEventListener("resize", measure);
      vv.removeEventListener("scroll", measure);
    };
  }, []);
  return inset;
}

/**
 * The chat at the bottom of the pause menu: the park's (or your crew's) last lines, one to write, and your
 * voice, which goes on while you're paused. Lying down (short screens), just the last line and the box.
 */
export function PauseChat() {
  const view = useSyncExternalStore(net.subscribe, net.get, net.get);
  const cv = useSyncExternalStore(crew.subscribe, crew.get, crew.get);
  const { ch, log } = useChatLines();
  const [text, setText] = useState("");
  const list = useRef<HTMLOListElement>(null);
  const keyboard = useKeyboardInset();
  const newest = log.at(-1)?.key;
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [newest, ch, keyboard]);
  // Reading the crew's chat: its lines are read as they come.
  useEffect(() => {
    crew.reading = ch === "crew";
    if (ch === "crew" && cv.unread) crew.read();
    return () => {
      crew.reading = false;
    };
  }, [ch, cv.unread]);
  if (view.status === "off") return null;
  return (
    <section aria-label="Chat" className="flex w-full max-w-xs shrink-0 flex-col gap-1.5 rounded-lg border-[3px] border-ink bg-card p-2 text-card-foreground shadow-[3px_3px_0_0_var(--ink)] short:max-w-lg short:p-1.5" style={{ marginBottom: keyboard }}>
      <div className="flex items-center gap-1.5 short:hidden">
        <MessagesSquare className="size-4 shrink-0" aria-hidden="true" />
        <span className="font-display text-[11px] uppercase leading-none">Chat</span>
        {cv.crew ? <ChannelPicker ch={ch} unread={cv.unread} /> : null}
        <span className="ml-auto text-xs tabular-nums text-muted-foreground">{net.canChat ? `${view.count} online` : L("Sin conexión", "Offline")}</span>
      </div>
      <ol ref={list} className="flex h-[min(6rem,14dvh)] flex-col gap-1 overflow-y-auto overscroll-contain rounded-md bg-ink/60 p-1 short:h-7" aria-label={ch === "crew" ? L("Chat de la crew", "Crew chat") : L("Chat del parque", "Park chat")} aria-live="polite">
        {log.length === 0 ? <li className="px-1 text-xs text-card">{ch === "crew" ? L("Nadie de la crew dijo nada todavía.", "Nobody in the crew has said anything yet.") : L("Todavía nadie dijo nada.", "Nobody has said anything yet.")}</li> : null}
        {log.map((line) => (
          <Line key={line.key} line={line} reportable />
        ))}
      </ol>
      <form
        className="flex items-center gap-1.5"
        onSubmit={(event) => {
          event.preventDefault();
          if (ch === "crew") crew.say(text);
          else net.say(text);
          setText("");
        }}
      >
        <input
          value={text}
          maxLength={120}
          autoComplete="off"
          enterKeyHint="send"
          disabled={!net.canChat}
          aria-label={ch === "crew" ? L("Mensaje para la crew", "Message to the crew") : L("Mensaje para el parque", "Message to the park")}
          placeholder={ch === "crew" ? L("Decile algo a tu crew…", "Say something to your crew…") : L("Decile algo al parque…", "Say something to the park…")}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            // (keys typed here aren't for the game)
            event.stopPropagation();
            if (event.key === "Escape") event.currentTarget.blur();
            if (event.key === "Enter" && (event.nativeEvent.isComposing || event.keyCode === 229)) event.preventDefault();
          }}
          className="h-10 min-w-0 flex-1 rounded-lg border-2 border-ink bg-card px-2 text-base outline-none placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-trim disabled:opacity-50 short:h-8"
        />
        <button type="submit" disabled={!net.canChat || !text.trim()} className="h-10 rounded-lg border-[3px] border-ink bg-secondary px-2 font-display text-[11px] uppercase leading-none text-secondary-foreground disabled:opacity-50 short:h-8">
          {L("Enviar", "Send")}
        </button>
        {net.canChat ? <VoiceToggle className="flex size-10 shrink-0 items-center justify-center rounded-lg border-[3px] border-ink bg-card short:size-8" /> : null}
      </form>
    </section>
  );
}

/** Where a chat line can be written with ChatInput (the pause menu has its own box). */
const TYPING: readonly Phase[] = ["playing", "watching", "photo"];

/** The line to type in (open with T or Enter while riding; Enter sends, Esc closes). */
export function ChatInput() {
  const { phase } = useHud();
  const open = useSyncExternalStore(chatPanel.subscribe, chatPanel.get, () => false);
  const view = useSyncExternalStore(net.subscribe, net.get, net.get);
  const [text, setText] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const online = view.status === "online";
  const ch = useChannel();

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (chatPanel.get() || !net.canChat || !TYPING.includes(phase) || event.repeat) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;
      // (in photo mode, Enter is the button you're on: the shutter)
      if (event.code === "KeyT" || (event.code === "Enter" && phase !== "photo")) {
        event.preventDefault();
        chatPanel.set(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase]);

  // Leaving the ride (pause, graffiti) or losing the server closes it.
  useEffect(() => {
    if (!TYPING.includes(phase) || !online) chatPanel.set(false);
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
        if (ch === "crew") crew.say(text);
        else net.say(text);
        setText("");
        close();
      }}
    >
      <label htmlFor="sesh-chat" className="sr-only">
        {ch === "crew" ? L("Mensaje para la crew", "Message to the crew") : L("Mensaje para el parque", "Message to the park")}
      </label>
      <input
        id="sesh-chat"
        ref={input}
        value={text}
        maxLength={120}
        autoComplete="off"
        enterKeyHint="send"
        placeholder={ch === "crew" ? L("Decile algo a tu crew…", "Say something to your crew…") : L("Decile algo al parque…", "Say something to the park…")}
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
        {L("Enviar", "Send")}
      </button>
    </form>
  );
}
