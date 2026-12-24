/**
 * Your account on this device (lib/server/account.ts): logged in with Google
 * (coins and progress saved), or a guest ("Patinar ya!": you play, nothing is
 * earned or saved). Without the login set up on the server, everyone plays as
 * before.
 */
export type AccountStatus = "loading" | "in" | "out";

export interface AccountView {
  status: AccountStatus;
  /** Is the login set up on the server? */
  configured: boolean;
  /** Your first name (logged in). */
  name: string;
  /** Playing as a guest this time. */
  guest: boolean;
  /** What came back from Google: "error" when it didn't work. */
  result: string | null;
  /** This device was signed in (or is just back from Google): on its way into the account. */
  entering: boolean;
  /** Off to Google's page: it takes a moment to come up. */
  leaving: boolean;
}

import { DELETE_CONFIRM } from "./legal";

const PLAYER_KEY = "sesh-player";
/** Kept while someone's signed in here: next time the home says it's bringing their account instead of asking. */
const SIGNED_KEY = "sesh-signed";
const SEEN_KEY = "sesh-seen";
const signedHere = (on?: boolean): boolean => {
  try {
    if (on === true) localStorage.setItem(SIGNED_KEY, "1");
    else if (on === false) localStorage.removeItem(SIGNED_KEY);
    return localStorage.getItem(SIGNED_KEY) !== null;
  } catch {
    return false;
  }
};
/** What guests are told when they try to paint (graffiti needs an account). */
export const GRAFFITI_NEEDS_LOGIN = "Para dejar tu marca tenés que entrar con Google";
/** A sign-in waiting to be counted in the metrics (lib/metrics.ts). */
export const LOGIN_EVENT_KEY = "sesh-login-event";

/**
 * What this device keeps for whoever plays on it (progress shown before the server answers, the
 * board and clothes cached, who you've met…): another player's (signing in
 * with a different account, or out) starts without it, and gets their own back from the server.
 */
const PLAYER_KEYS = [
  "sesh-quests",
  "sesh-npc-met",
  "sesh-profe-met",
  "sesh-learned",
  "sesh-achievements",
  "sesh-achievement-counts",
  "sesh-diogenes-streak",
  "sesh-news",
  SEEN_KEY,
  "sesh-boards",
  "sesh-outfit",
  "sesh-name-kept",
  "sesh-blocked",
  "sesh-muted-voices",
  "sesh-tanda-best",
];
/** Each player's name and rider on this device (the server doesn't keep them): back when they are. */
const NAMES_KEY = "sesh-names";
const PREFS_KEY = "sesh-prefs";

/** This device goes from one player to another: the last one's things put away, the next one's name back. */
export function switchPlayer(from: string | null, to: string | null): void {
  try {
    const names = JSON.parse(localStorage.getItem(NAMES_KEY) ?? "{}") as Record<string, { name?: string; character?: string }>;
    const prefs = JSON.parse(localStorage.getItem(PREFS_KEY) ?? "{}") as Record<string, unknown>;
    if (from) names[from] = { name: String(prefs.name ?? ""), character: String(prefs.character ?? "") };
    const back = to ? names[to] : undefined;
    prefs.name = back?.name ?? "";
    if (back?.character) prefs.character = back.character;
    else delete prefs.character;
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    localStorage.setItem(NAMES_KEY, JSON.stringify(names));
    // (news read on this device is read, whoever's playing: lib/seen.ts)
    const read = (JSON.parse(localStorage.getItem(SEEN_KEY) ?? "[]") as string[]).filter((id) => id.startsWith("news:"));
    for (const key of PLAYER_KEYS) localStorage.removeItem(key);
    if (read.length) localStorage.setItem(SEEN_KEY, JSON.stringify(read));
  } catch {
    // No storage: nothing kept to mix up.
  }
}

let view: AccountView = { status: "loading", configured: false, name: "", guest: false, result: null, entering: false, leaving: false };
const listeners = new Set<() => void>();
const set = (patch: Partial<AccountView>) => {
  view = { ...view, ...patch };
  listeners.forEach((l) => l());
};
let loading: Promise<void> | null = null;
/** Told just before going to Google (lib/invited.ts leaves who invited you). */
const leaving = new Set<() => void>();

