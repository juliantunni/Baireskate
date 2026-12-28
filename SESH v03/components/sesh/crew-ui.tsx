"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Crown, LoaderCircle, MessageCircle, Mic, Pencil, UserMinus, UserPlus, Video } from "lucide-react";
import { UsersThree } from "@phosphor-icons/react";
import { account } from "@/lib/account";
import { learned } from "@/lib/progress/learned";
import { TRICK_TOTAL } from "@/lib/progress/catalog";
import { CREW_FOUND_TRICKS, CREW_MAX, CREW_NAME_MAX, CREW_NAME_MIN } from "@/lib/crew/types";
import { crew, crewPanel } from "@/lib/multiplayer/crew";
import { dm } from "@/lib/multiplayer/dm";
import { net } from "@/lib/multiplayer/net";
import { blocked } from "@/lib/multiplayer/block";
import { news, type GameUpdate } from "@/lib/news";
import { session } from "@/lib/skate/session";
import { anchors, radialMenu, tapTargets } from "@/lib/skate/screen-anchor";
import { legacy } from "@/lib/legacy/client";
import { useCompeting } from "./quest-ui";
import { CloseButton } from "./ui/close-button";
import { cn } from "@/lib/utils";
import { chatChannel, chatPanel } from "./chat-box";
import { NewsDot, useNews } from "./news-dot";
import { GbcPanel, PanelTitle, PixelButton } from "./ui/pixel";
import { useHud } from "./use-hud";
import { hud } from "@/lib/skate/hud-store";


const SMALL =
  "flex shrink-0 items-center gap-1 rounded-md border-2 border-ink bg-card px-2 py-1 font-display text-[11px] uppercase leading-none shadow-[2px_2px_0_0_var(--ink)] enabled:active:translate-x-[2px] enabled:active:translate-y-[2px] enabled:active:shadow-none disabled:opacity-40";

/** The crew button in the menu round the skater (UsersThree, Phosphor's U+E68E). */
export function CrewButton({ className, onPick }: { className: string; onPick: () => void }) {
  const view = useSyncExternalStore(crew.subscribe, crew.get, crew.get);
  const invited = !view.crew && view.invites.length > 0;
  return (
    <button
      type="button"
      className={cn(className, "relative")}
      onClick={() => {
        onPick();
        crewPanel.set(true);
      }}
      aria-label="Crew"
      title="Crew"
    >
      <UsersThree className="size-5" weight="bold" aria-hidden="true" />
      {invited ? <span className="pointer-events-none absolute -right-1.5 -top-1.5 z-10 block size-3.5 rounded-full border-2 border-ink bg-[#ff3b3b]" aria-label="Te invitaron a una crew" role="img" /> : <NewsDot spot="crew" />}
    </button>
  );
}

/**
 * Something new in the menu round the skater: they say so, with an orange speech bubble like the NPCs'
 * ("!"). It isn't a button: two taps there, or on them, open the menu, and there the red dot marks the button.
 * HTML, not drawn in the park: clips and photos don't get it.
 */
