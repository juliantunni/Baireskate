import { levelGain, sfx } from "./sfx";

/**
 * The start screen's soundtrack: on a loop while you're on it, faded in and
 * out, silent when the game's sound is off. Browsers only play sound after a
 * tap or a key, so it starts with your first one on the menu.
 * OGG (Vorbis), with MP3 for browsers that don't play it (older Safari).
 */
const VOLUME = 0.55;
const FADE_MS = 700;

class MenuMusic {
  private audio: HTMLAudioElement | null = null;
  private wanted = false;
  private fade: ReturnType<typeof setInterval> | null = null;
  private unsubscribe: (() => void) | null = null;

  private element(): HTMLAudioElement {
    if (this.audio) return this.audio;
    const a = new Audio();
    a.loop = true;
    a.preload = "auto";
    a.volume = 0;
    a.src = a.canPlayType('audio/ogg; codecs="vorbis"') ? "/audio/menu-theme.ogg" : "/audio/menu-theme.mp3";
    this.audio = a;
    this.unsubscribe = sfx.subscribe(() => this.sync());
    return a;
  }

  /** On the start screen (true) or off it (false). */
  set(on: boolean): void {
    this.wanted = on;
    if (on) this.listen(true);
    this.sync();
  }

  // Every kind of first touch, since phones only allow sound on some of them
  // (a finger going down doesn't count, lifting it does). We keep listening
  // until the song is actually playing.
  private static readonly GESTURES = ["pointerdown", "pointerup", "touchend", "click", "keydown"] as const;

  private listen(on: boolean): void {
    for (const g of MenuMusic.GESTURES) {
      if (on) window.addEventListener(g, this.gesture, true);
      else window.removeEventListener(g, this.gesture, true);
    }
  }

  /** A tap or a key: now it may play. */
  private gesture = () => this.sync();

  private sync(): void {
    if (typeof window === "undefined") return;
    const level = VOLUME * levelGain(sfx.musicLevel);
    const play = this.wanted && !sfx.muted && level > 0;
    if (play) {
      const a = this.element();
      if (a.paused) {
        a.play().then(
          () => this.listen(false),
          () => {},
        );
      } else this.listen(false);
      this.fadeTo(level);
    } else if (this.audio) {
      this.fadeTo(0, () => this.audio?.pause());
    }
  }

  private fadeTo(target: number, done?: () => void): void {
    const a = this.audio;
    if (!a) return;
    if (this.fade) clearInterval(this.fade);
    const from = a.volume;
    const start = performance.now();
    this.fade = setInterval(() => {
      const k = Math.min(1, (performance.now() - start) / FADE_MS);
      a.volume = from + (target - from) * k;
      if (k >= 1) {
        if (this.fade) clearInterval(this.fade);
        this.fade = null;
        done?.();
      }
    }, 30);
  }

  dispose(): void {
    this.set(false);
    this.listen(false);
    this.unsubscribe?.();
  }
}

export const menuMusic = new MenuMusic();