export const account = {
  get: (): AccountView => view,
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  /** Does what you do now earn coins and save? (logged in, or no login on the server) */
  earns(): boolean {
    if (view.guest) return false;
    return !view.configured || view.status === "in";
  },
  /** Playing without an account while the login is on: coins wait on the server for one ("sin guardar"). */
  guestEarns(): boolean {
    return view.configured && !this.earns();
  },
  load(): Promise<void> {
    if (typeof window === "undefined") return Promise.resolve();
    loading ??= (async () => {
      const url = new URL(window.location.href);
      const result = url.searchParams.get("login");
      if (result) {
        // Just signed in: the metrics count it once the game starts (after a reload, as the account's player).
        if (result === "ok") {
          try {
            localStorage.setItem(LOGIN_EVENT_KEY, JSON.stringify({ moved: Number(url.searchParams.get("moved")) || 0, invited: url.searchParams.get("invited") === "1" ? 1 : 0 }));
          } catch {
            // No storage: not counted.
          }
        }
        url.searchParams.delete("login");
        url.searchParams.delete("moved");
        url.searchParams.delete("invited");
        window.history.replaceState(null, "", url.toString());
      }
      if (result === "ok" || signedHere()) set({ entering: true });
      try {
        const res = await fetch("/api/auth/me", { cache: "no-store" });
        const me = (await res.json()) as { configured: boolean; account: { name: string; player: string } | null };
        // Logged in on a device that had another id: play as the account's from now on (a reload picks it up everywhere).
        if (me.account && localStorage.getItem(PLAYER_KEY) !== me.account.player) {
          switchPlayer(localStorage.getItem(PLAYER_KEY), me.account.player);
          localStorage.setItem(PLAYER_KEY, me.account.player);
          signedHere(true);
          window.location.reload();
          return;
        }
        set({ configured: me.configured, status: me.account ? "in" : "out", name: me.account?.name ?? "", result, entering: false });
        signedHere(!!me.account);
      } catch {
        set({ status: "out", result, entering: false });
      }
    })();
    return loading;
  },
  onLeaving(listener: () => void): void {
    leaving.add(listener);
  },
  /** Off to Google; the server links this device's progress the first time. */
  signIn(): void {
    if (view.leaving) return;
    set({ leaving: true });
    leaving.forEach((l) => l());
    // (back here with the browser's arrow, the page as it was: it can be asked again)
    window.addEventListener("pageshow", (event) => event.persisted && set({ leaving: false }), { once: true });
    const device = localStorage.getItem(PLAYER_KEY) ?? "";
    const secure = window.location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `sesh_device=${encodeURIComponent(device)}; Path=/; Max-Age=600; SameSite=Lax${secure}`;
    window.location.href = "/api/auth/google";
  },
  /** Log out: this device starts over as a new player (your progress stays with your account). */
  async signOut(): Promise<void> {
    await fetch("/api/auth/me", { method: "DELETE" }).catch(() => undefined);
    switchPlayer(localStorage.getItem(PLAYER_KEY), null);
    localStorage.removeItem(PLAYER_KEY);
    signedHere(false);
    window.location.reload();
  },
  /**
   * "Borrar mi cuenta": the server deletes the account's (or this device's)
   * profile, rankings, graffiti and link to Google; then everything this
   * browser kept (sesh-*) goes, and the game starts over. Throws with a
   * message to show when the server couldn't.
   */
  async deleteEverything(): Promise<void> {
    const res = await fetch("/api/account", {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ confirm: DELETE_CONFIRM, player: localStorage.getItem(PLAYER_KEY) ?? "" }),
    }).catch(() => null);
    if (!res?.ok) {
      const body = (await res?.json().catch(() => null)) as { error?: string } | null;
      throw new Error(body?.error ?? "No se pudo borrar. Probá de nuevo en un rato.");
    }
    for (const key of Object.keys(localStorage)) if (key.startsWith("sesh")) localStorage.removeItem(key);
    window.location.replace("/");
  },
    playAsGuest(): void {
    set({ guest: true });
  },
  /** Back to the choice on the home screen. */
  leaveGuest(): void {
    set({ guest: false });
  },
};
