"use client";

import { useSyncExternalStore } from "react";
import { CalendarPlus, Hand, UserRound } from "lucide-react";
import { seshBoard } from "@/lib/sesh-board";
import { net } from "@/lib/multiplayer/net";
import { presence } from "@/lib/multiplayer/presence";
import { track } from "@/lib/metrics";
import { addSeshToCalendar } from "@/lib/sesh-calendar";
import { nextSesh, seshDays } from "@/lib/weekly";
import { useNoticeTurn } from "./goals-ui";
import { InviteButton } from "./invite-ui";
import { useCompeting } from "./quest-ui";
import { CloseButton } from "./ui/close-button";
import { GbcPanel, PanelTitle, PixelButton } from "./ui/pixel";
import { TapAway } from "./ui/tap-away";
import { useHud } from "./use-hud";

/** "Beto entró al park" / "Beto te saludó", with the wave one tap away. */
export function PresenceNotice() {
  const notice = useSyncExternalStore(presence.subscribe, presence.get, () => null);
  const { phase } = useHud();
  const competing = useCompeting();
  const turn = useNoticeTurn();
  if (!notice || !turn || phase !== "playing" || competing) return null;
  const canWave = net.features.includes("wave");
  return (
    <div key={notice.key} role="status" className="flex max-w-[80vw] items-center gap-2 rounded-lg short:fixed short:left-1/2 short:top-2 short:max-w-[45vw] short:-translate-x-1/2 border-[3px] border-ink bg-card py-1 pl-2.5 pr-1 text-card-foreground shadow-[3px_3px_0_0_var(--ink)]">
      {notice.kind === "wave" ? <Hand className="size-4 shrink-0" aria-hidden="true" /> : <UserRound className="size-4 shrink-0" aria-hidden="true" />}
      <span className="min-w-0 truncate py-1.5 text-sm font-semibold leading-tight">
        {notice.name} {notice.kind === "wave" ? "te saludó" : "entró al park"}
      </span>
      {canWave ? (
        <button
          type="button"
          onClick={() => {
            net.wave(notice.id);
            presence.clear();
          }}
          className="pointer-events-auto relative min-h-8 shrink-0 rounded-md border-2 border-ink bg-primary px-2 font-display text-[12px] uppercase leading-none text-primary-foreground after:absolute after:-inset-1.5 after:content-['']"
        >
          Saludar
        </button>
      ) : null}
    </div>
  );
}

/** The sign on the stairs' railing, read: when the next meet-up is (lib/weekly.ts), and inviting someone to it. */
export function SeshPanel() {
  const { open } = useSyncExternalStore(seshBoard.subscribe, seshBoard.get, seshBoard.get);
  const { phase } = useHud();
  if (!open || phase !== "playing") return null;
  const when = nextSesh();
  return (
    <>
      <TapAway onClose={() => seshBoard.close()} />
      <GbcPanel className="pointer-events-auto relative flex w-[min(22rem,86vw)] flex-col gap-3 p-4" role="dialog" aria-labelledby="sesh-title">
        <div className="flex items-center justify-between gap-3">
          <PanelTitle id="sesh-title">Próxima sesh</PanelTitle>
          <CloseButton onClick={() => seshBoard.close()} />
        </div>
        <p className="font-display text-2xl uppercase leading-none">{when === "ahora" ? "¡Ahora mismo!" : when}</p>
        <p className="text-pretty text-base leading-snug">
          {when === "ahora" ? "Quedate, ya caen todos." : "Nos juntamos a patinar todos a la misma hora."} Las fijas: {seshDays()}, hora de Buenos Aires.
        </p>
        {when === "ahora" ? null : (
          <PixelButton
            tone="paper"
            onClick={() => {
              track("sesh_agenda");
              addSeshToCalendar();
            }}
          >
            <CalendarPlus className="size-5" aria-hidden="true" />
            Agendarla
          </PixelButton>
        )}
        <InviteButton />
      </GbcPanel>
    </>
  );
}
