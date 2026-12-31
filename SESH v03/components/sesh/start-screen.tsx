"use client";

import { useL } from "@/lib/use-lang";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import useSWR from "swr";
import { Trophy, Users } from "lucide-react";
import { levelOf } from "@/lib/comp/prestige";
import { account } from "@/lib/account";
import { legacy } from "@/lib/legacy/client";
import { menuMusic } from "@/lib/skate/audio/menu-music";
import { controls } from "@/lib/skate/input";
import { menuView } from "@/lib/skate/menu-view";
import { track } from "@/lib/metrics";
import { DEFAULT_PREFS, PLAYER_CATS, isPlayerCat, NAME_MAX, STANCES, START_AREAS, prefs } from "@/lib/skate/prefs";
import { session } from "@/lib/skate/session";
import { cn } from "@/lib/utils";
import { GoogleButton } from "./google-button";
import { HowToPlay } from "./how-to-play";
import { Loading, ParkLoading } from "./park-loading";
import { PixelButton } from "./ui/pixel";
import { MIN_AGE } from "@/lib/legal";
import { formatPoints } from "./use-hud";
import { GhostInvite } from "./ghost-ui";
import { hasInsult } from "@/lib/profanity.mjs";
import { InviteWelcome } from "./invite-ui";
import { RankPopup } from "./weekly-top";

const fetchOnline = async (url: string): Promise<number | null> => {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) return null;
  return ((await res.json()) as { players: number | null }).players;
};

/**
 * The home screen: first the choice (log in with Google, which keeps your
 * progress, or "Patinar ya!" as a guest: straight to the park, as the
 * cockroach), over the live park; logged in, your menu.
 */
export function StartScreen() {
  const me = useSyncExternalStore(account.subscribe, account.get, account.get);
  // Without the login set up (playing locally), the full menu as before is a tap away.
  const [noLogin, setNoLogin] = useState(false);
  // Your coins, skins and boards (and the park's graffiti) come from the park server.
  useEffect(() => legacy.start(), []);
  useEffect(() => {
    void account.load();
    // Back from a guest session: the choice again.
    account.leaveGuest();
  }, []);
  // The soundtrack, while you're here.
  useEffect(() => {
    menuMusic.set(true);
    return () => menuMusic.set(false);
  }, []);
  if (me.status === "in" || noLogin) return <FullMenu />;
  if (me.entering) return <Entering />;
  return <Welcome loading={me.status === "loading"} configured={me.configured} failed={me.result === "error"} onNoLogin={() => setNoLogin(true)} />;
}

/** What a guest is called in the park ("Patinar ya!" doesn't ask). */
const GUEST_NAME = "Cucaracha";
/** The name you had picked, kept while you skate as a guest. */
const KEPT_NAME = "sesh-name-kept";

function Welcome({ loading, configured, failed, onNoLogin }: { loading: boolean; configured: boolean; failed: boolean; onNoLogin: () => void }) {
  const L = useL();
  const [help, setHelp] = useState(false);
  useEffect(() => menuView.setStage("park"), []);

  // Straight to the park: nothing to fill in.
  const skateAsGuest = (tapped = true) => {
    const name = prefs.get().name.trim();
    try {
      if (name && name !== GUEST_NAME) localStorage.setItem(KEPT_NAME, name);
    } catch {
      // No storage: the name is picked again.
    }
    // Guests ride the cockroach, from the entrance.
    prefs.set({ character: "cucaracha", area: START_AREAS[0]!.id, name: GUEST_NAME });
    // (it can only be asked for on a tap)
    if (tapped && controls.gyro === "off" && window.matchMedia("(pointer: coarse)").matches) void controls.enableGyro();
    account.playAsGuest();
    track("play_tap", { guest: 1 });
    session.start();
  };
  // A tap from before this was running (app/layout.tsx): in, once it's known you aren't signed in.
  const early = useRef(skateAsGuest);
  useEffect(() => {
    early.current = skateAsGuest;
  });
  useEffect(() => {
    (window as unknown as { __seshUp?: boolean }).__seshUp = true;
    const root = document.documentElement;
    if (loading || !root.dataset.earlyTap) return;
    delete root.dataset.earlyTap;
    early.current(false);
  }, [loading]);

  return (
    <div className="pointer-events-auto absolute inset-0 z-20 overflow-y-auto text-card-foreground">
      <MenuFilm />
      <div className="relative mx-auto flex min-h-full w-full max-w-xs flex-col gap-5 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-[max(1.75rem,env(safe-area-inset-top))] short:max-w-3xl short:flex-row short:items-center short:gap-8 short:py-4">
        <GameTitle className="short:mb-12 short:w-1/2" />

        <ParkLoading className="my-auto short:absolute short:left-0 short:top-[72%] short:w-1/2" />

        <SkatingNow className="self-center short:absolute short:left-0 short:top-[74%] short:w-1/2" />

        <div className="flex w-full flex-col gap-3 short:my-auto short:w-1/2">
          <GhostInvite />
          <InviteWelcome />
          <GoogleButton />
          <PixelButton autoFocus data-early onClick={() => skateAsGuest()} className="py-4 text-[15px]">
            {L("Patinar ya!", "Skate now!")}
          </PixelButton>
          {failed ? (
            <p role="alert" className="rounded-lg border-2 border-ink bg-card px-2 py-1.5 text-sm leading-snug text-destructive">
              {L("No se pudo entrar con Google. Probá de nuevo.", "Couldn't sign in with Google. Try again.")}
            </p>
          ) : null}
          {!loading && !configured ? (
            <p className="rounded-lg border-2 border-ink bg-card px-2 py-1.5 text-xs leading-snug text-muted-foreground">
              {L("El login con Google todavía no está configurado.", "Google sign-in isn't set up yet.")}{" "}
              <button type="button" onClick={onNoLogin} className="underline">
                {L("Seguir sin cuenta", "Play without an account")}
              </button>
            </p>
          ) : null}
          <PixelButton tone="paper" onClick={() => setHelp(true)}>
            {L("Cómo jugar", "How to play")}
          </PixelButton>
          <LegalNote />
        </div>
      </div>
      {help ? <HowToPlay onClose={() => setHelp(false)} /> : null}
    </div>
  );
}

