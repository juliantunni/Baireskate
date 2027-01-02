"use client";

import { L, english, lang, setLang } from "@/lib/i18n";
import { useEffect, useCallback, useState, useSyncExternalStore } from "react";
import { account } from "@/lib/account";
import { npc } from "@/lib/quests/npc";
import { legacy } from "@/lib/legacy/client";
import { parkClock } from "@/lib/skate/clock";
import { TIMES } from "@/lib/skate/prefs";
import { GRAPHICS, graphics, graphicsChoices } from "@/lib/skate/graphics";
import { LEVEL } from "@/lib/skate/level";
import { LevelPause } from "./level-pause";
import { cn } from "@/lib/utils";
import { session } from "@/lib/skate/session";
import { haptics } from "@/lib/skate/haptics";
import { chill } from "@/lib/skate/chill";
import { sfx } from "@/lib/skate/audio/sfx";
import { GamepadSettings } from "./gamepad-ui";
import { HowToPlay } from "./how-to-play";
import { AchievementsPanel } from "./achievements-ui";
import { ProgressPanel } from "./progress-ui";
import { TricksPanel } from "./tricks-ui";
import { InvitePanel, askedToInvite } from "./invite-ui";
import { INVITE_COINS } from "@/lib/invite";
import { PauseChat } from "./chat-box";
import { GuestCoins, SystemButtons } from "./hud-top";
import { NewsDot } from "./news-dot";
import { tanda } from "@/lib/skate/tanda";
import { DailyCard } from "./goals-ui";
import { glossary } from "@/lib/glossary/store";
import { glossaryEditor } from "@/lib/glossary/editor";
import { SeshHost } from "./sesh-host";
import { WeeklyCard } from "./weekly-card";
import { CloseButton } from "./ui/close-button";
import { GbcPanel, PanelTitle, PixelButton } from "./ui/pixel";

type Clean = "graffiti" | "wear" | "all";

const CLEAN_TEXT: Record<Clean, string> = {
  graffiti: L("Se borran todos los graffitis del parque.", "All the park's graffiti gets erased."),
  wear: L("Se limpian la mugre y las marcas de ruedas del piso.", "The dirt and wheel marks on the floor get cleaned."),
  all: L("Se borran los graffitis y se limpia todo el piso.", "The graffiti gets erased and the whole floor cleaned."),
};

