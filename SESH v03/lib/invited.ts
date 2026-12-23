import { account } from "./account";
import { GHOST_ID, GHOST_PARAM } from "./ghost";
import { INVITE_CODE, INVITE_COOKIE, INVITE_PARAM } from "./invite";
import { track } from "./metrics";

/**
 * Who invited you, on this device: from the link until you sign in (you may skate as a guest first).
 * It stays in the address too, so copying it into another browser keeps the invitation.
 */
const STORAGE = "sesh-invite";
let code = "";
let started = false;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());

function forget(): void {
  code = "";
  try {
    localStorage.removeItem(STORAGE);
    const url = new URL(window.location.href);
    if (url.searchParams.has(INVITE_PARAM)) {
      url.searchParams.delete(INVITE_PARAM);
      window.history.replaceState(null, "", url.toString());
    }
  } catch {
    // Nothing kept.
  }
  changed();
}

export const invited = {
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  get: (): string => code,
  start(): void {
    if (started || typeof window === "undefined") return;
    started = true;
    const param = new URL(window.location.href).searchParams.get(INVITE_PARAM) ?? "";
    let kept = "";
    try {
      kept = localStorage.getItem(STORAGE) ?? "";
      // (the first one to invite you)
      if (!INVITE_CODE.test(kept) && INVITE_CODE.test(param)) localStorage.setItem(STORAGE, param);
    } catch {
      // No storage: only this page.
    }
    code = INVITE_CODE.test(kept) ? kept : INVITE_CODE.test(param) ? param : "";
    if (!code) return;
    // With an account already, there's nothing to collect.
    let counted = false;
    const check = () => {
      const { status } = account.get();
      if (status === "in" && code) forget();
      else if (status === "out" && param && !counted) {
        counted = true;
        track("invite_open");
      }
    };
    account.subscribe(check);
    // Off to Google: the server reads it when it makes the account.
    account.onLeaving(() => {
      if (!code) return;
      const secure = window.location.protocol === "https:" ? "; Secure" : "";
      document.cookie = `${INVITE_COOKIE}=${code}; Path=/; Max-Age=600; SameSite=Lax${secure}`;
    });
    check();
    changed();
  },
};

/** The game's address with what you came with (an invitation, a ghost), to open it in another browser. */
export function addressToCopy(): string {
  const url = new URL("/", window.location.origin);
  if (code) url.searchParams.set(INVITE_PARAM, code);
  try {
    const ghost = sessionStorage.getItem("sesh-fantasma") ?? "";
    if (GHOST_ID.test(ghost)) url.searchParams.set(GHOST_PARAM, ghost);
  } catch {
    // No storage: without it.
  }
  return url.toString();
}
