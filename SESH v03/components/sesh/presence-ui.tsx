"use client";

import { useSyncExternalStore } from "react";
import { Hand, UserRound } from "lucide-react";
import { net } from "@/lib/multiplayer/net";
import { presence } from "@/lib/multiplayer/presence";
import { nextSesh } from "@/lib/weekly";
import { InviteLine } from "./invite-ui";
import { useCompeting } from "./quest-ui";
import { useHud } from "./use-hud";

/** "Beto entró al park" / "Beto te saludó", with the wave one tap away. */
export function PresenceNotice() {
  const notice = useSyncExternalStore(presence.subscribe, presence.get, () => null);
  const { phase } = useHud();
  const competing = useCompeting();
  if (!notice || phase !== "playing" || competing) return null;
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

/** Alone in the park: when the next meet-up is (lib/weekly.ts; nothing if there's none), and inviting someone. */
export function NextSesh() {
  const view = useSyncExternalStore(net.subscribe, net.get, net.get);
  const { phase } = useHud();
  if (phase !== "playing" || view.status !== "online" || view.count !== 1) return null;
  const when = nextSesh();
  return (
    <>
      {when ? <p className="hud-ink text-sm font-semibold leading-tight text-card">{when === "ahora" ? "Hay sesh ahora: quedate, ya caen" : `Próxima sesh: ${when}`}</p> : null}
      <InviteLine />
    </>
  );
}