export function PauseMenu() {
  const [help, setHelp] = useState(false);
  const [invite, setInvite] = useState(askedToInvite);
  const closeInvite = useCallback(() => setInvite(false), []);
  const [pad, setPad] = useState(false);
  const [logros, setLogros] = useState(false);
  const [progreso, setProgreso] = useState(false);
  const [trucos, setTrucos] = useState(false);
  const [cleaning, setCleaning] = useState(false);
  const [gfx, setGfx] = useState(false);
  const gfxChoice = useSyncExternalStore(graphics.subscribe, graphics.choice, () => "auto" as const);
  const gfxLevel = useSyncExternalStore(graphics.subscribe, graphics.level, () => "alta" as const);
  const [confirm, setConfirm] = useState<Clean | null>(null);
  // "Borrar mi cuenta": 1 explains what goes, 2 is the last chance.
  const [wipe, setWipe] = useState<0 | 1 | 2>(0);
  const [wiping, setWiping] = useState(false);
  const [wipeError, setWipeError] = useState<string | null>(null);
  const me = useSyncExternalStore(account.subscribe, account.get, account.get);
  const deleteEverything = async () => {
    setWiping(true);
    setWipeError(null);
    try {
      await account.deleteEverything();
    } catch (error) {
      setWipeError(error instanceof Error ? error.message : L("No se pudo borrar.", "Couldn't delete it."));
      setWiping(false);
    }
  };
  // Online the park is everyone's: you can only take your own graffiti down, and the floor stays as ridden.
  const { shared, admin } = useSyncExternalStore(legacy.subscribe, legacy.get, legacy.get);
  const sfxLevel = useSyncExternalStore(sfx.subscribe, sfx.sfxVolume, () => 1);
  const musicLevel = useSyncExternalStore(sfx.subscribe, sfx.musicVolume, () => 1);
  const buzz = useSyncExternalStore(haptics.subscribe, haptics.on, () => true);
  const chilling = useSyncExternalStore(chill.subscribe, chill.on, () => false);
  const chillHint = useSyncExternalStore(npc.subscribe, () => npc.get().chillHint, () => false);
  // (seen: the HUD stops pointing here once they go)
  useEffect(() => () => npc.chillFound(), []);
  const manualTime = useSyncExternalStore(parkClock.subscribe, parkClock.getManual, () => null);

  const main = !wipe && !confirm && !cleaning && !gfx;

  const clean = (what: Clean) => {
    if (what !== "wear") legacy.clearGraffiti();
    if (what !== "graffiti") legacy.clearWear();
    setConfirm(null);
    setCleaning(false);
  };

  return (
    <div
      className="pointer-events-auto absolute inset-0 z-20 flex flex-col items-center gap-3 bg-ink/60 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-4 short:gap-2 short:pt-2"
      // A tap outside the menu goes back to the game.
      onClick={(event) => {
        if (event.target === event.currentTarget) session.resume();
      }}
    >
      <GbcPanel role="dialog" aria-modal="true" aria-labelledby="pause-title" className="my-auto flex min-h-0 w-full max-w-xs flex-col gap-4 overflow-y-auto overscroll-contain p-5 short:max-w-lg short:gap-2 short:p-3">
        <div className="flex min-h-11 items-center justify-between gap-2">
          <PanelTitle id="pause-title" className={main ? "text-xl" : undefined}>
            {wipe ? L("Borrar mi cuenta", "Delete my account") : confirm ? L("¿Seguro?", "Sure?") : cleaning ? L("Limpiar el parque", "Clean the park") : gfx ? L("Gráficos", "Graphics") : L("Pausa", "Pause")}
          </PanelTitle>
          <div className="flex shrink-0 items-center gap-2">
            {main ? <SystemButtons /> : null}
            <CloseButton onClick={() => session.resume()} disabled={wiping} label={L("Cerrar la pausa y seguir", "Close the pause and keep playing")} className="size-11 disabled:opacity-50" />
          </div>
        </div>
        {main && !LEVEL ? <GuestCoins /> : null}
        {main && !LEVEL ? <WeeklyCard /> : null}
        {main && !LEVEL ? <DailyCard /> : null}
        {main ? (
          // MODO NITRO / MODO CHILL (Julián 28-dic): between the day's goals and Seguir; its notice comes on resuming.
          <div className="grid shrink-0 grid-cols-2 gap-2" role="group" aria-label={L("Modo de juego", "Game mode")}>
            {(["nitro", "chill"] as const).map((mode) => {
              const on = (mode === "chill") === chilling;
              return (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={on}
                  onClick={() => chill.pick(mode)}
                  className={cn(
                    "min-h-11 rounded-lg border-[3px] border-ink px-2 py-2 font-display text-[13px] uppercase leading-none",
                    on ? "bg-primary shadow-[2px_2px_0_0_var(--ink)]" : "bg-card text-muted-foreground",
                    chillHint && mode === "chill" && !on && "quest-pulse",
                  )}
                >
                  {L(`Modo ${mode}`, `${mode} mode`)}
                </button>
              );
            })}
          </div>
        ) : null}
        {wipe === 1 ? (
          <div className="flex flex-col gap-3">
            <p className="text-sm leading-snug">
              {english
                ? `Deleted forever: ${me.status === "in" ? "your account and " : ""}all your progress: coins, purchases, boards, clothes, quests, achievements, your place in the rankings and your graffiti${me.status === "in" ? ", and your Google account gets unlinked" : ""}. Also what this browser saved about you.`
                : `Se borran para siempre ${me.status === "in" ? "tu cuenta y " : ""}todo tu progreso: monedas, compras, tablas, ropa, quests, logros, tu lugar en los rankings y tus graffitis${me.status === "in" ? ", y se desvincula tu cuenta de Google" : ""}. También lo que este navegador guardó de vos.`}
            </p>
            <p className="text-sm leading-snug">{L("No se puede deshacer.", "It can't be undone.")}</p>
            <PixelButton tone="paper" onClick={() => setWipe(2)}>
              {L("Sí, quiero borrar todo", "Yes, delete everything")}
            </PixelButton>
            <PixelButton autoFocus onClick={() => setWipe(0)}>
              {L("No, volver", "No, go back")}
            </PixelButton>
          </div>
        ) : wipe === 2 ? (
          <div className="flex flex-col gap-3">
            <p className="text-sm font-semibold leading-snug">{L("¿Última palabra? Después de esto empezás de cero, como un jugador nuevo.", "Final answer? After this you start from scratch, like a new player.")}</p>
            <PixelButton tone="paper" disabled={wiping} onClick={() => void deleteEverything()} className="text-destructive">
              {wiping ? L("Borrando…", "Deleting…") : L("Borrar para siempre", "Delete forever")}
            </PixelButton>
            <PixelButton autoFocus disabled={wiping} onClick={() => setWipe(0)}>
              {L("Mejor no", "Better not")}
            </PixelButton>
            {wipeError ? (
              <p role="alert" className="text-sm leading-snug text-destructive">
                {wipeError}
              </p>
            ) : null}
          </div>
        ) : confirm ? (
          <div className="flex flex-col gap-3">
            <p className="text-sm leading-snug">
              {shared ? L("Se borran todos los graffitis que pintaste vos. Los de los demás quedan. No se puede deshacer.", "All the graffiti you painted gets erased. Everyone else's stays. It can't be undone.") : L(`${CLEAN_TEXT[confirm]} Es para todos los que juegan este parque y no se puede deshacer.`, `${CLEAN_TEXT[confirm]} It's for everyone who plays this park and it can't be undone.`)}
            </p>
            <PixelButton autoFocus onClick={() => clean(confirm)}>
              {L("Sí, borrar", "Yes, delete")}
            </PixelButton>
            <PixelButton tone="paper" onClick={() => setConfirm(null)}>
              No
            </PixelButton>
          </div>
        ) : gfx ? (
          // Quality: the choice applies at once (the game shows behind the menu), kept on this device.
          <div className="flex flex-col gap-2">
            <div className="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label={L("Calidad de los gráficos", "Graphics quality")}>
              {graphicsChoices().map((g) => {
                const on = gfxChoice === g.id;
                return (
                  <button
                    key={g.id}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => graphics.set(g.id)}
                    className={cn("rounded-lg border-[3px] border-ink px-2 py-2 font-display text-sm uppercase leading-none", on ? "bg-primary text-ink" : "bg-card")}
                  >
                    {g.name}
                  </button>
                );
              })}
            </div>
            <p className="min-h-[3lh] text-xs leading-snug text-muted-foreground">
              {GRAPHICS.find((g) => g.id === gfxChoice)?.text}
              {gfxChoice === "auto" ? L(` Ahora: ${GRAPHICS.find((g) => g.id === gfxLevel)?.name.toLowerCase()}.`, ` Now: ${GRAPHICS.find((g) => g.id === gfxLevel)?.name.toLowerCase()}.`) : ""}
            </p>
            <PixelButton autoFocus onClick={() => setGfx(false)}>
              {L("Volver", "Back")}
            </PixelButton>
          </div>
        ) : cleaning ? (
          <div className="flex flex-col gap-2">
            <PixelButton tone="paper" onClick={() => setConfirm("graffiti")}>
              {shared ? L("Mis graffitis", "My graffiti") : L("Graffitis", "Graffiti")}
            </PixelButton>
            {shared ? (
              <p className="text-xs leading-relaxed text-muted-foreground">{L("El piso del parque online es de todos: la mugre y las marcas quedan.", "The online park's floor belongs to everyone: the dirt and marks stay.")}</p>
            ) : (
              <>
                <PixelButton tone="paper" onClick={() => setConfirm("wear")}>
                  {L("Mugre y marcas", "Dirt and marks")}
                </PixelButton>
                <PixelButton tone="paper" onClick={() => setConfirm("all")}>
                  {L("Todo", "Everything")}
                </PixelButton>
              </>
            )}
            <PixelButton autoFocus onClick={() => setCleaning(false)}>
              {L("Volver", "Back")}
            </PixelButton>
          </div>
        ) : (
          // Two columns, so it all fits without scrolling (small phones, a phone lying down).
          <div className="grid grid-cols-2 gap-2 [&>button]:px-2 [&>button]:text-[13px]">
            <PixelButton autoFocus onClick={() => session.resume()} className="col-span-2 py-3.5 short:col-span-1 short:py-2.5">
              {L("Seguir", "Resume")}
            </PixelButton>
            {LEVEL ? (
              <LevelPause />
            ) : (
              <>
                <PixelButton tone="paper" onClick={() => setProgreso(true)}>
                  {L("Progreso", "Progress")}
                </PixelButton>
                <PixelButton
                  tone="paper"
                  onClick={() => {
                    session.resume();
                    tanda.start();
                  }}
                >
                  {L("Tanda (2 min)", "Run (2 min)")}
                </PixelButton>
                <PixelButton tone="paper" onClick={() => setInvite(true)} className="col-span-2 short:col-span-1">
                  {L(`Invitar (+$${INVITE_COINS})`, `Invite (+$${INVITE_COINS})`)}
                </PixelButton>
                <PixelButton tone="paper" onClick={() => setTrucos(true)} className="relative">
                  {L("Trucos", "Tricks")}
                  <NewsDot spot="truco" />
                </PixelButton>
                <PixelButton tone="paper" onClick={() => setLogros(true)} className="relative">
                  {L("Logros", "Achievements")}
                  <NewsDot spot="logro" />
                </PixelButton>
              </>
            )}
            <PixelButton tone="paper" onClick={() => setHelp(true)}>
              {L("Cómo jugar", "How to play")}
            </PixelButton>
            {LEVEL ? null : (
              <>
                <PixelButton tone="paper" onClick={() => glossary.openList()}>
                  {L("Diccionario", "Dictionary")}
                </PixelButton>
                {admin ? (
                  // Moderators: its words and pictures, in the park itself.
                  <PixelButton tone="paper" onClick={() => glossaryEditor.open()} className="col-span-2 short:col-span-1">
                    Editar diccionario
                  </PixelButton>
                ) : null}
                <PixelButton tone="paper" onClick={() => setCleaning(true)} className="col-span-2 short:col-span-1">
                  {shared ? L("Borrar mis graffitis", "Erase my graffiti") : L("Limpiar el parque", "Clean the park")}
                </PixelButton>
              </>
            )}
            <PixelButton tone="paper" onClick={() => setPad(true)}>
              Joystick
            </PixelButton>
            <PixelButton tone="paper" onClick={() => setGfx(true)} className={LEVEL ? "col-span-2" : undefined}>
              {L("Gráficos", "Graphics")}
            </PixelButton>
            {/* The game's language (lib/i18n.ts): picked from the browser's, changed here (it starts again in it). */}
            <div className="col-span-2 grid grid-cols-2 gap-1.5" role="radiogroup" aria-label={L("Idioma", "Language")}>
              {(["es", "en"] as const).map((l) => (
                <button
                  key={l}
                  type="button"
                  role="radio"
                  aria-checked={lang === l}
                  onClick={() => setLang(l)}
                  className={cn("min-h-11 rounded-lg border-[3px] border-ink px-2 py-2 font-display text-[12px] uppercase leading-none", lang === l ? "bg-secondary shadow-[2px_2px_0_0_var(--ink)]" : "bg-card text-muted-foreground")}
                >
                  {l === "es" ? "Español" : "English"}
                </button>
              ))}
            </div>
            {admin && !LEVEL ? <SeshHost /> : null}
            {admin ? (
              // Moderators: the park's light by hand (it follows the clock where you are otherwise).
              <div className="flex flex-col gap-1.5 rounded-lg border-2 border-dashed border-ink/40 p-2 col-span-2" role="group" aria-label="Momento del día (moderación)">
                <span className="font-display text-[11px] uppercase leading-none text-muted-foreground">Momento del día</span>
                <div className="grid grid-cols-2 gap-1.5">
                  {[{ id: null, name: "Según la hora" } as const, ...TIMES].map((t) => {
                    const on = manualTime === t.id;
                    return (
                      <button
                        key={t.id ?? "auto"}
                        type="button"
                        aria-pressed={on}
                        onClick={() => parkClock.setManual(t.id)}
                        className={cn("rounded-md border-2 border-ink px-2 py-1 font-display text-[11px] uppercase leading-none", on ? "bg-secondary" : "bg-card text-muted-foreground")}
                      >
                        {t.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}
            {/* Volumes, kept on this device (the speaker button up top mutes it all). */}
            <div className="flex flex-col gap-1.5 rounded-lg border-[3px] border-ink bg-card px-2.5 py-2 col-span-2 short:grid short:grid-cols-2 short:gap-4" role="group" aria-label={L("Volumen", "Volume")}>
              <Level label={L("Efectos", "Effects")} value={sfxLevel} onChange={(v) => sfx.setSfxVolume(v)} />
              <Level label={L("Música", "Music")} value={musicLevel} onChange={(v) => sfx.setMusicVolume(v)} />
              {haptics.supported() ? (
                <button type="button" role="switch" aria-checked={buzz} onClick={() => haptics.set(!buzz)} className="flex min-h-11 items-center justify-between gap-2 text-left font-display text-[12px] uppercase short:col-span-2">
                  {L("Vibración", "Vibration")}
                  <span className={cn("rounded-md border-2 border-ink px-2 py-1 text-[11px] leading-none", buzz ? "bg-primary" : "bg-card")}>{buzz ? L("Sí", "On") : L("No", "Off")}</span>
                </button>
              ) : null}
            </div>
            <PixelButton tone="paper" onClick={() => session.start()}>
              {L("Reiniciar", "Restart")}
            </PixelButton>
            <PixelButton tone="paper" onClick={() => session.quit()}>
              {LEVEL ? "Salir" : L("Menú", "Menu")}
            </PixelButton>
            <div className={cn("col-span-2 mt-1 flex justify-center gap-3 text-[11px] text-muted-foreground", LEVEL && "hidden")}>
              <a href="/legal" target="_blank" rel="noopener" className="underline">
                {L("Privacidad y términos", "Privacy and terms")}
              </a>
              <button type="button" onClick={() => setWipe(1)} className="underline">
                {L("Borrar mi cuenta", "Delete my account")}
              </button>
            </div>
          </div>
        )}
      </GbcPanel>
      {/* (always at the bottom, over whatever the menu shows) */}
      {LEVEL ? null : <PauseChat />}
      {help ? <HowToPlay onClose={() => setHelp(false)} /> : null}
      {invite ? <InvitePanel onClose={closeInvite} /> : null}
      {pad ? <GamepadSettings onClose={() => setPad(false)} /> : null}
      {logros ? <AchievementsPanel onClose={() => setLogros(false)} /> : null}
      {trucos ? <TricksPanel onClose={() => setTrucos(false)} /> : null}
      {progreso ? <ProgressPanel onClose={() => setProgreso(false)} /> : null}
    </div>
  );
}

/** One volume: drag it, or on a joystick left / right (5% a step). */
function Level({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <label className="flex flex-col gap-0.5 text-sm">
      <span className="flex justify-between font-display text-[12px] uppercase leading-none">
        <span>{label}</span>
        <span className="tabular-nums">{Math.round(value * 100)}%</span>
      </span>
      <input
        type="range"
        min={0}
        max={1}
        step={0.05}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        aria-label={L(`Volumen de ${label.toLowerCase()}`, `${label} volume`)}
        className="h-7 w-full accent-[var(--primary)]"
      />
    </label>
  );
}