export function SkaterNewsBubble() {
  const open = useSyncExternalStore(radialMenu.subscribe, radialMenu.get, () => false);
  const view = useSyncExternalStore(crew.subscribe, crew.get, crew.get);
  const { phase, grinding, manualing } = useHud();
  const fresh = useNews("skater");
  // (what's new is the crews: once you can make one, not on someone's first minute)
  const count = useSyncExternalStore(learned.subscribe, learned.get, learned.get).length;
  const wanted = (fresh && crew.can && count >= CREW_FOUND_TRICKS) || (!view.crew && view.invites.length > 0);
  // (over their head goes the balance too: that one first)
  const competing = useCompeting();
  const on = wanted && !competing && !open && phase === "playing" && !grinding && !manualing;
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    tapTargets.bubble = on;
    return () => {
      tapTargets.bubble = false;
    };
  }, [on]);
  useEffect(() => {
    if (!on) return;
    const place = () => {
      const p = anchors.get("skater");
      const el = ref.current;
      if (!el) return;
      // (what they just said in the chat takes the same place)
      const talking = !!net.ownChat && net.ownChat.until > Date.now();
      el.style.visibility = p && !talking ? "visible" : "hidden";
      // Over their head (the anchor is their middle).
      if (p) el.style.transform = `translate(${p.x}px, ${p.y - 30 * Math.max(0.6, Math.min(1.6, p.scale))}px) translate(-50%, -100%)`;
    };
    place();
    return anchors.subscribe(place);
  }, [on]);
  if (!on) return null;
  return (
    <div
      ref={ref}
      role="img"
      aria-label="Hay algo nuevo en tu menú"
      className="pointer-events-none fixed left-0 top-0 z-10 flex h-12 w-12 items-end justify-center pb-2"
      style={{ visibility: "hidden" }}
    >
      <span className="news-dot relative flex h-8 min-w-8 items-center justify-center rounded-lg border-2 border-ink bg-primary px-2 font-display text-lg leading-none text-primary-foreground shadow-[2px_2px_0_0_var(--ink)]">
        !
        <svg aria-hidden="true" viewBox="0 0 14 10" className="absolute left-1/2 top-[calc(100%-1px)] h-2.5 w-3.5 -translate-x-1/2 overflow-visible">
          <path d="M0,0 L7,9 L14,0" fill="var(--primary)" stroke="var(--ink)" strokeWidth={2} strokeLinejoin="round" />
        </svg>
      </span>
    </div>
  );
}

/** On screen this long, it's been read (ms). */
const NOTE_READ_MS = 1500;

/** A new update's explanation, where it lives: seen once and it's gone (the dot too); it stays until then. */
function UpdateNote() {
  const fresh = useNews("crew");
  const [note, setNote] = useState<GameUpdate | null>(null);
  const [first] = fresh ? news.updates("crew") : [];
  if (first && first !== note) setNote(first);
  useEffect(() => {
    if (!note) return;
    const timer = setTimeout(() => news.readUpdate(note.id), NOTE_READ_MS);
    return () => clearTimeout(timer);
  }, [note]);
  if (!note) return null;
  return (
    <section className="news-glow flex flex-col gap-2 rounded-lg border-[3px] border-ink bg-[#fff3b0] p-3 text-ink shadow-[3px_3px_0_0_var(--ink)]" aria-label={note.title}>
      <h3 className="font-display text-sm uppercase leading-none">{note.title}</h3>
      <ul className="flex list-disc flex-col gap-1 pl-4 text-xs leading-snug">
        {note.text.map((t) => (
          <li key={t}>{t}</li>
        ))}
      </ul>
      <PixelButton onClick={() => {
          news.readUpdate(note.id);
          setNote(null);
        }}
        className="self-end px-3 py-2 text-[12px]">
        Entendido
      </PixelButton>
    </section>
  );
}

/** Tricks learned, of what's needed. */
function Need({ have, need, label }: { have: number; need: number; label: string }) {
  const done = have >= need;
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between text-xs font-semibold leading-none">
        <span>{label}</span>
        <span className="tabular-nums">{done ? "✓" : `${have}/${need} trucos`}</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full border-2 border-ink bg-card">
        <div className={cn("h-full", done ? "bg-[#7ad35a]" : "bg-hp-warn")} style={{ width: `${Math.min(100, (have / need) * 100)}%` }} />
      </div>
    </div>
  );
}

/**
 * The crew panel: what a crew is (the first time), your invitations or making one, and once you're in,
 * who's in it (online or not), inviting who's riding, the crew's chat, muting the park, filming a mate.
 */
