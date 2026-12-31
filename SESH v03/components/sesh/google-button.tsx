"use client";

import { useL } from "@/lib/use-lang";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { account } from "@/lib/account";
import { Wheel } from "./park-loading";
import { CloseButton } from "./ui/close-button";
import { GbcPanel, PixelButton } from "./ui/pixel";

/** "Entrar con Google", as on the home screen. */
export function GoogleButton({ className = "" }: { className?: string }) {
  const L = useL();
  const { status, configured, leaving } = useSyncExternalStore(account.subscribe, account.get, account.get);
  const busy = status === "loading" || leaving;
  return (
    <PixelButton tone="paper" disabled={busy || !configured} aria-busy={busy} onClick={() => account.signIn()} className={`flex-col gap-1 py-3 ${className}`}>
      <span className="flex items-center gap-2 text-[15px] leading-none">
        {busy ? <Wheel className="size-4" /> : <GoogleMark />}
        {leaving ? L("Abriendo Google…", "Opening Google…") : L("Entrar con Google", "Sign in with Google")}
      </span>
      <span className="text-[11px] normal-case leading-none text-muted-foreground">{L("Guarda tu progreso y tus monedas", "Saves your progress and your coins")}</span>
    </PixelButton>
  );
}

/** A guest after something that needs an account: why, and the button to come in, over whatever's open. */
export function SignInPopup({ onClose }: { onClose: () => void }) {
  const L = useL();
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      // (only this: what's under it stays open)
      event.stopImmediatePropagation();
      close.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);
  return (
    <div
      data-pad-menu
      data-sign-in
      className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-ink/70 p-4"
      onClick={(event) => {
        event.stopPropagation();
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <GbcPanel role="dialog" aria-modal="true" aria-labelledby="sign-in-why" className="flex w-full max-w-xs flex-col gap-4 p-4">
        <div className="flex items-start justify-between gap-3">
          <p id="sign-in-why" className="text-base font-semibold leading-snug">
            {L("Si querés personalizar a tu personaje y destrabar más funciones", "To customize your character and unlock more features")}
          </p>
          <CloseButton onClick={onClose} />
        </div>
        <GoogleButton className="w-full" />
      </GbcPanel>
    </div>
  );
}

/** Google's "G", in its colours. */
function GoogleMark() {
  return (
    <svg viewBox="0 0 48 48" className="size-4 shrink-0" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.6 13.3l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 7l7.4 5.7c4.3-4 6.9-9.9 6.9-17.2z" />
      <path fill="#FBBC05" d="M10.5 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.1C.9 16.6 0 20.2 0 24s.9 7.4 2.6 10.7l7.9-6.1z" />
      <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.7c-2.1 1.4-4.8 2.3-8.5 2.3-6.3 0-11.6-4.1-13.5-9.9l-7.9 6.1C6.6 42.6 14.6 48 24 48z" />
    </svg>
  );
}