/** The game's title: the logo with BETA in it (SESHBETA_LOGO, Julián 27-dic; it took the place of the BETA sticker). */
function GameTitle({ className }: { className?: string }) {
  return (
    <div className={cn("relative w-full", className)}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/sesh-beta-logo.svg" alt="SESH Beta" width={611} height={205} className="h-auto w-full" />
    </div>
  );
}

/** How many are in the park right now: once it's drawn, and only if there's someone. */
function SkatingNow({ className }: { className?: string }) {
  const L = useL();
  const ready = useSyncExternalStore(menuView.subscribe, menuView.ready, () => false);
  const { data: online } = useSWR("/api/online", fetchOnline, { refreshInterval: 60_000 });
  if (!ready || !online) return null;
  return (
    <p className={cn("flex justify-center", className)}>
      <span className="flex items-center gap-2 rounded-lg border-2 border-ink bg-card px-2.5 py-1.5 font-display text-[12px] uppercase leading-none text-card-foreground">
        <span aria-hidden="true" className="size-2.5 rounded-full border-2 border-ink bg-[#3ecf5a]" />
        {online} {L("patinando ahora", "skating now")}
      </span>
    </p>
  );
}

/** Signed in here before, or just back from Google: your account's on its way (no buttons to hit by mistake). */
function Entering() {
  const L = useL();
  useEffect(() => menuView.setStage("park"), []);
  return (
    <div className="pointer-events-auto absolute inset-0 z-20 text-card-foreground">
      <MenuFilm />
      <div className="relative mx-auto flex min-h-full w-full max-w-xs flex-col px-4 pt-[max(1.75rem,env(safe-area-inset-top))]">
        <GameTitle className="short:mx-auto short:w-1/2" />
        <Loading className="absolute inset-x-0 top-1/2">{L("Entrando a tu cuenta…", "Signing you in…")}</Loading>
      </div>
    </div>
  );
}

/** The film look over the live park behind the menu (and a plain background until it's drawn). */
function MenuFilm() {
  const ready = useSyncExternalStore(menuView.subscribe, menuView.ready, () => false);
  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden">
      <div className={cn("menu-wait absolute inset-0 transition-opacity duration-700", ready && "opacity-0")} />
      <div className="menu-grain absolute -inset-16" />
      <div className="menu-vignette absolute inset-0" />
    </div>
  );
}

/** Under the menu: playing means accepting the terms (and the minimum age). Opens in a new tab so the game isn't lost. */
function LegalNote() {
  const L = useL();
  return (
    <p className="text-center text-[11px] leading-snug text-white [text-shadow:0_1px_3px_rgba(0,0,0,0.9)]">
      {L("Al jugar aceptás los", "By playing you accept the")}{" "}
      <a href="/legal#terminos" target="_blank" rel="noopener" className="underline">
        {L("Términos", "Terms")}
      </a>{" "}
      {L("y la", "and the")}{" "}
      <a href="/legal#privacidad" target="_blank" rel="noopener" className="underline">
        {L("Política de privacidad", "Privacy policy")}
      </a>
      . {L(`Menores de ${MIN_AGE} años, solo con permiso de un adulto.`, `Under ${MIN_AGE}, only with an adult's permission.`)}
    </p>
  );
}

