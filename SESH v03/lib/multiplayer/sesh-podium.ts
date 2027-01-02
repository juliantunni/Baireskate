import { toCharacter } from "../skate/prefs";
import { factoryBottom } from "../skate/board-art";
import { legacy } from "../legacy/client";
import { podiums } from "../legacy/podiums";
import { DEFAULT_BOARD, type Podium, type PodiumBoards } from "../legacy/types";
import { decodeOutfit } from "../outfit/types";

/**
 * The Polaroid of a SESH's podium (Julián 30-dic): taken once, as it ends, in each of its three riders' games (as the monthly podium's:
 * podium-studio.ts, in the park itself), theirs to download, share or throw away; and sent to the game's server, which keeps the first
 * one for /admin. If none of the three is left in the park, someone else's game takes it for /admin and says nothing (`place` 0).
 */
export interface SeshPodium {
  id: string;
  at: number;
  /** Yours: 1, 2 or 3. 0: you're only taking the picture. */
  place: number;
  top: { place: number; tag: string; name: string; best: number; char?: string; fit?: string; pub?: boolean; board?: { deck: string; grip: string; wheels: string; trucks: string } }[];
}
export interface SeshPodiumView {
  podium: SeshPodium | null;
  photo: HTMLCanvasElement | null;
  failed: boolean;
  /** You won, and the Tabla SESH is yours from now on: told on its own, once the podium's put away. */
  prize: boolean;
  open: boolean;
}

const NONE: SeshPodiumView = { podium: null, photo: null, failed: false, prize: false, open: false };

export const seshDay = (at: number): string => new Date(at).toLocaleDateString("es-AR", { day: "numeric", month: "long", timeZone: "America/Argentina/Buenos_Aires" });

class SeshPodiumStore {
  private view = NONE;
  private listeners = new Set<() => void>();
  get = (): SeshPodiumView => this.view;
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  private set(patch: Partial<SeshPodiumView>): void {
    this.view = { ...this.view, ...patch };
    this.listeners.forEach((l) => l());
  }

  receive(podium: SeshPodium): void {
    if (!Array.isArray(podium.top) || !podium.top.length) return;
    const mine = podium.place > 0;
    if (mine) this.set({ ...NONE, prize: this.view.prize, podium });
    if (podium.place === 1) void legacy.claimSeshBoard(podium.id).then((prize) => prize && this.set({ prize }));
    this.take(podium)
      .then((photo) => {
        if (mine && this.view.podium?.id === podium.id) this.set({ photo });
        return this.keep(podium.id, photo);
      })
      .catch((error: unknown) => {
        console.error("[sesh podium]", error);
        if (mine && this.view.podium?.id === podium.id && !this.view.photo) this.set({ failed: true });
      });
  }

  private async take({ at, top }: SeshPodium): Promise<HTMLCanvasElement> {
    const [{ readArt }, { composePodium, markerFont }] = await Promise.all([import("../skate/render3d/board-model"), import("../skate/render3d/podium-photo")]);
    const boards: PodiumBoards = {};
    await Promise.all(
      top.map(async (r) => {
        const design = r.tag === legacy.myTag ? legacy.activeBoard() : r.pub ? await legacy.publicBoard(r.tag) : null;
        // (the grip's drawing isn't seen: the board hangs from their hand)
        boards[r.place] = { ...DEFAULT_BOARD, ...r.board, ...design, top: null };
      }),
    );
    const podium: Podium = { month: "", top: top.map((r) => ({ place: r.place, name: r.name, char: toCharacter(r.char), outfit: decodeOutfit(r.fit ?? "") })) };
    const [art] = await Promise.all([readArt(Object.values(boards).flatMap((b) => [b.bottom, factoryBottom(b.id)])), document.fonts.load(`40px ${markerFont()}`).catch(() => null)]);
    const photo = await podiums.photograph(podium, boards, true).finally(art.release);
    return composePodium(podium, photo, `Sesh ${seshDay(at)}`, "seshplay.com");
  }

  /** For /admin: the first of the three to arrive stays (app/api/sesh/podium). */
  private async keep(id: string, photo: HTMLCanvasElement): Promise<void> {
    const body = JSON.stringify({ id, player: legacy.player, photo: photo.toDataURL("image/jpeg", 0.9) });
    for (let i = 0; i < 3; i++) {
      const res = await fetch("/api/sesh/podium", { method: "POST", headers: { "content-type": "application/json" }, body }).catch(() => null);
      if (res && res.status < 500) return;
      await new Promise((r) => setTimeout(r, 3000 * (i + 1)));
    }
  }

  open(): void {
    if (this.view.podium) this.set({ open: true });
  }
  discard(): void {
    this.set({ ...NONE, prize: this.view.prize });
  }
  prizeSeen(): void {
    this.set({ prize: false });
  }
}

export const seshPodium = new SeshPodiumStore();
