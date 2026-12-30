"use client";

import { useSyncExternalStore } from "react";
import { sesh } from "@/lib/multiplayer/sesh";

/** A SESH's turns are on (or its final ranking's up): everything else that pops up on the screen waits (Julián 30-dic: one sign). */
export const useSeshBusy = (): boolean => useSyncExternalStore(sesh.subscribe, sesh.busy, () => false);
