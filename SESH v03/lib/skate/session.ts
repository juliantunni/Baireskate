import { GRAFFITI_NEEDS_LOGIN, account } from "../account";
import { legacy } from "../legacy/client";
import { sfx } from "./audio/sfx";
import { hud } from "./hud-store";
import { controls } from "./input";
import { spectate } from "./spectate";
import { photo } from "./photo";
import { clips } from "./clip";

let resetRequested = true;
let noticeId = 0;

/** Commands from the React HUD to the game loop; the HUD store's phase is the single source of truth. */
export const session = {
  start(): void {
    sfx.unlock();
    // Coins are capped per session: this is a new one.
    legacy.newSession();
    sfx.setPauseMusic(false);
    sfx.setAmbient(true);
    resetRequested = true;
    hud.reset("playing");
  },
  /** Watch the park instead of skating: follow someone, or a free camera. */
  watch(): void {
    sfx.unlock();
    sfx.setAmbient(true);
    controls.releaseAll();
    spectate.reset();
    hud.reset("watching");
  },
  pause(): void {
    if (hud.getSnapshot().phase !== "playing") return;
    controls.releaseAll();
    sfx.silenceLoops();
    sfx.unlock();
    sfx.setPauseMusic(true);
    hud.update({ phase: "paused" });
  },
  resume(): void {
    if (hud.getSnapshot().phase !== "paused") return;
    sfx.unlock();
    sfx.setPauseMusic(false);
    hud.update({ phase: "playing" });
  },
  /** Graffiti mode: the skater stops where they are and the camera is yours to paint with. */
  graffiti(): void {
    if (hud.getSnapshot().phase !== "playing") return;
    // Guests don't paint: graffiti stays in the park, so it needs an account.
    if (!account.earns()) {
      noticeId += 1;
      hud.update({ notice: { text: GRAFFITI_NEEDS_LOGIN, id: noticeId } });
      return;
    }
    controls.releaseAll();
    sfx.silenceLoops();
    sfx.playSample("graffitiMode");
    hud.update({ phase: "graffiti" });
  },
  /** Photo mode: the skater stops where they are and the camera is yours (photo.ts has the rest). */
  photo(): void {
    if (hud.getSnapshot().phase !== "playing") return;
    controls.releaseAll();
    sfx.silenceLoops();
    photo.open();
    hud.update({ phase: "photo" });
  },
  /** A picture for a word of the dictionary, from its editor (over the pause): `shot` gets it; leaving goes back there. */
  dictionaryPhoto(word: string, shot: (image: HTMLCanvasElement) => void): void {
    if (hud.getSnapshot().phase !== "paused") return;
    sfx.setPauseMusic(false);
    photo.open(null, { word, shot });
    hud.update({ phase: "photo" });
  },
  /** Filming a crew mate: photo mode's camera round them, recording a clip. */
  film(target: { id: string; name: string }): void {
    if (hud.getSnapshot().phase !== "playing") return;
    controls.releaseAll();
    sfx.silenceLoops();
    photo.open(target);
    hud.update({ phase: "photo" });
  },
  closePhoto(): void {
    if (hud.getSnapshot().phase !== "photo") return;
    if (clips.recording) clips.stop();
    const back = photo.dictionary !== null;
    photo.close();
    sfx.unlock();
    if (back) sfx.setPauseMusic(true);
    hud.update({ phase: back ? "paused" : "playing" });
  },
  closeGraffiti(): void {
    if (hud.getSnapshot().phase !== "graffiti") return;
    sfx.unlock();
    hud.update({ phase: "playing" });
  },
  quit(): void {
    controls.releaseAll();
    sfx.setPauseMusic(false);
    sfx.silenceLoops();
    sfx.setAmbient(false);
    resetRequested = true;
    hud.reset("intro");
  },
  /** The loop calls this once per frame and resets the run when it returns true. */
  consumeReset(): boolean {
    const value = resetRequested;
    resetRequested = false;
    return value;
  },
};
