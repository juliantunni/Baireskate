"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Gift } from "lucide-react";
import { account } from "@/lib/account";
import { INVITE_COINS, INVITE_MAX, INVITE_TRICKS, invitePath } from "@/lib/invite";
import { invited } from "@/lib/invited";
import { legacy } from "@/lib/legacy/client";
import { track } from "@/lib/metrics";
import { session } from "@/lib/skate/session";
import { seen } from "@/lib/seen";
import { useCompeting } from "./quest-ui";
import { CopyLink, inApp } from "./park-loading";
import { ShareLink } from "./share-link";
import { CloseButton } from "./ui/close-button";
import { GbcPanel, PanelTitle, PixelButton } from "./ui/pixel";
import { useHud } from "./use-hud";

const SHOWN_MS = 9000;

/** "Invitar" from the park: the pause opens on its panel. */
let asked = false;
export const askedToInvite = (): boolean => {
  const was = asked;
  asked = false;
  return was;
};
export function InviteLine() {
  useSyncExternalStore(account.subscribe, account.get, account.get);
  if (!account.earns()) return null;
  return (
    <button
      type="button"
      onClick={() => {
        asked = true;
        session.pause();
      }}
      className="tap-area hud-ink pointer-events-auto relative text-left text-sm font-semibold leading-tight text-card underline underline-offset-2"
    >
      Estás solo: invitá a alguien (+${INVITE_COINS})
    </button>
  );
}

/** "Invitar": your link and how it pays. Esc (or the X, or a tap outside) closes it. */
export function InvitePanel({ onClose }: { onClose: () => void }) {
  useSyncExternalStore(account.subscribe, account.get, account.get);
  const { invited: paid, coins } = useSyncExternalStore(legacy.subscribe, legacy.get, legacy.get);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      event.preventDefault();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);
  const tag = legacy.myTag;
  const full = paid >= INVITE_MAX;
  return (
    <div
      data-pad-menu
      className="pointer-events-auto absolute inset-0 z-30 flex items-center justify-center bg-ink/70 p-4"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <GbcPanel role="dialog" aria-modal="true" aria-labelledby="invite-title" className="flex max-h-full w-full max-w-sm flex-col gap-3 overflow-y-auto p-5 short:gap-2 short:p-3">
        <div className="flex items-start justify-between gap-3">
          <PanelTitle id="invite-title">Invitar</PanelTitle>
          <CloseButton onClick={onClose} />
        </div>
        <p className="text-sm leading-snug">
          {full
            ? `Ya cobraste tus ${INVITE_MAX} invitaciones. Podés seguir invitando: el que llega se lleva sus $${INVITE_COINS} igual.`
            : `Mandale tu link a alguien que todavía no juega. Cuando entre con Google y le salgan ${INVITE_TRICKS} trucos distintos, son $${INVITE_COINS} para cada uno.`}
        </p>
        {!account.earns() ? (
          <PixelButton autoFocus onClick={() => account.signIn()}>
            Entrar con Google para invitar
          </PixelButton>
        ) : tag && coins !== null ? (
          <ShareLink url={`${window.location.origin}${invitePath(tag)}`} text={`Vení a patinar conmigo en SESH. Nos llevamos ${INVITE_COINS} monedas del juego cada uno:`} onSent={() => track("invite_share")} />
        ) : (
          <p className="text-sm leading-snug">Sin conexión con el park: tu link aparece cuando vuelva.</p>
        )}
        {paid > 0 && !full ? (
          <p className="text-xs leading-snug text-muted-foreground">
            Cobraste {paid} de {INVITE_MAX} invitaciones.
          </p>
        ) : null}
      </GbcPanel>
    </div>
  );
}

/** On the home screen, come with an invitation: what it's worth, and what to do. */
export function InviteWelcome() {
  const code = useSyncExternalStore(invited.subscribe, invited.get, () => "");
  const me = useSyncExternalStore(account.subscribe, account.get, account.get);
  useEffect(() => invited.start(), []);
  if (!code || me.status !== "out") return null;
  return (
    <div role="status" className="flex flex-col gap-2 rounded-lg border-[3px] border-ink bg-accent px-3 py-2 text-sm font-semibold leading-snug text-accent-foreground shadow-[3px_3px_0_0_var(--ink)]">
      <p className="flex items-center gap-2">
        <Gift className="size-5 shrink-0" aria-hidden="true" />
        {inApp()
          ? `Te invitaron: hay ${INVITE_COINS} monedas para vos. Para cobrarlas, copiá el link y abrilo en Chrome o Safari.`
          : `Te invitaron: entrá con Google, hacé ${INVITE_TRICKS} trucos distintos y se llevan ${INVITE_COINS} monedas cada uno.`}
      </p>
      {inApp() ? <CopyLink /> : null}
    </div>
  );
}

/** In the park, came with one: how many tricks are left until it pays. */
export function InviteProgress() {
  const { inviteTricks } = useSyncExternalStore(legacy.subscribe, legacy.get, legacy.get);
  const { phase } = useHud();
  const competing = useCompeting();
  if (inviteTricks === null || phase !== "playing" || competing) return null;
  return (
    <p className="hud-ink text-sm font-semibold leading-tight text-card">
      Invitación: {Math.min(inviteTricks, INVITE_TRICKS)} de {INVITE_TRICKS} trucos distintos para los ${INVITE_COINS}
    </p>
  );
}

/** Your invitations that paid and you haven't been told about. */
const untoldNow = (): string[] => (seen.known() ? Array.from({ length: legacy.get().invited }, (_, i) => `invite:${i + 1}`).filter((id) => !seen.has(id)) : []);

/** An invitation paid: yours just now, or the ones you sent since you were last told. */
export function InviteNotice() {
  const view = useSyncExternalStore(legacy.subscribe, legacy.get, legacy.get);
  const count = useSyncExternalStore(seen.subscribe, () => untoldNow().length, () => 0);
  const { phase } = useHud();
  const competing = useCompeting();
  const [closed, setClosed] = useState(0);
  const came = view.invitePaid > closed;
  const text = came
    ? `¡Listo! $${INVITE_COINS} para vos y $${INVITE_COINS} para quien te invitó.`
    : count
      ? `${count > 1 ? `${count} personas que invitaste ya patinan` : "Alguien que invitaste ya patina"}: +$${count * INVITE_COINS}.`
      : null;
  const shown = text !== null && phase === "playing" && !competing;
  const close = () => {
    if (came) setClosed(view.invitePaid);
    else for (const id of untoldNow()) seen.add(id);
  };
  useEffect(() => {
    if (!shown) return;
    const timer = setTimeout(close, SHOWN_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown, text]);
  const { invitePaid } = view;
  useEffect(() => {
    if (invitePaid) track("invite_paid");
  }, [invitePaid]);
  if (!shown) return null;
  return (
    <div role="status" className="pointer-events-auto relative flex w-[min(17rem,calc(100vw-5.5rem))] items-center gap-2 rounded-lg border-[3px] border-ink bg-accent p-2 text-sm font-semibold leading-snug text-accent-foreground shadow-[3px_3px_0_0_var(--ink)]">
      <Gift className="size-5 shrink-0" aria-hidden="true" />
      <p className="flex-1">{text}</p>
      <CloseButton onClick={close} label="Cerrar el aviso" className="size-7" />
    </div>
  );
}
