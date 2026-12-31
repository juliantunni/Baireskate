import type { Metadata } from "next";
import { SeshApp } from "@/components/sesh/sesh-app";

/** Moderators filming a SESH (Julián 31-dic): drone, fixed camera, the rider on turn. Not linked from the game. */
export const metadata: Metadata = {
  title: "SESH · Cámara",
  robots: { index: false, follow: false },
};

export default function CameraPage() {
  return <SeshApp camera />;
}