/**
 * Your menu: your character standing in the park, dressed as in the game and board in hand (the arrows
 * change who rides), your name, level, best combo and coins, Skate, the stance and the ranking (a pop-up). Further down,
 * watching and how to play.
 */
function FullMenu() {
  const L = useL();
  const [help, setHelp] = useState(false);
  const [rank, setRank] = useState(false);
  const closeRank = useCallback(() => setRank(false), []);
  const me = useSyncExternalStore(account.subscribe, account.get, account.get);
  const current = useSyncExternalStore(prefs.subscribe, prefs.get, () => DEFAULT_PREFS);
  const park = useSyncExternalStore(legacy.subscribe, legacy.get, legacy.get);
  const { data: online } = useSWR("/api/online", fetchOnline, { refreshInterval: 60_000 });
  // Signed in with Google: one of the cats, all yours (the cockroach is the guests').
  const [viewing, setViewing] = useState(() => Math.max(0, PLAYER_CATS.findIndex((c) => c.id === current.character)));
  const shown = PLAYER_CATS[viewing]!;
  const scroller = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);

  // (a guest's cockroach or an older pick: the cat on show)
  useEffect(() => {
    if (!isPlayerCat(current.character)) prefs.set({ character: shown.id });
  }, [current.character, shown.id]);
  // Back from skating as a guest: your own name again.
  useEffect(() => {
    if (prefs.get().name !== GUEST_NAME) return;
    let kept = "";
    try {
      kept = localStorage.getItem(KEPT_NAME) ?? "";
    } catch {
      // No storage.
    }
    prefs.set({ name: kept });
  }, []);

  // The character stands in the space left for them, also as the menu scrolls.
  useLayoutEffect(() => {
    const el = stage.current;
    const box = scroller.current;
    if (!el || !box) return;
    const place = () => {
      const r = el.getBoundingClientRect();
      menuView.setRect({ x: r.left, y: r.top, w: r.width, h: r.height });
    };
    menuView.setStage("rider");
    place();
    const watch = new ResizeObserver(place);
    watch.observe(el);
    watch.observe(box);
    box.addEventListener("scroll", place, { passive: true });
    return () => {
      watch.disconnect();
      box.removeEventListener("scroll", place);
      menuView.setRect(null);
    };
  }, []);

  const browse = (step: number) => {
    const next = (viewing + step + PLAYER_CATS.length) % PLAYER_CATS.length;
    setViewing(next);
    prefs.set({ character: PLAYER_CATS[next]!.id });
  };

  const skate = () => {
    // A name with an insult isn't shown to anyone (the servers turn it into "Skater" too).
    if (hasInsult(current.name, true)) prefs.set({ name: "" });
    // Only a character that's yours. Everyone starts at the entrance, by Christian (there's no area pick any more).
    if (!isPlayerCat(current.character)) prefs.set({ character: shown.id });
    if (current.area !== START_AREAS[0]?.id) prefs.set({ area: START_AREAS[0]!.id });
    // Ask for motion access inside the tap on touch devices (iOS requirement).
    if (controls.gyro === "off" && window.matchMedia("(pointer: coarse)").matches) void controls.enableGyro();
    track("play_tap", { guest: 0 });
    session.start();
  };

  return (
    <div ref={scroller} className="pointer-events-auto absolute inset-0 z-20 overflow-y-auto text-card-foreground">
      <MenuFilm />
      <div className="relative min-h-full">
        {/* (the park fades into the dark under the buttons) */}
        <div aria-hidden="true" className="menu-fade pointer-events-none absolute inset-0" />
        <div className="relative mx-auto flex w-full max-w-xs flex-col px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-[max(1.5rem,env(safe-area-inset-top))]">
          <GameTitle className="short:mx-auto short:w-1/2" />

          <div ref={stage} className="relative mt-5 h-[calc(clamp(9.5rem,36dvh,22rem)-1.25rem)] short:mt-4 short:h-[8.5rem]">
            <ParkLoading className="absolute inset-0 justify-center" />
            <span className="sr-only" aria-live="polite">
              Personaje {viewing + 1} de {PLAYER_CATS.length}
            </span>
            <StageArrow side="left" label={L("Personaje anterior", "Previous character")} onClick={() => browse(-1)} />
            <StageArrow side="right" label={L("Personaje siguiente", "Next character")} onClick={() => browse(1)} />
          </div>

          <label className="flex items-center rounded-lg border-[3px] border-ink bg-card px-3 py-2 shadow-[3px_3px_0_0_var(--ink)] focus-within:outline-4 focus-within:outline-offset-2 focus-within:outline-trim">
            <span className="sr-only">{L("Tu nombre", "Your name")}</span>
            <input
              id="sesh-name"
              value={current.name}
              maxLength={NAME_MAX}
              autoComplete="nickname"
              placeholder={L("Tu nombre", "Your name")}
              onChange={(event) => prefs.set({ name: event.target.value })}
              onBlur={() => prefs.set({ name: current.name.trim() })}
              className="min-w-0 flex-1 bg-transparent text-base leading-relaxed outline-none placeholder:text-muted-foreground"
            />
          </label>
          {current.name && hasInsult(current.name, true) ? (
            <p role="alert" className="-mt-1 px-1 text-sm font-semibold leading-snug text-destructive">
              {L('Ese nombre no va: en el park hay chicos. Elegí otro o vas a patinar como "Skater".', 'That name won\'t do: there are kids in the park. Pick another or you\'ll skate as "Skater".')}
            </p>
          ) : null}

          <div className="flex items-center justify-between gap-2 px-1 pb-1.5 pt-3 font-display text-lg leading-none tabular-nums">
            <span className="hud-ink text-white" title={L("Tu nivel (sube ganando competencias)", "Your level (goes up by winning competitions)")}>
              {L("Niv.", "Lvl")} {levelOf(park.prestige)}
            </span>
            <span className="hud-ink flex items-center gap-1 text-accent">
              {formatPoints(park.bestCombo)}
              <span className="flex flex-col text-[11px] uppercase leading-[0.85]">
                <span>{L("Máx.", "Best")}</span>
                <span>combo</span>
              </span>
            </span>
            <span className="hud-ink text-[#7ad35a]">
              ${park.coins === null ? "…" : formatPoints(park.coins)}
              <span className="sr-only"> {L("monedas", "coins")}</span>
            </span>
          </div>

          <GhostInvite />
          <PixelButton autoFocus onClick={skate} className="py-3.5 text-[17px]">
            {L("Patinar", "Skate")}
          </PixelButton>

          <div className="mt-3 grid grid-cols-2 gap-3">
            <div className="col-span-2 grid grid-cols-2 gap-2" role="group" aria-label="Stance">
              {STANCES.map((option) => {
                const active = option.id === current.stance;
                return (
                  <button
                    key={option.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => prefs.set({ stance: option.id })}
                    className={cn(
                      "min-h-11 rounded-lg border-[3px] border-ink font-display text-[13px] uppercase leading-none shadow-[2px_2px_0_0_var(--ink)]",
                      active ? "bg-secondary text-secondary-foreground" : "bg-card text-muted-foreground",
                    )}
                  >
                    {option.name}
                  </button>
                );
              })}
            </div>
            <PixelButton tone="paper" onClick={() => setRank(true)} className="col-span-2 flex-row gap-2 py-2.5">
              <Trophy className="size-5 shrink-0" aria-hidden="true" />
              Rank
            </PixelButton>
            <PixelButton tone="paper" onClick={() => session.watch()} className="flex-row gap-2 px-2 py-2">
              <Users className="size-5 shrink-0" aria-hidden="true" />
              <span className="flex flex-col items-start gap-0.5">
                <span className="leading-none">{L("Mirar", "Watch")}</span>
                <span className="text-[11px] leading-none text-muted-foreground">{typeof online === "number" ? `${online} online` : L("espectador", "spectator")}</span>
              </span>
            </PixelButton>
            <PixelButton tone="paper" onClick={() => setHelp(true)} className="px-2">
              {L("Cómo jugar", "How to play")}
            </PixelButton>
          </div>

          <div className="mt-5 flex flex-col gap-3">
            <LegalNote />
            {me.status === "in" ? (
              <p className="text-center text-xs text-white/80">
                {me.name ? L(`Hola, ${me.name}. `, `Hi, ${me.name}. `) : ""}{L("Tu progreso se guarda en tu cuenta de Google.", "Your progress is saved to your Google account.")}{" "}
                <button type="button" onClick={() => void account.signOut()} className="underline">
                  {L("Salir", "Sign out")}
                </button>
              </p>
            ) : null}
          </div>
        </div>
      </div>
      {help ? <HowToPlay onClose={() => setHelp(false)} /> : null}
      {rank ? <RankPopup onClose={closeRank} /> : null}
    </div>
  );
}

/** The big arrows at the character's sides. */
function StageArrow({ side, label, onClick }: { side: "left" | "right"; label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} className={cn("absolute bottom-[18%] flex size-14 items-center justify-center active:scale-90", side === "left" ? "-left-4" : "-right-4")}>
      <svg viewBox="0 0 24 24" className={cn("size-10", side === "right" && "-scale-x-100")} fill="none" strokeLinecap="square" aria-hidden="true">
        <path d="M15.5 5.5 L7.5 12 L15.5 18.5" stroke="var(--ink)" strokeWidth="7.5" />
        <path d="M15.5 5.5 L7.5 12 L15.5 18.5" stroke="#fff" strokeWidth="3.4" />
      </svg>
    </button>
  );
}