export function CrewPanel() {
  const open = useSyncExternalStore(crewPanel.subscribe, crewPanel.get, () => false);
  const view = useSyncExternalStore(crew.subscribe, crew.get, crew.get);
  const live = useSyncExternalStore(net.subscribe, net.get, net.get);
  const blockedList = useSyncExternalStore(blocked.subscribe, blocked.get, blocked.get);
  useSyncExternalStore(account.subscribe, account.get, account.get);
  const { phase } = useHud();
  const [name, setName] = useState("");
  const [leaving, setLeaving] = useState(false);
  const [inviting, setInviting] = useState(false);
  /** The crew's new name while it's being changed (null: it isn't). */
  const [title, setTitle] = useState<string | null>(null);
  const close = () => {
    crewPanel.set(false);
    setLeaving(false);
    setInviting(false);
    setTitle(null);
    crew.clearError();
  };
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      close();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open]);
  useEffect(() => {
    if (open && phase !== "playing" && phase !== "paused") crewPanel.set(false);
  }, [open, phase]);
  // Invited while in another conversation: a notice (it comes as a private message, on screen otherwise).
  useEffect(() => {
    net.onCrewInvite = () => {
      const inv = crew.get().invites[0];
      if (!inv || crew.get().crew) return;
      const { chats, active, minimized } = dm.get();
      if (!minimized && chats.find((c) => c.id === active)?.invite) return;
      hud.update({ notice: { text: `${inv.by || "Alguien"} te invita a su crew: te dejó un mensaje`, id: Date.now() } });
    };
    return () => {
      net.onCrewInvite = null;
    };
  }, []);
  if (!open) return null;

  const mine = view.crew;
  const online = new Map(live.roster.map((p) => [p.tag, p]));
  const canFilm = phase === "playing";
  const film = (tag: string) => {
    const p = online.get(tag);
    if (!p) return;
    close();
    session.film({ id: p.id, name: p.name });
  };
  const signedIn = crew.can;
  const candidates = live.roster.filter((p) => p.tag && !blockedList.includes(p.tag) && !mine?.members.some((m) => m.tag === p.tag) && !mine?.invited.some((i) => i.tag === p.tag));

  return (
    <div data-pad-menu className="pointer-events-auto absolute inset-0 z-30 flex items-center justify-center bg-ink/70 p-3" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <GbcPanel role="dialog" aria-modal="true" aria-labelledby="crew-title" className="flex max-h-[calc(100dvh-1.5rem)] w-full max-w-sm flex-col gap-3 overflow-y-auto p-4 [scrollbar-width:none] *:shrink-0 [&::-webkit-scrollbar]:hidden">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <PanelTitle id="crew-title" className="flex min-w-0 items-center gap-2">
              <UsersThree className="size-6 shrink-0" weight="bold" aria-hidden="true" />
              <span className="truncate">{mine ? mine.name : "Crew"}</span>
            </PanelTitle>
            {mine?.boss && title === null ? (
              <button type="button" onClick={() => setTitle(mine.name)} aria-label="Cambiar el nombre de la crew" title="Cambiar el nombre" className="tap-area flex size-8 shrink-0 items-center justify-center rounded-lg border-2 border-ink bg-card">
                <Pencil className="size-4" aria-hidden="true" />
              </button>
            ) : null}
          </div>
          <CloseButton onClick={close} />
        </div>
        {mine?.boss && title !== null ? (
          <form
            className="flex flex-col gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void crew.title(title).then((ok) => ok && setTitle(null));
            }}
          >
            <input
              value={title}
              autoFocus
              maxLength={CREW_NAME_MAX}
              autoComplete="off"
              aria-label="Nombre nuevo de la crew"
              onChange={(e) => setTitle(e.target.value)}
              onKeyDown={(e) => e.stopPropagation()}
              className="rounded-lg border-[3px] border-ink bg-card px-2 py-2 text-base outline-none focus-visible:outline-4 focus-visible:outline-trim"
            />
            <div className="flex gap-2">
              <PixelButton type="submit" className="flex-1" disabled={view.busy || title.trim().length < CREW_NAME_MIN}>
                {view.busy ? "Guardando…" : "Guardar"}
              </PixelButton>
              <PixelButton
                tone="paper"
                className="flex-1"
                onClick={() => {
                  setTitle(null);
                  crew.clearError();
                }}
              >
                Cancelar
              </PixelButton>
            </div>
          </form>
        ) : null}
        <UpdateNote />
        {view.error ? (
          <p role="alert" className="rounded-md border-2 border-ink bg-destructive/15 px-2 py-1.5 text-xs font-semibold leading-snug">
            {view.error}
          </p>
        ) : null}

        {!signedIn ? (
          <div className="flex flex-col gap-2">
            <p className="text-sm leading-snug">Las crews se guardan en tu cuenta: entrá con Google para armar una o para que te inviten.</p>
            <PixelButton onClick={() => account.signIn()}>Entrar con Google</PixelButton>
          </div>
        ) : !view.ready ? (
          <p className="flex items-center gap-2 text-sm">
            <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> Cargando…
          </p>
        ) : !mine ? (
          <>
            {view.invites.length ? (
              <section className="flex flex-col gap-1.5">
                <h3 className="font-display text-[11px] uppercase leading-none text-muted-foreground">Te invitaron</h3>
                <ul className="flex flex-col gap-1.5">
                  {view.invites.map((inv) => (
                    <li key={inv.id} className="flex items-center gap-2 rounded-lg border-[3px] border-ink bg-accent px-2 py-2 text-accent-foreground shadow-[3px_3px_0_0_var(--ink)]">
                      <span className="min-w-0 flex-1 text-sm leading-snug">
                        <b>{inv.name}</b>
                        {inv.by ? <span className="block text-xs">de {inv.by}</span> : null}
                      </span>
                      <button type="button" className={SMALL} disabled={view.busy} onClick={() => void crew.accept(inv.id)}>
                        Sumarme
                      </button>
                      <button type="button" className={SMALL} disabled={view.busy} onClick={() => void crew.decline(inv.id)} aria-label={`No sumarme a ${inv.name}`}>
                        No
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
            <section className="flex flex-col gap-2 rounded-lg border-[3px] border-ink bg-card p-3 shadow-[3px_3px_0_0_var(--ink)]">
              <Need have={view.tricks} need={CREW_FOUND_TRICKS} label="Para armar tu crew" />
              <p className="text-[11px] leading-snug text-muted-foreground">Los que ya aprendiste están en la pausa, en Trucos.</p>
            </section>
            {view.tricks >= CREW_FOUND_TRICKS ? (
              <form
                className="flex flex-col gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  void crew.create(name).then((ok) => ok && setName(""));
                }}
              >
                <label htmlFor="crew-name" className="font-display text-[11px] uppercase leading-none text-muted-foreground">
                  Nombre de tu crew
                </label>
                <input
                  id="crew-name"
                  value={name}
                  maxLength={CREW_NAME_MAX}
                  autoComplete="off"
                  placeholder="Los de Villa Luro"
                  onChange={(e) => setName(e.target.value)}
                  onKeyDown={(e) => e.stopPropagation()}
                  className="rounded-lg border-[3px] border-ink bg-card px-2 py-2 text-sm outline-none focus-visible:outline-4 focus-visible:outline-trim"
                />
                <PixelButton type="submit" disabled={view.busy || name.trim().length < 3}>
                  {view.busy ? "Armando…" : "Armar la crew"}
                </PixelButton>
              </form>
            ) : (
              <p className="text-xs leading-snug">Ya te pueden invitar: pedile a alguien con crew que te sume desde su menú.</p>
            )}
          </>
        ) : (
          <>
            <section className="flex flex-col gap-1.5">
              <h3 className="font-display text-[11px] uppercase leading-none text-muted-foreground">
                La crew · {mine.members.length}/{CREW_MAX}
              </h3>
              <ul className="flex flex-col gap-1.5">
                {mine.members.map((m) => {
                  const here = online.get(m.tag);
                  const me = !here && m.tag === legacyTag();
                  return (
                    <li key={m.tag} className="flex items-center gap-2 rounded-lg border-2 border-ink bg-card px-2 py-1.5">
                      <span className={cn("size-2.5 shrink-0 rounded-full border-2 border-ink", here || me ? "bg-[#7ad35a]" : "bg-muted")} aria-label={here || me ? "En el park" : "No está"} role="img" />
                      <span className="flex min-w-0 flex-1 items-center gap-1 text-sm font-bold leading-snug">
                        {/* (riding now: the name they have now, even before the crew gets it) */}
                        <span className="truncate">{here?.name || m.name}</span>
                        {m.boss ? <Crown className="size-3.5 shrink-0" aria-label="Armó la crew" /> : null}
                        {me ? <span className="text-xs font-normal text-muted-foreground">(vos)</span> : null}
                        {here?.voice ? <Mic className="size-3.5 shrink-0 opacity-70" aria-label="Con voz" /> : null}
                      </span>
                      {here ? (
                        <button type="button" className={SMALL} disabled={!canFilm} onClick={() => film(m.tag)} title={canFilm ? `Filmar a ${m.name}` : "Volvé a patinar para filmar"}>
                          <Video className="size-3.5" aria-hidden="true" /> Filmar
                        </button>
                      ) : null}
                      {mine.boss && !m.boss && !me ? (
                        <button type="button" className={SMALL} disabled={view.busy} onClick={() => void crew.kick(m.tag)} aria-label={`Sacar a ${m.name} de la crew`} title="Sacar de la crew">
                          <UserMinus className="size-3.5" aria-hidden="true" />
                        </button>
                      ) : null}
                    </li>
                  );
                })}
                {mine.invited.map((i) => (
                  <li key={i.tag} className="flex items-center gap-2 rounded-lg border-2 border-dashed border-ink/60 px-2 py-1.5 text-muted-foreground">
                    <span className="min-w-0 flex-1 truncate text-sm">{i.name} · invitado</span>
                    {mine.boss ? (
                      <button type="button" className={SMALL} disabled={view.busy} onClick={() => void crew.uninvite(i.tag)}>
                        Cancelar
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
            {mine.boss ? (
              inviting ? (
                <section className="flex flex-col gap-1.5">
                  <h3 className="font-display text-[11px] uppercase leading-none text-muted-foreground">Invitar a quien está en el park</h3>
                  {candidates.length ? (
                    <ul className="flex max-h-48 flex-col gap-1 overflow-y-auto">
                      {candidates.map((p) => (
                        <li key={p.id} className="flex items-center gap-2 rounded-md border-2 border-ink bg-card px-2 py-1">
                          <span className="min-w-0 flex-1 truncate text-sm">{p.name}</span>
                          <button type="button" className={SMALL} disabled={view.busy} onClick={() => void crew.invite({ id: p.id, tag: p.tag, name: p.name })}>
                            <UserPlus className="size-3.5" aria-hidden="true" /> Invitar
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-xs text-muted-foreground">{live.status === "online" ? "No hay nadie más en el park ahora." : "Sin conexión al park."}</p>
                  )}
                  <p className="text-[11px] leading-snug text-muted-foreground">Tienen que haber entrado con Google.</p>
                  <button type="button" className={cn(SMALL, "self-start")} onClick={() => setInviting(false)}>
                    Listo
                  </button>
                </section>
              ) : (
                <PixelButton tone="paper" disabled={mine.members.length + mine.invited.length >= CREW_MAX} onClick={() => setInviting(true)}>
                  <UserPlus className="size-4" aria-hidden="true" /> Invitar
                </PixelButton>
              )
            ) : null}
            <PixelButton
              tone="paper"
              disabled={live.status !== "online"}
              onClick={() => {
                close();
                chatChannel.set("crew");
                chatPanel.set(true);
              }}
            >
              <MessageCircle className="size-4" aria-hidden="true" /> Chat de la crew
            </PixelButton>
            <label className="flex items-center gap-2 rounded-lg border-2 border-ink bg-card px-2 py-2 text-sm leading-snug">
              <input type="checkbox" className="size-4 accent-[var(--ink)]" checked={view.muteGlobal} onChange={(e) => crew.setMuteGlobal(e.target.checked)} />
              <span>
                <b>Silenciar el global</b>
                <span className="block text-xs text-muted-foreground">Del chat y la voz del park solo te queda tu crew (y solo ellos te escuchan).</span>
              </span>
            </label>
            {leaving ? (
              <div className="flex flex-col gap-2 rounded-lg border-2 border-ink p-2">
                <p className="text-sm leading-snug">
                  ¿Salir de {mine.name}?{mine.boss && mine.members.length > 1 ? " La crew queda a cargo de quien esté hace más tiempo." : mine.members.length === 1 ? " Sos el último: la crew se deshace." : ""}
                </p>
                <div className="flex gap-2">
                  <PixelButton tone="paper" className="flex-1" disabled={view.busy} onClick={() => void crew.leave().then(() => setLeaving(false))}>
                    Salir
                  </PixelButton>
                  <PixelButton className="flex-1" onClick={() => setLeaving(false)}>
                    Quedarme
                  </PixelButton>
                </div>
              </div>
            ) : (
              <button type="button" onClick={() => setLeaving(true)} className="self-center text-xs underline">
                Salir de la crew
              </button>
            )}
          </>
        )}
      </GbcPanel>
    </div>
  );
}

/** Your own tag (you aren't in the list of who's online). */
const legacyTag = () => legacy.myTag;
