import * as THREE from "three";
import type { TimeOfDay } from "../prefs";
import { ATMOSPHERE } from "./scenery";
import type { ToonLights } from "./toon";

export interface DaylightScene {
  lights: ToonLights;
  background: THREE.Color;
  fog: THREE.Fog;
  /** The park's own lamps, if it has any: on at night. */
  lamps?: THREE.Object3D;
}

/** The park's light at each time of day: the game's, and the one a park is tried in (park-test.ts). */
export function applyDaylight(time: TimeOfDay, { lights, background, fog, lamps }: DaylightScene): void {
  if (time === "atardecer") {
    background.setHex(0xf2a77a);
    fog.color.setHex(0xe9b08e);
    lights.ambient.color.setHex(0xb79ec8);
    lights.ambient.intensity = Math.PI * 0.5;
    lights.fill.color.setHex(0x8f8ce0);
    lights.fill.intensity = Math.PI * 0.2;
    lights.sun.color.setHex(0xffa25a);
    lights.sun.intensity = Math.PI * 0.66;
    lights.sunDir.set(-0.92, 0.6, 0.3).normalize();
  } else if (time === "noche") {
    background.setHex(0x121830);
    fog.color.setHex(0x161c34);
    lights.ambient.color.setHex(0x55608c);
    lights.ambient.intensity = Math.PI * 0.32;
    lights.fill.color.setHex(0x3c58a0);
    lights.fill.intensity = Math.PI * 0.1;
    lights.sun.color.setHex(0xa8b8ff);
    lights.sun.intensity = Math.PI * 0.12;
    lights.sunDir.set(0.4, 0.9, -0.3).normalize();
  } else {
    background.setHex(ATMOSPHERE.background);
    fog.color.setHex(ATMOSPHERE.fog);
    lights.ambient.color.setHex(0xcfd0da);
    lights.ambient.intensity = Math.PI * 0.56;
    lights.fill.color.setHex(0xc4d2ff);
    lights.fill.intensity = Math.PI * 0.2;
    lights.sun.color.setHex(0xfff4e6);
    lights.sun.intensity = Math.PI * 0.5;
    lights.sunDir.set(-0.62, 1.15, 0.45).normalize();
  }
  if (lamps) lamps.visible = time === "noche";
}
