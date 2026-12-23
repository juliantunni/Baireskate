"use client";

import { forDevice, useDevice } from "@/lib/skate/input-device";

/** Words about the controls (written with device-words.ts), for what you're playing with. */
export function DeviceText({ children }: { children: string }) {
  return <>{forDevice(children, useDevice())}</>;
}
